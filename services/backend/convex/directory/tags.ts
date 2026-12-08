/**
 * Public contact-tag functions.
 *
 * Every function requires a session and `directory:manage`. Validation lives in
 * `application/directory/tags.ts`; writes and audit live in `./tagStore.ts`.
 * `listTagValues` returns active values only, newest first, capped at 48.
 */
import { v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import { requireDirectoryUser } from './contacts';
import { requireContact, requireAssignableContact } from './store';
import { addTag, removeTag } from './tagStore';
import {
  isRegisteredNamespace,
  parseTag,
  formatTag,
  type ParsedTag,
} from '../../application/directory/tags';
import type { Id } from '../_generated/dataModel';
import { mutation, query } from '../_generated/server';
import { invalidReferenceInput } from '../utils/referenceWrites';

export const MAX_TAG_VALUES = 48;

export const listTagValues = query({
  args: { ...SessionIdArg, namespace: v.string() },
  handler: async (ctx, args): Promise<string[]> => {
    await requireDirectoryUser(ctx, args);
    if (!isRegisteredNamespace(args.namespace))
      throw invalidReferenceInput('Unknown tag namespace');
    const namespace = args.namespace;
    const values: string[] = [];
    let boundary: string | null = null;
    let steps = 0;
    while (values.length < MAX_TAG_VALUES && steps < MAX_TAG_VALUES * 2) {
      const probe = await ctx.db
        .query('contactTags')
        .withIndex('by_namespace_value_active', (q) =>
          boundary === null
            ? q.eq('namespace', namespace)
            : q.eq('namespace', namespace).lt('value', boundary)
        )
        .order('desc')
        .take(1);
      steps += 1;
      const row = probe[0];
      if (row === undefined) break;
      const active = await ctx.db
        .query('contactTags')
        .withIndex('by_namespace_value_active', (q) =>
          q.eq('namespace', namespace).eq('value', row.value).eq('endedAt', undefined)
        )
        .first();
      steps += 1;
      if (active !== null) values.push(row.value);
      boundary = row.value;
    }
    // Values inside a namespace sort lexicographically; jcep_batch values are four digits,
    // so this is numeric order.
    return values;
  },
});

export const addContactTag = mutation({
  args: { ...SessionIdArg, contact: v.string(), tag: v.string() },
  handler: async (
    ctx,
    args
  ): Promise<{
    contactId: Id<'contacts'>;
    memberId: string;
    tag: string;
    changed: boolean;
  }> => {
    const user = await requireDirectoryUser(ctx, args);
    const contact = await requireAssignableContact(ctx, args.contact);
    const tag = parseTagOrThrow(args.tag);
    const changed = await addTag(ctx, contact._id, tag, {
      actor: { kind: 'user', userId: user._id },
    });
    return { contactId: contact._id, memberId: contact.memberId, tag: formatTag(tag), changed };
  },
});

export const removeContactTag = mutation({
  args: { ...SessionIdArg, contact: v.string(), tag: v.string() },
  handler: async (
    ctx,
    args
  ): Promise<{
    contactId: Id<'contacts'>;
    memberId: string;
    tag: string;
    changed: boolean;
  }> => {
    const user = await requireDirectoryUser(ctx, args);
    const contact = await requireContact(ctx, args.contact);
    if (contact.status === 'merged') throw invalidReferenceInput('Contact was merged');
    const tag = parseTagOrThrow(args.tag);
    const changed = await removeTag(ctx, contact._id, tag, {
      actor: { kind: 'user', userId: user._id },
    });
    return { contactId: contact._id, memberId: contact.memberId, tag: formatTag(tag), changed };
  },
});

/** One place that turns the registry's `RangeError` into the typed `INVALID_INPUT`. */
export function parseTagOrThrow(input: string): ParsedTag {
  try {
    return parseTag(input);
  } catch {
    throw invalidReferenceInput('Invalid tag');
  }
}
