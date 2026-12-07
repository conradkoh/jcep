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
import { paginateReferencePage, requirePageSize } from './utils/referencePagination';
import {
  invalidReferenceInput,
  requireExpectedRevision,
  requireReferenceWrite,
} from './utils/referenceWrites';
import {
  diffBatchYears,
  isBatchYear,
  normalizeBatchYears,
} from '../application/programme/candidateBatches';
import type {
  Candidate,
  CandidateRow,
  DeletedRow,
  Page,
} from '../application/referenceOperatorContracts';
import {
  allocateCandidateId,
  endMemberships,
  ensureBatchYear,
  MAX_BATCH_YEARS,
  MAX_ROWS_PER_BATCH,
  readActiveBatchYears,
  readEndedMemberships,
  requireBatchYearCapacity,
  resolveCandidate,
  startMemberships,
} from './candidates/store';
import { endRole, insertContact, syncContactFromCandidate } from './directory/store';
import { getAuthUser } from '../modules/auth/getAuthUser';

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

/** Batch years with at least one active member, newest first. */
export const listCandidateBatches = query({
  args: { ...SessionIdArg },
  handler: async (ctx, args): Promise<number[]> => {
    await requireApplicationsManage(ctx, args);
    const rows = await ctx.db
      .query('programmeCandidateBatches')
      .withIndex('by_batch_year', (q) => q.gte('batchYear', 0))
      .take(MAX_BATCH_YEARS);
    const years: number[] = [];
    for (const row of rows) {
      const year = row.batchYear;
      if (year === undefined) continue;
      const member = await ctx.db
        .query('programmeCandidateMemberships')
        .withIndex('by_batch_active', (q) => q.eq('batchYear', year).eq('endedAt', undefined))
        .first();
      if (member !== null) years.push(year);
    }
    return years.sort((left, right) => right - left);
  },
});

/**
 * One row per candidate across the selected years, with only the selected years listed.
 * Requested years are intersected with the catalogue, so an unknown batch yields nothing.
 * Ordering is the frozen contract: birth year descending, name ascending, id last.
 */
export const listCandidatesByBatch = query({
  args: {
    ...SessionIdArg,
    jcepBatchYears: v.array(v.number()),
  },
  // fallow-ignore-next-line complexity
  handler: async (
    ctx,
    args
  ): Promise<{ id: string; fullName: string; birthYear: number; batchYears: number[] }[]> => {
    await requireApplicationsManage(ctx, args);
    if (args.jcepBatchYears.length === 0) return [];
    const catalogue = await ctx.db
      .query('programmeCandidateBatches')
      .withIndex('by_batch_year', (q) => q.gte('batchYear', 0))
      .take(MAX_BATCH_YEARS);
    const known = new Set<number>();
    for (const row of catalogue) {
      if (row.batchYear !== undefined) known.add(row.batchYear);
    }
    const years: number[] = [];
    for (const year of args.jcepBatchYears) {
      if (!known.has(year) || years.includes(year)) continue;
      years.push(year);
    }
    const byCandidate = new Map<string, { row: Doc<'programmeCandidates'>; years: Set<number> }>();
    for (const year of years) {
      const members = await ctx.db
        .query('programmeCandidateMemberships')
        .withIndex('by_batch_active', (q) => q.eq('batchYear', year).eq('endedAt', undefined))
        .take(MAX_ROWS_PER_BATCH);
      for (const member of members) {
        const row = await ctx.db.get('programmeCandidates', member.candidateRowId);
        if (row === null || row.deleted) continue;
        const entry = byCandidate.get(row.candidateId);
        if (entry === undefined) {
          byCandidate.set(row.candidateId, { row, years: new Set([year]) });
        } else {
          entry.years.add(year);
        }
      }
    }
    return [...byCandidate.values()]
      .sort(
        (left, right) =>
          right.row.birthYear - left.row.birthYear ||
          left.row.fullName.localeCompare(right.row.fullName) ||
          left.row.candidateId.localeCompare(right.row.candidateId)
      )
      .map(({ row, years: matched }) => ({
        id: row.candidateId,
        fullName: row.fullName,
        birthYear: row.birthYear,
        batchYears: [...matched].sort((left, right) => left - right),
      }));
  },
});

