/**
 * Contact merge, unmerge, and the duplicate queue.
 *
 * A merge moves every identity record from a retired contact to a survivor inside one
 * transaction and stores the moved row ids, so unmerge can reverse exactly those rows.
 * Tags move with the other identity rows, but duplicate active tags collapse and a move
 * writes no tag audit entry.
 * A contact is never deleted; the retired member ID stays in the directory for ever.
 *
 * Every function requires `directory:manage`. Merge stays web-only (PRD D23).
 */
import type { PaginationResult } from 'convex/server';
import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import { requireDirectoryUser, toListRow, type ContactListRow } from './contacts';
import { appendAudit, recomputeStage, requireContact } from './store';
import type { Doc, Id } from '../_generated/dataModel';
import { mutation, query } from '../_generated/server';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { paginateReferencePage } from '../utils/referencePagination';
import {
  invalidReferenceInput,
  referenceConflict,
  referenceRowNotFound,
} from '../utils/referenceWrites';

/** A merge moves at most this many rows; the bound keeps one transaction small. */
const MAX_MERGE_RECORDS = 500;

/** Every merge read asks for one row more than the limit, so an overflow is visible. */
const RECORD_READ_LIMIT = MAX_MERGE_RECORDS + 1;

export interface DuplicateSuggestionView {
  suggestionId: Id<'contactDuplicateSuggestions'>;
  reasons: Doc<'contactDuplicateSuggestions'>['reasons'];
  createdAt: number;
  contact: ContactListRow;
  matchedContact: ContactListRow;
}

/** The identity records one contact holds, each list bounded by the merge limit. */
interface ContactRecords {
  applications: Doc<'jcepApplications'>[];
  participants: Doc<'rotationParticipants'>[];
  history: Doc<'contactRotationHistory'>[];
  jcForms: Doc<'reviewForms'>[];
  buddyForms: Doc<'reviewForms'>[];
  tags: Doc<'contactTags'>[];
  roles: Doc<'contactRoles'>[];
}

async function loadRecords(ctx: MutationCtx, contactId: Id<'contacts'>): Promise<ContactRecords> {
  return {
    applications: await ctx.db
      .query('jcepApplications')
      .withIndex('by_contact', (q) => q.eq('contactId', contactId))
      .take(RECORD_READ_LIMIT),
    participants: await ctx.db
      .query('rotationParticipants')
      .withIndex('by_contact', (q) => q.eq('contactId', contactId))
      .take(RECORD_READ_LIMIT),
    history: await ctx.db
      .query('contactRotationHistory')
      .withIndex('by_contact_started', (q) => q.eq('contactId', contactId))
      .take(RECORD_READ_LIMIT),
    jcForms: await ctx.db
      .query('reviewForms')
      .withIndex('by_jc_contact', (q) => q.eq('juniorCommanderContactId', contactId))
      .take(RECORD_READ_LIMIT),
    buddyForms: await ctx.db
      .query('reviewForms')
      .withIndex('by_buddy_contact', (q) => q.eq('buddyContactId', contactId))
      .take(RECORD_READ_LIMIT),
    tags: await ctx.db
      .query('contactTags')
      .withIndex('by_contact_active', (q) => q.eq('contactId', contactId))
      .take(RECORD_READ_LIMIT),
    roles: await ctx.db
      .query('contactRoles')
      .withIndex('by_contact_role', (q) => q.eq('contactId', contactId))
      .take(RECORD_READ_LIMIT),
  };
}

function recordCount(records: ContactRecords): number {
  return (
    records.applications.length +
    records.participants.length +
    records.history.length +
    records.jcForms.length +
    records.buddyForms.length +
    records.tags.length +
    records.roles.length
  );
}

/** Both directions of one hint pair: [a, b] and [b, a]. */
function pairDirections(left: Id<'contacts'>, right: Id<'contacts'>) {
  return [
    [left, right],
    [right, left],
  ] as const;
}

