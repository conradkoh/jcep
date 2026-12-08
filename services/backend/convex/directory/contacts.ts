/**
 * Public contact-directory functions.
 *
 * Every function requires a session and the `directory:manage` permission.
 * Writes go through `./store`; this module adds guards, validation of request
 * shape, projections, and the listing algorithms.
 *
 * List rows never carry a full phone number or an email address.
 */
import { paginationOptsValidator, type PaginationResult } from 'convex/server';
import { v } from 'convex/values';
import type { SessionId } from 'convex-helpers/server/sessions';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import { listContactReviewForms } from './contactForms';
import { listContactMergeRows, type ContactMergeRow } from './contactMerges';
import {
  SCOPE_LIMIT,
  contactIdScope,
  intersect,
  noScope,
  parseOffset,
  tagScope,
  type ScopePart,
} from './scope';
import {
  addRole,
  appendAudit,
  findDuplicateMatches,
  insertContact,
  recordDuplicateSuggestions,
  requireAssignableContact,
  requireContact,
  resolveContactRef,
  validateContactFields,
  type AuditChange,
  type DuplicateMatch,
} from './store';
import { parseTagOrThrow } from './tags';
import { readActiveTags, readTagHistory, type TagHistoryRow } from './tagStore';
import {
  DIRECTORY_MANAGE_PERMISSION,
  ROTATIONS_MANAGE_PERMISSION,
  requireAuthenticatedPermission,
} from '../../application/auth';
import {
  contactRoleValidator,
  contactStageValidator,
  contactStatusValidator,
  classifySearchTerm,
  type ContactRole,
  type ContactStage,
  type ContactStatus,
} from '../../application/directory/contract';
import type { ParsedTag } from '../../application/directory/tags';
import { reviewStatusValidator, type ReviewStatus } from '../../application/review/contract';
import { getAuthUser } from '../../modules/auth/session';
import type { Doc, Id } from '../_generated/dataModel';
import { mutation, query } from '../_generated/server';
import type { MutationCtx } from '../_generated/server';
import { paginateReferencePage, requirePageSize } from '../utils/referencePagination';
import { invalidReferenceInput } from '../utils/referenceWrites';

const SEARCH_LIMIT = 50;
/** Selected tag values read for one list query. */
const MAX_TAG_FILTERS = 48;

/** Parse every requested tag once. A malformed or unknown tag is `INVALID_INPUT`. */
function parseTagFilters(values: readonly string[] | undefined): ParsedTag[] {
  if (values === undefined || values.length === 0) return [];
  if (values.length > MAX_TAG_FILTERS) throw invalidReferenceInput('Too many tags');
  return values.map(parseTagOrThrow);
}

export type DirectoryCtx = Parameters<typeof getAuthUser>[0];

/** Every directory function starts here. */
export async function requireDirectoryUser(ctx: DirectoryCtx, args: { sessionId: SessionId }) {
  const user = await getAuthUser(ctx, args);
  requireAuthenticatedPermission(user, DIRECTORY_MANAGE_PERMISSION);
  return user;
}

export interface ContactFilters {
  status?: ContactStatus;
  stage?: ContactStage;
  role?: ContactRole;
  applicationYear?: number;
  rotationId?: Id<'rotations'>;
  /** Only contacts with a review form in this status, as Junior Commander or as buddy. */
  reviewStatus?: ReviewStatus;
  hasAccount?: boolean;
  /** `ns:value` tags. Values combine with OR; the filter combines with every other filter kind with AND. */
  tags?: string[];
}

export interface ContactListRow {
  contactId: Id<'contacts'>;
  memberId: string;
  displayName: string;
  stage: ContactStage;
  status: ContactStatus;
  phoneLast4: string | null;
  birthYear: number | null;
  hasAccount: boolean;
  possibleDuplicate: boolean;
  /** Active tags of this contact, `ns:value`, ascending. */
  tags: string[];
}

/** Rotation picker row. Never carries a full phone number or an email address. */
export interface ContactPickerRow {
  contactId: Id<'contacts'>;
  memberId: string;
  displayName: string;
  stage: ContactStage;
  phoneLast4: string | null;
  birthYear: number | null;
}

export interface DirectoryPage<T> {
  items: T[];
  nextCursor: string | null;
  truncated: boolean;
}

