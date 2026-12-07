import type { SessionId } from 'convex-helpers/server/sessions';
import { afterEach, describe, expect, test } from 'vitest';

import {
  createReferenceTestConvex,
  loginAsAdmin,
  seedCandidatesWithIdentity,
} from '../test-utils/referenceData';
import { api } from './_generated/api';

const WRITES_ENV = 'JCEP_REFERENCE_WRITES_ENABLED';

afterEach(() => {
  delete process.env[WRITES_ENV];
});

type TestConvex = ReturnType<typeof createReferenceTestConvex>;

async function listPage(
  seeded: TestConvex,
  sessionId: SessionId,
  batchYear?: number,
  cursor: string | null = null,
  numItems = 100
) {
  return await seeded.query(api.programmeAdministration.listCandidates, {
    sessionId,
    batchYear,
    paginationOpts: { numItems, cursor },
  });
}

async function membershipsOf(seeded: TestConvex, candidateId: string) {
  return await seeded.run(async (ctx) => {
    const candidate = await ctx.db
      .query('programmeCandidates')
      .withIndex('by_candidate_id', (q) => q.eq('candidateId', candidateId))
      .first();
    if (candidate === null) return [];
    return await ctx.db
      .query('programmeCandidateMemberships')
      .withIndex('by_candidate_active', (q) => q.eq('candidateRowId', candidate._id))
      .collect();
  });
}

describe('batch listing', () => {
  test('listCandidateBatches returns years with an active member, newest first', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    expect(
      await seeded.query(api.programmeAdministration.listCandidateBatches, { sessionId })
    ).toEqual([2027, 2026, 2025, 2024]);
  });

  test('listCandidatesByBatch returns the 2027 batch in name order with its year', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    const candidates = await seeded.query(api.programmeAdministration.listCandidatesByBatch, {
      sessionId,
      jcepBatchYears: [2027],
    });
    expect(candidates).toEqual([
      { id: 'cand-038', fullName: 'Anne Tay', birthYear: 2008, batchYears: [2027] },
      { id: 'cand-034', fullName: "Ch'i Hui Tan", birthYear: 2008, batchYears: [2027] },
      { id: 'cand-033', fullName: 'Evangelynn Lim', birthYear: 2008, batchYears: [2027] },
      { id: 'cand-037', fullName: 'Jonathan Ho', birthYear: 2008, batchYears: [2027] },
      { id: 'cand-032', fullName: 'Joyce Tan', birthYear: 2008, batchYears: [2027] },
      { id: 'cand-035', fullName: 'Lavie Tan', birthYear: 2008, batchYears: [2027] },
      { id: 'cand-036', fullName: 'Sean Quek', birthYear: 2008, batchYears: [2027] },
      { id: 'cand-039', fullName: 'Shi En', birthYear: 2008, batchYears: [2027] },
    ]);
  });

  test('listCandidatesByBatch omits candidates from other batches', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    for (const jcepBatchYear of [2026, 2025, 2024]) {
      const candidates = await seeded.query(api.programmeAdministration.listCandidatesByBatch, {
        sessionId,
        jcepBatchYears: [jcepBatchYear],
      });
      expect(candidates.map((candidate) => candidate.fullName)).not.toContain('Anne Tay');
      expect(candidates.map((candidate) => candidate.id)).not.toContain('cand-038');
    }
  });
});

describe('candidate creation', () => {
  test('creates one contact, one role, one audit entry and one open membership', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';

    const created = await seeded.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      fullName: 'Zoe Lim',
      birthYear: 2008,
      batchYears: [2027],
    });
    expect(created).toEqual({
      id: 'cand-040',
      memberId: 'M00001',
      fullName: 'Zoe Lim',
      birthYear: 2008,
      batchYears: [2027],
      revision: 1,
    });

    const state = await seeded.run(async (ctx) => ({
      candidate: await ctx.db
        .query('programmeCandidates')
        .withIndex('by_candidate_id', (q) => q.eq('candidateId', 'cand-040'))
        .first(),
      contacts: await ctx.db.query('contacts').collect(),
      roles: await ctx.db.query('contactRoles').collect(),
      audits: await ctx.db.query('contactAuditEntries').collect(),
      memberships: await ctx.db.query('programmeCandidateMemberships').collect(),
    }));
    expect(state.contacts).toHaveLength(1);
    expect(state.contacts[0].memberId).toBe('M00001');
    expect(state.contacts[0].stage).toBe('candidate');
    expect(state.candidate?.contactId).toBe(state.contacts[0]._id);
    expect(state.roles).toHaveLength(1);
    expect(state.roles[0]).toMatchObject({
      role: 'candidate',
      source: 'candidate',
      sourceRef: 'cand-040',
    });
    expect(state.audits.map((entry) => entry.action)).toEqual(['create']);
    expect(state.memberships).toHaveLength(33);
    const own = await membershipsOf(seeded, 'cand-040');
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ batchYear: 2027 });
    expect(own[0].endedAt).toBeUndefined();
  });
});

