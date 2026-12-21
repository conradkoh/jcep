/**
 * Transactional helpers for the contact directory.
 *
 * This module owns member-ID allocation, contact insertion, role/stage writes,
 * duplicate hints, contact resolution, rotation-history writes, and the audit log.
 * It exports no Convex functions and performs no permission checks: callers guard first.
 *
 * `appendAudit` is the only writer of `contactAuditEntries`. Audit rows are
 * insert-only; nothing patches or deletes them.
 */
import {
  formatMemberId,
  MAX_DISPLAY_NAME_LENGTH,
  MEMBER_ID_PATTERN,
  normalizeEmail,
  normalizeName,
  normalizePhone,
  phoneLast4,
  stageFromRoles,
  stageRank,
  type ContactRole,
} from '../../application/directory/contract';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import {
  invalidReferenceInput,
  referenceConflict,
  referenceRowNotFound,
  requireNonblankName,
} from '../utils/referenceWrites';

export type AuditActor =
  | { kind: 'user'; userId: Id<'users'> }
  | { kind: 'public_application'; userId: Id<'users'> | null }
  | { kind: 'access_link' }
  | { kind: 'system' };

export type AuditChange = {
  field: string;
  before: string | number | boolean | null;
  after: string | number | boolean | null;
};

export interface DuplicateMatch {
  contactId: Id<'contacts'>;
  memberId: string;
  reasons: ('name' | 'phone' | 'email')[];
}

/** Each duplicate lookup stops after this many rows, so a search stays bounded. */
export const MAX_DUPLICATE_MATCHES_PER_KEY = 10;

/** Role rows read per contact; a contact holds at most a handful. */
const ROLE_ROWS_LIMIT = 100;

/** Issue the next member ID inside the caller's transaction. IDs never repeat. */
export async function allocateMemberId(ctx: MutationCtx): Promise<string> {
  const counter = await ctx.db
    .query('contactMemberIdCounter')
    .withIndex('by_key', (q) => q.eq('key', 'member'))
    .first();
  const next = (counter?.lastIssued ?? 0) + 1;
  if (counter) {
    await ctx.db.patch('contactMemberIdCounter', counter._id, { lastIssued: next });
  } else {
    await ctx.db.insert('contactMemberIdCounter', { key: 'member', lastIssued: next });
  }
  return formatMemberId(next);
}

/** The only writer of `contactAuditEntries`. */
export async function appendAudit(
  ctx: MutationCtx,
  entry: {
    contactId: Id<'contacts'>;
    action: Doc<'contactAuditEntries'>['action'];
    actor: AuditActor;
    changes: AuditChange[];
    relatedId?: string;
  }
): Promise<void> {
  const actorUserId = 'userId' in entry.actor ? (entry.actor.userId ?? undefined) : undefined;
  await ctx.db.insert('contactAuditEntries', {
    contactId: entry.contactId,
    action: entry.action,
    actorKind: entry.actor.kind,
    actorUserId,
    at: Date.now(),
    changes: entry.changes,
    relatedId: entry.relatedId,
  });
}

/**
 * Validate and normalise contact fields.
 *
 * `undefined` means "not provided" and leaves the stored value unchanged.
 * `null` or a blank string clears the field. The returned display values are
 * the trimmed originals; the normalised values feed search and duplicate hints
 * only, never identity.
 */
