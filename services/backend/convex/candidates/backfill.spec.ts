import { runToCompletion } from '@convex-dev/migrations';
import { getFunctionName } from 'convex/server';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { createReferenceTestConvex, loginAsAdmin } from '../../test-utils/referenceData';
import { api, components, internal } from '../_generated/api';

const WRITES_ENV = 'JCEP_REFERENCE_WRITES_ENABLED';

type TestConvex = ReturnType<typeof createReferenceTestConvex>;

afterEach(() => {
  delete process.env[WRITES_ENV];
});

/**
 * The production path: one call starts the ordered series and the migrations component schedules
 * the remaining batches. Drain those scheduled batches so every step finishes.
 */
async function runIdentityMigration(t: TestConvex, reset = false): Promise<void> {
  vi.useFakeTimers();
  try {
    await t.mutation(
      internal.candidates.backfill.runCandidateIdentityMigration,
      reset ? { reset: true } : {}
    );
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
  }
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
  test('the ordered runner converts the legacy snapshot once and is idempotent on rerun and reset', async () => {
    const t = createReferenceTestConvex();
    await seedLegacyFixture(t);
    const { sessionId } = await loginAsAdmin(t);

    await runIdentityMigration(t);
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

    await runIdentityMigration(t);
    expect(await snapshot(t)).toEqual(first);

    await runIdentityMigration(t, true);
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

  test('every identity step is part of the deploy series', async () => {
    // The deploy runs these steps through `migrations.runAll`. This guard fails when a step
    // leaves the deploy series and the standalone runner keeps it.
    const deploySteps = new Set(
      (await createReferenceTestConvex().query(internal.migrations.getRunAllStatus, {})).pending
    );
    const identitySteps = [
      internal.migrations.seedCandidates,
      internal.candidates.backfill.seedCandidateIdCounter,
      internal.directory.backfill.backfillCandidateContacts,
      internal.candidates.backfill.backfillCandidateMemberships,
      internal.candidates.backfill.convertCandidateBatches,
    ];
    for (const step of identitySteps) {
      expect(deploySteps.has(getFunctionName(step))).toBe(true);
    }
  });
});