async function findPairSuggestion(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  matchedContactId: Id<'contacts'>
): Promise<Doc<'contactDuplicateSuggestions'> | null> {
  return await ctx.db
    .query('contactDuplicateSuggestions')
    .withIndex('by_pair', (q) =>
      q.eq('contactId', contactId).eq('matchedContactId', matchedContactId)
    )
    .first();
}

/** A merge closes the hint pair in both directions, whatever the previous status was. */
async function markPairMerged(
  ctx: MutationCtx,
  left: Id<'contacts'>,
  right: Id<'contacts'>,
  userId: Id<'users'>,
  at: number
): Promise<void> {
  for (const [contactId, matchedContactId] of pairDirections(left, right)) {
    const row = await findPairSuggestion(ctx, contactId, matchedContactId);
    if (!row) continue;
    await ctx.db.patch('contactDuplicateSuggestions', row._id, {
      status: 'merged',
      resolvedAt: at,
      resolvedBy: userId,
    });
  }
}

/** Unmerge reopens a pair the merge closed. A dismissed hint stays dismissed. */
async function reopenPairSuggestions(
  ctx: MutationCtx,
  left: Id<'contacts'>,
  right: Id<'contacts'>
): Promise<void> {
  for (const [contactId, matchedContactId] of pairDirections(left, right)) {
    const row = await findPairSuggestion(ctx, contactId, matchedContactId);
    if (!row || row.status !== 'merged') continue;
    await ctx.db.patch('contactDuplicateSuggestions', row._id, {
      status: 'open',
      resolvedAt: undefined,
      resolvedBy: undefined,
    });
  }
}

/** Refuse a request that cannot name a valid pair. */
function assertMergeAllowed(source: Doc<'contacts'>, survivor: Doc<'contacts'>): void {
  if (source._id === survivor._id) {
    throw invalidReferenceInput('Pick two different contacts');
  }
  if (source.status === 'merged') {
    throw invalidReferenceInput('Source contact was merged');
  }
  if (survivor.status === 'merged') {
    throw invalidReferenceInput('Survivor contact was merged');
  }
}

function assertMergeSize(source: ContactRecords, survivor: ContactRecords): void {
  if (recordCount(source) + recordCount(survivor) > MAX_MERGE_RECORDS) {
    throw invalidReferenceInput('Contact has too many records to merge');
  }
}

/** Every cross-contact conflict, checked before the first write. */
async function assertMergeCompatible(
  ctx: MutationCtx,
  source: Doc<'contacts'>,
  survivor: Doc<'contacts'>,
  sourceRecords: ContactRecords,
  survivorRecords: ContactRecords
): Promise<void> {
  assertDifferentAccounts(source, survivor);
  await assertNoSharedRotation(ctx, sourceRecords, survivorRecords);
  assertNoOppositeFormRoles(sourceRecords, survivorRecords);
}

/** The roles a contact holds with no end date. */
function openRoles(roles: Doc<'contactRoles'>[]): Set<Doc<'contactRoles'>['role']> {
  const open = new Set<Doc<'contactRoles'>['role']>();
  for (const row of roles) {
    if (row.endedAt === undefined) open.add(row.role);
  }
  return open;
}

/**
 * Split the source role rows into the rows that move and the rows the survivor already holds.
 * A dropped row stays on the retired source, so one role never has two open rows after a merge.
 * Unmerge restores only the moved rows, which is why the dropped ids are recorded in the lineage.
 */
// fallow-ignore-next-line complexity
function partitionSourceRoles(
  sourceRoles: Doc<'contactRoles'>[],
  survivorRoles: Doc<'contactRoles'>[]
): { movedRoleIds: Id<'contactRoles'>[]; droppedRoleIds: Id<'contactRoles'>[] } {
  const open = openRoles(survivorRoles);
  const movedRoleIds: Id<'contactRoles'>[] = [];
  const droppedRoleIds: Id<'contactRoles'>[] = [];
  for (const row of sourceRoles) {
    if (row.endedAt === undefined && open.has(row.role)) {
      droppedRoleIds.push(row._id);
      continue;
    }
    movedRoleIds.push(row._id);
    if (row.endedAt === undefined) open.add(row.role);
  }
  return { movedRoleIds, droppedRoleIds };
}