export function validateContactFields(input: {
  displayName?: string;
  phone?: string | null;
  email?: string | null;
  birthYear?: number | null;
}): {
  displayName?: string;
  nameKey?: string;
  phoneDisplay?: string | null;
  phoneNormalized?: string | null;
  phoneLast4?: string | null;
  email?: string | null;
  emailNormalized?: string | null;
  birthYear?: number | null;
} {
  const result: ReturnType<typeof validateContactFields> = {};

  if (input.displayName !== undefined) {
    const displayName = requireNonblankName(input.displayName, 'Display name');
    if (displayName.length > MAX_DISPLAY_NAME_LENGTH) {
      throw invalidReferenceInput('Display name is too long');
    }
    result.displayName = displayName;
    result.nameKey = normalizeName(displayName);
  }

  if (input.phone !== undefined) {
    const trimmed = input.phone?.trim() ?? '';
    if (trimmed === '') {
      result.phoneDisplay = null;
      result.phoneNormalized = null;
      result.phoneLast4 = null;
    } else {
      const normalized = normalizePhone(trimmed);
      if (normalized === null) {
        throw invalidReferenceInput('Phone must contain digits');
      }
      result.phoneDisplay = trimmed;
      result.phoneNormalized = normalized;
      result.phoneLast4 = phoneLast4(normalized);
    }
  }

  if (input.email !== undefined) {
    const trimmed = input.email?.trim() ?? '';
    if (trimmed === '') {
      result.email = null;
      result.emailNormalized = null;
    } else {
      const at = trimmed.indexOf('@');
      if (at <= 0 || at === trimmed.length - 1) {
        throw invalidReferenceInput('Email is not valid');
      }
      result.email = trimmed;
      result.emailNormalized = normalizeEmail(trimmed);
    }
  }

  if (input.birthYear !== undefined) {
    if (input.birthYear === null) {
      result.birthYear = null;
    } else {
      if (!Number.isInteger(input.birthYear) || input.birthYear < 1900 || input.birthYear > 2200) {
        throw invalidReferenceInput('Birth year is not valid');
      }
      result.birthYear = input.birthYear;
    }
  }

  return result;
}

export async function insertContact(
  ctx: MutationCtx,
  input: {
    displayName: string;
    phone?: string | null;
    email?: string | null;
    birthYear?: number | null;
    userId?: Id<'users'>;
    actor: AuditActor;
    initialRoles?: {
      role: ContactRole;
      source: Doc<'contactRoles'>['source'];
      sourceRef?: string;
      startedAt?: number;
    }[];
  }
): Promise<{ contactId: Id<'contacts'>; memberId: string; possibleDuplicates: DuplicateMatch[] }> {
  const validated = validateContactFields({
    displayName: input.displayName,
    phone: input.phone,
    email: input.email,
    birthYear: input.birthYear,
  });
  const displayName = validated.displayName;
  const nameKey = validated.nameKey;
  if (displayName === undefined || nameKey === undefined) {
    throw invalidReferenceInput('Display name must not be blank');
  }

  if (input.userId) {
    const existing = await getContactForUser(ctx, input.userId);
    if (existing) {
      throw referenceConflict(`Account is already linked to ${existing.memberId}`);
    }
  }

  const memberId = await allocateMemberId(ctx);
  const now = Date.now();
  const initialRoles = input.initialRoles ?? [];

  const contactId = await ctx.db.insert('contacts', {
    memberId,
    displayName,
    nameKey,
    phoneDisplay: validated.phoneDisplay ?? undefined,
    phoneNormalized: validated.phoneNormalized ?? undefined,
    phoneLast4: validated.phoneLast4 ?? undefined,
    email: validated.email ?? undefined,
    emailNormalized: validated.emailNormalized ?? undefined,
    birthYear: validated.birthYear ?? undefined,
    status: 'active',
    stage: stageFromRoles(initialRoles.map((role) => role.role)),
    userId: input.userId,
    createdAt: now,
    createdBy: input.actor.kind === 'user' ? input.actor.userId : undefined,
    updatedAt: now,
  });

  for (const role of initialRoles) {
    await ctx.db.insert('contactRoles', {
      contactId,
      role: role.role,
      startedAt: role.startedAt ?? now,
      source: role.source,
      sourceRef: role.sourceRef,
      createdBy: input.actor.kind === 'user' ? input.actor.userId : undefined,
    });
  }

  const changes: AuditChange[] = [{ field: 'displayName', before: null, after: displayName }];
  if (input.phone !== undefined) {
    changes.push({ field: 'phone', before: null, after: validated.phoneDisplay ?? null });
  }
  if (input.email !== undefined) {
    changes.push({ field: 'email', before: null, after: validated.email ?? null });
  }
  if (input.birthYear !== undefined) {
    changes.push({ field: 'birthYear', before: null, after: validated.birthYear ?? null });
  }
  if (input.userId) {
    changes.push({ field: 'userId', before: null, after: input.userId });
  }
  for (const role of initialRoles) {
    changes.push({ field: 'role', before: null, after: role.role });
  }
  changes.push({ field: 'memberId', before: null, after: memberId });

  await appendAudit(ctx, {
    contactId,
    action: 'create',
    actor: input.actor,
    changes,
  });

  const possibleDuplicates = await findDuplicateMatches(
    ctx,
    {
      nameKey,
      phoneNormalized: validated.phoneNormalized ?? null,
      emailNormalized: validated.emailNormalized ?? null,
    },
    contactId
  );
  await recordDuplicateSuggestions(ctx, contactId, possibleDuplicates);

  return { contactId, memberId, possibleDuplicates };
}