/** Every active candidate, with all active years per row. */
export const listCandidates = query({
  args: {
    ...SessionIdArg,
    batchYear: v.optional(v.number()),
    paginationOpts: paginationOptsValidator,
  },
  // fallow-ignore-next-line complexity
  handler: async (ctx, args): Promise<Page<CandidateRow>> => {
    await requireApplicationsManage(ctx, args);
    if (args.batchYear === undefined) {
      const rows = ctx.db
        .query('programmeCandidates')
        .withIndex('by_active_birth_year', (q) => q.eq('deleted', false))
        .order('desc');
      const page = await paginateReferencePage(rows, args.paginationOpts);
      return {
        items: await Promise.all(page.page.map((doc) => toCandidateRow(ctx, doc))),
        nextCursor: page.isDone ? null : page.continueCursor,
      };
    }
    const year = args.batchYear;
    if (!isBatchYear(year)) throw invalidReferenceInput('Invalid batch year');
    const numItems = requirePageSize(args.paginationOpts.numItems);
    const cursor = readBatchCursor(args.paginationOpts.cursor);
    const members = await ctx.db
      .query('programmeCandidateMemberships')
      .withIndex('by_batch_active', (q) => q.eq('batchYear', year).eq('endedAt', undefined))
      .take(MAX_ROWS_PER_BATCH);
    const rows: Doc<'programmeCandidates'>[] = [];
    for (const member of members) {
      const row = await ctx.db.get('programmeCandidates', member.candidateRowId);
      if (row === null || row.deleted) continue;
      rows.push(row);
    }
    rows.sort(
      (left, right) =>
        right.birthYear - left.birthYear || compareIdDescending(left.candidateId, right.candidateId)
    );
    const eligible = rows.filter((row) => afterCursor(row, cursor));
    const page = eligible.slice(0, numItems);
    return {
      items: await Promise.all(page.map((doc) => toCandidateRow(ctx, doc))),
      nextCursor:
        eligible.length > numItems && page.length > 0
          ? formatBatchCursor(page[page.length - 1])
          : null,
    };
  },
});

export const getCandidate = query({
  args: { ...SessionIdArg, id: v.string() },
  handler: async (ctx, args): Promise<CandidateRow | null> => {
    await requireApplicationsManage(ctx, args);
    const doc = await resolveCandidate(ctx, args.id, { includeDeleted: false });
    if (doc === null) return null;
    return {
      ...(await toCandidateRow(ctx, doc)),
      endedBatches: await readEndedMemberships(ctx, doc._id),
    };
  },
});

export const createCandidate = mutation({
  args: {
    ...SessionIdArg,
    fullName: v.string(),
    birthYear: v.number(),
    batchYears: v.array(v.number()),
  },
  // fallow-ignore-next-line complexity
  handler: async (ctx, args): Promise<Candidate> => {
    await requireReferenceWrite(ctx, args, APPLICATIONS_MANAGE_PERMISSION);
    const fullName = validateFullName(args.fullName);
    const birthYear = validateBirthYear(args.birthYear);
    const batchYears = normalizeYearsInMutation(args.batchYears);
    await requireBatchYearCapacity(ctx, batchYears);
    const user = await getAuthUser(ctx, args);
    const candidateId = await allocateCandidateId(ctx);
    const { contactId, memberId } = await insertContact(ctx, {
      displayName: fullName,
      birthYear,
      actor: { kind: 'user', userId: user._id },
      initialRoles: [{ role: 'candidate', source: 'candidate', sourceRef: candidateId }],
    });
    const rowId = await ctx.db.insert('programmeCandidates', {
      candidateId,
      fullName,
      birthYear,
      revision: 1,
      deleted: false,
      contactId,
    });
    for (const year of batchYears) await ensureBatchYear(ctx, year);
    await startMemberships(ctx, rowId, batchYears, user._id);
    return { id: candidateId, memberId, fullName, birthYear, batchYears, revision: 1 };
  },
});

export const updateCandidate = mutation({
  args: {
    ...SessionIdArg,
    id: v.string(),
    expectedRevision: v.number(),
    fullName: v.optional(v.string()),
    birthYear: v.optional(v.number()),
    batchYears: v.optional(v.array(v.number())),
  },
  // fallow-ignore-next-line complexity
  handler: async (ctx, args): Promise<Candidate> => {
    await requireReferenceWrite(ctx, args, APPLICATIONS_MANAGE_PERMISSION);
    const existing = await resolveCandidate(ctx, args.id, { includeDeleted: false });
    if (existing === null)
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Candidate not found' });
    requireExpectedRevision(existing.revision, args.expectedRevision);
    const fullName =
      args.fullName === undefined ? existing.fullName : validateFullName(args.fullName);
    const birthYear =
      args.birthYear === undefined ? existing.birthYear : validateBirthYear(args.birthYear);
    const activeYears = await readActiveBatchYears(ctx, existing._id);
    const nextYears =
      args.batchYears === undefined ? activeYears : normalizeYearsInMutation(args.batchYears);
    if (
      fullName === existing.fullName &&
      birthYear === existing.birthYear &&
      sameYears(nextYears, activeYears)
    ) {
      return await toCandidate(ctx, existing);
    }
    const user = await getAuthUser(ctx, args);
    await requireBatchYearCapacity(ctx, nextYears);
    const { toEnd, toAdd } = diffBatchYears(activeYears, nextYears);
    for (const year of toAdd) await ensureBatchYear(ctx, year);
    await endMemberships(ctx, existing._id, toEnd, user._id);
    await startMemberships(ctx, existing._id, toAdd, user._id);
    await ctx.db.patch('programmeCandidates', existing._id, {
      fullName,
      birthYear,
      revision: existing.revision + 1,
    });
    if (
      (fullName !== existing.fullName || birthYear !== existing.birthYear) &&
      existing.contactId !== undefined
    ) {
      await syncContactFromCandidate(
        ctx,
        existing.contactId,
        { fullName, birthYear },
        { kind: 'user', userId: user._id },
        existing.candidateId
      );
    }
    const revision = existing.revision + 1;
    const refreshed = await ctx.db.get('programmeCandidates', existing._id);
    return await toCandidate(ctx, refreshed ?? { ...existing, fullName, birthYear, revision });
  },
});