/**
 * Split the source tag rows into the rows that move and the rows the survivor already holds
 * active. A dropped row stays on the retired source, so a tag never has two active rows after
 * a merge. The dropped ids are recorded in the lineage, and unmerge needs no restore for them.
 */
function partitionSourceTags(
  sourceTags: Doc<'contactTags'>[],
  survivorTags: Doc<'contactTags'>[]
): { movedTagIds: Id<'contactTags'>[]; droppedTagIds: Id<'contactTags'>[] } {
  const open = new Set(
    survivorTags
      .filter((row) => row.endedAt === undefined)
      .map((row) => `${row.namespace}:${row.value}`)
  );
  const movedTagIds: Id<'contactTags'>[] = [];
  const droppedTagIds: Id<'contactTags'>[] = [];
  for (const row of sourceTags) {
    if (row.endedAt === undefined && open.has(`${row.namespace}:${row.value}`)) {
      droppedTagIds.push(row._id);
      continue;
    }
    movedTagIds.push(row._id);
    if (row.endedAt === undefined) open.add(`${row.namespace}:${row.value}`);
  }
  return { movedTagIds, droppedTagIds };
}

/** The account link moves only when the survivor has none. */
function movedRecords(
  source: Doc<'contacts'>,
  sourceRecords: ContactRecords,
  survivor: Doc<'contacts'>,
  survivorRecords: ContactRecords
): Doc<'contactMerges'>['moved'] {
  const { movedRoleIds, droppedRoleIds } = partitionSourceRoles(
    sourceRecords.roles,
    survivorRecords.roles
  );
  const { movedTagIds, droppedTagIds } = partitionSourceTags(
    sourceRecords.tags,
    survivorRecords.tags
  );
  return {
    applicationIds: sourceRecords.applications.map((row) => row._id),
    participantIds: sourceRecords.participants.map((row) => row._id),
    historyIds: sourceRecords.history.map((row) => row._id),
    jcFormIds: sourceRecords.jcForms.map((row) => row._id),
    buddyFormIds: sourceRecords.buddyForms.map((row) => row._id),
    candidateRowIds: [],
    roleIds: movedRoleIds,
    droppedRoleIds,
    tagIds: movedTagIds,
    droppedTagIds,
    userId:
      source.userId !== undefined && survivor.userId === undefined ? source.userId : undefined,
  };
}

function assertDifferentAccounts(source: Doc<'contacts'>, survivor: Doc<'contacts'>): void {
  if (source.userId && survivor.userId && source.userId !== survivor.userId) {
    throw referenceConflict('Both contacts have different accounts');
  }
}

async function assertNoSharedRotation(
  ctx: MutationCtx,
  sourceRecords: ContactRecords,
  survivorRecords: ContactRecords
): Promise<void> {
  const survivorRotationIds = new Set(survivorRecords.participants.map((row) => row.rotationId));
  const shared = sourceRecords.participants.find((row) => survivorRotationIds.has(row.rotationId));
  if (!shared) return;
  const rotation = await ctx.db.get('rotations', shared.rotationId);
  const label = rotation
    ? `${rotation.rotationYear} Rotation ${rotation.rotationQuarter}`
    : 'the same rotation';
  throw referenceConflict(`Both contacts are on ${label}`);
}

function assertNoOppositeFormRoles(
  sourceRecords: ContactRecords,
  survivorRecords: ContactRecords
): void {
  const sourceJc = new Set(sourceRecords.jcForms.map((row) => row._id));
  const sourceBuddy = new Set(sourceRecords.buddyForms.map((row) => row._id));
  const clash =
    survivorRecords.buddyForms.some((row) => sourceJc.has(row._id)) ||
    survivorRecords.jcForms.some((row) => sourceBuddy.has(row._id));
  if (clash) throw referenceConflict('Both contacts hold opposite roles on the same review form');
}

