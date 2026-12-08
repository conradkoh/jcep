/**
 * One-time candidate identity migrations: ratchet the id counter, create contacts, open memberships,
 * convert the legacy birth-year catalogue to batch years, then open the candidate role and write one
 * tag per membership. The deploy runs these steps through `migrations.runAll`. This runner stays for
 * a dry run and a reset rerun. Every step is idempotent.
 */
import { internal } from '../_generated/api';
import { migrations } from '../migrations';
import { ensureBatchYear } from './store';
import { BATCH_NAMESPACE } from '../../application/directory/tags';
import { readCandidateSequence } from '../../application/programme/candidateIds';
import { addRole } from '../directory/store';
import { addTag, TAG_HISTORY_LIMIT } from '../directory/tagStore';

/** The one-time rule the old runtime used: a candidate born in N sat in batch N + 19. */
const LEGACY_BATCH_YEAR_OFFSET = 19;

/** Ratchet the counter above every existing candidate id, deleted rows included. */
export const seedCandidateIdCounter = migrations.define({
  table: 'programmeCandidates',
  migrateOne: async (ctx, candidate) => {
    const sequence = readCandidateSequence(candidate.candidateId);
    if (sequence === null)
      throw new Error(`Candidate id is not canonical: ${candidate.candidateId}`);
    const counter = await ctx.db
      .query('programmeCandidateIdCounter')
      .withIndex('by_key', (q) => q.eq('key', 'candidate'))
      .first();
    if (counter === null) {
      await ctx.db.insert('programmeCandidateIdCounter', {
        key: 'candidate',
        lastIssued: sequence,
      });
    } else if (sequence > counter.lastIssued) {
      await ctx.db.patch('programmeCandidateIdCounter', counter._id, { lastIssued: sequence });
    }
  },
});

/** One open membership per active candidate, from the legacy birth-year rule. */
export const backfillCandidateMemberships = migrations.define({
  table: 'programmeCandidates',
  migrateOne: async (ctx, candidate) => {
    if (candidate.deleted) return;
    const existing = await ctx.db
      .query('programmeCandidateMemberships')
      .withIndex('by_candidate_active', (q) =>
        q.eq('candidateRowId', candidate._id).eq('endedAt', undefined)
      )
      .first();
    if (existing !== null) return;
    const batchYear = candidate.birthYear + LEGACY_BATCH_YEAR_OFFSET;
    await ensureBatchYear(ctx, batchYear);
    await ctx.db.insert('programmeCandidateMemberships', {
      candidateRowId: candidate._id,
      batchYear,
      startedAt: candidate._creationTime,
    });
  },
});

/** Convert each legacy birth-year row into a batch-year catalogue row. */
export const convertCandidateBatches = migrations.define({
  table: 'programmeCandidateBatches',
  migrateOne: async (ctx, row) => {
    if (row.batchYear !== undefined) return;
    const batchYear = (row.birthYear ?? 0) + LEGACY_BATCH_YEAR_OFFSET;
    const clash = await ctx.db
      .query('programmeCandidateBatches')
      .withIndex('by_batch_year', (q) => q.eq('batchYear', batchYear))
      .first();
    if (clash !== null) {
      // The membership backfill already created the batch-year row; drop the legacy projection.
      await ctx.db.delete('programmeCandidateBatches', row._id);
      return;
    }
    return { batchYear, birthYear: undefined, activeCount: undefined };
  },
});

/** Open the candidate role for every non-deleted legacy candidate that has a contact. */
export const backfillCandidateRoles = migrations.define({
  table: 'programmeCandidates',
  migrateOne: async (ctx, candidate) => {
    if (candidate.deleted) return;
    if (candidate.contactId === undefined) return;
    await addRole(ctx, candidate.contactId, 'candidate', {
      source: 'backfill',
      sourceRef: candidate.candidateId,
      startedAt: candidate._creationTime,
      actor: { kind: 'system' },
      audit: false,
    });
  },
});

/**
 * One tag per candidate membership. An open membership becomes an active tag; an ended
 * membership becomes a removed tag with the membership times. No audit entry: the migration
 * must not bury the real history. A rerun finds the equal row and writes nothing.
 */
export const backfillCandidateTags = migrations.define({
  table: 'programmeCandidateMemberships',
  migrateOne: async (ctx, membership) => {
    const candidate = await ctx.db.get('programmeCandidates', membership.candidateRowId);
    if (candidate === null || candidate.deleted) return;
    const contactId = candidate.contactId;
    if (contactId === undefined) return;
    const tag = { namespace: BATCH_NAMESPACE, value: String(membership.batchYear) };
    const existing = await ctx.db
      .query('contactTags')
      .withIndex('by_contact_active', (q) => q.eq('contactId', contactId))
      .take(TAG_HISTORY_LIMIT);
    const duplicate = existing.some(
      (row) =>
        row.namespace === tag.namespace &&
        row.value === tag.value &&
        (membership.endedAt === undefined
          ? row.endedAt === undefined
          : row.endedAt === membership.endedAt && row.startedAt === membership.startedAt)
    );
    if (duplicate) return;
    await addTag(ctx, contactId, tag, {
      actor: { kind: 'system' },
      startedAt: membership.startedAt,
      startedBy: membership.startedBy,
      endedAt: membership.endedAt,
      endedBy: membership.endedBy,
      audit: false,
    });
  },
});

/**
 * The identity series. The deploy runs these same steps inside `migrations.runAll`; use this runner
 * to rehearse with `dryRun` or to restart the series with `reset`.
 * A rerun writes no membership and issues no id.
 * Usage: `npx convex run candidates/backfill:runCandidateIdentityMigration '{"dryRun":true}'`.
 */
export const runCandidateIdentityMigration = migrations.runner([
  internal.migrations.seedCandidates,
  internal.candidates.backfill.seedCandidateIdCounter,
  internal.directory.backfill.backfillCandidateContacts,
  internal.candidates.backfill.backfillCandidateMemberships,
  internal.candidates.backfill.convertCandidateBatches,
  internal.candidates.backfill.backfillCandidateRoles,
  internal.candidates.backfill.backfillCandidateTags,
]);
