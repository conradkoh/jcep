import { runToCompletion } from '@convex-dev/migrations';
import type { SessionId } from 'convex-helpers/server/sessions';
import { afterEach, describe, expect, test } from 'vitest';

import { api, components, internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import {
  createReferenceTestConvex,
  loginAsAdmin,
  reseedAuditedData,
  runSeedSeries,
  seedAuditedData,
} from '../test-utils/referenceData';
import { SEED_GROUPS } from './migrationData/auditedDataV1';

const WRITES_ENV = 'JCEP_REFERENCE_WRITES_ENABLED';
const SEEDED_IDS = Array.from(
  { length: 32 },
  (_, index) => `cand-${String(index + 8).padStart(3, '0')}`
);

type TestConvex = ReturnType<typeof createReferenceTestConvex>;

afterEach(() => {
  delete process.env[WRITES_ENV];
});

async function collectCandidates(t: TestConvex): Promise<Doc<'programmeCandidates'>[]> {
  return await t.run(async (ctx) => await ctx.db.query('programmeCandidates').collect());
}

async function collectBatches(t: TestConvex): Promise<Doc<'programmeCandidateBatches'>[]> {
  return await t.run(async (ctx) => await ctx.db.query('programmeCandidateBatches').collect());
}

async function readAnchor(t: TestConvex): Promise<Doc<'referenceDataBootstrap'> | undefined> {
  return await t.run(async (ctx) => (await ctx.db.query('referenceDataBootstrap').collect())[0]);
}

function countsByBirthYear(
  rows: readonly Doc<'programmeCandidateBatches'>[]
): Record<number, number> {
  return Object.fromEntries(rows.map((row) => [row.birthYear, row.activeCount]));
}

async function listPage(
  t: TestConvex,
  sessionId: SessionId,
  options: { batchYear?: number; numItems?: number; cursor?: string | null } = {}
) {
  return await t.query(api.programmeAdministration.listCandidates, {
    sessionId,
    batchYear: options.batchYear,
    paginationOpts: { numItems: options.numItems ?? 100, cursor: options.cursor ?? null },
  });
}

async function plainSessionId(t: TestConvex): Promise<SessionId> {
  const sessionId = `sess-${Math.random().toString(36).slice(2)}` as SessionId;
  const login = await t.mutation(api.auth.loginAnon, { sessionId });
  if (!login.success) throw new Error('loginAnon failed');
  return sessionId;
}

describe('reference data: anchor', () => {
  test('creates exactly one anchor row and is idempotent', async () => {
    const t = createReferenceTestConvex();
    expect(
      await t.run(async (ctx) => await ctx.db.query('referenceDataBootstrap').collect())
    ).toEqual([]);

    await t.mutation(internal.migrations.ensureReferenceSeedAnchor, {});
    const first = await t.run(
      async (ctx) => await ctx.db.query('referenceDataBootstrap').collect()
    );
    expect(first).toHaveLength(1);
    expect(first[0]?.completed).toEqual([]);

    await t.mutation(internal.migrations.ensureReferenceSeedAnchor, {});
    expect(
      await t.run(async (ctx) => await ctx.db.query('referenceDataBootstrap').collect())
    ).toHaveLength(1);
  });
});

describe('reference data: candidate seed', () => {
  test('seeds 32 candidates, four count rows and the completion marker', async () => {
    const t = createReferenceTestConvex();
    await seedAuditedData(t);

    const candidates = await collectCandidates(t);
    expect(candidates).toHaveLength(32);
    expect(new Set(candidates.map((row) => row.candidateId))).toEqual(new Set(SEEDED_IDS));
    expect(candidates.every((row) => row.revision === 1 && !row.deleted)).toBe(true);
    expect(candidates.find((row) => row.candidateId === 'cand-034')?.fullName).toBe("Ch'i Hui Tan");

    expect(countsByBirthYear(await collectBatches(t))).toEqual({
      2005: 13,
      2006: 5,
      2007: 6,
      2008: 8,
    });
    expect((await readAnchor(t))?.completed).toEqual(['candidates']);
  });

  test('matches the legacy candidate projections batch for batch', async () => {
    const t = createReferenceTestConvex();
    await seedAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);

    const batches = await t.query(api.programmeAdministration.listCandidateBatches, { sessionId });
    expect(batches).toEqual([2027, 2026, 2025, 2024]);

    for (const batchYear of batches) {
      const legacy = await t.query(api.programmeAdministration.listCandidatesByBatch, {
        sessionId,
        jcepBatchYears: [batchYear],
      });
      const page = await listPage(t, sessionId, { batchYear });
      expect(page.nextCursor).toBeNull();

      const legacyRows = legacy
        .map(({ id, fullName, birthYear }) => ({ id, fullName, birthYear }))
        .sort((left, right) => left.id.localeCompare(right.id));
      const projectedRows = page.items
        .map(({ id, fullName, birthYear }) => ({ id, fullName, birthYear }))
        .sort((left, right) => left.id.localeCompare(right.id));
      expect(projectedRows).toEqual(legacyRows);
    }
  });

  test('a rerun and a reset keep an operator edit and deletion', async () => {
    const t = createReferenceTestConvex();
    await seedAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    process.env[WRITES_ENV] = 'true';

    await t.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      candidateId: 'cand-008',
      expectedRevision: 1,
      fullName: 'Grace Chan Edited',
    });
    await t.mutation(api.programmeAdministration.deleteCandidate, {
      sessionId,
      candidateId: 'cand-009',
      expectedRevision: 1,
    });

    await seedAuditedData(t); // component state is success: no-op
    await reseedAuditedData(t); // restart from the beginning: marker early-return

    const candidates = await collectCandidates(t);
    expect(candidates.find((row) => row.candidateId === 'cand-008')?.fullName).toBe(
      'Grace Chan Edited'
    );
    expect(candidates.find((row) => row.candidateId === 'cand-009')?.deleted).toBe(true);
    expect(candidates).toHaveLength(32);
    expect((await readAnchor(t))?.completed).toEqual(['candidates']);
  });

  test('rolls a conflicting group back completely', async () => {
    const t = createReferenceTestConvex();
    await t.run(async (ctx) => {
      await ctx.db.insert('programmeCandidates', {
        candidateId: 'cand-008',
        fullName: 'Conflicting Name',
        birthYear: 2005,
        revision: 1,
        deleted: false,
      });
    });
    await t.mutation(internal.migrations.ensureReferenceSeedAnchor, {});

    await expect(
      t.run(async (ctx) => {
        await runToCompletion(ctx, components.migrations, internal.migrations.seedCandidates);
      })
    ).rejects.toThrow(/Reference seed conflict for cand-008/);

    const candidates = await collectCandidates(t);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.fullName).toBe('Conflicting Name');
    expect(await collectBatches(t)).toEqual([]);
    expect((await readAnchor(t))?.completed).toEqual([]);
  });
});