/**
 * Add a role row and raise the stage when the role outranks the current one.
 * An open row for the same contact and role short-circuits and writes nothing.
 */
export async function addRole(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  role: ContactRole,
  meta: {
    source: Doc<'contactRoles'>['source'];
    sourceRef?: string;
    startedAt?: number;
    actor: AuditActor;
    /** Defaults to true. Callers that record the role inside another entry pass false. */
    audit?: boolean;
  }
): Promise<boolean> {
  const openRows = await ctx.db
    .query('contactRoles')
    .withIndex('by_contact_role', (q) => q.eq('contactId', contactId).eq('role', role))
    .take(10);
  if (openRows.some((row) => row.endedAt === undefined)) return false;

  const contact = await ctx.db.get('contacts', contactId);
  const now = Date.now();
  await ctx.db.insert('contactRoles', {
    contactId,
    role,
    startedAt: meta.startedAt ?? now,
    source: meta.source,
    sourceRef: meta.sourceRef,
    createdBy: meta.actor.kind === 'user' ? meta.actor.userId : undefined,
  });

  if (contact && stageRank(role) > stageRank(contact.stage)) {
    await ctx.db.patch('contacts', contact._id, { stage: role, updatedAt: now });
  }

  if (meta.audit !== false) {
    await appendAudit(ctx, {
      contactId,
      action: 'role_add',
      actor: meta.actor,
      changes: [{ field: 'role', before: null, after: role }],
    });
  }

  return true;
}

/**
 * End the open row for a role. Stage is a projection of ALL role rows including ended ones, so it is
 * never lowered here. Writes nothing when no open row exists.
 */
export async function endRole(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  role: ContactRole,
  actor: AuditActor
): Promise<boolean> {
  const rows = await ctx.db
    .query('contactRoles')
    .withIndex('by_contact_role', (q) => q.eq('contactId', contactId).eq('role', role))
    .take(10);
  const open = rows.find((row) => row.endedAt === undefined);
  if (!open) return false;
  const now = Date.now();
  await ctx.db.patch('contactRoles', open._id, { endedAt: now });
  await appendAudit(ctx, {
    contactId,
    action: 'role_end',
    actor,
    changes: [{ field: 'role', before: role, after: null }],
  });
  return true;
}

/**
 * Recompute the stage projection from every role row, ended rows included.
 *
 * Ending a role never calls this, so removing a rotation or a role never lowers a stage (R6).
 * Merge calls it once after it has unioned the role rows. Unmerge calls it after it has
 * returned them, and that is the only path that may lower a stage.
 */
export async function recomputeStage(ctx: MutationCtx, contactId: Id<'contacts'>): Promise<void> {
  const rows = await ctx.db
    .query('contactRoles')
    .withIndex('by_contact_role', (q) => q.eq('contactId', contactId))
    .take(ROLE_ROWS_LIMIT);
  const stage = stageFromRoles(rows.map((row) => row.role));
  const contact = await ctx.db.get('contacts', contactId);
  if (!contact || contact.stage === stage) return;
  await ctx.db.patch('contacts', contactId, { stage, updatedAt: Date.now() });
}

/**
 * Copy a candidate's name and birth year onto its contact. One `candidate_sync` audit entry per
 * change. A merged contact is never synced: its identity now belongs to the survivor.
 */