/** Point every record the source holds at the survivor. */
// fallow-ignore-next-line complexity
async function moveSourceRecords(
  ctx: MutationCtx,
  records: ContactRecords,
  moved: Doc<'contactMerges'>['moved'],
  survivorId: Id<'contacts'>
): Promise<void> {
  for (const row of records.applications) {
    await ctx.db.patch('jcepApplications', row._id, { contactId: survivorId });
  }
  for (const row of records.participants) {
    await ctx.db.patch('rotationParticipants', row._id, { contactId: survivorId });
  }
  for (const row of records.history) {
    await ctx.db.patch('contactRotationHistory', row._id, { contactId: survivorId });
  }
  for (const row of records.jcForms) {
    await ctx.db.patch('reviewForms', row._id, { juniorCommanderContactId: survivorId });
  }
  for (const row of records.buddyForms) {
    await ctx.db.patch('reviewForms', row._id, { buddyContactId: survivorId });
  }
  for (const id of moved.roleIds) {
    await ctx.db.patch('contactRoles', id, { contactId: survivorId });
  }
  for (const id of moved.tagIds ?? []) {
    await ctx.db.patch('contactTags', id, { contactId: survivorId });
  }
}

async function moveAccountLink(
  ctx: MutationCtx,
  survivor: Doc<'contacts'>,
  moved: Doc<'contactMerges'>['moved'],
  now: number
): Promise<void> {
  if (moved.userId === undefined) return;
  await ctx.db.patch('contacts', survivor._id, { userId: moved.userId, updatedAt: now });
}

async function retireSource(
  ctx: MutationCtx,
  source: Doc<'contacts'>,
  survivor: Doc<'contacts'>,
  now: number
): Promise<void> {
  await ctx.db.patch('contacts', source._id, {
    status: 'merged',
    mergedIntoContactId: survivor._id,
    userId: undefined,
    updatedAt: now,
  });
}

async function insertMergeRecord(
  ctx: MutationCtx,
  input: {
    source: Doc<'contacts'>;
    survivor: Doc<'contacts'>;
    moved: Doc<'contactMerges'>['moved'];
    mergedBy: Id<'users'>;
    now: number;
  }
): Promise<Id<'contactMerges'>> {
  return await ctx.db.insert('contactMerges', {
    sourceContactId: input.source._id,
    survivorContactId: input.survivor._id,
    status: 'merged',
    sourceStatusBefore: input.source.status === 'archived' ? 'archived' : 'active',
    moved: input.moved,
    mergedAt: input.now,
    mergedBy: input.mergedBy,
  });
}

async function writeMergeAudit(
  ctx: MutationCtx,
  source: Doc<'contacts'>,
  survivor: Doc<'contacts'>,
  userId: Id<'users'>,
  mergeId: Id<'contactMerges'>
): Promise<void> {
  await appendAudit(ctx, {
    contactId: survivor._id,
    action: 'merge',
    actor: { kind: 'user', userId },
    changes: [{ field: 'mergedFrom', before: null, after: source.memberId }],
    relatedId: String(mergeId),
  });
  await appendAudit(ctx, {
    contactId: source._id,
    action: 'merge',
    actor: { kind: 'user', userId },
    changes: [
      { field: 'status', before: source.status, after: 'merged' },
      { field: 'mergedInto', before: null, after: survivor.memberId },
    ],
    relatedId: String(mergeId),
  });
}

/**
 * Merge the source contact into the survivor.
 *
 * Every check runs before the first write, so a refused merge changes nothing. The survivor
 * keeps its member ID; the source becomes `merged` and its ID is retired for ever.
 */