export interface AuditEntryView {
  action: Doc<'contactAuditEntries'>['action'];
  actorKind: Doc<'contactAuditEntries'>['actorKind'];
  actorUserId: Id<'users'> | null;
  at: number;
  changes: AuditChange[];
  relatedId: string | null;
}

export interface ContactRecord {
  contactId: Id<'contacts'>;
  memberId: string;
  displayName: string;
  phoneDisplay: string | null;
  email: string | null;
  birthYear: number | null;
  status: ContactStatus;
  stage: ContactStage;
  mergedIntoMemberId: string | null;
  roles: {
    role: ContactRole;
    startedAt: number;
    endedAt: number | null;
    source: Doc<'contactRoles'>['source'];
  }[];
  account: { userId: Id<'users'>; name: string; email: string | null } | null;
  candidate: {
    candidateId: string;
    fullName: string;
    birthYear: number;
    deleted: boolean;
  } | null;
  /** Active and removed tags, active first. */
  tags: TagHistoryRow[];
  /** The frozen legacy candidate id, for a migrated candidate only. Read-only. */
  legacyCandidateId: string | null;
  applications: {
    applicationId: Id<'jcepApplications'>;
    submissionYear: number;
    submittedAt: number;
    ageGroupChoice1: Doc<'jcepApplications'>['ageGroupChoice1'];
    archived: boolean;
  }[];
  rotations: {
    historyId: Id<'contactRotationHistory'>;
    rotationId: Id<'rotations'>;
    rotationYear: number;
    rotationSlot: number;
    ageGroup: Doc<'rotationParticipants'>['ageGroup'];
    applicationId: Id<'jcepApplications'> | null;
    startedAt: number;
    endedAt: number | null;
    endReason: 'removed' | 'moved' | null;
    rotationExists: boolean;
  }[];
  /** Every form where this contact is JC or buddy, newest first. Archived forms are included. */
  reviewForms: {
    formId: Id<'reviewForms'>;
    rotationYear: number;
    rotationNumber: number;
    status: Doc<'reviewForms'>['status'];
    role: 'jc' | 'buddy';
    archived: boolean;
    juniorCommanderName: string;
    buddyName: string;
  }[];
  latestNextRotationPreference: Doc<'reviewForms'>['nextRotationPreference'];
  openDuplicates: { memberId: string; displayName: string; reasons: string[] }[];
  merges: ContactMergeRow[];
}

export const createContact = mutation({
  args: {
    ...SessionIdArg,
    displayName: v.string(),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    birthYear: v.optional(v.number()),
    asCommander: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    contactId: Id<'contacts'>;
    memberId: string;
    possibleDuplicates: DuplicateMatch[];
  }> => {
    const user = await requireDirectoryUser(ctx, args);
    return insertContact(ctx, {
      displayName: args.displayName,
      phone: args.phone,
      email: args.email,
      birthYear: args.birthYear,
      actor: { kind: 'user', userId: user._id },
      initialRoles: args.asCommander ? [{ role: 'commander', source: 'promotion' }] : undefined,
    });
  },
});