export async function syncContactFromCandidate(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  candidate: { fullName: string; birthYear: number },
  actor: AuditActor,
  candidateId: string
): Promise<void> {
  const contact = await ctx.db.get('contacts', contactId);
  if (!isSyncableContact(contact)) return;

  const validated = validateContactFields({
    displayName: candidate.fullName,
    birthYear: candidate.birthYear,
  });
  const changes = candidateContactChanges(contact, validated);
  if (changes.length === 0) return;

  await ctx.db.patch('contacts', contactId, {
    displayName: validated.displayName,
    nameKey: validated.nameKey,
    birthYear: birthYearPatch(validated),
    updatedAt: Date.now(),
  });
  await appendAudit(ctx, {
    contactId,
    action: 'candidate_sync',
    actor,
    changes,
    relatedId: candidateId,
  });

  if (changes.some(isNameChange)) {
    await recordNameMatches(ctx, contactId, contact, validated.nameKey);
  }
}

function isSyncableContact(contact: Doc<'contacts'> | null): contact is Doc<'contacts'> {
  return contact !== null && contact.status !== 'merged';
}

/** A cleared birth year is stored as absent, not as null. */
function birthYearPatch(validated: ReturnType<typeof validateContactFields>): number | undefined {
  return validated.birthYear === null ? undefined : validated.birthYear;
}

function isNameChange(change: AuditChange): boolean {
  return change.field === 'displayName';
}

function nameChange(
  contact: Doc<'contacts'>,
  validated: ReturnType<typeof validateContactFields>
): AuditChange | null {
  if (validated.displayName === undefined) return null;
  if (validated.displayName === contact.displayName) return null;
  return { field: 'displayName', before: contact.displayName, after: validated.displayName };
}

function birthYearChange(
  contact: Doc<'contacts'>,
  validated: ReturnType<typeof validateContactFields>
): AuditChange | null {
  if (validated.birthYear === undefined) return null;
  const before = contact.birthYear ?? null;
  if (validated.birthYear === before) return null;
  return { field: 'birthYear', before, after: validated.birthYear };
}

/** The field changes a candidate sync would write. Empty when the contact already matches. */
function candidateContactChanges(
  contact: Doc<'contacts'>,
  validated: ReturnType<typeof validateContactFields>
): AuditChange[] {
  return [nameChange(contact, validated), birthYearChange(contact, validated)].filter(
    (change): change is AuditChange => change !== null
  );
}

/** Refresh duplicate hints after a name change. Hints never match or link. */
async function recordNameMatches(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  contact: Doc<'contacts'>,
  nameKey: string | undefined
): Promise<void> {
  if (nameKey === undefined) return;
  const matches = await findDuplicateMatches(
    ctx,
    {
      nameKey,
      phoneNormalized: contact.phoneNormalized,
      emailNormalized: contact.emailNormalized,
    },
    contactId
  );
  await recordDuplicateSuggestions(ctx, contactId, matches);
}

/**
 * Find contacts that share a name key, phone, or email. Each lookup stops at
 * `MAX_DUPLICATE_MATCHES_PER_KEY`. Merged contacts never match.
 */
export async function findDuplicateMatches(
  ctx: QueryCtx | MutationCtx,
  keys: { nameKey: string; phoneNormalized?: string | null; emailNormalized?: string | null },
  excludeId?: Id<'contacts'>
): Promise<DuplicateMatch[]> {
  const byContact = new Map<
    Id<'contacts'>,
    { memberId: string; reasons: Set<'name' | 'phone' | 'email'> }
  >();

  const add = (contact: Doc<'contacts'>, reason: 'name' | 'phone' | 'email') => {
    if (excludeId === contact._id) return;
    if (contact.status === 'merged') return;
    const entry = byContact.get(contact._id) ?? {
      memberId: contact.memberId,
      reasons: new Set<'name' | 'phone' | 'email'>(),
    };
    entry.reasons.add(reason);
    byContact.set(contact._id, entry);
  };

  const nameRows = await ctx.db
    .query('contacts')
    .withIndex('by_name_key', (q) => q.eq('nameKey', keys.nameKey))
    .take(MAX_DUPLICATE_MATCHES_PER_KEY);
  for (const row of nameRows) add(row, 'name');

  const phoneKey = keys.phoneNormalized;
  if (phoneKey) {
    const phoneRows = await ctx.db
      .query('contacts')
      .withIndex('by_phone', (q) => q.eq('phoneNormalized', phoneKey))
      .take(MAX_DUPLICATE_MATCHES_PER_KEY);
    for (const row of phoneRows) add(row, 'phone');
  }

  const emailKey = keys.emailNormalized;
  if (emailKey) {
    const emailRows = await ctx.db
      .query('contacts')
      .withIndex('by_email', (q) => q.eq('emailNormalized', emailKey))
      .take(MAX_DUPLICATE_MATCHES_PER_KEY);
    for (const row of emailRows) add(row, 'email');
  }

  const matches: DuplicateMatch[] = [];
  for (const [contactId, entry] of byContact) {
    matches.push({
      contactId,
      memberId: entry.memberId,
      reasons: (['name', 'phone', 'email'] as const).filter((reason) => entry.reasons.has(reason)),
    });
  }
  return matches.sort((a, b) => a.memberId.localeCompare(b.memberId));
}

