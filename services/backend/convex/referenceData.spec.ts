import { describe, expect, test } from 'vitest';

import { createReferenceTestConvex } from '../test-utils/referenceData';
import { internal } from './_generated/api';

/** The frozen seed anchor stays idempotent; the deploy runner owns the rest of the series. */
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
