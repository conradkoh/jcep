import { beforeEach, describe, expect, test } from 'vitest';

import {
  allocateCandidateId,
  endMemberships,
  readActiveBatchYears,
  requireBatchYearCapacity,
  resolveCandidate,
} from './store';
import { createReferenceTestConvex, loginAsAdmin } from '../../test-utils/referenceData';
import type { Id } from '../_generated/dataModel';

type TestConvex = ReturnType<typeof createReferenceTestConvex>;

let t: TestConvex;
beforeEach(() => {
  t = createReferenceTestConvex();
});

describe('open membership selection', () => {
  test("q.eq('endedAt', undefined) selects the open row only", async () => {
    const { userId } = await loginAsAdmin(t);
    const rowId = await t.run(async (ctx) => {
      const row = await ctx.db.insert('programmeCandidates', {
        candidateId: 'cand-001',
        fullName: 'Test One',
        birthYear: 2005,
        revision: 1,
        deleted: false,
      });
      await ctx.db.insert('programmeCandidateMemberships', {
        candidateRowId: row,
        batchYear: 2027,
        startedAt: 1,
        startedBy: userId,
      });
      await ctx.db.insert('programmeCandidateMemberships', {
        candidateRowId: row,
        batchYear: 2028,
        startedAt: 1,
        startedBy: userId,
        endedAt: 2,
        endedBy: userId,
      });
      return row;
    });
    const active = await t.run(async (ctx) => await readActiveBatchYears(ctx, rowId));
    expect(active).toEqual([2027]);
  });
});

describe('candidate id allocation', () => {
  test('is gap-free from an empty deployment', async () => {
    const first = await t.run(async (ctx) => await allocateCandidateId(ctx));
    expect(first).toBe('cand-001');
    const second = await t.run(async (ctx) => await allocateCandidateId(ctx));
    expect(second).toBe('cand-002');
  });

  test('fails closed when rows exist but the counter is missing', async () => {
    await t.run(async (ctx) => {
      await ctx.db.insert('programmeCandidates', {
        candidateId: 'cand-039',
        fullName: 'Legacy',
        birthYear: 2008,
        revision: 1,
        deleted: false,
      });
    });
    await expect(t.run(async (ctx) => await allocateCandidateId(ctx))).rejects.toMatchObject({
      data: { code: 'INTERNAL', message: 'Candidate id counter is not seeded' },
    });
  });

  test('issues cand-040 after a counter at 39 with cand-039 present', async () => {
    await t.run(async (ctx) => {
      await ctx.db.insert('programmeCandidateIdCounter', { key: 'candidate', lastIssued: 39 });
      await ctx.db.insert('programmeCandidates', {
        candidateId: 'cand-039',
        fullName: 'Legacy',
        birthYear: 2008,
        revision: 1,
        deleted: false,
      });
    });
    expect(await t.run(async (ctx) => await allocateCandidateId(ctx))).toBe('cand-040');
  });

  test('keeps a soft-deleted id above 999 in the ratchet', async () => {
    await t.run(async (ctx) => {
      await ctx.db.insert('programmeCandidateIdCounter', { key: 'candidate', lastIssued: 120 });
      await ctx.db.insert('programmeCandidates', {
        candidateId: 'cand-120',
        fullName: 'Deleted',
        birthYear: 2008,
        revision: 2,
        deleted: true,
      });
    });
    expect(await t.run(async (ctx) => await allocateCandidateId(ctx))).toBe('cand-121');
  });
});