describe('id allocation', () => {
  test('issues gap-free ids and never reuses a deleted id', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';
    const input = { sessionId, fullName: 'Zoe Lim', birthYear: 2008, batchYears: [2027] };

    const first = await seeded.mutation(api.programmeAdministration.createCandidate, input);
    const second = await seeded.mutation(api.programmeAdministration.createCandidate, input);
    expect([first.id, second.id]).toEqual(['cand-040', 'cand-041']);

    await seeded.mutation(api.programmeAdministration.deleteCandidate, {
      sessionId,
      id: first.id,
      expectedRevision: 1,
    });
    const third = await seeded.mutation(api.programmeAdministration.createCandidate, input);
    expect(third.id).toBe('cand-042');
    expect(new Set([first.id, second.id, third.id]).size).toBe(3);
  });
});

describe('dual batch membership', () => {
  test('returns one row per candidate with both selected years', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';
    const created = await seeded.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      fullName: 'Dual Batch',
      birthYear: 2008,
      batchYears: [2027, 2028],
    });
    expect(created.batchYears).toEqual([2027, 2028]);

    const both = await seeded.query(api.programmeAdministration.listCandidatesByBatch, {
      sessionId,
      jcepBatchYears: [2027, 2028],
    });
    expect(both.filter((row) => row.id === created.id)).toEqual([
      { id: created.id, fullName: 'Dual Batch', birthYear: 2008, batchYears: [2027, 2028] },
    ]);
    for (const year of [2027, 2028]) {
      const one = await seeded.query(api.programmeAdministration.listCandidatesByBatch, {
        sessionId,
        jcepBatchYears: [year],
      });
      expect(one.filter((row) => row.id === created.id)).toEqual([
        { id: created.id, fullName: 'Dual Batch', birthYear: 2008, batchYears: [year] },
      ]);
    }
    const detail = await seeded.query(api.programmeAdministration.getCandidate, {
      sessionId,
      id: created.id,
    });
    expect(detail?.batchYears).toEqual([2027, 2028]);
  });
});

describe('membership moves', () => {
  test('ends the old year and opens the new one; birth year alone moves nothing', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';
    const created = await seeded.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      fullName: 'Mover',
      birthYear: 2008,
      batchYears: [2027],
    });

    await seeded.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      id: created.id,
      expectedRevision: 1,
      batchYears: [2028],
    });
    const rows = await membershipsOf(seeded, created.id);
    const ended = rows.filter((row) => row.batchYear === 2027);
    expect(ended).toHaveLength(1);
    expect(ended[0].endedAt).toBeTypeOf('number');
    expect(ended[0].endedBy).toBeDefined();
    expect(rows.filter((row) => row.batchYear === 2028 && row.endedAt === undefined)).toHaveLength(
      1
    );

    const detail = await seeded.query(api.programmeAdministration.getCandidate, {
      sessionId,
      id: created.id,
    });
    expect(detail?.batchYears).toEqual([2028]);
    expect(detail?.endedBatches).toEqual([
      { batchYear: 2027, startedAt: ended[0].startedAt, endedAt: ended[0].endedAt },
    ]);
    expect((await listPage(seeded, sessionId, 2027)).items.map((row) => row.id)).not.toContain(
      created.id
    );
    expect((await listPage(seeded, sessionId, 2028)).items.map((row) => row.id)).toContain(
      created.id
    );

    const before = await membershipsOf(seeded, created.id);
    const moved = await seeded.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      id: created.id,
      expectedRevision: 2,
      birthYear: 2009,
    });
    expect(moved).toMatchObject({
      id: created.id,
      birthYear: 2009,
      batchYears: [2028],
      revision: 3,
    });
    expect(await membershipsOf(seeded, created.id)).toEqual(before);
    expect(
      await seeded.query(api.programmeAdministration.getCandidate, { sessionId, id: created.id })
    ).toMatchObject({
      birthYear: 2009,
      batchYears: [2028],
    });
    const contact = (await seeded.run(async (ctx) => ctx.db.query('contacts').collect()))[0];
    expect(contact.birthYear).toBe(2009);
  });
});

