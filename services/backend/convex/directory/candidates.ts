/**
 * Public programme-candidate functions.
 *
 * A candidate is a contact with an open `candidate` role and zero or more `jcep_batch` tags.
 * There is no candidate id: every function uses a member ID. A tag never changes the role,
 * so `deleteCandidate` ends the role and leaves the tags.
 * Reads and writes require `directory:manage`; the reference write gate does not apply.
 */
import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import type { DirectoryPage } from './contacts';
import { requireDirectoryUser } from './contacts';
import { SCOPE_LIMIT, parseOffset, tagScope } from './scope';
import {
  addRole,
  applyContactUpdate,
  endRole,
  insertContact,
  requireAssignableContact,
  requireContact,
  type AuditActor,
  type DuplicateMatch,
} from './store';
import { parseTagOrThrow } from './tags';
import { readActiveTags, replaceActiveTags } from './tagStore';
import {
  BATCH_NAMESPACE,
  batchTag,
  batchYearsOf,
  MAX_BATCH_YEAR,
  MIN_BATCH_YEAR,
  normalizeBatchYearTags,
  type ParsedTag,
} from '../../application/directory/tags';
import type { Doc, Id } from '../_generated/dataModel';
import { mutation, query } from '../_generated/server';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { requirePageSize } from '../utils/referencePagination';
import { invalidReferenceInput, referenceRowNotFound } from '../utils/referenceWrites';

const MIN_BIRTH_YEAR = 1900;
const MAX_BIRTH_YEAR = 2200;
const MAX_FULL_NAME_LENGTH = 160;
/** Role rows read for one contact. A contact holds a handful. */
const ROLE_ROWS_LIMIT = 10;

export interface CandidateListRow {
  memberId: string;
  fullName: string;
  birthYear: number | null;
  batchYears: number[];
}

