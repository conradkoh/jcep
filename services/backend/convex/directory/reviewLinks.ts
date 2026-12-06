/**
 * Review-form contact queue and manual link mutation.
 *
 * The queue is read-only: it lists forms that miss a contact link and suggests contacts by
 * exact normalised name. `linkReviewFormContact` writes one link and audits both contacts.
 * Linking never changes names, tokens or user IDs.
 */
import { v } from 'convex/values';
import type { SessionId } from 'convex-helpers/server/sessions';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import { appendAudit, requireAssignableContact } from './store';
import {
  DIRECTORY_MANAGE_PERMISSION,
  requireAuthenticatedPermission,
} from '../../application/auth';
import { normalizeName } from '../../application/directory/contract';
import { getAuthUser } from '../../modules/auth/session';
import type { Doc, Id } from '../_generated/dataModel';
import { mutation, query } from '../_generated/server';
import type { QueryCtx } from '../_generated/server';
import {
  invalidReferenceInput,
  referenceConflict,
  referenceRowNotFound,
} from '../utils/referenceWrites';

/** Each queue read stops after this many forms. */
const QUEUE_LIMIT = 500;
/** Exact-name lookups stop after this many contacts. */
const NAME_SUGGESTION_LIMIT = 10;
/** The rotation history read stops after this many rows. */
const HISTORY_LIMIT = 500;

export interface ContactSuggestion {
  contactId: Id<'contacts'>;
  memberId: string;
  displayName: string;
  stage: Doc<'contacts'>['stage'];
  source: 'participant' | 'name';
  onRotation: boolean;
}

export interface ReviewFormQueueItem {
  formId: Id<'reviewForms'>;
  year: number;
  rotationNumber: number;
  juniorCommanderName: string;
  buddyName: string;
  juniorCommanderContactId: Id<'contacts'> | null;
  buddyContactId: Id<'contacts'> | null;
  /** Member ID of the linked Junior Commander contact. Null when unlinked or the row is gone. */
  juniorCommanderMemberId: string | null;
  /** Member ID of the linked buddy contact. Null when unlinked or the row is gone. */
  buddyMemberId: string | null;
  juniorCommanderSuggestions: ContactSuggestion[];
  buddySuggestions: ContactSuggestion[];
}

type DirectoryCtx = Parameters<typeof getAuthUser>[0];

/** Load each linked contact once per queue read. A missing row stays null. */
async function linkedMemberId(
  ctx: QueryCtx,
  cache: Map<Id<'contacts'>, string>,
  contactId: Id<'contacts'> | undefined
): Promise<string | null> {
  if (contactId === undefined) return null;
  const cached = cache.get(contactId);
  if (cached !== undefined) return cached;
  const contact = await ctx.db.get('contacts', contactId);
  if (contact === null) return null;
  cache.set(contactId, contact.memberId);
  return contact.memberId;
}

/** Every function here starts with the directory permission, like `directory/contacts.ts`. */
async function requireDirectoryUser(ctx: DirectoryCtx, args: { sessionId: SessionId }) {
  const user = await getAuthUser(ctx, args);
  requireAuthenticatedPermission(user, DIRECTORY_MANAGE_PERMISSION);
  return user;
}

function suggestionFor(
  contact: Doc<'contacts'>,
  source: ContactSuggestion['source']
): ContactSuggestion {
  return {
    contactId: contact._id,
    memberId: contact.memberId,
    displayName: contact.displayName,
    stage: contact.stage,
    source,
    onRotation: false,
  };
}

/** Contacts whose normalised name equals the typed name. Only active contacts are suggested. */
async function nameSuggestions(
  ctx: QueryCtx,
  name: string,
  stage: Doc<'contacts'>['stage'] | undefined
): Promise<ContactSuggestion[]> {
  const rows = await ctx.db
    .query('contacts')
    .withIndex('by_name_key', (q) => q.eq('nameKey', normalizeName(name)))
    .take(NAME_SUGGESTION_LIMIT);
  return rows
    .filter((contact) => contact.status === 'active')
    .filter((contact) => stage === undefined || contact.stage === stage)
    .map((contact) => suggestionFor(contact, 'name'));
}

/** The participant contact that proves the Junior Commander identity, when one exists. */
async function participantSuggestion(
  ctx: QueryCtx,
  form: Doc<'reviewForms'>
): Promise<ContactSuggestion | null> {
  if (form.rotationParticipantId === undefined) return null;
  const participant = await ctx.db.get('rotationParticipants', form.rotationParticipantId);
  if (!participant?.contactId) return null;
  const contact = await ctx.db.get('contacts', participant.contactId);
  return contact === null ? null : suggestionFor(contact, 'participant');
}

/** Contact IDs with an open or closed history row on one rotation. Cached per rotation. */
async function rotationContactIds(
  ctx: QueryCtx,
  rotationId: Id<'rotations'>,
  cache: Map<Id<'rotations'>, Set<string>>
): Promise<Set<string>> {
  const cached = cache.get(rotationId);
  if (cached) return cached;
  const rows = await ctx.db
    .query('contactRotationHistory')
    .withIndex('by_rotation', (q) => q.eq('rotationId', rotationId))
    .take(HISTORY_LIMIT);
  const ids = new Set(rows.map((row) => String(row.contactId)));
  cache.set(rotationId, ids);
  return ids;
}

