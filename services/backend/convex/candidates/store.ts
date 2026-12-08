/**
 * Transactional helpers for the frozen candidate catalogue.
 *
 * `ensureBatchYear` is the only helper the identity migration still uses. It exports no Convex
 * functions and performs no permission checks: its only caller is a migration step.
 */
import type { MutationCtx } from '../_generated/server';

/** Add a batch-year catalogue row when absent. No capacity check: the migration is never blocked. */
export async function ensureBatchYear(ctx: MutationCtx, batchYear: number): Promise<void> {
  const existing = await ctx.db
    .query('programmeCandidateBatches')
    .withIndex('by_batch_year', (q) => q.eq('batchYear', batchYear))
    .first();
  if (existing !== null) return;
  await ctx.db.insert('programmeCandidateBatches', { batchYear });
}