export const deleteCandidate = mutation({
  args: { ...SessionIdArg, id: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<DeletedRow> => {
    await requireReferenceWrite(ctx, args, APPLICATIONS_MANAGE_PERMISSION);
    const existing = await resolveCandidate(ctx, args.id, { includeDeleted: true });
    if (existing === null)
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Candidate not found' });
    requireExpectedRevision(existing.revision, args.expectedRevision);
    if (existing.deleted) {
      return { id: existing.candidateId, deleted: true, revision: existing.revision };
    }
    const revision = existing.revision + 1;
    const user = await getAuthUser(ctx, args);
    await ctx.db.patch('programmeCandidates', existing._id, { deleted: true, revision });
    await endMemberships(ctx, existing._id, 'all', user._id);
    if (existing.contactId !== undefined) {
      // The contact and its history stay. Delete ends only the open candidate role.
      await endRole(ctx, existing.contactId, 'candidate', { kind: 'user', userId: user._id });
    }
    return { id: existing.candidateId, deleted: true, revision };
  },
});

function normalizeYearsInMutation(years: readonly number[]): number[] {
  try {
    return normalizeBatchYears(years);
  } catch (error) {
    if (error instanceof RangeError) throw invalidReferenceInput('Invalid batch years');
    throw error;
  }
}

function sameYears(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((year, index) => year === right[index]);
}

function compareIdDescending(left: string, right: string): number {
  return left < right ? 1 : left > right ? -1 : 0;
}

type BatchCursor = { birthYear: number; candidateId: string };

// fallow-ignore-next-line complexity
function readBatchCursor(value: string | null): BatchCursor | null {
  if (value === null || value === '') return null;
  const parts = value.split(':');
  if (parts.length !== 2) throw invalidReferenceInput('Invalid page cursor');
  const birthYear = Number(parts[0]);
  if (!Number.isInteger(birthYear) || parts[1] === '') {
    throw invalidReferenceInput('Invalid page cursor');
  }
  return { birthYear, candidateId: parts[1] };
}

function formatBatchCursor(row: Doc<'programmeCandidates'>): string {
  return `${row.birthYear}:${row.candidateId}`;
}

function afterCursor(row: Doc<'programmeCandidates'>, cursor: BatchCursor | null): boolean {
  if (cursor === null) return true;
  if (row.birthYear !== cursor.birthYear) return row.birthYear < cursor.birthYear;
  return row.candidateId < cursor.candidateId;
}

async function toCandidate(
  ctx: QueryCtx | MutationCtx,
  doc: Doc<'programmeCandidates'>
): Promise<Candidate> {
  const contact = doc.contactId === undefined ? null : await ctx.db.get('contacts', doc.contactId);
  return {
    id: doc.candidateId,
    memberId: contact?.memberId ?? null,
    fullName: doc.fullName,
    birthYear: doc.birthYear,
    batchYears: await readActiveBatchYears(ctx, doc._id),
    revision: doc.revision,
  };
}

/** List rows carry no history. Only `getCandidate` adds `endedBatches`. */
async function toCandidateRow(
  ctx: QueryCtx | MutationCtx,
  doc: Doc<'programmeCandidates'>
): Promise<CandidateRow> {
  return await toCandidate(ctx, doc);
}

function validateFullName(value: string): string {
  const fullName = value.trim();
  if (fullName === '' || Array.from(fullName).length > MAX_FULL_NAME_LENGTH) {
    throw invalidReferenceInput('Invalid full name');
  }
  return fullName;
}

function validateBirthYear(value: number): number {
  if (!Number.isInteger(value) || value < MIN_BIRTH_YEAR || value > MAX_BIRTH_YEAR) {
    throw invalidReferenceInput('Invalid birth year');
  }
  return value;
}
