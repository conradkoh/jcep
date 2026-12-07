/**
 * Transactional helpers for candidate identity and batch membership.
 *
 * This module owns id allocation, catalogue upkeep, membership writes and reads, and member-ID
 * resolution. It exports no Convex functions and performs no permission checks: callers guard
 * first. Convex optimistic concurrency retries a losing mutation, so counter increments stay
 * unique and gap-free.
 */
import { ConvexError } from 'convex/values';

import { MEMBER_ID_PATTERN } from '../../application/directory/contract';
import { normalizeBatchYears } from '../../application/programme/candidateBatches';
import { formatCandidateId } from '../../application/programme/candidateIds';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { invalidReferenceInput, referenceConflict } from '../utils/referenceWrites';

/** Read bounds. They match the shipped batch-year and rows-per-batch bounds. */
export const MAX_BATCH_YEARS = 48;
export const MAX_ROWS_PER_BATCH = 128;
/** Memberships read for one candidate. A candidate holds a handful. */
export const MEMBERSHIP_READ_LIMIT = 200;

/** Issue the next candidate id inside the caller's transaction. IDs never repeat. */
// fallow-ignore-next-line complexity
export async function allocateCandidateId(ctx: MutationCtx): Promise<string> {
  const counter = await ctx.db
    .query('programmeCandidateIdCounter')
    .withIndex('by_key', (q) => q.eq('key', 'candidate'))
    .first();
  if (counter === null) {
    const anyCandidate = await ctx.db.query('programmeCandidates').first();
    if (anyCandidate !== null) {
      throw new ConvexError({ code: 'INTERNAL', message: 'Candidate id counter is not seeded' });
    }
  }
  const lastIssued = counter?.lastIssued ?? 0;
  const next = lastIssued + 1;
  if (counter) {
    await ctx.db.patch('programmeCandidateIdCounter', counter._id, { lastIssued: next });
  } else {
    await ctx.db.insert('programmeCandidateIdCounter', { key: 'candidate', lastIssued: next });
  }
  const candidateId = formatCandidateId(next);
  // The counter is the floor; a collision still means an inconsistent deployment.
  const taken = await ctx.db
    .query('programmeCandidates')
    .withIndex('by_candidate_id', (q) => q.eq('candidateId', candidateId))
    .first();
  if (taken !== null) throw referenceConflict('Candidate id is already taken');
  return candidateId;
}

/** Add a batch-year catalogue row when absent. No capacity check: the migration is never blocked. */
export async function ensureBatchYear(ctx: MutationCtx, batchYear: number): Promise<void> {
  const existing = await ctx.db
    .query('programmeCandidateBatches')
    .withIndex('by_batch_year', (q) => q.eq('batchYear', batchYear))
    .first();
  if (existing !== null) return;
  await ctx.db.insert('programmeCandidateBatches', { batchYear });
}

/** Refuse a write that would grow the catalogue past `MAX_BATCH_YEARS` known years. */
// fallow-ignore-next-line complexity
export async function requireBatchYearCapacity(
  ctx: MutationCtx,
  years: readonly number[]
): Promise<void> {
  const rows = await ctx.db
    .query('programmeCandidateBatches')
    .withIndex('by_batch_year', (q) => q.gte('batchYear', 0))
    .take(MAX_BATCH_YEARS + 1);
  const known = new Set<number>();
  for (const row of rows) {
    if (row.batchYear !== undefined) known.add(row.batchYear);
  }
  let newYears = 0;
  for (const year of normalizeBatchYears(years)) {
    if (!known.has(year)) newYears += 1;
  }
  if (known.size + newYears > MAX_BATCH_YEARS) {
    throw invalidReferenceInput('Too many batch years');
  }
}

/** Active batch years of one candidate, ascending. */
export async function readActiveBatchYears(
  ctx: QueryCtx | MutationCtx,
  rowId: Id<'programmeCandidates'>
): Promise<number[]> {
  const rows = await ctx.db
    .query('programmeCandidateMemberships')
    .withIndex('by_candidate_active', (q) => q.eq('candidateRowId', rowId).eq('endedAt', undefined))
    .take(MAX_BATCH_YEARS);
  return rows.map((row) => row.batchYear).sort((left, right) => left - right);
}

