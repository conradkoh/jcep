import { beforeEach, describe, expect, test } from 'vitest';

import { ensureBatchYear } from './store';
import { createReferenceTestConvex, loginAsAdmin } from '../../test-utils/referenceData';

type TestConvex = ReturnType<typeof createReferenceTestConvex>;

let t: TestConvex;
beforeEach(() => {
  t = createReferenceTestConvex();
});

describe('frozen candidate catalogue', () => {
  test("q.eq('endedAt', undefined) still selects the open membership row", async () => {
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
    const active = await t.run(async (ctx) =>
      ctx.db
        .query('programmeCandidateMemberships')
        .withIndex('by_candidate_active', (q) =>
          q.eq('candidateRowId', rowId).eq('endedAt', undefined)
        )
        .collect()
    );
    expect(active.map((row) => row.batchYear)).toEqual([2027]);
  });

  test('ensureBatchYear inserts once and is idempotent', async () => {
    await t.run(async (ctx) => {
      await ensureBatchYear(ctx, 2027);
      await ensureBatchYear(ctx, 2027);
    });
    const rows = await t.run(async (ctx) =>
      ctx.db
        .query('programmeCandidateBatches')
        .withIndex('by_batch_year', (q) => q.eq('batchYear', 2027))
        .collect()
    );
    expect(rows).toHaveLength(1);
  });
});