describe('refusals', () => {
  test('refuses an empty or invalid batch set on create and update', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';
    await expect(
      seeded.mutation(api.programmeAdministration.createCandidate, {
        sessionId,
        fullName: 'Zoe Lim',
        birthYear: 2008,
        batchYears: [],
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    const created = await seeded.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      fullName: 'Zoe Lim',
      birthYear: 2008,
      batchYears: [2027],
    });
    await expect(
      seeded.mutation(api.programmeAdministration.updateCandidate, {
        sessionId,
        id: created.id,
        expectedRevision: 1,
        batchYears: [],
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    await expect(
      seeded.mutation(api.programmeAdministration.createCandidate, {
        sessionId,
        fullName: 'Bad Year',
        birthYear: 2008,
        batchYears: [2027.5],
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('allows a batch year unrelated to the birth year', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';
    await seeded.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      fullName: 'Future',
      birthYear: 2008,
      batchYears: [2030],
    });
    const rows = await seeded.query(api.programmeAdministration.listCandidatesByBatch, {
      sessionId,
      jcepBatchYears: [2030],
    });
    expect(rows.map((row) => row.fullName)).toContain('Future');
  });
});

describe('revision rules', () => {
  test('bumps only on a change and refuses a stale revision', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';
    const created = await seeded.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      fullName: 'Zoe Lim',
      birthYear: 2008,
      batchYears: [2027],
    });
    const same = await seeded.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      id: created.id,
      expectedRevision: 1,
      fullName: 'Zoe Lim',
    });
    expect(same.revision).toBe(1);
    const changed = await seeded.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      id: created.id,
      expectedRevision: 1,
      batchYears: [2028],
    });
    expect(changed.revision).toBe(2);
    await expect(
      seeded.mutation(api.programmeAdministration.updateCandidate, {
        sessionId,
        id: created.id,
        expectedRevision: 1,
        fullName: 'Stale',
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', expectedRevision: 1, currentRevision: 2 },
    });
  });
});

describe('member-ID lookup', () => {
  test('reads, updates and deletes by member ID and refuses ambiguity', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';
    const created = await seeded.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      fullName: 'Zoe Lim',
      birthYear: 2008,
      batchYears: [2027],
    });
    expect(
      await seeded.query(api.programmeAdministration.getCandidate, { sessionId, id: 'M00001' })
    ).toMatchObject({ id: created.id });
    const updated = await seeded.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      id: 'M00001',
      expectedRevision: 1,
      fullName: 'Zoe Lim Updated',
    });
    expect(updated.fullName).toBe('Zoe Lim Updated');

    await seeded.run(async (ctx) => {
      const contact = await ctx.db.insert('contacts', {
        memberId: 'M00002',
        displayName: 'Second',
        nameKey: 'second',
        status: 'active',
        stage: 'candidate',
        createdAt: 1,
        updatedAt: 1,
      });
      for (const candidateId of ['cand-041', 'cand-042']) {
        await ctx.db.insert('programmeCandidates', {
          candidateId,
          fullName: candidateId,
          birthYear: 2008,
          revision: 1,
          deleted: false,
          contactId: contact,
        });
      }
    });
    await expect(
      seeded.query(api.programmeAdministration.getCandidate, { sessionId, id: 'M00001' })
    ).resolves.toMatchObject({ id: created.id });
    await expect(
      seeded.query(api.programmeAdministration.getCandidate, { sessionId, id: 'M00002' })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });

    const deleted = await seeded.mutation(api.programmeAdministration.deleteCandidate, {
      sessionId,
      id: 'M00001',
      expectedRevision: 2,
    });
    expect(deleted).toEqual({ id: created.id, deleted: true, revision: 3 });
  });
});