/**
 * Store a duplicate hint in both directions for every match. An open hint takes
 * the union of reasons. Dismissed or merged hints stay untouched.
 */
export async function recordDuplicateSuggestions(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  matches: DuplicateMatch[]
): Promise<void> {
  for (const match of matches) {
    await upsertSuggestion(ctx, contactId, match.contactId, match.reasons);
    await upsertSuggestion(ctx, match.contactId, contactId, match.reasons);
  }
}

async function upsertSuggestion(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  matchedContactId: Id<'contacts'>,
  reasons: ('name' | 'phone' | 'email')[]
): Promise<void> {
  const existing = await ctx.db
    .query('contactDuplicateSuggestions')
    .withIndex('by_pair', (q) =>
      q.eq('contactId', contactId).eq('matchedContactId', matchedContactId)
    )
    .first();
  if (!existing) {
    await ctx.db.insert('contactDuplicateSuggestions', {
      contactId,
      matchedContactId,
      reasons,
      status: 'open',
      createdAt: Date.now(),
    });
    return;
  }
  if (existing.status !== 'open') return;
  const union = (['name', 'phone', 'email'] as const).filter(
    (reason) => existing.reasons.includes(reason) || reasons.includes(reason)
  );
  if (
    union.length === existing.reasons.length &&
    union.every((r) => existing.reasons.includes(r))
  ) {
    return;
  }
  await ctx.db.patch('contactDuplicateSuggestions', existing._id, { reasons: union });
}

/**
 * Validate, patch and audit a contact's identity fields.
 *
 * Callers guard first: this function refuses nothing and re-checks no status.
 * It writes one `update` audit entry, records duplicate hints when a name, phone or
 * email changed, and returns the duplicate matches.
 */
// fallow-ignore-next-line complexity
export async function applyContactUpdate(
  ctx: MutationCtx,
  contact: Doc<'contacts'>,
  input: {
    displayName?: string;
    phone?: string | null;
    email?: string | null;
    birthYear?: number | null;
  },
  actor: AuditActor
): Promise<{
  contactId: Id<'contacts'>;
  memberId: string;
  possibleDuplicates: DuplicateMatch[];
}> {
  const validated = validateContactFields(input);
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

  if (input.phone !== undefined) {
    const nextDisplay = validated.phoneDisplay ?? null;
    if (nextDisplay !== (contact.phoneDisplay ?? null)) {
      patch.phoneDisplay = validated.phoneDisplay ?? undefined;
      patch.phoneNormalized = validated.phoneNormalized ?? undefined;
      patch.phoneLast4 = validated.phoneLast4 ?? undefined;
      phoneNormalized = validated.phoneNormalized ?? null;
      changes.push({ field: 'phone', before: contact.phoneDisplay ?? null, after: nextDisplay });
    }
  }

  if (input.email !== undefined) {
    const nextEmail = validated.email ?? null;
    if (nextEmail !== (contact.email ?? null)) {
      patch.email = validated.email ?? undefined;
      patch.emailNormalized = validated.emailNormalized ?? undefined;
      emailNormalized = validated.emailNormalized ?? null;
      changes.push({ field: 'email', before: contact.email ?? null, after: nextEmail });
    }
  }

  if (input.birthYear !== undefined) {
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
    return { contactId: contact._id, memberId: contact.memberId, possibleDuplicates: [] };
  }

  await ctx.db.patch('contacts', contact._id, patch);
  await appendAudit(ctx, { contactId: contact._id, action: 'update', actor, changes });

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
}