function markOnRotation(
  suggestions: ContactSuggestion[],
  contactIds: Set<string> | null
): ContactSuggestion[] {
  if (contactIds === null) return suggestions.map((item) => ({ ...item, onRotation: false }));
  return suggestions.map((item) => ({
    ...item,
    onRotation: contactIds.has(String(item.contactId)),
  }));
}

async function juniorCommanderSuggestions(
  ctx: QueryCtx,
  form: Doc<'reviewForms'>
): Promise<ContactSuggestion[]> {
  const participant = await participantSuggestion(ctx, form);
  const byName = await nameSuggestions(ctx, form.juniorCommanderName, undefined);
  const deduped = byName.filter((item) => item.contactId !== participant?.contactId);
  return participant === null ? deduped : [participant, ...deduped];
}

/**
 * List active forms for one year that miss at least one contact link. Each item carries
 * suggestions only for the missing side. Sorted by rotation number, then JC name.
 */
export const listReviewFormContactQueue = query({
  args: { ...SessionIdArg, year: v.number() },
  handler: async (ctx, args): Promise<{ items: ReviewFormQueueItem[]; truncated: boolean }> => {
    await requireDirectoryUser(ctx, args);
    const rows = await ctx.db
      .query('reviewForms')
      .withIndex('by_rotation_year', (q) => q.eq('rotationYear', args.year))
      .take(QUEUE_LIMIT + 1);
    const truncated = rows.length > QUEUE_LIMIT;
    const historyCache = new Map<Id<'rotations'>, Set<string>>();
    const memberIdCache = new Map<Id<'contacts'>, string>();
    const items: ReviewFormQueueItem[] = [];

    for (const form of rows.slice(0, QUEUE_LIMIT)) {
      if (form.archivedAt != null) continue;
      const hasJc = form.juniorCommanderContactId !== undefined;
      const hasBuddy = form.buddyContactId !== undefined;
      if (hasJc && hasBuddy) continue;

      const rotationContacts =
        form.rotationId === undefined
          ? null
          : await rotationContactIds(ctx, form.rotationId, historyCache);

      items.push({
        formId: form._id,
        year: form.rotationYear,
        rotationNumber: form.rotationNumber,
        juniorCommanderName: form.juniorCommanderName,
        buddyName: form.buddyName,
        juniorCommanderContactId: form.juniorCommanderContactId ?? null,
        buddyContactId: form.buddyContactId ?? null,
        juniorCommanderMemberId: await linkedMemberId(
          ctx,
          memberIdCache,
          form.juniorCommanderContactId
        ),
        buddyMemberId: await linkedMemberId(ctx, memberIdCache, form.buddyContactId),
        juniorCommanderSuggestions: hasJc
          ? []
          : markOnRotation(await juniorCommanderSuggestions(ctx, form), rotationContacts),
        buddySuggestions: hasBuddy
          ? []
          : markOnRotation(
              await nameSuggestions(ctx, form.buddyName, 'commander'),
              rotationContacts
            ),
      });
    }

    items.sort(
      (a, b) =>
        a.rotationNumber - b.rotationNumber ||
        a.juniorCommanderName.localeCompare(b.juniorCommanderName)
    );
    return { items, truncated };
  },
});

/**
 * Link one contact to one side of a form. The caller must pass the link state it saw, so a
 * concurrent link is a CONFLICT rather than a silent overwrite.
 */
export const linkReviewFormContact = mutation({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
    role: v.union(v.literal('jc'), v.literal('buddy')),
    contact: v.string(),
    expectedContactId: v.union(v.id('contacts'), v.null()),
  },
  handler: async (ctx, args): Promise<{ formId: Id<'reviewForms'> }> => {
    const user = await requireDirectoryUser(ctx, args);
    const contact = await requireAssignableContact(ctx, args.contact);
    if (args.role === 'buddy' && contact.stage !== 'commander') {
      throw invalidReferenceInput('Buddy must be a commander contact');
    }

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) throw referenceRowNotFound('Review form not found');

    const current = args.role === 'jc' ? form.juniorCommanderContactId : form.buddyContactId;
    if ((current ?? null) !== args.expectedContactId) {
      throw referenceConflict('Form link changed');
    }

    if (args.role === 'jc') {
      await ctx.db.patch('reviewForms', args.formId, {
        juniorCommanderContactId: contact._id,
      });
    } else {
      await ctx.db.patch('reviewForms', args.formId, { buddyContactId: contact._id });
    }

    const changes = [
      {
        field: args.role === 'jc' ? 'juniorCommanderFormLink' : 'buddyFormLink',
        before: current === undefined ? null : String(current),
        after: String(contact._id),
      },
    ];
    const actor = { kind: 'user' as const, userId: user._id };
    await appendAudit(ctx, {
      contactId: contact._id,
      action: 'link_review_form',
      actor,
      changes,
      relatedId: String(form._id),
    });
    if (current !== undefined && current !== contact._id) {
      await appendAudit(ctx, {
        contactId: current,
        action: 'link_review_form',
        actor,
        changes,
        relatedId: String(form._id),
      });
    }

    return { formId: form._id };
  },
});