export const mergeContacts = mutation({
  args: { ...SessionIdArg, source: v.string(), survivor: v.string() },
  handler: async (
    ctx,
    args
  ): Promise<{
    mergeId: Id<'contactMerges'>;
    survivorMemberId: string;
    retiredMemberId: string;
  }> => {
    const user = await requireDirectoryUser(ctx, args);
    const source = await requireContact(ctx, args.source);
    const survivor = await requireContact(ctx, args.survivor);
    assertMergeAllowed(source, survivor);

    const sourceRecords = await loadRecords(ctx, source._id);
    const survivorRecords = await loadRecords(ctx, survivor._id);
    assertMergeSize(sourceRecords, survivorRecords);
    await assertMergeCompatible(ctx, source, survivor, sourceRecords, survivorRecords);

    const now = Date.now();
    const moved = movedRecords(source, sourceRecords, survivor, survivorRecords);

    await moveSourceRecords(ctx, sourceRecords, moved, survivor._id);
    await moveAccountLink(ctx, survivor, moved, now);
    await retireSource(ctx, source, survivor, now);
    await recomputeStage(ctx, survivor._id);
    await recomputeStage(ctx, source._id);

    const mergeId = await insertMergeRecord(ctx, {
      source,
      survivor,
      moved,
      mergedBy: user._id,
      now,
    });
    await markPairMerged(ctx, source._id, survivor._id, user._id, now);
    await writeMergeAudit(ctx, source, survivor, user._id, mergeId);

    return {
      mergeId,
      survivorMemberId: survivor.memberId,
      retiredMemberId: source.memberId,
    };
  },
});

/** Return one moved row to the source only while it still points at the survivor. */
// fallow-ignore-next-line complexity
async function restoreMovedRecords(
  ctx: MutationCtx,
  moved: Doc<'contactMerges'>['moved'],
  survivorId: Id<'contacts'>,
  sourceId: Id<'contacts'>
): Promise<void> {
  for (const id of moved.applicationIds) {
    const row = await ctx.db.get('jcepApplications', id);
    if (row?.contactId === survivorId) {
      await ctx.db.patch('jcepApplications', id, { contactId: sourceId });
    }
  }
  for (const id of moved.participantIds) {
    const row = await ctx.db.get('rotationParticipants', id);
    if (row?.contactId === survivorId) {
      await ctx.db.patch('rotationParticipants', id, { contactId: sourceId });
    }
  }
  for (const id of moved.historyIds) {
    const row = await ctx.db.get('contactRotationHistory', id);
    if (row?.contactId === survivorId) {
      await ctx.db.patch('contactRotationHistory', id, { contactId: sourceId });
    }
  }
  for (const id of moved.jcFormIds) {
    const row = await ctx.db.get('reviewForms', id);
    if (row?.juniorCommanderContactId === survivorId) {
      await ctx.db.patch('reviewForms', id, { juniorCommanderContactId: sourceId });
    }
  }
  for (const id of moved.buddyFormIds) {
    const row = await ctx.db.get('reviewForms', id);
    if (row?.buddyContactId === survivorId) {
      await ctx.db.patch('reviewForms', id, { buddyContactId: sourceId });
    }
  }
  for (const id of moved.candidateRowIds) {
    const row = await ctx.db.get('programmeCandidates', id);
    if (row?.contactId === survivorId) {
      await ctx.db.patch('programmeCandidates', id, { contactId: sourceId });
    }
  }
  for (const id of moved.roleIds) {
    const row = await ctx.db.get('contactRoles', id);
    if (row?.contactId === survivorId) {
      await ctx.db.patch('contactRoles', id, { contactId: sourceId });
    }
  }
  for (const id of moved.tagIds ?? []) {
    const row = await ctx.db.get('contactTags', id);
    if (row?.contactId === survivorId) {
      await ctx.db.patch('contactTags', id, { contactId: sourceId });
    }
  }
}

