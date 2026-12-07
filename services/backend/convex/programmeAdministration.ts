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
import { endRole, insertContact, syncContactFromCandidate } from './directory/store';
import { paginateReferencePage } from './utils/referencePagination';
import { requireExpectedRevision, requireReferenceWrite } from './utils/referenceWrites';
import {
  birthYearToJcepBatchYear,
  jcepBatchYearToBirthYear,
} from '../application/programme/candidateBatches';
import { isNewCandidateId } from '../application/programme/candidateIds';
import type {
  Candidate,
  CandidateRow,
  DeletedRow,
  Page,
} from '../application/referenceOperatorContracts';
import { getAuthUser } from '../modules/auth/getAuthUser';

const MAX_ACTIVE_COHORTS = 48;
/** Design bounds: at most 128 active rows per cohort, 48 cohorts. */
const MAX_ROWS_PER_COHORT = 128;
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

/** Cohort directory as JCEP batch years, newest batch first. */
export const listCandidateBatches = query({
  args: { ...SessionIdArg },
  handler: async (ctx, args): Promise<number[]> => {
    await requireApplicationsManage(ctx, args);
    const cohorts = await ctx.db.query('programmeCandidateBatches').take(MAX_ACTIVE_COHORTS);
    return cohorts
      .map((cohort) => birthYearToJcepBatchYear(cohort.birthYear ?? 0))
      .sort((a, b) => b - a);
  },
});

/**
 * Every active candidate in the requested batches, projected to the three legacy fields.
 * Requested years are intersected with the cohort directory, so an unknown batch yields nothing.
 * Ordering is the frozen contract: birth year descending, legacy `localeCompare` name, id last.
 */
export const listCandidatesByBatch = query({
  args: {
    ...SessionIdArg,
    jcepBatchYears: v.array(v.number()),
  },
  handler: async (ctx, args): Promise<{ id: string; fullName: string; birthYear: number }[]> => {
    await requireApplicationsManage(ctx, args);
    if (args.jcepBatchYears.length === 0) return [];
    const cohorts = await ctx.db.query('programmeCandidateBatches').take(MAX_ACTIVE_COHORTS);
    const knownBirthYears = new Set(cohorts.map((cohort) => cohort.birthYear));
    const birthYears = new Set(
      args.jcepBatchYears
        .map(jcepBatchYearToBirthYear)
        .filter((birthYear) => knownBirthYears.has(birthYear))
    );
    const rows: Doc<'programmeCandidates'>[] = [];
    for (const birthYear of birthYears) {
      rows.push(
        ...(await ctx.db
          .query('programmeCandidates')
          .withIndex('by_active_birth_year', (q) =>
            q.eq('deleted', false).eq('birthYear', birthYear)
          )
          .take(MAX_ROWS_PER_COHORT))
      );
    }
    return rows
      .sort(
        (left, right) =>
          right.birthYear - left.birthYear ||
          left.fullName.localeCompare(right.fullName) ||
          left.candidateId.localeCompare(right.candidateId)
      )
      .map((row) => ({ id: row.candidateId, fullName: row.fullName, birthYear: row.birthYear }));
  },
});

export const listCandidates = query({
  args: {
    ...SessionIdArg,
    batchYear: v.optional(v.number()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args): Promise<Page<CandidateRow>> => {
    await requireApplicationsManage(ctx, args);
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
    const page = await paginateReferencePage(rows, args.paginationOpts);
    return {
      items: await Promise.all(page.page.map((doc) => toCandidateRow(ctx, doc))),
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});

export const getCandidate = query({
  args: { ...SessionIdArg, id: v.string() },
  handler: async (ctx, args): Promise<CandidateRow | null> => {
    await requireApplicationsManage(ctx, args);
    const doc = await findCandidate(ctx, args.id, { includeDeleted: false });
    return doc === null ? null : await toCandidateRow(ctx, doc);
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
    const user = await getAuthUser(ctx, args);
    const actor = { kind: 'user', userId: user._id } as const;
    // One contact per candidate. The initial role keeps the create and the role in one audit entry.
    const { contactId } = await insertContact(ctx, {
      displayName: fullName,
      birthYear,
      actor,
      initialRoles: [{ role: 'candidate', source: 'candidate', sourceRef: candidateId }],
    });
    await ctx.db.insert('programmeCandidates', {
      candidateId,
      fullName,
      birthYear,
      revision: 1,
      deleted: false,
      contactId,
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
    if (existing.contactId) {
      const user = await getAuthUser(ctx, args);
      await syncContactFromCandidate(
        ctx,
        existing.contactId,
        { fullName, birthYear },
        { kind: 'user', userId: user._id },
        existing.candidateId
      );
    }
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
    if (existing.contactId) {
      const user = await getAuthUser(ctx, args);
      // The contact and its history stay. Delete ends only the open candidate role.
      await endRole(ctx, existing.contactId, 'candidate', { kind: 'user', userId: user._id });
    }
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

/** List and detail rows add the linked contact's member ID. Write results do not. */
async function toCandidateRow(
  ctx: QueryCtx | MutationCtx,
  doc: Doc<'programmeCandidates'>
): Promise<CandidateRow> {
  const contact = doc.contactId ? await ctx.db.get('contacts', doc.contactId) : null;
  return { ...toCandidate(doc), memberId: contact?.memberId ?? null };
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
  const next = (existing.activeCount ?? 0) + delta;
  if (next === 0) {
    await ctx.db.delete('programmeCandidateBatches', existing._id);
    return;
  }
  if (next < 0) {
    throw invalidInput('Candidate count would go negative');
  }
  await ctx.db.patch('programmeCandidateBatches', existing._id, { activeCount: next });
}