describe('reference data: write gate', () => {
  test('refuses every write while the gate is unset and allows it when set', async () => {
    const t = createReferenceTestConvex();
    await seedAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);

    delete process.env[WRITES_ENV];
    await expect(
      t.mutation(api.programmeAdministration.createCandidate, {
        sessionId,
        candidateId: 'cand-040',
        fullName: 'Zoe Lim',
        birthYear: 2008,
      })
    ).rejects.toMatchObject({ data: { code: 'WRITE_DISABLED' } });
    expect(await collectCandidates(t)).toHaveLength(32);

    process.env[WRITES_ENV] = 'true';
    expect(
      await t.mutation(api.programmeAdministration.createCandidate, {
        sessionId,
        candidateId: 'cand-040',
        fullName: 'Zoe Lim',
        birthYear: 2008,
      })
    ).toEqual({ id: 'cand-040', fullName: 'Zoe Lim', birthYear: 2008, revision: 1 });

    await reseedAuditedData(t);
    const candidates = await collectCandidates(t);
    expect(candidates).toHaveLength(33);
    expect(candidates.some((row) => row.candidateId === 'cand-040')).toBe(true);
  });
});

describe('reference data: lifecycle and projections', () => {
  test('renames, moves and deletes keep the birth-year projection consistent', async () => {
    const t = createReferenceTestConvex();
    await seedAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    process.env[WRITES_ENV] = 'true';

    await t.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      candidateId: 'cand-008',
      expectedRevision: 1,
      fullName: 'Grace C.',
    });
    expect(countsByBirthYear(await collectBatches(t))).toEqual({
      2005: 13,
      2006: 5,
      2007: 6,
      2008: 8,
    });

    await t.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      candidateId: 'cand-008',
      expectedRevision: 2,
      birthYear: 2006,
    });
    expect(countsByBirthYear(await collectBatches(t))).toEqual({
      2005: 12,
      2006: 6,
      2007: 6,
      2008: 8,
    });

    await t.mutation(api.programmeAdministration.deleteCandidate, {
      sessionId,
      candidateId: 'cand-010',
      expectedRevision: 1,
    });
    expect(countsByBirthYear(await collectBatches(t))).toEqual({
      2005: 11,
      2006: 6,
      2007: 6,
      2008: 8,
    });
    expect(
      await t.query(api.programmeAdministration.getCandidate, { sessionId, id: 'cand-010' })
    ).toBeNull();
    const batch2024 = await listPage(t, sessionId, { batchYear: 2024 });
    expect(batch2024.items.map((row) => row.id)).not.toContain('cand-010');

    await t.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      candidateId: 'cand-040',
      fullName: 'Zoe Lim',
      birthYear: 2009,
    });
    expect((await collectBatches(t)).map((row) => row.birthYear)).toContain(2009);
    await t.mutation(api.programmeAdministration.deleteCandidate, {
      sessionId,
      candidateId: 'cand-040',
      expectedRevision: 1,
    });
    expect((await collectBatches(t)).map((row) => row.birthYear)).not.toContain(2009);
  });
});