/** Ended membership periods of one candidate, newest end first. */
export async function readEndedMemberships(
  ctx: QueryCtx | MutationCtx,
  rowId: Id<'programmeCandidates'>
): Promise<{ batchYear: number; startedAt: number; endedAt: number }[]> {
  const rows = await ctx.db
    .query('programmeCandidateMemberships')
    .withIndex('by_candidate_active', (q) => q.eq('candidateRowId', rowId))
    .take(MEMBERSHIP_READ_LIMIT);
  return rows
    .filter((row): row is typeof row & { endedAt: number } => typeof row.endedAt === 'number')
    .sort((left, right) => right.endedAt - left.endedAt || right.batchYear - left.batchYear)
    .map((row) => ({ batchYear: row.batchYear, startedAt: row.startedAt, endedAt: row.endedAt }));
}

/** Open one membership per requested year that is not already active. */
export async function startMemberships(
  ctx: MutationCtx,
  rowId: Id<'programmeCandidates'>,
  years: readonly number[],
  userId: Id<'users'>
): Promise<void> {
  const active = new Set(await readActiveBatchYears(ctx, rowId));
  for (const year of years) {
    if (active.has(year)) continue;
    await ctx.db.insert('programmeCandidateMemberships', {
      candidateRowId: rowId,
      batchYear: year,
      startedAt: Date.now(),
      startedBy: userId,
    });
  }
}

/** End the selected open memberships. Rows stay as history. */
// fallow-ignore-next-line complexity
export async function endMemberships(
  ctx: MutationCtx,
  rowId: Id<'programmeCandidates'>,
  years: readonly number[] | 'all',
  userId: Id<'users'>
): Promise<void> {
  const open = await ctx.db
    .query('programmeCandidateMemberships')
    .withIndex('by_candidate_active', (q) => q.eq('candidateRowId', rowId).eq('endedAt', undefined))
    .take(MAX_BATCH_YEARS);
  const selected = years === 'all' ? null : new Set(years);
  for (const row of open) {
    if (selected !== null && !selected.has(row.batchYear)) continue;
    await ctx.db.patch('programmeCandidateMemberships', row._id, {
      endedAt: Date.now(),
      endedBy: userId,
    });
  }
}

/**
 * Resolve a candidate id or a contact member ID. A member ID that matches more than one active
 * candidate is refused rather than choosing one. A deleted row is hidden unless asked for.
 */
// fallow-ignore-next-line complexity
export async function resolveCandidate(
  ctx: QueryCtx | MutationCtx,
  idOrMemberId: string,
  options: { includeDeleted: boolean }
): Promise<Doc<'programmeCandidates'> | null> {
  const id = idOrMemberId.trim();
  const upper = id.toUpperCase();
  if (MEMBER_ID_PATTERN.test(upper)) {
    const contact = await ctx.db
      .query('contacts')
      .withIndex('by_member_id', (q) => q.eq('memberId', upper))
      .first();
    if (contact === null) return null;
    const links = await ctx.db
      .query('programmeCandidates')
      .withIndex('by_contact', (q) => q.eq('contactId', contact._id))
      .take(16);
    const activeRows = links.filter((row) => !row.deleted);
    const pool = options.includeDeleted ? (activeRows.length > 0 ? activeRows : links) : activeRows;
    if (pool.length > 1) {
      const ids = pool.map((row) => row.candidateId).sort();
      throw invalidReferenceInput(`Member ID matches more than one candidate: ${ids.join(', ')}`);
    }
    return pool[0] ?? null;
  }
  const doc = await ctx.db
    .query('programmeCandidates')
    .withIndex('by_candidate_id', (q) => q.eq('candidateId', id))
    .first();
  if (doc === null) return null;
  if (doc.deleted && !options.includeDeleted) return null;
  return doc;
}
