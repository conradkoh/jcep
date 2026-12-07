import { runToCompletion } from '@convex-dev/migrations';
import { afterEach, describe, expect, test } from 'vitest';

import { createReferenceTestConvex, loginAsAdmin } from '../../test-utils/referenceData';
import { api, components, internal } from '../_generated/api';

const WRITES_ENV = 'JCEP_REFERENCE_WRITES_ENABLED';

type TestConvex = ReturnType<typeof createReferenceTestConvex>;

afterEach(() => {
  delete process.env[WRITES_ENV];
});

/** The runner's steps in order, each drained before the next one sees its rows. */
const STEPS = [
  internal.migrations.seedCandidates,
  internal.candidates.backfill.seedCandidateIdCounter,
  internal.directory.backfill.backfillCandidateContacts,
  internal.candidates.backfill.backfillCandidateMemberships,
  internal.candidates.backfill.convertCandidateBatches,
] as const;

async function runIdentity(t: TestConvex, cursor: string | null | undefined): Promise<void> {
  await t.run(async (ctx) => {
    for (const step of STEPS) {
      await runToCompletion(ctx, components.migrations, step, { cursor });
    }
  });
}

/** A legacy deployment: frozen rows, four birth-year rows, one deleted row, one linked row. */
async function seedLegacyFixture(t: TestConvex): Promise<void> {
  await t.mutation(internal.migrations.ensureReferenceSeedAnchor, {});
  await t.run(async (ctx) => {
    await runToCompletion(ctx, components.migrations, internal.migrations.seedCandidates);
  });
  await t.run(async (ctx) => {
    const contact = await ctx.db.insert('contacts', {
      memberId: 'M00001',
      displayName: 'Tan Tian Sheng',
      nameKey: 'tan tian sheng',
      status: 'active',
      stage: 'candidate',
      createdAt: 1,
      updatedAt: 1,
    });
    for (const candidateId of ['cand-012', 'cand-013']) {
      const row = await ctx.db
        .query('programmeCandidates')
        .withIndex('by_candidate_id', (q) => q.eq('candidateId', candidateId))
        .first();
      if (row === null) throw new Error(`Legacy fixture row missing: ${candidateId}`);
      await ctx.db.patch('programmeCandidates', row._id, {
        ...(candidateId === 'cand-012' ? { deleted: true } : {}),
        ...(candidateId === 'cand-013' ? { contactId: contact } : {}),
      });
    }
    const counts: [number, number][] = [
      [2005, 13],
      [2006, 5],
      [2007, 6],
      [2008, 8],
    ];
    for (const [birthYear, activeCount] of counts) {
      await ctx.db.insert('programmeCandidateBatches', { birthYear, activeCount });
    }
  });
}

async function snapshot(t: TestConvex) {
  return await t.run(async (ctx) => ({
    candidates: (await ctx.db.query('programmeCandidates').collect()).map(
      ({ candidateId, fullName, birthYear, revision }) => ({
        candidateId,
        fullName,
        birthYear,
        revision,
      })
    ),
    memberships: (await ctx.db.query('programmeCandidateMemberships').collect()).map(
      ({ candidateRowId, batchYear, startedAt, startedBy, endedAt, endedBy }) => ({
        candidateRowId,
        batchYear,
        startedAt,
        startedBy,
        endedAt,
        endedBy,
      })
    ),
    catalogue: await ctx.db.query('programmeCandidateBatches').collect(),
    counter: await ctx.db.query('programmeCandidateIdCounter').collect(),
    contacts: await ctx.db.query('contacts').collect(),
    memberCounter: await ctx.db.query('contactMemberIdCounter').collect(),
  }));
}

describe('candidate identity migration', () => {
  test('converts the legacy snapshot once and is idempotent on rerun and reset', async () => {
    const t = createReferenceTestConvex();
    await seedLegacyFixture(t);
    const { sessionId } = await loginAsAdmin(t);

    await runIdentity(t, undefined);
    const first = await snapshot(t);

    const active = await t.run(async (ctx) => {
      const rows = await ctx.db.query('programmeCandidates').collect();
      const deleted = rows.filter((row) => row.deleted);
      const open = await ctx.db.query('programmeCandidateMemberships').collect();
      return {
        rows,
        deleted,
        open: open.filter((row) => row.endedAt === undefined),
      };
    });
    expect(active.rows).toHaveLength(32);
    expect(active.deleted).toHaveLength(1);
    expect(active.open).toHaveLength(31);
    for (const row of active.rows.filter((candidate) => !candidate.deleted)) {
      expect(active.open.filter((member) => member.candidateRowId === row._id)).toHaveLength(1);
    }
    expect(
      active.open.filter((member) => member.candidateRowId === active.deleted[0]?._id)
    ).toHaveLength(0);

    expect(first.catalogue).toHaveLength(4);
    const years = first.catalogue.map((row) => row.batchYear).sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(years).toEqual([2024, 2025, 2026, 2027]);
    for (const row of first.catalogue) {
      expect(row.birthYear).toBeUndefined();
      expect(row.activeCount).toBeUndefined();
    }
    expect(first.counter).toHaveLength(1);
    expect(first.counter[0]?.lastIssued).toBe(39);

    await runIdentity(t, undefined);
    expect(await snapshot(t)).toEqual(first);

    await runIdentity(t, null);
    expect(await snapshot(t)).toEqual(first);

    process.env[WRITES_ENV] = 'true';
    await t.mutation(api.programmeAdministration.deleteCandidate, {
      sessionId,
      id: 'cand-039',
      expectedRevision: 1,
    });
    const created = await t.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      fullName: 'After Migration',
      birthYear: 2008,
      batchYears: [2027],
    });
    expect(created.id).toBe('cand-040');
  });
});