async function restoreAccountLink(
  ctx: MutationCtx,
  moved: Doc<'contactMerges'>['moved'],
  survivor: Doc<'contacts'>,
  sourceId: Id<'contacts'>,
  now: number
): Promise<void> {
  if (moved.userId === undefined || survivor.userId !== moved.userId) return;
  await ctx.db.patch('contacts', survivor._id, { userId: undefined, updatedAt: now });
  await ctx.db.patch('contacts', sourceId, { userId: moved.userId, updatedAt: now });
}

function requireOpenMerge(merge: Doc<'contactMerges'> | null): Doc<'contactMerges'> {
  if (!merge) throw referenceRowNotFound('Merge not found');
  if (merge.status !== 'merged') throw invalidReferenceInput('Merge is already undone');
  return merge;
}

async function requireSurvivor(
  ctx: MutationCtx,
  merge: Doc<'contactMerges'>
): Promise<Doc<'contacts'>> {
  const survivor = await ctx.db.get('contacts', merge.survivorContactId);
  if (!survivor) throw referenceRowNotFound('Survivor contact not found');
  if (survivor.status === 'merged') throw referenceConflict('Undo the later merge first');
  return survivor;
}

async function requireMergeSource(
  ctx: MutationCtx,
  merge: Doc<'contactMerges'>
): Promise<Doc<'contacts'>> {
  const source = await ctx.db.get('contacts', merge.sourceContactId);
  if (!source) throw referenceRowNotFound('Source contact not found');
  return source;
}

async function writeUnmergeAudit(
  ctx: MutationCtx,
  source: Doc<'contacts'>,
  survivor: Doc<'contacts'>,
  userId: Id<'users'>,
  merge: Doc<'contactMerges'>
): Promise<void> {
  await appendAudit(ctx, {
    contactId: source._id,
    action: 'unmerge',
    actor: { kind: 'user', userId },
    changes: [{ field: 'status', before: 'merged', after: merge.sourceStatusBefore }],
    relatedId: String(merge._id),
  });
  await appendAudit(ctx, {
    contactId: survivor._id,
    action: 'unmerge',
    actor: { kind: 'user', userId },
    changes: [{ field: 'mergedFrom', before: source.memberId, after: null }],
    relatedId: String(merge._id),
  });
}

/**
 * Undo one merge.
 *
 * Each moved row returns to the source only while it still points at the survivor. The
 * survivor's stage and the source's stage are recomputed from the role rows.
 */
export const unmergeContacts = mutation({
  args: { ...SessionIdArg, mergeId: v.id('contactMerges') },
  handler: async (ctx, args): Promise<{ sourceMemberId: string }> => {
    const user = await requireDirectoryUser(ctx, args);
    const merge = requireOpenMerge(await ctx.db.get('contactMerges', args.mergeId));
    const survivor = await requireSurvivor(ctx, merge);
    const source = await requireMergeSource(ctx, merge);

    const now = Date.now();
    await restoreMovedRecords(ctx, merge.moved, survivor._id, source._id);
    await restoreAccountLink(ctx, merge.moved, survivor, source._id, now);
    await ctx.db.patch('contacts', source._id, {
      status: merge.sourceStatusBefore,
      mergedIntoContactId: undefined,
      updatedAt: now,
    });
    await recomputeStage(ctx, survivor._id);
    await recomputeStage(ctx, source._id);
    await reopenPairSuggestions(ctx, source._id, survivor._id);

    await ctx.db.patch('contactMerges', merge._id, {
      status: 'undone',
      undoneAt: now,
      undoneBy: user._id,
    });
    await writeUnmergeAudit(ctx, source, survivor, user._id, merge);

    return { sourceMemberId: source.memberId };
  },
});