describe('reference data: CAS and idempotency', () => {
  test('repeats are stable and stale revisions are CONFLICT', async () => {
    const t = createReferenceTestConvex();
    await seedAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    process.env[WRITES_ENV] = 'true';

    const createInput = {
      sessionId,
      candidateId: 'cand-040',
      fullName: 'Zoe Lim',
      birthYear: 2008,
    };
    const first = await t.mutation(api.programmeAdministration.createCandidate, createInput);
    expect(await t.mutation(api.programmeAdministration.createCandidate, createInput)).toEqual(
      first
    );
    const created = await collectCandidates(t);
    expect(created.filter((row) => row.candidateId === 'cand-040')).toHaveLength(1);

    const samePayload = await t.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      candidateId: 'cand-040',
      expectedRevision: 1,
      fullName: 'Zoe Lim',
    });
    expect(samePayload.revision).toBe(1);

    await expect(
      t.mutation(api.programmeAdministration.updateCandidate, {
        sessionId,
        candidateId: 'cand-040',
        expectedRevision: 99,
        fullName: 'Other',
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', expectedRevision: 99, currentRevision: 1 },
    });

    const updated = await t.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      candidateId: 'cand-040',
      expectedRevision: 1,
      fullName: 'Zoe Lim Updated',
    });
    expect(updated.revision).toBe(2);

    const deleted = await t.mutation(api.programmeAdministration.deleteCandidate, {
      sessionId,
      candidateId: 'cand-040',
      expectedRevision: 2,
    });
    expect(deleted).toEqual({ id: 'cand-040', deleted: true, revision: 3 });
    expect(
      await t.mutation(api.programmeAdministration.deleteCandidate, {
        sessionId,
        candidateId: 'cand-040',
        expectedRevision: 3,
      })
    ).toEqual(deleted);

    await expect(
      t.mutation(api.programmeAdministration.deleteCandidate, {
        sessionId,
        candidateId: 'cand-040',
        expectedRevision: 2,
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', expectedRevision: 2, currentRevision: 3 },
    });
  });
});