export const updateContact = mutation({
  args: {
    ...SessionIdArg,
    contact: v.string(),
    displayName: v.optional(v.string()),
    phone: v.optional(v.union(v.string(), v.null())),
    email: v.optional(v.union(v.string(), v.null())),
    birthYear: v.optional(v.union(v.number(), v.null())),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    contactId: Id<'contacts'>;
    memberId: string;
    possibleDuplicates: DuplicateMatch[];
  }> => {
    const user = await requireDirectoryUser(ctx, args);
    if (
      args.displayName === undefined &&
      args.phone === undefined &&
      args.email === undefined &&
      args.birthYear === undefined
    ) {
      throw invalidReferenceInput('Nothing to update');
    }

    const contact = await requireContact(ctx, args.contact);
    if (contact.status === 'merged') {
      throw invalidReferenceInput('Contact was merged');
    }

    const validated = validateContactFields({
      displayName: args.displayName,
      phone: args.phone,
      email: args.email,
      birthYear: args.birthYear,
    });

    const now = Date.now();
    const patch: {
      displayName?: string;
      nameKey?: string;
      phoneDisplay?: string;
      phoneNormalized?: string;
      phoneLast4?: string;
      email?: string;
      emailNormalized?: string;
      birthYear?: number;
      updatedAt: number;
    } = { updatedAt: now };
    const changes: AuditChange[] = [];
    let nameKey = contact.nameKey;
    let phoneNormalized = contact.phoneNormalized ?? null;
    let emailNormalized = contact.emailNormalized ?? null;

    if (validated.displayName !== undefined && validated.displayName !== contact.displayName) {
      patch.displayName = validated.displayName;
      patch.nameKey = validated.nameKey;
      nameKey = validated.nameKey ?? nameKey;
      changes.push({
        field: 'displayName',
        before: contact.displayName,
        after: validated.displayName,
      });
    }

    if (args.phone !== undefined) {
      const nextDisplay = validated.phoneDisplay ?? null;
      if (nextDisplay !== (contact.phoneDisplay ?? null)) {
        patch.phoneDisplay = validated.phoneDisplay ?? undefined;
        patch.phoneNormalized = validated.phoneNormalized ?? undefined;
        patch.phoneLast4 = validated.phoneLast4 ?? undefined;
        phoneNormalized = validated.phoneNormalized ?? null;
        changes.push({ field: 'phone', before: contact.phoneDisplay ?? null, after: nextDisplay });
      }
    }

    if (args.email !== undefined) {
      const nextEmail = validated.email ?? null;
      if (nextEmail !== (contact.email ?? null)) {
        patch.email = validated.email ?? undefined;
        patch.emailNormalized = validated.emailNormalized ?? undefined;
        emailNormalized = validated.emailNormalized ?? null;
        changes.push({ field: 'email', before: contact.email ?? null, after: nextEmail });
      }
    }

    if (args.birthYear !== undefined) {
      const nextBirthYear = validated.birthYear ?? null;
      if (nextBirthYear !== (contact.birthYear ?? null)) {
        patch.birthYear = validated.birthYear ?? undefined;
        changes.push({
          field: 'birthYear',
          before: contact.birthYear ?? null,
          after: nextBirthYear,
        });
      }
    }

    if (changes.length === 0) {
      return {
        contactId: contact._id,
        memberId: contact.memberId,
        possibleDuplicates: [],
      };
    }

    await ctx.db.patch('contacts', contact._id, patch);
    await appendAudit(ctx, {
      contactId: contact._id,
      action: 'update',
      actor: { kind: 'user', userId: user._id },
      changes,
    });

    let possibleDuplicates: DuplicateMatch[] = [];
    const identityChanged = changes.some((change) =>
      ['displayName', 'phone', 'email'].includes(change.field)
    );
    if (identityChanged) {
      possibleDuplicates = await findDuplicateMatches(
        ctx,
        { nameKey, phoneNormalized, emailNormalized },
        contact._id
      );
      await recordDuplicateSuggestions(ctx, contact._id, possibleDuplicates);
    }

    return { contactId: contact._id, memberId: contact.memberId, possibleDuplicates };
  },
});

async function setArchived(
  ctx: MutationCtx,
  args: { sessionId: SessionId; contact: string },
  target: 'active' | 'archived'
): Promise<{ contactId: Id<'contacts'>; status: ContactStatus }> {
  const user = await requireDirectoryUser(ctx, args);
  const contact = await requireContact(ctx, args.contact);
  if (contact.status === 'merged') {
    throw invalidReferenceInput('Contact was merged');
  }
  if (contact.status === target) {
    return { contactId: contact._id, status: contact.status };
  }
  await ctx.db.patch('contacts', contact._id, { status: target, updatedAt: Date.now() });
  await appendAudit(ctx, {
    contactId: contact._id,
    action: target === 'archived' ? 'archive' : 'unarchive',
    actor: { kind: 'user', userId: user._id },
    changes: [{ field: 'status', before: contact.status, after: target }],
  });
  return { contactId: contact._id, status: target };
}

export const archiveContact = mutation({
  args: { ...SessionIdArg, contact: v.string() },
  handler: async (ctx, args): Promise<{ contactId: Id<'contacts'>; status: ContactStatus }> => {
    return setArchived(ctx, args, 'archived');
  },
});

export const unarchiveContact = mutation({
  args: { ...SessionIdArg, contact: v.string() },
  handler: async (ctx, args): Promise<{ contactId: Id<'contacts'>; status: ContactStatus }> => {
    return setArchived(ctx, args, 'active');
  },
});

