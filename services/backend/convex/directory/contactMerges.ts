/**
 * Merge-history projection for the contact directory.
 *
 * A contact appears in a merge either as the retired source or as the survivor. This module
 * reads both directions so the person record and every later reader report the same rows in
 * the same order.
 *
 * It exports no Convex functions and performs no permission checks: callers guard first.
 */
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

/** Merges listed per contact. A contact cannot realistically merge more often. */
const MERGES_PER_CONTACT = 50;

export interface ContactMergeRow {
  mergeId: Id<'contactMerges'>;
  sourceMemberId: string;
  survivorMemberId: string;
  status: Doc<'contactMerges'>['status'];
  mergedAt: number;
  undoneAt: number | null;
}

/**
 * Every merge where the contact is the source or the survivor, newest first.
 *
 * Reads `by_source` and `by_survivor`, takes at most 50 rows per direction, and drops a row
 * whose counterpart contact is missing. Contacts are never deleted, so the drop never fires
 * in practice.
 */
export async function listContactMergeRows(
  ctx: QueryCtx,
  contactId: Id<'contacts'>
): Promise<ContactMergeRow[]> {
  const asSource = await ctx.db
    .query('contactMerges')
    .withIndex('by_source', (q) => q.eq('sourceContactId', contactId))
    .take(MERGES_PER_CONTACT);
  const asSurvivor = await ctx.db
    .query('contactMerges')
    .withIndex('by_survivor', (q) => q.eq('survivorContactId', contactId))
    .take(MERGES_PER_CONTACT);

  const unique = uniqueMergeRows(asSource, asSurvivor);
  const memberIds = await loadMemberIds(ctx, unique.values());
  const rows = [...unique.values()]
    .map((row) => toContactMergeRow(row, memberIds))
    .filter((row): row is ContactMergeRow => row !== null);
  return rows.sort((a, b) => b.mergedAt - a.mergedAt);
}

/** A merge can appear in both directions only when a contact merged into itself, which cannot happen. */
function uniqueMergeRows(
  asSource: Doc<'contactMerges'>[],
  asSurvivor: Doc<'contactMerges'>[]
): Map<Id<'contactMerges'>, Doc<'contactMerges'>> {
  const unique = new Map<Id<'contactMerges'>, Doc<'contactMerges'>>();
  for (const row of [...asSource, ...asSurvivor]) unique.set(row._id, row);
  return unique;
}

/** One lookup per distinct contact; a missing contact stays absent from the map. */
async function loadMemberIds(
  ctx: QueryCtx,
  rows: Iterable<Doc<'contactMerges'>>
): Promise<Map<Id<'contacts'>, string>> {
  const memberIds = new Map<Id<'contacts'>, string>();
  for (const row of rows) {
    await addMemberId(ctx, memberIds, row.sourceContactId);
    await addMemberId(ctx, memberIds, row.survivorContactId);
  }
  return memberIds;
}

async function addMemberId(
  ctx: QueryCtx,
  memberIds: Map<Id<'contacts'>, string>,
  contactId: Id<'contacts'>
): Promise<void> {
  if (memberIds.has(contactId)) return;
  const contact = await ctx.db.get('contacts', contactId);
  if (contact) memberIds.set(contactId, contact.memberId);
}

function toContactMergeRow(
  row: Doc<'contactMerges'>,
  memberIds: Map<Id<'contacts'>, string>
): ContactMergeRow | null {
  const sourceMemberId = memberIds.get(row.sourceContactId);
  const survivorMemberId = memberIds.get(row.survivorContactId);
  if (sourceMemberId === undefined || survivorMemberId === undefined) return null;
  return {
    mergeId: row._id,
    sourceMemberId,
    survivorMemberId,
    status: row.status,
    mergedAt: row.mergedAt,
    undoneAt: row.undoneAt ?? null,
  };
}