describe('reference data: candidate ids', () => {
  test('accepts canonical new ids and rejects aliases and reserved ids', async () => {
    const t = createReferenceTestConvex();
    await seedAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    process.env[WRITES_ENV] = 'true';

    for (const candidateId of ['cand-040', 'cand-1000']) {
      await t.mutation(api.programmeAdministration.createCandidate, {
        sessionId,
        candidateId,
        fullName: `New ${candidateId}`,
        birthYear: 2008,
      });
    }
    for (const candidateId of ['cand-40', 'cand-0040', 'cand-008', 'cand-039', 'cand-abc']) {
      await expect(
        t.mutation(api.programmeAdministration.createCandidate, {
          sessionId,
          candidateId,
          fullName: 'Rejected',
          birthYear: 2008,
        })
      ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    }

    const ids = (await collectCandidates(t)).map((row) => row.candidateId);
    expect(ids).toContain('cand-040');
    expect(ids).toContain('cand-1000');
    expect(ids).not.toContain('cand-40');
    expect(ids).not.toContain('cand-0040');
    expect(ids).not.toContain('cand-abc');
  });
});

describe('reference data: permissions', () => {
  test('refuses listing and writes without applications:manage', async () => {
    const t = createReferenceTestConvex();
    await seedAuditedData(t);
    const sessionId = await plainSessionId(t);

    await expect(
      t.query(api.programmeAdministration.listCandidates, {
        sessionId,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });

    delete process.env[WRITES_ENV];
    await expect(
      t.mutation(api.programmeAdministration.createCandidate, {
        sessionId,
        candidateId: 'cand-040',
        fullName: 'Zoe Lim',
        birthYear: 2008,
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });

    process.env[WRITES_ENV] = 'true';
    await expect(
      t.mutation(api.programmeAdministration.updateCandidate, {
        sessionId,
        candidateId: 'cand-008',
        expectedRevision: 1,
        fullName: 'Nope',
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });
});

describe('reference data: pagination and limits', () => {
  test('paginates every active candidate once and rejects bad page sizes and cursors', async () => {
    const t = createReferenceTestConvex();
    await seedAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);

    const seen = new Set<string>();
    let cursor: string | null = null;
    for (let pageIndex = 0; pageIndex < 50; pageIndex += 1) {
      const page = await listPage(t, sessionId, { numItems: 2, cursor });
      for (const item of page.items) {
        expect(seen.has(item.id)).toBe(false);
        seen.add(item.id);
      }
      cursor = page.nextCursor;
      if (cursor === null) break;
    }
    expect(cursor).toBeNull();
    expect(seen.size).toBe(32);

    for (const numItems of [0, 101]) {
      await expect(
        t.query(api.programmeAdministration.listCandidates, {
          sessionId,
          paginationOpts: { numItems, cursor: null },
        })
      ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    }
    await expect(
      t.query(api.programmeAdministration.listCandidates, {
        sessionId,
        paginationOpts: { numItems: 10, cursor: 'not-a-cursor' },
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });
});

describe('reference data: release rehearsal', () => {
  test('a failed seed leaves the app serving and a retry completes every group', async () => {
    const t = createReferenceTestConvex();
    const { sessionId } = await loginAsAdmin(t);

    // The cause of the failure: a pre-existing row that disagrees with the seed baseline.
    await t.run(async (ctx) => {
      await ctx.db.insert('programmeCandidates', {
        candidateId: 'cand-012',
        fullName: 'Conflicting Name',
        birthYear: 2005,
        revision: 1,
        deleted: false,
      });
    });
    await t.mutation(internal.migrations.ensureReferenceSeedAnchor, {});

    // The release run. The candidates group throws, so the series stops there.
    await runSeedSeries(t);

    // The running application is unaffected: the legacy queries still resolve. Before any group
    // completes, the table-backed directory is empty rather than falling back to hardcoded rows.
    expect(await t.query(api.programmeAdministration.listCandidateBatches, { sessionId })).toEqual(
      []
    );
    const legacyBatch = await t.query(api.programmeAdministration.listCandidatesByBatch, {
      sessionId,
      jcepBatchYears: [2024],
    });
    expect(legacyBatch).toEqual([]);

    // Auth is untouched by the seed.
    const anonLogin = await t.mutation(api.auth.loginAnon, {
      sessionId: `anon-during-failed-seed-${Math.random()}` as SessionId,
    });
    expect(anonLogin.success).toBe(true);

    // The failed group is reported and every group is still pending: nothing was marked complete.
    const failedStatus = await t.query(internal.migrations.getReferenceSeedStatus, {});
    expect(failedStatus.failed).toEqual(['candidates']);
    expect(failedStatus.completed).toEqual([]);
    expect(failedStatus.pending).toEqual([...SEED_GROUPS]);

    // The failed group rolled back completely: the conflict remains, nothing else.
    const afterFailure = await collectCandidates(t);
    expect(afterFailure).toHaveLength(1);
    expect(afterFailure[0]?.candidateId).toBe('cand-012');

    // Fix the diagnosed cause. No reset, no drop, no table emptied.
    await t.run(async (ctx) => {
      const conflicting = await ctx.db
        .query('programmeCandidates')
        .withIndex('by_candidate_id', (q) => q.eq('candidateId', 'cand-012'))
        .first();
      if (conflicting === null) throw new Error('rehearsal row missing');
      await ctx.db.patch('programmeCandidates', conflicting._id, { fullName: 'Ranen Seow' });
    });

    // The retry completes every group on the same database.
    await runSeedSeries(t);

    const retriedStatus = await t.query(internal.migrations.getReferenceSeedStatus, {});
    expect(retriedStatus.failed).toEqual([]);
    expect(retriedStatus.pending).toEqual([]);
    expect(retriedStatus.completed).toEqual([...SEED_GROUPS]);

    const afterRetry = await collectCandidates(t);
    expect(afterRetry).toHaveLength(32);
    expect(afterRetry.find((row) => row.candidateId === 'cand-012')?.fullName).toBe('Ranen Seow');
    expect(countsByBirthYear(await collectBatches(t))).toEqual({
      2005: 13,
      2006: 5,
      2007: 6,
      2008: 8,
    });

    // An operator edit made after seeding survives a re-run of the series: the marker makes the
    // candidates group an early return, so the row and the cohort projection both stay consistent.
    process.env[WRITES_ENV] = 'true';
    await t.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      candidateId: 'cand-040',
      fullName: 'Zoe Lim',
      birthYear: 2008,
    });
    delete process.env[WRITES_ENV];

    await runSeedSeries(t);

    const afterOperatorEdit = await collectCandidates(t);
    expect(afterOperatorEdit).toHaveLength(33);
    expect(afterOperatorEdit.find((row) => row.candidateId === 'cand-040')?.fullName).toBe(
      'Zoe Lim'
    );
    expect(countsByBirthYear(await collectBatches(t))).toEqual({
      2005: 13,
      2006: 5,
      2007: 6,
      2008: 9,
    });
  });
});