export const promoteContact = mutation({
  args: { ...SessionIdArg, contact: v.string() },
  handler: async (ctx, args): Promise<{ contactId: Id<'contacts'>; stage: ContactStage }> => {
    const user = await requireDirectoryUser(ctx, args);
    const contact = await requireAssignableContact(ctx, args.contact);
    await addRole(ctx, contact._id, 'commander', {
      source: 'promotion',
      actor: { kind: 'user', userId: user._id },
    });
    const fresh = await ctx.db.get('contacts', contact._id);
    return { contactId: contact._id, stage: fresh?.stage ?? contact.stage };
  },
});

export const getContactRecord = query({
  args: { ...SessionIdArg, contact: v.string() },
  handler: async (ctx, args): Promise<ContactRecord | null> => {
    await requireDirectoryUser(ctx, args);
    const contact = await resolveContactRef(ctx, args.contact);
    if (!contact) return null;

    const roleRows = await ctx.db
      .query('contactRoles')
      .withIndex('by_contact_role', (q) => q.eq('contactId', contact._id))
      .take(50);

    let account: ContactRecord['account'] = null;
    if (contact.userId) {
      const user = await ctx.db.get('users', contact.userId);
      if (user) {
        account = {
          userId: user._id,
          name: user.name,
          email: user.type === 'full' ? user.email : null,
        };
      }
    }

    const applicationRows = await ctx.db
      .query('jcepApplications')
      .withIndex('by_contact', (q) => q.eq('contactId', contact._id))
      .order('desc')
      .take(100);

    // At most one candidate per contact; the candidate sync keeps the link unique.
    const candidateRow = await ctx.db
      .query('programmeCandidates')
      .withIndex('by_contact', (q) => q.eq('contactId', contact._id))
      .first();
    const tagRows = await readTagHistory(ctx, contact._id);
    const legacyRow = await ctx.db
      .query('programmeCandidates')
      .withIndex('by_contact', (q) => q.eq('contactId', contact._id))
      .first();

    const duplicateRows = await ctx.db
      .query('contactDuplicateSuggestions')
      .withIndex('by_contact_status', (q) => q.eq('contactId', contact._id).eq('status', 'open'))
      .take(20);
    const openDuplicates: ContactRecord['openDuplicates'] = [];
    for (const row of duplicateRows) {
      const matched = await ctx.db.get('contacts', row.matchedContactId);
      if (!matched || matched.status === 'merged') continue;
      openDuplicates.push({
        memberId: matched.memberId,
        displayName: matched.displayName,
        reasons: row.reasons,
      });
    }

    let mergedIntoMemberId: string | null = null;
    if (contact.mergedIntoContactId) {
      const survivor = await ctx.db.get('contacts', contact.mergedIntoContactId);
      mergedIntoMemberId = survivor?.memberId ?? null;
    }

    const rotationRows = await ctx.db
      .query('contactRotationHistory')
      .withIndex('by_contact_started', (q) => q.eq('contactId', contact._id))
      .order('desc')
      .take(100);
    const rotations: ContactRecord['rotations'] = [];
    for (const row of rotationRows) {
      rotations.push({
        historyId: row._id,
        rotationId: row.rotationId,
        rotationYear: row.rotationYear,
        rotationSlot: row.rotationSlot,
        ageGroup: row.ageGroup,
        applicationId: row.applicationId ?? null,
        startedAt: row.startedAt,
        endedAt: row.endedAt ?? null,
        endReason: row.endReason ?? null,
        rotationExists: (await ctx.db.get('rotations', row.rotationId)) !== null,
      });
    }

    const formRows = await listContactReviewForms(ctx, contact._id);
    let latestNextRotationPreference: Doc<'reviewForms'>['nextRotationPreference'] = null;
    let latestEvaluationDate = Number.NEGATIVE_INFINITY;
    for (const row of formRows) {
      if (row.role !== 'jc' || row.nextRotationPreference === null) continue;
      if (row.evaluationDate <= latestEvaluationDate) continue;
      latestEvaluationDate = row.evaluationDate;
      latestNextRotationPreference = row.nextRotationPreference;
    }

    return {
      contactId: contact._id,
      memberId: contact.memberId,
      displayName: contact.displayName,
      phoneDisplay: contact.phoneDisplay ?? null,
      email: contact.email ?? null,
      birthYear: contact.birthYear ?? null,
      status: contact.status,
      stage: contact.stage,
      mergedIntoMemberId,
      roles: roleRows.map((row) => ({
        role: row.role,
        startedAt: row.startedAt,
        endedAt: row.endedAt ?? null,
        source: row.source,
      })),
      account,
      candidate:
        candidateRow === null
          ? null
          : {
              candidateId: candidateRow.candidateId,
              fullName: candidateRow.fullName,
              birthYear: candidateRow.birthYear,
              deleted: candidateRow.deleted,
            },
      tags: tagRows,
      legacyCandidateId: legacyRow?.candidateId ?? null,
      applications: applicationRows.map((row) => ({
        applicationId: row._id,
        submissionYear: row.submissionYear,
        submittedAt: row.submittedAt,
        ageGroupChoice1: row.ageGroupChoice1,
        archived: row.archivedAt != null,
      })),
      rotations,
      reviewForms: formRows.map((row) => ({
        formId: row.formId,
        rotationYear: row.rotationYear,
        rotationNumber: row.rotationNumber,
        status: row.status,
        role: row.role,
        archived: row.archived,
        juniorCommanderName: row.juniorCommanderName,
        buddyName: row.buddyName,
      })),
      latestNextRotationPreference,
      openDuplicates,
      merges: await listContactMergeRows(ctx, contact._id),
    };
  },
});

