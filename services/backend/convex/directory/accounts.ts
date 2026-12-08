/**
 * Public account functions for the contact directory.
 *
 * These functions link an existing user account to a directory contact and let
 * an admin find an account before linking it. Linking and unlinking require
 * `directory:manage`; the lookup requires `directory:manage` too, so `users:list`
 * is never needed. The lookup is a read model: it returns no phone number and no
 * credential fields.
 *
 * Writes go through `./store`; every change appends exactly one audit row.
 */
import { ConvexError, v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import { listContactReviewForms } from './contactForms';
import { appendAudit, getContactForUser, requireContact } from './store';
import {
  DIRECTORY_MANAGE_PERMISSION,
  requireAuthenticatedPermission,
} from '../../application/auth';
import type { ContactRole, ContactStage } from '../../application/directory/contract';
import { getAuthUser, requireAuthUser } from '../../modules/auth/session';
import type { Doc, Id } from '../_generated/dataModel';
import { mutation, query } from '../_generated/server';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { invalidReferenceInput } from '../utils/referenceWrites';

/** The safe account fields the admin lookup may return. Never a user document. */
export interface AccountLookupRow {
  userId: Id<'users'>;
  name: string;
  email: string;
  linkedMemberId: string | null;
}

type FullUserDoc = Extract<Doc<'users'>, { type: 'full' }>;

/**
 * The signed-in person's own read-only record.
 *
 * It carries no phone number, no email address, no account id, no audit rows,
 * no duplicate hints, and no names of other people. Archived forms are hidden.
 */
export interface SelfRecord {
  memberId: string;
  displayName: string;
  stage: ContactStage;
  roles: { role: ContactRole; startedAt: number; endedAt: number | null }[];
  rotations: {
    rotationYear: number;
    rotationSlot: number;
    ageGroup: Doc<'contactRotationHistory'>['ageGroup'];
    startedAt: number;
    endedAt: number | null;
  }[];
  reviewForms: {
    formId: Id<'reviewForms'>;
    rotationYear: number;
    rotationNumber: number;
    status: Doc<'reviewForms'>['status'];
    role: 'jc' | 'buddy';
  }[];
}

/** Link rows are capped per query so the lookup stays bounded. */
const LOOKUP_LIMIT = 20;

export const searchAccountsForLinking = query({
  args: { ...SessionIdArg, term: v.string() },
  handler: async (ctx, args): Promise<AccountLookupRow[]> => {
    const admin = await getAuthUser(ctx, args);
    requireAuthenticatedPermission(admin, DIRECTORY_MANAGE_PERMISSION);

    const term = args.term.trim();
    if (term === '') return [];

    const users = term.includes('@')
      ? await lookupAccountsByEmail(ctx, term)
      : await lookupAccountsByName(ctx, term);
    return await toLookupRows(ctx, users);
  },
});

/** Project full accounts into the safe lookup row. Never spreads a user document. */
async function toLookupRows(ctx: QueryCtx, users: FullUserDoc[]): Promise<AccountLookupRow[]> {
  return await Promise.all(users.map((user) => toLookupRow(ctx, user)));
}

async function toLookupRow(ctx: QueryCtx, user: FullUserDoc): Promise<AccountLookupRow> {
  const contact = await getContactForUser(ctx, user._id);
  return {
    userId: user._id,
    name: user.name,
    email: user.email,
    linkedMemberId: contact?.memberId ?? null,
  };
}

/** Query the email index for the exact term and its lower-case form, then dedupe. */
async function lookupAccountsByEmail(ctx: QueryCtx, term: string): Promise<FullUserDoc[]> {
  const seen = new Set<Id<'users'>>();
  const rows: FullUserDoc[] = [];
  for (const value of new Set([term, term.toLowerCase()])) {
    await appendFullAccountsByEmail(ctx, value, seen, rows);
  }
  return rows;
}

async function appendFullAccountsByEmail(
  ctx: QueryCtx,
  email: string,
  seen: Set<Id<'users'>>,
  rows: FullUserDoc[]
): Promise<void> {
  const matches = await ctx.db
    .query('users')
    .withIndex('by_email', (q) => q.eq('email', email))
    .take(LOOKUP_LIMIT);
  for (const match of matches) {
    if (match.type !== 'full' || seen.has(match._id)) continue;
    seen.add(match._id);
    rows.push(match);
  }
}

/** Search the name index. Only full accounts are eligible to link. */
async function lookupAccountsByName(ctx: QueryCtx, term: string): Promise<FullUserDoc[]> {
  const rows = await ctx.db
    .query('users')
    .withSearchIndex('search_name', (q) => q.search('name', term).eq('type', 'full'))
    .take(LOOKUP_LIMIT);
  return rows.filter((row): row is FullUserDoc => row.type === 'full');
}

/** Resolve the contact and account, refusing stale inputs before any write. */
async function resolveLinkTarget(
  ctx: MutationCtx,
  contactRef: string,
  userId: Id<'users'>
): Promise<Doc<'contacts'>> {
  const contact = await requireContact(ctx, contactRef);
  if (contact.status === 'merged') throw invalidReferenceInput('Contact was merged');
  const user = await ctx.db.get('users', userId);
  if (!user) throw invalidReferenceInput('Account not found');
  if (user.type !== 'full') throw invalidReferenceInput('Only full accounts can be linked');
  return contact;
}

/** Refuse a contact that already points at a different account. */
function assertContactHasNoAccount(contact: Doc<'contacts'>): void {
  if (!contact.userId) return;
  throw new ConvexError({
    code: 'CONFLICT',
    message: 'Contact already has an account',
    currentUserId: contact.userId,
  });
}

/** Refuse an account that already belongs to a different contact. */
async function assertAccountHasNoContact(ctx: MutationCtx, userId: Id<'users'>): Promise<void> {
  const holder = await getContactForUser(ctx, userId);
  if (!holder) return;
  throw new ConvexError({
    code: 'CONFLICT',
    message: `Account is linked to ${holder.memberId}`,
    currentMemberId: holder.memberId,
  });
}

export const linkAccount = mutation({
  args: { ...SessionIdArg, contact: v.string(), userId: v.id('users') },
  handler: async (ctx, args): Promise<{ contactId: Id<'contacts'>; userId: Id<'users'> }> => {
    const admin = await getAuthUser(ctx, args);
    requireAuthenticatedPermission(admin, DIRECTORY_MANAGE_PERMISSION);

    const contact = await resolveLinkTarget(ctx, args.contact, args.userId);

    // Already linked to this pair: report success with no write and no audit row.
    if (contact.userId === args.userId) {
      return { contactId: contact._id, userId: args.userId };
    }
    assertContactHasNoAccount(contact);
    await assertAccountHasNoContact(ctx, args.userId);

    await ctx.db.patch('contacts', contact._id, {
      userId: args.userId,
      updatedAt: Date.now(),
    });
    await appendAudit(ctx, {
      contactId: contact._id,
      action: 'link_account',
      actor: { kind: 'user', userId: admin._id },
      changes: [{ field: 'userId', before: null, after: args.userId }],
      relatedId: args.userId,
    });

    return { contactId: contact._id, userId: args.userId };
  },
});

export const unlinkAccount = mutation({
  args: { ...SessionIdArg, contact: v.string() },
  handler: async (ctx, args): Promise<{ contactId: Id<'contacts'> }> => {
    const admin = await getAuthUser(ctx, args);
    requireAuthenticatedPermission(admin, DIRECTORY_MANAGE_PERMISSION);

    const contact = await requireContact(ctx, args.contact);
    if (contact.status === 'merged') {
      throw invalidReferenceInput('Contact was merged');
    }

    // Nothing to clear: no write and no audit row.
    if (!contact.userId) {
      return { contactId: contact._id };
    }

    const previousUserId = contact.userId;
    await ctx.db.patch('contacts', contact._id, {
      userId: undefined,
      updatedAt: Date.now(),
    });
    await appendAudit(ctx, {
      contactId: contact._id,
      action: 'unlink_account',
      actor: { kind: 'user', userId: admin._id },
      changes: [{ field: 'userId', before: previousUserId, after: null }],
      relatedId: previousUserId,
    });

    return { contactId: contact._id };
  },
});

export const getMyContactRecord = query({
  args: { ...SessionIdArg },
  handler: async (ctx, args): Promise<SelfRecord | null> => {
    // Any signed-in user may read their own record; no directory permission is needed.
    const user = await requireAuthUser(ctx, args);
    const contact = await getContactForUser(ctx, user._id);
    if (!contact) return null;

    const roleRows = await ctx.db
      .query('contactRoles')
      .withIndex('by_contact_role', (q) => q.eq('contactId', contact._id))
      .take(50);

    const rotationRows = await ctx.db
      .query('contactRotationHistory')
      .withIndex('by_contact_started', (q) => q.eq('contactId', contact._id))
      .order('desc')
      .take(100);

    const formRows = await listContactReviewForms(ctx, contact._id);

    return {
      memberId: contact.memberId,
      displayName: contact.displayName,
      stage: contact.stage,
      roles: roleRows.map((row) => ({
        role: row.role,
        startedAt: row.startedAt,
        endedAt: row.endedAt ?? null,
      })),
      rotations: rotationRows.map((row) => ({
        rotationYear: row.rotationYear,
        rotationSlot: row.rotationSlot,
        ageGroup: row.ageGroup,
        startedAt: row.startedAt,
        endedAt: row.endedAt ?? null,
      })),
      reviewForms: formRows
        .filter((row) => !row.archived)
        .map((row) => ({
          formId: row.formId,
          rotationYear: row.rotationYear,
          rotationNumber: row.rotationNumber,
          status: row.status,
          role: row.role,
        })),
    };
  },
});
