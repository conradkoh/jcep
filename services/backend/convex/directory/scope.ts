/**
 * Scope sets for the contact list.
 *
 * A scope part is either "no restriction" (`ids === null`) or a bounded set of contact ids.
 * Parts intersect, so filter kinds combine with AND. The truncation flag travels with the set:
 * a caller reports it instead of pretending the result is complete.
 */
import type { ParsedTag } from '../../application/directory/tags';
import type { Id } from '../_generated/dataModel';
import type { QueryCtx, MutationCtx } from '../_generated/server';
import { invalidReferenceInput } from '../utils/referenceWrites';

export const SCOPE_LIMIT = 1000;

export interface ScopePart {
  ids: Set<Id<'contacts'>> | null;
  truncated: boolean;
}

export function noScope(): ScopePart {
  return { ids: null, truncated: false };
}

export function intersect(
  current: Set<Id<'contacts'>> | null,
  next: Set<Id<'contacts'>>
): Set<Id<'contacts'>> {
  return current === null ? next : new Set([...current].filter((id) => next.has(id)));
}

type ContactIdRows = { contactId: Id<'contacts'> }[];

/** Project a bounded set of rows that each carry a `contactId`. */
export async function contactIdScope(rowsPromise: Promise<ContactIdRows>): Promise<ScopePart> {
  const rows = await rowsPromise;
  return {
    ids: new Set(rows.slice(0, SCOPE_LIMIT).map((row) => row.contactId)),
    truncated: rows.length > SCOPE_LIMIT,
  };
}

export function parseOffset(cursor: string | null): number {
  if (cursor === null || cursor === '') return 0;
  if (!/^\d+$/.test(cursor)) throw invalidReferenceInput('Invalid page cursor');
  return Number(cursor);
}

/**
 * Contacts holding any of these active tags. Selected tags combine with OR, so the ids union.
 * Each read stops one row past the limit, so an overflow is visible in `truncated`.
 */
export async function tagScope(
  ctx: QueryCtx | MutationCtx,
  tags: readonly ParsedTag[]
): Promise<ScopePart> {
  if (tags.length === 0) return noScope();
  const ids = new Set<Id<'contacts'>>();
  let truncated = false;
  for (const tag of tags) {
    const rows = await ctx.db
      .query('contactTags')
      .withIndex('by_namespace_value_active', (q) =>
        q.eq('namespace', tag.namespace).eq('value', tag.value).eq('endedAt', undefined)
      )
      .take(SCOPE_LIMIT + 1);
    if (rows.length > SCOPE_LIMIT) truncated = true;
    for (const row of rows.slice(0, SCOPE_LIMIT)) ids.add(row.contactId);
  }
  return { ids, truncated };
}