/** The identity facts a member-ID projection needs. No phone, email or name is carried. */
export interface ContactIdentity {
  memberId: string;
  userId: Id<'users'> | undefined;
}

/**
 * Load the identity of each distinct contact once. An undefined id, or a row that no longer
 * exists, stays absent from the map, so a row without a contact link projects to null.
 */
export async function loadMemberIds(
  ctx: QueryCtx | MutationCtx,
  ids: Iterable<Id<'contacts'> | undefined>
): Promise<Map<Id<'contacts'>, ContactIdentity>> {
  const identities = new Map<Id<'contacts'>, ContactIdentity>();
  for (const id of new Set(ids)) {
    if (id === undefined) continue;
    const contact = await ctx.db.get('contacts', id);
    if (contact) identities.set(id, { memberId: contact.memberId, userId: contact.userId });
  }
  return identities;
}

/** The member ID of a linked contact. Null when the row is unlinked or gone. */
export function memberIdOf(
  identities: Map<Id<'contacts'>, ContactIdentity>,
  contactId: Id<'contacts'> | undefined
): string | null {
  if (contactId === undefined) return null;
  return identities.get(contactId)?.memberId ?? null;
}

/** Resolve a member ID or a raw contact document ID. */
export async function resolveContactRef(
  ctx: QueryCtx | MutationCtx,
  ref: string
): Promise<Doc<'contacts'> | null> {
  const trimmed = ref.trim();
  const upper = trimmed.toUpperCase();
  if (MEMBER_ID_PATTERN.test(upper)) {
    return ctx.db
      .query('contacts')
      .withIndex('by_member_id', (q) => q.eq('memberId', upper))
      .first();
  }
  const id = ctx.db.normalizeId('contacts', trimmed);
  if (!id) return null;
  return ctx.db.get('contacts', id);
}

export async function requireContact(
  ctx: QueryCtx | MutationCtx,
  ref: string
): Promise<Doc<'contacts'>> {
  const contact = await resolveContactRef(ctx, ref);
  if (!contact) throw referenceRowNotFound('Contact not found');
  return contact;
}

/** Refuse contacts that cannot take new roles or links. */
export async function requireAssignableContact(
  ctx: QueryCtx | MutationCtx,
  ref: string
): Promise<Doc<'contacts'>> {
  const contact = await requireContact(ctx, ref);
  if (contact.status === 'archived') throw invalidReferenceInput('Contact is archived');
  if (contact.status === 'merged') throw invalidReferenceInput('Contact was merged');
  return contact;
}

/** The active or archived contact linked to an account, if any. */
export async function getContactForUser(
  ctx: QueryCtx | MutationCtx,
  userId: Id<'users'>
): Promise<Doc<'contacts'> | null> {
  const rows = await ctx.db
    .query('contacts')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .take(5);
  return rows.find((row) => row.status !== 'merged') ?? null;
}

/**
 * Create or reuse the contact for a public application, then link the
 * application and record the applicant role.
 *
 * A linked full user reuses their contact, even when it is archived. A contact
 * number with no digits must not fail the application: it is stored without a
 * phone instead.
 */
