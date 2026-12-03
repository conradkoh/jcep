import { paginationOptsValidator } from 'convex/server';
import { ConvexError, v } from 'convex/values';
import type { SessionId } from 'convex-helpers/server/sessions';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import type { Doc } from './_generated/dataModel';
import { mutation, query } from './_generated/server';
import type { MutationCtx, QueryCtx } from './_generated/server';
import {
  APPLICATIONS_MANAGE_PERMISSION,
  requireAuthenticatedPermission,
} from '../application/auth';
import { requireExpectedRevision, requireReferenceWrite } from './utils/referenceWrites';
import {
  birthYearToJcepBatchYear,
  jcepBatchYearToBirthYear,
} from '../application/programme/candidateBatches';
import { isNewCandidateId } from '../application/programme/candidateIds';
import type { Candidate, DeletedRow, Page } from '../application/referenceOperatorContracts';
import { getAuthUser } from '../modules/auth/getAuthUser';

// Hardcoded candidate data — replace with DB query when persistence is added
const HARDCODED_CANDIDATES = [
  // Born 2008
  { id: 'cand-032', fullName: 'Joyce Tan', birthYear: 2008 },
  { id: 'cand-033', fullName: 'Evangelynn Lim', birthYear: 2008 },
  { id: 'cand-034', fullName: "Ch'i Hui Tan", birthYear: 2008 },
  { id: 'cand-035', fullName: 'Lavie Tan', birthYear: 2008 },
  { id: 'cand-036', fullName: 'Sean Quek', birthYear: 2008 },
  { id: 'cand-037', fullName: 'Jonathan Ho', birthYear: 2008 },
  { id: 'cand-038', fullName: 'Anne Tay', birthYear: 2008 },
  { id: 'cand-039', fullName: 'Shi En', birthYear: 2008 },
  // Born 2007
  { id: 'cand-026', fullName: 'Elisabelle Lim', birthYear: 2007 },
  { id: 'cand-027', fullName: 'Eugenia Heng', birthYear: 2007 },
  { id: 'cand-028', fullName: 'Hannah Cheong', birthYear: 2007 },
  { id: 'cand-029', fullName: 'Jareb Seow', birthYear: 2007 },
  { id: 'cand-030', fullName: 'Jeremiah Chua', birthYear: 2007 },
  { id: 'cand-031', fullName: 'Nicholas Dubs', birthYear: 2007 },
  // Born 2006
  { id: 'cand-021', fullName: 'Emma Tiah', birthYear: 2006 },
  { id: 'cand-022', fullName: 'Joash Cheong', birthYear: 2006 },
  { id: 'cand-023', fullName: 'Katie Tan', birthYear: 2006 },
  { id: 'cand-024', fullName: 'Racheal Tan', birthYear: 2006 },
  { id: 'cand-025', fullName: 'Tan Chih-Yu', birthYear: 2006 },
  // Born 2005
  { id: 'cand-008', fullName: 'Grace Chan', birthYear: 2005 },
  { id: 'cand-009', fullName: 'Jacqueline Gabrielle', birthYear: 2005 },
  { id: 'cand-010', fullName: 'Jonadab Tan', birthYear: 2005 },
  { id: 'cand-011', fullName: 'Lim Han', birthYear: 2005 },
  { id: 'cand-012', fullName: 'Ranen Seow', birthYear: 2005 },
  { id: 'cand-013', fullName: 'Tan Tian Sheng', birthYear: 2005 },
  { id: 'cand-014', fullName: 'Brandon Lee', birthYear: 2005 },
  { id: 'cand-015', fullName: 'Chester Seah', birthYear: 2005 },
  { id: 'cand-016', fullName: 'Emmanuel Koh', birthYear: 2005 },
  { id: 'cand-017', fullName: 'Jonathan Lim', birthYear: 2005 },
  { id: 'cand-018', fullName: 'Joshel Lim', birthYear: 2005 },
  { id: 'cand-019', fullName: 'Meryl Lyn Pang', birthYear: 2005 },
  { id: 'cand-020', fullName: 'Raeanne Cheong', birthYear: 2005 },
];

const CANDIDATE_PAGE_MAX = 100;
const MAX_ACTIVE_COHORTS = 48;
const MIN_BIRTH_YEAR = 1900;
const MAX_BIRTH_YEAR = 2200;
const MAX_FULL_NAME_LENGTH = 160;

async function requireApplicationsManage(
  ctx: Parameters<typeof getAuthUser>[0],
  args: { sessionId: SessionId }
) {
  const user = await getAuthUser(ctx, args);
  requireAuthenticatedPermission(user, APPLICATIONS_MANAGE_PERMISSION);
  return user;
}