export const listContacts = query({
  args: {
    ...SessionIdArg,
    search: v.optional(v.string()),
    filters: v.optional(
      v.object({
        status: v.optional(contactStatusValidator),
        stage: v.optional(contactStageValidator),
        role: v.optional(contactRoleValidator),
        applicationYear: v.optional(v.number()),
        rotationId: v.optional(v.id('rotations')),
        reviewStatus: v.optional(reviewStatusValidator),
        hasAccount: v.optional(v.boolean()),
        tags: v.optional(v.array(v.string())),
      })
    ),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args): Promise<DirectoryPage<ContactListRow>> => {
    await requireDirectoryUser(ctx, args);
    const pageSize = requirePageSize(args.paginationOpts.numItems);
    const status: ContactStatus = args.filters?.status ?? 'active';
    const stage = args.filters?.stage;
    const { role, applicationYear, rotationId, reviewStatus, hasAccount } = args.filters ?? {};
    const tags = parseTagFilters(args.filters?.tags);

    const { scopeSet, scopeTruncated } = await loadScope(ctx, {
      role,
      applicationYear,
      rotationId,
      reviewStatus,
      tags,
    });

    const matches = (contact: Doc<'contacts'>): boolean => {
      if (contact.status !== status) return false;
      if (stage !== undefined && contact.stage !== stage) return false;
      if (hasAccount !== undefined && (contact.userId !== undefined) !== hasAccount) return false;
      if (scopeSet !== null && !scopeSet.has(contact._id)) return false;
      return true;
    };

    const search = args.search?.trim() ?? '';

    if (search !== '') {
      const rows = await lookupBySearchTerm(ctx, search, status, stage);
      const filtered = rows.filter(matches).sort(compareContacts);
      return {
        items: await Promise.all(filtered.map((contact) => toListRow(ctx, contact))),
        nextCursor: null,
        truncated: scopeTruncated || rows.length === SEARCH_LIMIT,
      };
    }

    if (scopeSet !== null) {
      const loaded: Doc<'contacts'>[] = [];
      for (const id of scopeSet) {
        const contact = await ctx.db.get('contacts', id);
        if (contact) loaded.push(contact);
      }
      const filtered = loaded.filter(matches).sort(compareContacts);
      const offset = parseOffset(args.paginationOpts.cursor);
      const items = filtered.slice(offset, offset + pageSize);
      const nextOffset = offset + items.length;
      return {
        items: await Promise.all(items.map((contact) => toListRow(ctx, contact))),
        nextCursor: nextOffset < filtered.length ? String(nextOffset) : null,
        truncated: scopeTruncated,
      };
    }

    const baseQuery =
      stage === undefined
        ? ctx.db.query('contacts').withIndex('by_status_name', (q) => q.eq('status', status))
        : ctx.db
            .query('contacts')
            .withIndex('by_status_stage_name', (q) => q.eq('status', status).eq('stage', stage));
    const filteredQuery =
      hasAccount === undefined
        ? baseQuery
        : baseQuery.filter((q) =>
            hasAccount ? q.neq(q.field('userId'), undefined) : q.eq(q.field('userId'), undefined)
          );
    const page = await paginateReferencePage(filteredQuery, args.paginationOpts);
    return {
      items: await Promise.all(page.page.map((contact) => toListRow(ctx, contact))),
      nextCursor: page.isDone ? null : page.continueCursor,
      truncated: false,
    };
  },
});