export async function ensureApplicationContact(
  ctx: MutationCtx,
  application: Doc<'jcepApplications'>,
  actor: AuditActor
): Promise<Doc<'contacts'>> {
  if (application.contactId) {
    const linked = await ctx.db.get('contacts', application.contactId);
    if (linked) return linked;
  }

  const user = application.userId ? await ctx.db.get('users', application.userId) : null;
  const linkable = user?.type === 'full' ? user : null;
  let contact = linkable ? await getContactForUser(ctx, linkable._id) : null;

  if (!contact) {
    const phoneIsUsable = normalizePhone(application.contactNumber) !== null;
    const { contactId } = await insertContact(ctx, {
      displayName: application.fullName,
      phone: phoneIsUsable ? application.contactNumber : undefined,
      userId: linkable?._id,
      actor,
    });
    contact = await ctx.db.get('contacts', contactId);
    if (!contact) throw referenceRowNotFound('Contact not found');
  }

  const roleAdded = await addRole(ctx, contact._id, 'applicant', {
    source: 'application',
    sourceRef: String(application._id),
    startedAt: application.submittedAt,
    actor,
    audit: false,
  });

  await ctx.db.patch('jcepApplications', application._id, { contactId: contact._id });

  const changes: AuditChange[] = [
    {
      field: 'applicationId',
      before: null,
      after: String(application._id),
    },
  ];
  if (roleAdded) {
    changes.push({ field: 'role', before: null, after: 'applicant' });
  }

  await appendAudit(ctx, {
    contactId: contact._id,
    action: 'link_application',
    actor,
    changes,
    relatedId: String(application._id),
  });

  const fresh = await ctx.db.get('contacts', contact._id);
  if (!fresh) throw referenceRowNotFound('Contact not found');
  return fresh;
}

/** Open a history row for a new roster row. Reads the rotation for year and slot. */
export async function startRotationHistory(
  ctx: MutationCtx,
  input: {
    participantId: Id<'rotationParticipants'>;
    contactId: Id<'contacts'>;
    rotation: Pick<Doc<'rotations'>, '_id' | 'rotationYear' | 'rotationQuarter'>;
    ageGroup: Doc<'rotationParticipants'>['ageGroup'];
    applicationId?: Id<'jcepApplications'>;
    startedAt: number;
    startedBy: Id<'users'>;
  }
): Promise<Id<'contactRotationHistory'>> {
  return await ctx.db.insert('contactRotationHistory', {
    contactId: input.contactId,
    rotationId: input.rotation._id,
    participantId: input.participantId,
    rotationYear: input.rotation.rotationYear,
    rotationSlot: input.rotation.rotationQuarter,
    ageGroup: input.ageGroup,
    applicationId: input.applicationId,
    startedAt: input.startedAt,
    startedBy: input.startedBy,
  });
}

/**
 * End the open history row of a participant. No-op (returns false) when no open row exists,
 * which covers rows created before the backfill. Appends audit 'end_participant' with
 * relatedId = String(participantId) and changes [{ field: 'endReason', before: null, after: reason }]
 * when a row ended. Actor: { kind: 'user', userId: endedBy }.
 */
export async function endRotationHistory(
  ctx: MutationCtx,
  participantId: Id<'rotationParticipants'>,
  endedBy: Id<'users'>,
  reason: 'removed' | 'moved'
): Promise<boolean> {
  const open = await findOpenHistoryRow(ctx, participantId);
  if (!open) return false;
  await ctx.db.patch('contactRotationHistory', open._id, {
    endedAt: Date.now(),
    endedBy,
    endReason: reason,
  });
  await appendAudit(ctx, {
    contactId: open.contactId,
    action: 'end_participant',
    actor: { kind: 'user', userId: endedBy },
    changes: [{ field: 'endReason', before: null, after: reason }],
    relatedId: String(participantId),
  });
  return true;
}

/** Copy a new age group onto the open history row. No-op when no open row exists. */
export async function updateOpenHistoryAgeGroup(
  ctx: MutationCtx,
  participantId: Id<'rotationParticipants'>,
  ageGroup: Doc<'rotationParticipants'>['ageGroup']
): Promise<void> {
  const open = await findOpenHistoryRow(ctx, participantId);
  if (!open) return;
  await ctx.db.patch('contactRotationHistory', open._id, { ageGroup });
}

/** The current open history row for a participant, if any. Bounded read. */
async function findOpenHistoryRow(
  ctx: MutationCtx,
  participantId: Id<'rotationParticipants'>
): Promise<Doc<'contactRotationHistory'> | null> {
  const rows = await ctx.db
    .query('contactRotationHistory')
    .withIndex('by_participant', (q) => q.eq('participantId', participantId))
    .take(5);
  return rows.find((row) => row.endedAt === undefined) ?? null;
}