describe('batch year capacity', () => {
  test('accepts a known year when the catalogue is full', async () => {
    await t.run(async (ctx) => {
      for (let year = 2000; year < 2048; year += 1) {
        await ctx.db.insert('programmeCandidateBatches', { batchYear: year });
      }
    });
    await expect(
      t.run(async (ctx) => await requireBatchYearCapacity(ctx, [2047]))
    ).resolves.not.toThrow();
  });

  test('refuses a new year at 48 known years', async () => {
    await t.run(async (ctx) => {
      for (let year = 2000; year < 2048; year += 1) {
        await ctx.db.insert('programmeCandidateBatches', { batchYear: year });
      }
    });
    await expect(
      t.run(async (ctx) => await requireBatchYearCapacity(ctx, [2048]))
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT', message: 'Too many batch years' } });
  });
});

describe('candidate resolution', () => {
  async function seedLinkedRow(
    candidateId: string,
    memberId: string
  ): Promise<Id<'programmeCandidates'>> {
    return await t.run(async (ctx) => {
      const contact = await ctx.db.insert('contacts', {
        memberId,
        displayName: candidateId,
        nameKey: candidateId,
        status: 'active',
        stage: 'candidate',
        createdAt: 1,
        updatedAt: 1,
      });
      return await ctx.db.insert('programmeCandidates', {
        candidateId,
        fullName: candidateId,
        birthYear: 2008,
        revision: 1,
        deleted: false,
        contactId: contact,
      });
    });
  }

  test('finds a candidate by id and by member ID', async () => {
    await seedLinkedRow('cand-001', 'M00001');
    const byId = await t.run(
      async (ctx) => await resolveCandidate(ctx, 'cand-001', { includeDeleted: false })
    );
    expect(byId?.candidateId).toBe('cand-001');
    const byMember = await t.run(
      async (ctx) => await resolveCandidate(ctx, 'm00001', { includeDeleted: false })
    );
    expect(byMember?.candidateId).toBe('cand-001');
  });

  test('refuses a member ID that matches two active rows', async () => {
    await t.run(async (ctx) => {
      const contact = await ctx.db.insert('contacts', {
        memberId: 'M00002',
        displayName: 'Shared',
        nameKey: 'shared',
        status: 'active',
        stage: 'candidate',
        createdAt: 1,
        updatedAt: 1,
      });
      for (const candidateId of ['cand-002', 'cand-001']) {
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
      t.run(async (ctx) => await resolveCandidate(ctx, 'M00002', { includeDeleted: false }))
    ).rejects.toMatchObject({
      data: {
        code: 'INVALID_INPUT',
        message: 'Member ID matches more than one candidate: cand-001, cand-002',
      },
    });
  });

  test('hides a deleted row unless includeDeleted is set', async () => {
    await t.run(async (ctx) => {
      await ctx.db.insert('programmeCandidates', {
        candidateId: 'cand-003',
        fullName: 'Deleted',
        birthYear: 2008,
        revision: 2,
        deleted: true,
      });
    });
    expect(
      await t.run(async (ctx) => await resolveCandidate(ctx, 'cand-003', { includeDeleted: false }))
    ).toBeNull();
    const row = await t.run(
      async (ctx) => await resolveCandidate(ctx, 'cand-003', { includeDeleted: true })
    );
    expect(row?.candidateId).toBe('cand-003');
  });
});

describe('ending memberships', () => {
  test('ends every open row and keeps the rows', async () => {
    const { userId } = await loginAsAdmin(t);
    const rowId = await t.run(async (ctx) => {
      const row = await ctx.db.insert('programmeCandidates', {
        candidateId: 'cand-001',
        fullName: 'Test One',
        birthYear: 2005,
        revision: 1,
        deleted: false,
      });
      for (const year of [2027, 2028]) {
        await ctx.db.insert('programmeCandidateMemberships', {
          candidateRowId: row,
          batchYear: year,
          startedAt: 1,
          startedBy: userId,
        });
      }
      return row;
    });
    await t.run(async (ctx) => await endMemberships(ctx, rowId, 'all', userId));
    const state = await t.run(async (ctx) => ({
      active: await readActiveBatchYears(ctx, rowId),
      rows: await ctx.db
        .query('programmeCandidateMemberships')
        .withIndex('by_candidate_active', (q) => q.eq('candidateRowId', rowId))
        .collect(),
    }));
    expect(state.active).toEqual([]);
    expect(state.rows).toHaveLength(2);
    for (const row of state.rows) {
      expect(row.endedAt).toBeTypeOf('number');
      expect(row.endedBy).toBe(userId);
    }
  });
});