/**
 * Rotation picker. Returns active contacts that are not yet on the rotation.
 * Blank input returns no rows. Never returns a full phone number or an email address.
 */
export const searchContactsForRotation = query({
  args: { ...SessionIdArg, rotationId: v.id('rotations'), search: v.string() },
  handler: async (ctx, args): Promise<ContactPickerRow[]> => {
    const user = await getAuthUser(ctx, args);
    requireAuthenticatedPermission(user, ROTATIONS_MANAGE_PERMISSION, {
      unauthorizedMessage: 'Admin only',
    });

    const search = args.search.trim();
    if (search === '') return [];

    const rows = await lookupBySearchTerm(ctx, search, 'active', undefined);
    const available: Doc<'contacts'>[] = [];
    for (const contact of rows.sort(compareContacts)) {
      if (contact.status !== 'active') continue;
      const onRotation = await ctx.db
        .query('rotationParticipants')
        .withIndex('by_rotation_and_contact', (q) =>
          q.eq('rotationId', args.rotationId).eq('contactId', contact._id)
        )
        .first();
      if (onRotation) continue;
      available.push(contact);
    }
    return available.slice(0, 20).map((contact) => ({
      contactId: contact._id,
      memberId: contact.memberId,
      displayName: contact.displayName,
      stage: contact.stage,
      phoneLast4: contact.phoneLast4 ?? null,
      birthYear: contact.birthYear ?? null,
    }));
  },
});

/** One bounded lookup keyed by the classified search term. Shared by the list and the picker. */
async function lookupBySearchTerm(
  ctx: DirectoryCtx,
  search: string,
  status: ContactStatus,
  stage: ContactStage | undefined
): Promise<Doc<'contacts'>[]> {
  const { kind, value } = classifySearchTerm(search);
  if (kind === 'member_id') {
    return await ctx.db
      .query('contacts')
      .withIndex('by_member_id', (q) => q.eq('memberId', value))
      .take(SEARCH_LIMIT);
  }
  if (kind === 'phone_last4') {
    return await ctx.db
      .query('contacts')
      .withIndex('by_phone_last4', (q) => q.eq('phoneLast4', value))
      .take(SEARCH_LIMIT);
  }
  if (kind === 'phone') {
    return await ctx.db
      .query('contacts')
      .withIndex('by_phone', (q) => q.eq('phoneNormalized', value))
      .take(SEARCH_LIMIT);
  }
  if (kind === 'email') {
    return await ctx.db
      .query('contacts')
      .withIndex('by_email', (q) => q.eq('emailNormalized', value))
      .take(SEARCH_LIMIT);
  }
  return await ctx.db
    .query('contacts')
    .withSearchIndex('search_display_name', (q) => {
      const searchQuery = q.search('displayName', value).eq('status', status);
      return stage === undefined ? searchQuery : searchQuery.eq('stage', stage);
    })
    .take(SEARCH_LIMIT);
}

async function roleScope(ctx: DirectoryCtx, role: ContactRole | undefined): Promise<ScopePart> {
  if (role === undefined) return noScope();
  return await contactIdScope(
    ctx.db
      .query('contactRoles')
      .withIndex('by_role_contact', (q) => q.eq('role', role))
      .take(SCOPE_LIMIT + 1)
  );
}

async function applicationYearScope(
  ctx: DirectoryCtx,
  applicationYear: number | undefined
): Promise<ScopePart> {
  if (applicationYear === undefined) return noScope();
  const rows = await ctx.db
    .query('jcepApplications')
    .withIndex('by_submission_year', (q) => q.eq('submissionYear', applicationYear))
    .take(SCOPE_LIMIT + 1);
  const ids = rows
    .slice(0, SCOPE_LIMIT)
    .map((row) => row.contactId)
    .filter((id): id is Id<'contacts'> => id !== undefined);
  return { ids: new Set(ids), truncated: rows.length > SCOPE_LIMIT };
}