export const listCandidateBatches = query({
  args: { ...SessionIdArg },
  handler: async (ctx, args) => {
    await requireApplicationsManage(ctx, args);
    const birthYears = [...new Set(HARDCODED_CANDIDATES.map((c) => c.birthYear))];
    const jcepBatchYears = birthYears.map(birthYearToJcepBatchYear);
    return jcepBatchYears.sort((a, b) => b - a); // descending (newest batch first)
  },
});

export const listCandidatesByBatch = query({
  args: {
    ...SessionIdArg,
    jcepBatchYears: v.array(v.number()),
  },
  handler: async (ctx, args) => {
    await requireApplicationsManage(ctx, args);
    if (args.jcepBatchYears.length === 0) {
      return [];
    }
    const birthYears = new Set(args.jcepBatchYears.map(jcepBatchYearToBirthYear));
    return HARDCODED_CANDIDATES.filter((c) => birthYears.has(c.birthYear)).sort(
      (a, b) => b.birthYear - a.birthYear || a.fullName.localeCompare(b.fullName)
    );
  },
});

export const listCandidates = query({
  args: {
    ...SessionIdArg,
    batchYear: v.optional(v.number()),
    paginationOpts: paginationOptsValidator,
  },
  // fallow-ignore-next-line complexity
  handler: async (ctx, args): Promise<Page<Candidate>> => {
    await requireApplicationsManage(ctx, args);
    const numItems = args.paginationOpts.numItems;
    if (!Number.isInteger(numItems) || numItems < 1 || numItems > CANDIDATE_PAGE_MAX) {
      throw invalidInput('Invalid page size');
    }
    const birthYear = args.batchYear === undefined ? null : birthYearForBatch(args.batchYear);
    const rows =
      birthYear === null
        ? ctx.db
            .query('programmeCandidates')
            .withIndex('by_active_birth_year', (q) => q.eq('deleted', false))
            .order('desc')
        : ctx.db
            .query('programmeCandidates')
            .withIndex('by_active_birth_year', (q) =>
              q.eq('deleted', false).eq('birthYear', birthYear)
            )
            .order('desc');
    let page: Awaited<ReturnType<typeof rows.paginate>>;
    try {
      page = await rows.paginate(args.paginationOpts);
    } catch {
      throw invalidInput('Invalid page cursor');
    }
    return {
      items: page.page.map(toCandidate),
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});

export const getCandidate = query({
  args: { ...SessionIdArg, id: v.string() },
  handler: async (ctx, args): Promise<Candidate | null> => {
    await requireApplicationsManage(ctx, args);
    const doc = await findCandidate(ctx, args.id, { includeDeleted: false });
    return doc === null ? null : toCandidate(doc);
  },
});

export const createCandidate = mutation({
  args: {
    ...SessionIdArg,
    candidateId: v.string(),
    fullName: v.string(),
    birthYear: v.number(),
  },
  // fallow-ignore-next-line complexity
  handler: async (ctx, args): Promise<Candidate> => {
    await requireReferenceWrite(ctx, args, APPLICATIONS_MANAGE_PERMISSION);
    const candidateId = args.candidateId;
    if (!isNewCandidateId(candidateId)) {
      throw invalidInput('Candidate id is not allocatable');
    }
    const fullName = validateFullName(args.fullName);
    const birthYear = validateBirthYear(args.birthYear);
    const existing = await findCandidate(ctx, candidateId, { includeDeleted: true });
    if (existing !== null) {
      if (!existing.deleted && existing.fullName === fullName && existing.birthYear === birthYear) {
        return toCandidate(existing); // idempotent repeat: same result, no new row, no revision bump
      }
      throw new ConvexError({
        code: 'CONFLICT',
        message: 'Candidate id is already taken',
        currentRevision: existing.revision,
      });
    }
    await reserveBirthYear(ctx, birthYear);
    await ctx.db.insert('programmeCandidates', {
      candidateId,
      fullName,
      birthYear,
      revision: 1,
      deleted: false,
    });
    await adjustActiveCount(ctx, birthYear, 1);
    return { id: candidateId, fullName, birthYear, revision: 1 };
  },
});

export const updateCandidate = mutation({
  args: {
    ...SessionIdArg,
    candidateId: v.string(),
    expectedRevision: v.number(),
    fullName: v.optional(v.string()),
    birthYear: v.optional(v.number()),
  },
  // fallow-ignore-next-line complexity
  handler: async (ctx, args): Promise<Candidate> => {
    await requireReferenceWrite(ctx, args, APPLICATIONS_MANAGE_PERMISSION);
    const existing = await findCandidate(ctx, args.candidateId, { includeDeleted: false });
    if (existing === null) {
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Candidate not found' });
    }
    requireExpectedRevision(existing.revision, args.expectedRevision);
    const fullName =
      args.fullName === undefined ? existing.fullName : validateFullName(args.fullName);
    const birthYear =
      args.birthYear === undefined ? existing.birthYear : validateBirthYear(args.birthYear);
    if (fullName === existing.fullName && birthYear === existing.birthYear) {
      return toCandidate(existing); // same payload at the expected revision: no bump
    }
    if (birthYear !== existing.birthYear) {
      await reserveBirthYear(ctx, birthYear);
      await adjustActiveCount(ctx, existing.birthYear, -1);
      await adjustActiveCount(ctx, birthYear, 1);
    }
    const revision = existing.revision + 1;
    await ctx.db.patch('programmeCandidates', existing._id, { fullName, birthYear, revision });
    return { id: existing.candidateId, fullName, birthYear, revision };
  },
});

export const deleteCandidate = mutation({
  args: { ...SessionIdArg, candidateId: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<DeletedRow> => {
    await requireReferenceWrite(ctx, args, APPLICATIONS_MANAGE_PERMISSION);
    const existing = await findCandidate(ctx, args.candidateId, { includeDeleted: true });
    if (existing === null) {
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Candidate not found' });
    }
    requireExpectedRevision(existing.revision, args.expectedRevision);
    if (existing.deleted) {
      return { id: existing.candidateId, deleted: true, revision: existing.revision };
    }
    const revision = existing.revision + 1;
    await ctx.db.patch('programmeCandidates', existing._id, { deleted: true, revision });
    await adjustActiveCount(ctx, existing.birthYear, -1);
    return { id: existing.candidateId, deleted: true, revision };
  },
});

function invalidInput(message: string): ConvexError<{ code: string; message: string }> {
  return new ConvexError({ code: 'INVALID_INPUT', message });
}

function toCandidate(doc: Doc<'programmeCandidates'>): Candidate {
  return {
    id: doc.candidateId,
    fullName: doc.fullName,
    birthYear: doc.birthYear,
    revision: doc.revision,
  };
}

async function findCandidate(
  ctx: QueryCtx | MutationCtx,
  candidateId: string,
  options: { includeDeleted: boolean }
): Promise<Doc<'programmeCandidates'> | null> {
  const doc = await ctx.db
    .query('programmeCandidates')
    .withIndex('by_candidate_id', (q) => q.eq('candidateId', candidateId))
    .first();
  if (doc === null) return null;
  if (doc.deleted && !options.includeDeleted) return null;
  return doc;
}

function validateFullName(value: string): string {
  const fullName = value.trim();
  if (fullName === '' || Array.from(fullName).length > MAX_FULL_NAME_LENGTH) {
    throw invalidInput('Invalid full name');
  }
  return fullName;
}

function validateBirthYear(value: number): number {
  if (!Number.isInteger(value) || value < MIN_BIRTH_YEAR || value > MAX_BIRTH_YEAR) {
    throw invalidInput('Invalid birth year');
  }
  return value;
}

function birthYearForBatch(batchYear: number): number {
  if (!Number.isInteger(batchYear)) {
    throw invalidInput('Invalid batch year');
  }
  const birthYear = jcepBatchYearToBirthYear(batchYear);
  if (birthYear < MIN_BIRTH_YEAR || birthYear > MAX_BIRTH_YEAR) {
    throw invalidInput('Invalid batch year');
  }
  return birthYear;
}

/**
 * Refuses a new cohort once the directory already holds the maximum active cohorts. An existing
 * cohort is always allowed, so a move back into a populated birth year never trips the cap.
 */
async function reserveBirthYear(ctx: MutationCtx, birthYear: number): Promise<void> {
  const existing = await ctx.db
    .query('programmeCandidateBatches')
    .withIndex('by_birth_year', (q) => q.eq('birthYear', birthYear))
    .first();
  if (existing !== null) return;
  const cohorts = await ctx.db.query('programmeCandidateBatches').take(MAX_ACTIVE_COHORTS + 1);
  if (cohorts.length >= MAX_ACTIVE_COHORTS) {
    throw invalidInput('Too many active cohorts');
  }
}

/**
 * Keeps the per-birth-year projection in the same transaction as the row write. A count reaching
 * zero removes its row; a negative count can only mean an inconsistent database and is refused.
 */
// fallow-ignore-next-line complexity
async function adjustActiveCount(
  ctx: MutationCtx,
  birthYear: number,
  delta: number
): Promise<void> {
  const existing = await ctx.db
    .query('programmeCandidateBatches')
    .withIndex('by_birth_year', (q) => q.eq('birthYear', birthYear))
    .first();
  if (existing === null) {
    if (delta > 0) {
      await ctx.db.insert('programmeCandidateBatches', { birthYear, activeCount: delta });
      return;
    }
    if (delta === 0) return;
    throw invalidInput('Candidate count would go negative');
  }
  const next = existing.activeCount + delta;
  if (next === 0) {
    await ctx.db.delete('programmeCandidateBatches', existing._id);
    return;
  }
  if (next < 0) {
    throw invalidInput('Candidate count would go negative');
  }
  await ctx.db.patch('programmeCandidateBatches', existing._id, { activeCount: next });
}