export const listCandidates = query({
  args: {
    ...SessionIdArg,
    batchYear: v.optional(v.number()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args): Promise<DirectoryPage<CandidateListRow>> => {
    await requireDirectoryUser(ctx, args);
    const pageSize = requirePageSize(args.paginationOpts.numItems);
    // The role scope in `listContacts` keeps ended rows, so read the open rows here.
    const roleRows = await ctx.db
      .query('contactRoles')
      .withIndex('by_role_contact', (q) => q.eq('role', 'candidate'))
      .take(SCOPE_LIMIT + 1);
    const openIds = new Set(
      roleRows
        .slice(0, SCOPE_LIMIT)
        .filter((row) => row.endedAt === undefined)
        .map((row) => row.contactId)
    );
    let truncated = roleRows.length > SCOPE_LIMIT;
    if (args.batchYear !== undefined) {
      const tag = parseBatchTag(args.batchYear);
      const scope = await tagScope(ctx, [tag]);
      for (const id of [...openIds]) {
        if (scope.ids !== null && !scope.ids.has(id)) openIds.delete(id);
      }
      truncated = truncated || scope.truncated;
    }
    const contacts: Doc<'contacts'>[] = [];
    for (const id of openIds) {
      const contact = await ctx.db.get('contacts', id);
      if (contact !== null && contact.status === 'active') contacts.push(contact);
    }
    contacts.sort(compareCandidates);
    const offset = parseOffset(args.paginationOpts.cursor);
    const page = contacts.slice(offset, offset + pageSize);
    const nextOffset = offset + page.length;
    return {
      items: await Promise.all(
        page.map(async (contact) => ({
          memberId: contact.memberId,
          fullName: contact.displayName,
          birthYear: contact.birthYear ?? null,
          batchYears: batchYearsOf(await readActiveTags(ctx, contact._id)),
        }))
      ),
      nextCursor: nextOffset < contacts.length ? String(nextOffset) : null,
      truncated,
    };
  },
});

export const createCandidate = mutation({
  args: {
    ...SessionIdArg,
    fullName: v.optional(v.string()),
    birthYear: v.optional(v.number()),
    batchYears: v.optional(v.array(v.number())),
    memberId: v.optional(v.string()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    contactId: Id<'contacts'>;
    memberId: string;
    fullName: string;
    birthYear: number | null;
    batchYears: number[];
    createdContact: boolean;
    possibleDuplicates: DuplicateMatch[];
  }> => {
    const user = await requireDirectoryUser(ctx, args);
    const actor: AuditActor = { kind: 'user', userId: user._id };
    const tags = batchTagsOf(args.batchYears);
    if (args.memberId !== undefined) {
      if (args.fullName !== undefined || args.birthYear !== undefined) {
        throw invalidReferenceInput('Give either a member ID or a new name and birth year');
      }
      const contact = await requireAssignableContact(ctx, args.memberId);
      await addRole(ctx, contact._id, 'candidate', { source: 'candidate', actor });
      await replaceActiveTags(ctx, contact._id, BATCH_NAMESPACE, tags, actor);
      const fresh = await ctx.db.get('contacts', contact._id);
      return {
        contactId: contact._id,
        memberId: contact.memberId,
        fullName: fresh?.displayName ?? contact.displayName,
        birthYear: fresh?.birthYear ?? contact.birthYear ?? null,
        batchYears: await activeValuesOf(ctx, contact._id),
        createdContact: false,
        possibleDuplicates: [],
      };
    }
    if (args.fullName === undefined || args.birthYear === undefined) {
      throw invalidReferenceInput('A new candidate needs a name and a birth year');
    }
    const fullName = validateFullName(args.fullName);
    const birthYear = birthYearOrThrow(args.birthYear);
    const inserted = await insertContact(ctx, {
      displayName: fullName,
      birthYear,
      actor,
      initialRoles: [{ role: 'candidate', source: 'candidate' }],
    });
    await replaceActiveTags(ctx, inserted.contactId, BATCH_NAMESPACE, tags, actor);
    return {
      contactId: inserted.contactId,
      memberId: inserted.memberId,
      fullName,
      birthYear,
      batchYears: await activeValuesOf(ctx, inserted.contactId),
      createdContact: true,
      possibleDuplicates: inserted.possibleDuplicates,
    };
  },
});

export const updateCandidate = mutation({
  args: {
    ...SessionIdArg,
    member: v.string(),
    fullName: v.optional(v.string()),
    birthYear: v.optional(v.number()),
    batchYears: v.optional(v.array(v.number())),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    contactId: Id<'contacts'>;
    memberId: string;
    fullName: string;
    birthYear: number | null;
    batchYears: number[];
    possibleDuplicates: DuplicateMatch[];
  }> => {
    const user = await requireDirectoryUser(ctx, args);
    const actor: AuditActor = { kind: 'user', userId: user._id };
    const contact = await requireContact(ctx, args.member);
    const roles = await candidateRoleRows(ctx, contact._id);
    if (roles.length === 0) throw referenceRowNotFound('Not a candidate');
    const fullName = args.fullName === undefined ? undefined : validateFullName(args.fullName);
    const birthYear = args.birthYear === undefined ? undefined : birthYearOrThrow(args.birthYear);
    const tags = args.batchYears === undefined ? undefined : batchTagsOf(args.batchYears);
    const updated = await applyContactUpdate(
      ctx,
      contact,
      { displayName: fullName, birthYear },
      actor
    );
    if (tags !== undefined) {
      await replaceActiveTags(ctx, contact._id, BATCH_NAMESPACE, tags, actor);
    }
    const fresh = await ctx.db.get('contacts', contact._id);
    return {
      contactId: contact._id,
      memberId: contact.memberId,
      fullName: fresh?.displayName ?? contact.displayName,
      birthYear: fresh?.birthYear ?? null,
      batchYears: await activeValuesOf(ctx, contact._id),
      possibleDuplicates: updated.possibleDuplicates,
    };
  },
});

export const deleteCandidate = mutation({
  args: { ...SessionIdArg, member: v.string() },
  handler: async (ctx, args): Promise<{ memberId: string; roleEnded: boolean }> => {
    const user = await requireDirectoryUser(ctx, args);
    const contact = await requireContact(ctx, args.member);
    const roles = await candidateRoleRows(ctx, contact._id);
    if (roles.length === 0) throw referenceRowNotFound('Not a candidate');
    // The role is status; the batch tag is the cohort fact, so the tags stay.
    const roleEnded = await endRole(ctx, contact._id, 'candidate', {
      kind: 'user',
      userId: user._id,
    });
    return { memberId: contact.memberId, roleEnded };
  },
});

/** Birth year descending with `null` last, then name, then member ID. */
function compareCandidates(left: Doc<'contacts'>, right: Doc<'contacts'>): number {
  const leftYear = left.birthYear ?? Number.NEGATIVE_INFINITY;
  const rightYear = right.birthYear ?? Number.NEGATIVE_INFINITY;
  if (leftYear !== rightYear) return rightYear - leftYear;
  const byName = left.nameKey.localeCompare(right.nameKey);
  return byName !== 0 ? byName : left.memberId.localeCompare(right.memberId);
}

/** A batch year for one call: `INVALID_INPUT` outside the registry's batch range. */
function batchYearOrThrow(year: number): number {
  if (!Number.isInteger(year) || year < MIN_BATCH_YEAR || year > MAX_BATCH_YEAR) {
    throw invalidReferenceInput('Invalid batch year');
  }
  return year;
}

/** A birth year for one call: `INVALID_INPUT` outside the birth-year range. */
function birthYearOrThrow(year: number): number {
  if (!Number.isInteger(year) || year < MIN_BIRTH_YEAR || year > MAX_BIRTH_YEAR) {
    throw invalidReferenceInput('Invalid birth year');
  }
  return year;
}

function parseBatchTag(year: number): ParsedTag {
  return parseTagOrThrow(batchTag(batchYearOrThrow(year)));
}

/** Batch values to store. An empty list yields no tags; an invalid year is `INVALID_INPUT`. */
function batchTagsOf(years: readonly number[] | undefined): string[] {
  if (years === undefined) return [];
  try {
    const prefix = `${BATCH_NAMESPACE}:`;
    return normalizeBatchYearTags(years).map((tag) => tag.slice(prefix.length));
  } catch {
    throw invalidReferenceInput('Invalid batch year');
  }
}

function validateFullName(value: string): string {
  const fullName = value.trim();
  if (fullName === '' || Array.from(fullName).length > MAX_FULL_NAME_LENGTH) {
    throw invalidReferenceInput('Invalid full name');
  }
  return fullName;
}

/** The open or ended candidate role rows of one contact. */
async function candidateRoleRows(ctx: QueryCtx | MutationCtx, contactId: Id<'contacts'>) {
  return await ctx.db
    .query('contactRoles')
    .withIndex('by_contact_role', (q) => q.eq('contactId', contactId).eq('role', 'candidate'))
    .take(ROLE_ROWS_LIMIT);
}

/** The tag values a contact currently holds in one namespace. */
async function activeValuesOf(
  ctx: QueryCtx | MutationCtx,
  contactId: Id<'contacts'>
): Promise<number[]> {
  return batchYearsOf(await readActiveTags(ctx, contactId));
}