/** Dismiss both directions of a pair. Returns the number of open rows it changed. */
async function dismissPair(
  ctx: MutationCtx,
  left: Id<'contacts'>,
  right: Id<'contacts'>,
  userId: Id<'users'>,
  at: number
): Promise<number> {
  let changed = 0;
  for (const [contactId, matchedContactId] of pairDirections(left, right)) {
    const row = await findPairSuggestion(ctx, contactId, matchedContactId);
    if (!row || row.status !== 'open') continue;
    await ctx.db.patch('contactDuplicateSuggestions', row._id, {
      status: 'dismissed',
      resolvedAt: at,
      resolvedBy: userId,
    });
    changed += 1;
  }
  return changed;
}

/**
 * One page of open duplicate hints.
 *
 * Both directions of a pair are stored. Keep the row whose contact id sorts below its match,
 * so a pair appears once and the choice is stable across pages.
 */
export const listDuplicateSuggestions = query({
  args: { ...SessionIdArg, paginationOpts: paginationOptsValidator },
  handler: async (ctx, args): Promise<PaginationResult<DuplicateSuggestionView>> => {
    await requireDirectoryUser(ctx, args);
    const page = await paginateReferencePage(
      ctx.db
        .query('contactDuplicateSuggestions')
        .withIndex('by_status', (q) => q.eq('status', 'open')),
      args.paginationOpts
    );

    const items: DuplicateSuggestionView[] = [];
    for (const row of page.page) {
      const view = await toSuggestionView(ctx, row);
      if (view !== null) items.push(view);
    }
    return { ...page, page: items };
  },
});

/** Keep one direction per pair and drop hints whose contacts are gone or merged. */
async function toSuggestionView(
  ctx: QueryCtx,
  row: Doc<'contactDuplicateSuggestions'>
): Promise<DuplicateSuggestionView | null> {
  if (!keepsDirection(row)) return null;
  const pair = await loadContactPair(ctx, row);
  if (pair === null) return null;
  if (isEitherMerged(pair.contact, pair.matched)) return null;
  return {
    suggestionId: row._id,
    reasons: row.reasons,
    createdAt: row.createdAt,
    contact: await toListRow(ctx, pair.contact),
    matchedContact: await toListRow(ctx, pair.matched),
  };
}

/** The lower id is the row that survives de-duplication; the order is stable across pages. */
function keepsDirection(row: Doc<'contactDuplicateSuggestions'>): boolean {
  return String(row.contactId) < String(row.matchedContactId);
}

async function loadContactPair(
  ctx: QueryCtx,
  row: Doc<'contactDuplicateSuggestions'>
): Promise<{ contact: Doc<'contacts'>; matched: Doc<'contacts'> } | null> {
  const contact = await ctx.db.get('contacts', row.contactId);
  if (!contact) return null;
  const matched = await ctx.db.get('contacts', row.matchedContactId);
  if (!matched) return null;
  return { contact, matched };
}

function isEitherMerged(contact: Doc<'contacts'>, matched: Doc<'contacts'>): boolean {
  return contact.status === 'merged' || matched.status === 'merged';
}

/** Dismiss a hint pair in both directions. The contacts and their records are unchanged. */
export const dismissDuplicateSuggestion = mutation({
  args: { ...SessionIdArg, contact: v.string(), matchedContact: v.string() },
  handler: async (ctx, args): Promise<null> => {
    const user = await requireDirectoryUser(ctx, args);
    const contact = await requireContact(ctx, args.contact);
    const matched = await requireContact(ctx, args.matchedContact);
    if (contact._id === matched._id) {
      throw invalidReferenceInput('A contact cannot duplicate itself');
    }

    const changed = await dismissPair(ctx, contact._id, matched._id, user._id, Date.now());
    if (changed === 0) throw referenceRowNotFound('Duplicate hint not found');

    await appendAudit(ctx, {
      contactId: contact._id,
      action: 'duplicate_dismiss',
      actor: { kind: 'user', userId: user._id },
      changes: [{ field: 'duplicate', before: 'open', after: 'dismissed' }],
      relatedId: String(matched._id),
    });
    return null;
  },
});