describe('delete', () => {
  test('ends memberships, keeps the contact and omits an emptied year', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';
    const created = await seeded.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      fullName: 'Zoe Lim',
      birthYear: 2008,
      batchYears: [2031],
    });
    const deleted = await seeded.mutation(api.programmeAdministration.deleteCandidate, {
      sessionId,
      id: created.id,
      expectedRevision: 1,
    });
    expect(deleted).toEqual({ id: created.id, deleted: true, revision: 2 });
    expect(
      await seeded.mutation(api.programmeAdministration.deleteCandidate, {
        sessionId,
        id: created.id,
        expectedRevision: 2,
      })
    ).toEqual(deleted);

    const rows = await membershipsOf(seeded, created.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].endedAt).toBeTypeOf('number');
    const state = await seeded.run(async (ctx) => ({
      contacts: await ctx.db.query('contacts').collect(),
      roles: await ctx.db.query('contactRoles').collect(),
      catalogue: await ctx.db
        .query('programmeCandidateBatches')
        .withIndex('by_batch_year', (q) => q.eq('batchYear', 2031))
        .collect(),
    }));
    expect(state.contacts).toHaveLength(1);
    expect(state.roles[0].endedAt).toBeTypeOf('number');
    expect(state.catalogue).toHaveLength(1);
    expect(
      await seeded.query(api.programmeAdministration.listCandidateBatches, { sessionId })
    ).not.toContain(2031);
  });
});

describe('bounds', () => {
  test('pages 100 rows per call with a keyset cursor', async () => {
    const seeded = createReferenceTestConvex();
    const { sessionId } = await loginAsAdmin(seeded);
    await seeded.run(async (ctx) => {
      for (let index = 0; index < 100; index += 1) {
        const candidateId = `cand-${String(100 + index).padStart(3, '0')}`;
        const row = await ctx.db.insert('programmeCandidates', {
          candidateId,
          fullName: `Row ${index}`,
          birthYear: 2008,
          revision: 1,
          deleted: false,
        });
        await ctx.db.insert('programmeCandidateMemberships', {
          candidateRowId: row,
          batchYear: 2027,
          startedAt: 1,
        });
      }
    });
    const first = await listPage(seeded, sessionId, 2027, null, 100);
    expect(first.items).toHaveLength(100);
    expect(first.nextCursor).toBeNull();
    const partial = await listPage(seeded, sessionId, 2027, null, 50);
    expect(partial.items).toHaveLength(50);
    expect(partial.nextCursor).not.toBeNull();
    const second = await listPage(seeded, sessionId, 2027, partial.nextCursor, 50);
    expect(second.items).toHaveLength(50);
    await expect(listPage(seeded, sessionId, 2027, 'bad-cursor', 50)).rejects.toMatchObject({
      data: { code: 'INVALID_INPUT', message: 'Invalid page cursor' },
    });
  });

  test('refuses a 49th distinct batch year', async () => {
    const seeded = createReferenceTestConvex();
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';
    await seeded.run(async (ctx) => {
      for (let year = 2000; year < 2048; year += 1) {
        await ctx.db.insert('programmeCandidateBatches', { batchYear: year });
      }
    });
    await expect(
      seeded.mutation(api.programmeAdministration.createCandidate, {
        sessionId,
        fullName: 'Too Many',
        birthYear: 2008,
        batchYears: [2048],
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT', message: 'Too many batch years' } });
  });
});

describe('permissions', () => {
  test('refuses reads and writes without applications:manage', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const sessionId = `sess-${Math.random().toString(36).slice(2)}` as SessionId;
    const login = await seeded.mutation(api.auth.loginAnon, { sessionId });
    if (!login.success) throw new Error('loginAnon failed');
    process.env[WRITES_ENV] = 'true';
    await expect(
      seeded.query(api.programmeAdministration.listCandidates, {
        sessionId,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      seeded.mutation(api.programmeAdministration.createCandidate, {
        sessionId,
        fullName: 'Zoe Lim',
        birthYear: 2008,
        batchYears: [2027],
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });

  test('refuses a write when the write gate is off', async () => {
    const seeded = createReferenceTestConvex();
    await seedCandidatesWithIdentity(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    await expect(
      seeded.mutation(api.programmeAdministration.createCandidate, {
        sessionId,
        fullName: 'Zoe Lim',
        birthYear: 2008,
        batchYears: [2027],
      })
    ).rejects.toMatchObject({ data: { code: 'WRITE_DISABLED' } });
  });
});
