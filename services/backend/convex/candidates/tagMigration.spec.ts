import { runToCompletion } from '@convex-dev/migrations';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  createReferenceTestConvex,
  loginAsAdmin,
  runSeedSeries,
} from '../../test-utils/referenceData';
import { api, components, internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';

type TestConvex = ReturnType<typeof createReferenceTestConvex>;

const LEGACY_TABLES = [
  'programmeCandidates',
  'programmeCandidateMemberships',
  'programmeCandidateBatches',
  'programmeCandidateIdCounter',
] as const;

interface Fixture {
  userId: Id<'users'>;
  deletedContactId: Id<'contacts'>;
  linkedContactId: Id<'contacts'>;
  mergedContactId: Id<'contacts'>;
}

/** A legacy deployment: one deleted row, one active and one ended membership, a merged contact and an unlinked row. */
async function seedFixture(t: TestConvex): Promise<Fixture> {
  return await t.run(async (ctx) => {
    const now = Date.now();
    const userId = await ctx.db.insert('users', {
      type: 'full',
      name: 'Migration Owner',
      email: 'migration@example.com',
    });
    const contact = (memberId: string, displayName: string) =>
      ctx.db.insert('contacts', {
        memberId,
        displayName,
        nameKey: displayName.toLowerCase(),
        status: 'active' as const,
        stage: 'candidate' as const,
        createdAt: now,
        updatedAt: now,
      });
    const deletedContactId = await contact('M00001', 'Deleted Candidate');
    const linkedContactId = await contact('M00002', 'Linked Candidate');
    const mergedContactId = await contact('M00003', 'Merged Candidate');

    const candidate = (candidateId: string, contactId?: Id<'contacts'>, deleted = false) =>
      ctx.db.insert('programmeCandidates', {
        candidateId,
        fullName: candidateId,
        birthYear: 2005,
        revision: 1,
        deleted,
        contactId,
      });
    const deletedRow = await candidate('cand-900', deletedContactId, true);
    const linkedRow = await candidate('cand-901', linkedContactId);
    const mergedRow = await candidate('cand-902', mergedContactId);
    const unlinkedRow = await candidate('cand-903', undefined);

    await ctx.db.insert('programmeCandidateMemberships', {
      candidateRowId: deletedRow,
      batchYear: 2026,
      startedAt: 10,
      endedAt: 20,
      startedBy: userId,
    });
    await ctx.db.insert('programmeCandidateMemberships', {
      candidateRowId: linkedRow,
      batchYear: 2027,
      startedAt: 100,
      startedBy: userId,
    });
    await ctx.db.insert('programmeCandidateMemberships', {
      candidateRowId: linkedRow,
      batchYear: 2026,
      startedAt: 50,
      endedAt: 60,
      startedBy: userId,
      endedBy: userId,
    });
    await ctx.db.insert('programmeCandidateMemberships', {
      candidateRowId: mergedRow,
      batchYear: 2028,
      startedAt: 200,
      startedBy: userId,
    });
    await ctx.db.insert('programmeCandidateMemberships', {
      candidateRowId: unlinkedRow,
      batchYear: 2029,
      startedAt: 300,
    });

    await ctx.db.patch('contacts', mergedContactId, {
      status: 'merged',
      mergedIntoContactId: linkedContactId,
    });
    return { userId, deletedContactId, linkedContactId, mergedContactId };
  });
}

async function runTagSteps(t: TestConvex): Promise<void> {
  for (const step of [
    internal.candidates.backfill.backfillCandidateRoles,
    internal.candidates.backfill.backfillCandidateTags,
  ]) {
    await t.run(async (ctx) => {
      await runToCompletion(ctx, components.migrations, step, { cursor: null });
    });
  }
}

async function snapshot(t: TestConvex): Promise<string> {
  return await t.run(async (ctx) => {
    const state: Record<string, unknown> = {};
    for (const table of [
      'contactTags',
      'contactRoles',
      'contacts',
      'contactAuditEntries',
    ] as const) {
      state[table] = await ctx.db.query(table).collect();
    }
    for (const table of LEGACY_TABLES) state[table] = await ctx.db.query(table).collect();
    return JSON.stringify(state);
  });
}

async function legacySnapshot(t: TestConvex): Promise<string> {
  return await t.run(async (ctx) => {
    const state: Record<string, unknown> = {};
    for (const table of LEGACY_TABLES) state[table] = await ctx.db.query(table).collect();
    return JSON.stringify(state);
  });
}

describe('candidate tag migration', () => {
  let t: TestConvex;
  let fixture: Fixture;

  beforeEach(async () => {
    t = createReferenceTestConvex();
    fixture = await seedFixture(t);
  });

  test('converts memberships into tags with no audit entry and no legacy write', async () => {
    const before = await legacySnapshot(t);
    await runTagSteps(t);

    const tags = await t.run(async (ctx) => ctx.db.query('contactTags').collect());
    const byContact = (id: Id<'contacts'>) => tags.filter((row) => row.contactId === id);
    expect(byContact(fixture.deletedContactId)).toEqual([]);
    expect(
      byContact(fixture.linkedContactId).map((row) => [row.value, row.endedAt, row.startedAt])
    ).toEqual([
      ['2027', undefined, 100],
      ['2026', 60, 50],
    ]);
    expect(byContact(fixture.linkedContactId)[0]?.startedBy).toBe(fixture.userId);
    expect(byContact(fixture.linkedContactId)[1]?.endedBy).toBe(fixture.userId);
    expect(byContact(fixture.mergedContactId).map((row) => row.value)).toEqual(['2028']);

    const audits = await t.run(async (ctx) => ctx.db.query('contactAuditEntries').collect());
    expect(audits.filter((row) => row.action === 'tag_add' || row.action === 'tag_remove')).toEqual(
      []
    );

    for (const contactId of [
      fixture.linkedContactId,
      fixture.mergedContactId,
      fixture.deletedContactId,
    ]) {
      const roles = await t.run(async (ctx) =>
        ctx.db
          .query('contactRoles')
          .withIndex('by_contact_role', (q) => q.eq('contactId', contactId).eq('role', 'candidate'))
          .collect()
      );
      if (contactId === fixture.deletedContactId) {
        expect(roles).toEqual([]);
      } else {
        expect(roles.some((row) => row.endedAt === undefined)).toBe(true);
      }
    }
    expect(await legacySnapshot(t)).toBe(before);
  });

  test('a rerun and a reset rerun change nothing', async () => {
    await runSeedSeries(t);
    const before = await snapshot(t);
    await runSeedSeries(t);
    await runTagSteps(t);
    vi.useFakeTimers();
    try {
      await t.mutation(internal.candidates.backfill.runCandidateIdentityMigration, { reset: true });
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    } finally {
      vi.useRealTimers();
    }
    expect(await snapshot(t)).toBe(before);
  });

  test('a tag written after the cutover leaves the legacy tables unchanged', async () => {
    await runTagSteps(t);
    const before = await legacySnapshot(t);
    const { sessionId } = await loginAsAdmin(t);
    await t.mutation(api.directory.tags.addContactTag, {
      sessionId,
      contact: 'M00002',
      tag: 'jcep_batch:2030',
    });
    expect(await legacySnapshot(t)).toBe(before);
  });
});
