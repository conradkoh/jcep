/**
 * Transactional helpers for contact tags.
 *
 * The invariants this module holds: at most one active row per (contact, namespace, value);
 * a removed row stays as history; a contact holds at most `MAX_ACTIVE_TAGS` active rows;
 * a tag never changes a role, a stage or a permission.
 *
 * `addTag` and `removeTag` write one `tag_add` or `tag_remove` audit entry unless the caller
 * passes `audit: false`. Migration and move callers pass it: a migration must not bury the
 * real history, and a merge moves rows without a tag change.
 *
 * Two concurrent adds of one tag both read the same active range, so Convex optimistic
 * concurrency retries the loser, which then sees the row. No unique index is needed.
 * It also owns parseTagOrThrow, the one place that turns a registry RangeError into INVALID_INPUT.
 */
import { appendAudit, type AuditActor } from './store';
import { formatTag, parseTag, type ParsedTag } from '../../application/directory/tags';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { invalidReferenceInput } from '../utils/referenceWrites';

export const MAX_ACTIVE_TAGS = 100;
/** Rows read for one contact's history. A contact holds 100 active rows and bounded history. */
export const TAG_HISTORY_LIMIT = 200;

/**
 * One place that turns the registry's `RangeError` into the typed `INVALID_INPUT`.
 * It lives here, not in the `directory/tags.ts` function module: `contacts.ts` needs it, and a
 * function module that imports a function module that imports it back is a cycle.
 */
export function parseTagOrThrow(input: string): ParsedTag {
  try {
    return parseTag(input);
  } catch {
    throw invalidReferenceInput('Invalid tag');
  }
}

export interface TagHistoryRow {
  namespace: string;
  value: string;
  startedAt: number;
  endedAt: number | null;
}

export interface AddTagMeta {
  actor: AuditActor;
  startedAt?: number;
  startedBy?: Id<'users'>;
  /** Set only by the migration: records a span that is already closed in one insert. */
  endedAt?: number;
  endedBy?: Id<'users'>;
  /** Defaults to true. The migration and merge callers pass false. */
  audit?: boolean;
}

export async function addTag(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  tag: ParsedTag,
  meta: AddTagMeta
): Promise<boolean> {
  const open = await activeRow(ctx, contactId, tag);
  if (open !== null && meta.endedAt === undefined) return false;

  if (meta.endedAt === undefined) {
    const active = await ctx.db
      .query('contactTags')
      .withIndex('by_contact_active', (q) => q.eq('contactId', contactId).eq('endedAt', undefined))
      .take(MAX_ACTIVE_TAGS + 1);
    if (active.length >= MAX_ACTIVE_TAGS) throw invalidReferenceInput('Too many tags');
  }

  await ctx.db.insert('contactTags', {
    contactId,
    namespace: tag.namespace,
    value: tag.value,
    startedAt: meta.startedAt ?? Date.now(),
    startedBy: meta.startedBy,
    endedAt: meta.endedAt,
    endedBy: meta.endedBy,
  });

  if (meta.audit !== false && meta.endedAt === undefined) {
    await appendAudit(ctx, {
      contactId,
      action: 'tag_add',
      actor: meta.actor,
      changes: [{ field: 'tag', before: null, after: formatTag(tag) }],
    });
  }
  return true;
}

export interface RemoveTagMeta {
  actor: AuditActor;
  endedAt?: number;
  audit?: boolean;
}

export async function removeTag(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  tag: ParsedTag,
  meta: RemoveTagMeta
): Promise<boolean> {
  const open = await activeRow(ctx, contactId, tag);
  if (open === null) return false;

  await ctx.db.patch('contactTags', open._id, {
    endedAt: meta.endedAt ?? Date.now(),
    endedBy: meta.actor.kind === 'system' ? undefined : (meta.actor.userId ?? undefined),
  });

  if (meta.audit !== false) {
    await appendAudit(ctx, {
      contactId,
      action: 'tag_remove',
      actor: meta.actor,
      changes: [{ field: 'tag', before: formatTag(tag), after: null }],
    });
  }
  return true;
}

/** Replace the active set of one namespace. Ends what is gone, then adds what is new. */
export async function replaceActiveTags(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  namespace: string,
  values: readonly string[],
  actor: AuditActor
): Promise<{ added: string[]; removed: string[] }> {
  const rows = await ctx.db
    .query('contactTags')
    .withIndex('by_contact_active', (q) =>
      q.eq('contactId', contactId).eq('endedAt', undefined).eq('namespace', namespace)
    )
    .take(MAX_ACTIVE_TAGS);
  const current = new Set(rows.map((row) => row.value));
  const requested = new Set(values);

  const removed: string[] = [];
  for (const value of [...current].sort()) {
    if (!requested.has(value)) {
      await removeTag(ctx, contactId, { namespace, value }, { actor });
      removed.push(value);
    }
  }
  const added: string[] = [];
  for (const value of [...requested].sort()) {
    if (!current.has(value)) {
      await addTag(ctx, contactId, { namespace, value }, { actor });
      added.push(value);
    }
  }
  return { added, removed };
}

/** Active tags as `ns:value`, sorted. One bounded read. */
export async function readActiveTags(
  ctx: QueryCtx | MutationCtx,
  contactId: Id<'contacts'>
): Promise<string[]> {
  const rows = await ctx.db
    .query('contactTags')
    .withIndex('by_contact_active', (q) => q.eq('contactId', contactId).eq('endedAt', undefined))
    .take(MAX_ACTIVE_TAGS);
  return rows.map((row) => formatTag({ namespace: row.namespace, value: row.value })).sort();
}

/** Active and removed rows, active first, then the newest removal first. One bounded read. */
export async function readTagHistory(
  ctx: QueryCtx | MutationCtx,
  contactId: Id<'contacts'>
): Promise<TagHistoryRow[]> {
  const rows = await ctx.db
    .query('contactTags')
    .withIndex('by_contact_active', (q) => q.eq('contactId', contactId))
    .take(TAG_HISTORY_LIMIT);
  return rows
    .map((row) => ({
      namespace: row.namespace,
      value: row.value,
      startedAt: row.startedAt,
      endedAt: row.endedAt ?? null,
    }))
    .sort(compareHistory);
}

/** Active rows first, then the newest removal first. */
function compareHistory(left: TagHistoryRow, right: TagHistoryRow): number {
  if (left.endedAt === null) {
    if (right.endedAt === null) {
      const byNamespace = left.namespace.localeCompare(right.namespace);
      return byNamespace !== 0 ? byNamespace : left.value.localeCompare(right.value);
    }
    return -1;
  }
  if (right.endedAt === null) return 1;
  return right.endedAt - left.endedAt;
}

async function activeRow(
  ctx: QueryCtx | MutationCtx,
  contactId: Id<'contacts'>,
  tag: ParsedTag
): Promise<Doc<'contactTags'> | null> {
  return await ctx.db
    .query('contactTags')
    .withIndex('by_contact_active', (q) =>
      q
        .eq('contactId', contactId)
        .eq('endedAt', undefined)
        .eq('namespace', tag.namespace)
        .eq('value', tag.value)
    )
    .first();
}