async function rotationScope(
  ctx: DirectoryCtx,
  rotationId: Id<'rotations'> | undefined
): Promise<ScopePart> {
  if (rotationId === undefined) return noScope();
  return await contactIdScope(
    ctx.db
      .query('contactRotationHistory')
      .withIndex('by_rotation', (q) => q.eq('rotationId', rotationId))
      .take(SCOPE_LIMIT + 1)
  );
}

function addFormContactIds(rows: Doc<'reviewForms'>[], ids: Set<Id<'contacts'>>): void {
  for (const row of rows) {
    if (row.juniorCommanderContactId) ids.add(row.juniorCommanderContactId);
    if (row.buddyContactId) ids.add(row.buddyContactId);
  }
}

async function reviewStatusScope(
  ctx: DirectoryCtx,
  reviewStatus: ReviewStatus | undefined
): Promise<ScopePart> {
  if (reviewStatus === undefined) return noScope();
  const rows = await ctx.db
    .query('reviewForms')
    .withIndex('by_status', (q) => q.eq('status', reviewStatus))
    .take(SCOPE_LIMIT + 1);
  const ids = new Set<Id<'contacts'>>();
  addFormContactIds(rows.slice(0, SCOPE_LIMIT), ids);
  return { ids, truncated: rows.length > SCOPE_LIMIT };
}

async function loadScope(
  ctx: DirectoryCtx,
  filters: {
    role?: ContactRole;
    applicationYear?: number;
    rotationId?: Id<'rotations'>;
    reviewStatus?: ReviewStatus;
    tags?: ParsedTag[];
  }
): Promise<{ scopeSet: Set<Id<'contacts'>> | null; scopeTruncated: boolean }> {
  const parts = await Promise.all([
    roleScope(ctx, filters.role),
    applicationYearScope(ctx, filters.applicationYear),
    rotationScope(ctx, filters.rotationId),
    reviewStatusScope(ctx, filters.reviewStatus),
    tagScope(ctx, filters.tags ?? []),
  ]);
  let scopeSet: Set<Id<'contacts'>> | null = null;
  let scopeTruncated = false;
  for (const part of parts) {
    if (part.ids !== null) scopeSet = intersect(scopeSet, part.ids);
    scopeTruncated = scopeTruncated || part.truncated;
  }
  return { scopeSet, scopeTruncated };
}

function compareContacts(a: Doc<'contacts'>, b: Doc<'contacts'>): number {
  const byName = a.nameKey.localeCompare(b.nameKey);
  return byName !== 0 ? byName : a.memberId.localeCompare(b.memberId);
}

export async function toListRow(
  ctx: DirectoryCtx,
  contact: Doc<'contacts'>
): Promise<ContactListRow> {
  const duplicate = await ctx.db
    .query('contactDuplicateSuggestions')
    .withIndex('by_contact_status', (q) => q.eq('contactId', contact._id).eq('status', 'open'))
    .first();
  return {
    contactId: contact._id,
    memberId: contact.memberId,
    displayName: contact.displayName,
    stage: contact.stage,
    status: contact.status,
    phoneLast4: contact.phoneLast4 ?? null,
    birthYear: contact.birthYear ?? null,
    hasAccount: contact.userId !== undefined,
    possibleDuplicate: duplicate !== null,
    tags: await readActiveTags(ctx, contact._id),
  };
}

export const listContactAudit = query({
  args: {
    ...SessionIdArg,
    contact: v.string(),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args): Promise<PaginationResult<AuditEntryView>> => {
    await requireDirectoryUser(ctx, args);
    const contact = await requireContact(ctx, args.contact);
    const page = await paginateReferencePage(
      ctx.db
        .query('contactAuditEntries')
        .withIndex('by_contact_at', (q) => q.eq('contactId', contact._id))
        .order('desc'),
      args.paginationOpts
    );
    return {
      ...page,
      page: page.page.map((entry) => ({
        action: entry.action,
        actorKind: entry.actorKind,
        actorUserId: entry.actorUserId ?? null,
        at: entry.at,
        changes: entry.changes,
        relatedId: entry.relatedId ?? null,
      })),
    };
  },
});
