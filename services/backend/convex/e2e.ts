/**
 * E2E-only tooling — dev tooling, not a real feature.
 *
 * `promoteSessionToSystemAdmin` promotes an e2e session for the admin specs.
 * `purgeE2eData` deletes the residue the e2e suite writes to a shared dev deployment:
 * contacts named `E2E …`, their dependent business rows, orphan `E2E ` forms, duplicate
 * hints that point at a deleted contact, and the `jcep_batch:2099` tag rows (with their
 * audits) that the tag spec used to write to a real seeded contact.
 *
 * Every entry point is gated by the deployment environment variable `E2E_SEEDING_ENABLED`
 * (must be `"true"`), which is only ever set on local/dev deployments — never on production.
 * When the gate is off (the safe default), every entry point throws FORBIDDEN.
 *
 * The purge is content-based, idempotent and restartable: it pages every query, deletes one
 * bounded page per transaction and re-queries by content on the next call. A dry run is the
 * default, so an operator inventory never deletes a row by accident.
 */
import { ConvexError, v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import { internal } from './_generated/api';
import type { Doc, Id, TableNames } from './_generated/dataModel';
import { action, internalMutation, mutation } from './_generated/server';
import type { ActionCtx, MutationCtx } from './_generated/server';
import { normalizeName } from '../application/directory/contract';
import { BATCH_NAMESPACE } from '../application/directory/tags';
import {
  addPurgeCounts,
  E2E_BATCH_YEAR,
  E2E_DATA_EPOCH_MS,
  E2E_FORM_EPOCH_MS,
  E2E_NAME_KEY_PREFIX,
  E2E_NAME_KEY_UPPER,
  E2E_TAG,
  emptyPurgeCounts,
  isE2eNameKey,
  sumPurgeCounts,
  type ContactBlockReason,
  type PurgeBlock,
  type PurgeCounts,
  type PurgeE2eResult,
} from '../application/e2e';

const E2E_SEEDING_DISABLED_MESSAGE =
  'E2E seeding is disabled. Run: cd services/backend && npx convex env set E2E_SEEDING_ENABLED true';

/** Contacts per page. Each page deletes its whole dependent cascade in one transaction. */
const CONTACT_PAGE_SIZE = 50;
/** Forms per page. The form table has no name index, so the sweep pages the whole table. */
const FORM_PAGE_SIZE = 200;
/** Duplicate hints per page. The table has no index on `matchedContactId`. */
const SUGGESTION_PAGE_SIZE = 500;
/** Tag residue rows per page. */
const MAX_TAG_RESIDUE_ROWS = 200;
/** Global batch cap: a cursor that never advances must not loop for ever. */
const MAX_BATCHES = 200;
/** Rows one dependent drain deletes or scans per batch. */
const DRAIN_BATCH_SIZE = 200;
/** Rows a dry-run drain counts; a contact holds far fewer rows on every edge. */
const DRY_RUN_SCAN_LIMIT = 1_000;
/** Candidate rows read for one contact. A contact holds one frozen candidate row at most. */
const CANDIDATE_ROWS_LIMIT = 100;
/** Merge rows read per side for one contact. A contact has one or two merge rows. */
const MERGE_ROWS_LIMIT = 20;
/** Forms read per contact edge. A contact is linked to a handful of forms. */
const CONTACT_FORM_ROWS_LIMIT = 500;

/** One bounded purge page: what it deleted, and which rows it refused to delete. */
interface PurgePage {
  isDone: boolean;
  continueCursor: string;
  counts: PurgeCounts;
  blocked: PurgeBlock[];
}

/** A tag page also names the contacts whose audits it scanned, so later pages skip them. */
interface TagResiduePage extends PurgePage {
  auditedContactIds: Id<'contacts'>[];
}

/** Throwing gate shared by the action and every internal mutation. */
function requireE2eSeedingEnabled(): void {
  if (process.env.E2E_SEEDING_ENABLED !== 'true') {
    throw new ConvexError({ code: 'FORBIDDEN', message: E2E_SEEDING_DISABLED_MESSAGE });
  }
}

/**
 * E2E-only seeding mutation — dev tooling, not a real feature.
 *
 * Promotes the user bound to the given session to `system_admin` so e2e specs can exercise
 * the admin UI. Gated by `E2E_SEEDING_ENABLED`; throws FORBIDDEN when the gate is off.
 */
export const promoteSessionToSystemAdmin = mutation({
  args: { ...SessionIdArg },
  handler: async (ctx, args) => {
    requireE2eSeedingEnabled();

    const session = await ctx.db
      .query('sessions')
      .withIndex('by_sessionId', (q) => q.eq('sessionId', args.sessionId))
      .first();

    if (!session?.userId) {
      throw new ConvexError({ code: 'NOT_FOUND', message: 'Session has no user' });
    }

    await ctx.db.patch('users', session.userId, {
      accessLevel: 'system_admin',
      roleNames: undefined,
    });

    return { success: true as const };
  },
});

/**
 * The one public door to the purge.
 *
 * `dryRun` defaults to true, so `npx convex run e2e:purgeE2eData '{}'` is a safe inventory.
 * A real run pages every phase, then re-runs the phases in dry-run mode and fails with
 * `E2E_PURGE_INCOMPLETE` when any deletable row remains. Blocked rows are reported, never
 * counted as deletable, and the Playwright lifecycle fails the run when any remain.
 */
export const purgeE2eData = action({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<PurgeE2eResult> => {
    requireE2eSeedingEnabled();
    const dryRun = args.dryRun ?? true;
    const result = await runPurge(ctx, dryRun);
    if (dryRun) return result;

    const verify = await runPurge(ctx, true);
    assertPurgeComplete(verify.counts);
    return result;
  },
});

/** Throw `E2E_PURGE_INCOMPLETE` when the verification pass still finds a deletable row. */
export function assertPurgeComplete(counts: PurgeCounts): void {
  const remaining = sumPurgeCounts(counts);
  if (remaining === 0) return;
  throw new ConvexError({
    code: 'E2E_PURGE_INCOMPLETE',
    message: `e2e purge left ${remaining} rows`,
    counts,
  });
}

/** Throw when a page cannot advance, so a bad cursor never loops for ever. */
function nextCursor(page: PurgePage, cursor: string | null, batches: number): string {
  if (page.continueCursor === cursor) {
    throw new ConvexError({ code: 'E2E_PURGE_STALLED', message: 'purge cursor did not advance' });
  }
  if (batches >= MAX_BATCHES) {
    throw new ConvexError({
      code: 'E2E_PURGE_STALLED',
      message: `purge stopped at the ${MAX_BATCHES}-batch cap; run it again to continue`,
    });
  }
  return page.continueCursor;
}

/** Run every phase once, in dependency order. The action owns the loop and the counters. */
async function runPurge(ctx: ActionCtx, dryRun: boolean): Promise<PurgeE2eResult> {
  const counts = emptyPurgeCounts();
  const blocked: PurgeBlock[] = [];
  let batches = 0;

  const runPages = async (
    call: (args: { cursor: string | null; dryRun: boolean }) => Promise<PurgePage>
  ): Promise<void> => {
    let cursor: string | null = null;
    let done = false;
    while (!done) {
      const page = await call({ cursor, dryRun });
      batches += 1;
      addPurgeCounts(counts, page.counts);
      blocked.push(...page.blocked);
      done = page.isDone;
      if (!done) cursor = nextCursor(page, cursor, batches);
    }
  };

  await runPages((pageArgs) => ctx.runMutation(internal.e2e.purgeContactPage, pageArgs));
  await runPages((pageArgs) => ctx.runMutation(internal.e2e.purgeOrphanFormPage, pageArgs));
  await runPages((pageArgs) => ctx.runMutation(internal.e2e.purgeSuggestionPage, pageArgs));

  // The tag phase carries the contacts whose audits it already scanned, so a contact that
  // spans two pages is counted once and its audits are not orphaned.
  let tagCursor: string | null = null;
  const auditedContactIds: Id<'contacts'>[] = [];
  for (;;) {
    const page: TagResiduePage = await ctx.runMutation(internal.e2e.purgeTagResidue, {
      cursor: tagCursor,
      dryRun,
      auditedContactIds,
    });
    batches += 1;
    addPurgeCounts(counts, page.counts);
    blocked.push(...page.blocked);
    auditedContactIds.push(...page.auditedContactIds);
    if (page.isDone) break;
    tagCursor = nextCursor(page, tagCursor, batches);
  }

  return { dryRun, batches, counts, blocked: dedupeBlocks(blocked) };
}

/** One line per (table, id): a page can report the same blocked row only once. */
function dedupeBlocks(blocks: PurgeBlock[]): PurgeBlock[] {
  const seen = new Set<string>();
  const unique: PurgeBlock[] = [];
  for (const block of blocks) {
    const key = `${block.table}:${block.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(block);
  }
  return unique;
}

/**
 * The small slice of an ordered query a drain needs: bounded reads and a row id.
 *
 * The table parameter and the query share one type, so a caller cannot drain a query from
 * one table into another table's id space.
 */
interface PurgeQuery<Table extends TableNames> {
  take(count: number): Promise<{ _id: Id<Table> }[]>;
}

/** Delete every row a query returns, one bounded batch at a time. */
async function deleteQueryRows<Table extends TableNames>(
  ctx: MutationCtx,
  table: Table,
  makeQuery: () => PurgeQuery<Table>
): Promise<number> {
  let deleted = 0;
  for (;;) {
    const rows = await makeQuery().take(DRAIN_BATCH_SIZE);
    if (rows.length === 0) return deleted;
    for (const row of rows) await ctx.db.delete(table, row._id);
    deleted += rows.length;
  }
}

/** Delete (or count) one bounded page from a contact-keyed edge. */
async function drainTable<Table extends TableNames>(
  ctx: MutationCtx,
  table: Table,
  makeQuery: () => PurgeQuery<Table>,
  dryRun: boolean
): Promise<number> {
  if (dryRun) return (await makeQuery().take(DRY_RUN_SCAN_LIMIT)).length;
  return await deleteQueryRows(ctx, table, makeQuery);
}

/** True when a contact row belongs to the e2e set. Identity is the normalized name plus epoch. */
function isE2eContactRow(contact: Doc<'contacts'>): boolean {
  return contact.createdAt >= E2E_DATA_EPOCH_MS && isE2eNameKey(contact.nameKey);
}

/** Delete a dependent row, or count it in a dry run. Shared by edges without a drain loop. */
async function deleteOrCount<Table extends TableNames>(
  ctx: MutationCtx,
  table: Table,
  id: Id<Table>,
  dryRun: boolean
): Promise<number> {
  if (!dryRun) await ctx.db.delete(table, id);
  return 1;
}

/** True when the contact is merged or points at its survivor. */
function isMergedContact(contact: Doc<'contacts'>): boolean {
  return contact.status === 'merged' || contact.mergedIntoContactId !== undefined;
}

/** The other side of a merge row, from the point of view of one contact. */
function otherMergeContactId(
  merge: Doc<'contactMerges'>,
  contactId: Id<'contacts'>
): Id<'contacts'> {
  return merge.sourceContactId === contactId ? merge.survivorContactId : merge.sourceContactId;
}

/**
 * True when a contact still exists after this run.
 *
 * A real row always survives. An e2e row survives when a block rule keeps it or a retained
 * form needs it. A cycle of dependencies with no independent block is purgeable, so the
 * visited set returns false on a revisit.
 */
async function contactWillSurvive(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  seen: ReadonlySet<string>
): Promise<boolean> {
  const contact = await ctx.db.get('contacts', contactId);
  if (contact === null) return false;
  if (!isE2eContactRow(contact)) return true;
  if (seen.has(contactId)) return false;
  return await keptByRule(ctx, contact, new Set(seen).add(contactId));
}

/** True when a block rule or a retained form keeps an e2e contact. */
async function keptByRule(
  ctx: MutationCtx,
  contact: Doc<'contacts'>,
  seen: ReadonlySet<string>
): Promise<boolean> {
  return (
    (await contactBlockReason(ctx, contact, seen)) !== null ||
    (await hasRetainedForm(ctx, contact, seen))
  );
}

/**
 * The rows that stop a contact delete. A linked account, a merged contact and a merge with a
 * contact that survives this run are real-world relationships the purge must not break.
 */
async function contactBlockReason(
  ctx: MutationCtx,
  contact: Doc<'contacts'>,
  seen: ReadonlySet<string>
): Promise<ContactBlockReason | null> {
  if (contact.userId !== undefined) return 'linked_user';
  if (isMergedContact(contact)) return 'merged';
  return (await hasSurvivingMergePartner(ctx, contact._id, seen)) ? 'mixed_merge' : null;
}

/** Apply the contact block rules with a fresh visited set. */
async function blockReason(
  ctx: MutationCtx,
  contact: Doc<'contacts'>
): Promise<ContactBlockReason | null> {
  return await contactBlockReason(ctx, contact, new Set());
}

/** True when a merge row pairs this contact with a contact that survives this run. */
async function hasSurvivingMergePartner(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  seen: ReadonlySet<string>
): Promise<boolean> {
  const asSource = await ctx.db
    .query('contactMerges')
    .withIndex('by_source', (q) => q.eq('sourceContactId', contactId))
    .take(MERGE_ROWS_LIMIT);
  const asSurvivor = await ctx.db
    .query('contactMerges')
    .withIndex('by_survivor', (q) => q.eq('survivorContactId', contactId))
    .take(MERGE_ROWS_LIMIT);
  for (const merge of [...asSource, ...asSurvivor]) {
    if (await contactWillSurvive(ctx, otherMergeContactId(merge, contactId), seen)) return true;
  }
  return false;
}

/** Report a form the purge refuses to delete. */
function blockForm(blocked: PurgeBlock[], form: Doc<'reviewForms'>): void {
  blocked.push({
    table: 'reviewForms',
    id: form._id,
    label: form.juniorCommanderName,
    reason: 'linked_real_contact',
  });
}

/** Delete every simple contact-keyed edge for one contact. */
async function deleteContactEdges(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  dryRun: boolean,
  counts: PurgeCounts
): Promise<void> {
  counts.contactDuplicateSuggestions += await drainTable(
    ctx,
    'contactDuplicateSuggestions',
    () =>
      ctx.db
        .query('contactDuplicateSuggestions')
        .withIndex('by_contact_status', (q) => q.eq('contactId', contactId)),
    dryRun
  );
  counts.contactAuditEntries += await drainTable(
    ctx,
    'contactAuditEntries',
    () =>
      ctx.db
        .query('contactAuditEntries')
        .withIndex('by_contact_at', (q) => q.eq('contactId', contactId)),
    dryRun
  );
  counts.contactTags += await drainTable(
    ctx,
    'contactTags',
    () =>
      ctx.db
        .query('contactTags')
        .withIndex('by_contact_active', (q) => q.eq('contactId', contactId)),
    dryRun
  );
  counts.contactRoles += await drainTable(
    ctx,
    'contactRoles',
    () =>
      ctx.db
        .query('contactRoles')
        .withIndex('by_contact_role', (q) => q.eq('contactId', contactId)),
    dryRun
  );
  counts.contactRotationHistory += await drainTable(
    ctx,
    'contactRotationHistory',
    () =>
      ctx.db
        .query('contactRotationHistory')
        .withIndex('by_contact_started', (q) => q.eq('contactId', contactId)),
    dryRun
  );
  counts.rotationParticipants += await drainTable(
    ctx,
    'rotationParticipants',
    () =>
      ctx.db
        .query('rotationParticipants')
        .withIndex('by_contact', (q) => q.eq('contactId', contactId)),
    dryRun
  );
  counts.jcepApplications += await drainTable(
    ctx,
    'jcepApplications',
    () =>
      ctx.db.query('jcepApplications').withIndex('by_contact', (q) => q.eq('contactId', contactId)),
    dryRun
  );
}

/** Delete a frozen candidate row and its memberships through the contact edge. */
async function deleteContactCandidates(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  dryRun: boolean,
  counts: PurgeCounts
): Promise<void> {
  const candidates = await ctx.db
    .query('programmeCandidates')
    .withIndex('by_contact', (q) => q.eq('contactId', contactId))
    .take(CANDIDATE_ROWS_LIMIT);
  for (const candidate of candidates) {
    counts.programmeCandidateMemberships += await drainTable(
      ctx,
      'programmeCandidateMemberships',
      () =>
        ctx.db
          .query('programmeCandidateMemberships')
          .withIndex('by_candidate_active', (q) => q.eq('candidateRowId', candidate._id)),
      dryRun
    );
    counts.programmeCandidates += await deleteOrCount(
      ctx,
      'programmeCandidates',
      candidate._id,
      dryRun
    );
  }
}

/**
 * Delete the merge rows a contact owns.
 *
 * A merge row is deleted only when both endpoints are deleted by this run. The source page
 * owns a row whose survivor is missing or purgeable. The survivor page owns only a row whose
 * source is already gone, so a row that links two purgeable contacts is counted once.
 */
async function deleteContactMerges(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  dryRun: boolean,
  counts: PurgeCounts
): Promise<void> {
  counts.contactMerges += await deleteSourceMergeRows(ctx, contactId, dryRun);
  counts.contactMerges += await deleteSurvivorMergeRows(ctx, contactId, dryRun);
}

/** Delete the rows where this contact is the source and the survivor is also purged. */
async function deleteSourceMergeRows(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  dryRun: boolean
): Promise<number> {
  const merges = await ctx.db
    .query('contactMerges')
    .withIndex('by_source', (q) => q.eq('sourceContactId', contactId))
    .take(MERGE_ROWS_LIMIT);
  let deleted = 0;
  for (const merge of merges) {
    if (await contactWillSurvive(ctx, merge.survivorContactId, new Set())) continue;
    deleted += await deleteOrCount(ctx, 'contactMerges', merge._id, dryRun);
  }
  return deleted;
}

/** Delete the rows where this contact is the survivor and the source is already gone. */
async function deleteSurvivorMergeRows(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  dryRun: boolean
): Promise<number> {
  const merges = await ctx.db
    .query('contactMerges')
    .withIndex('by_survivor', (q) => q.eq('survivorContactId', contactId))
    .take(MERGE_ROWS_LIMIT);
  let deleted = 0;
  for (const merge of merges) {
    const source = await ctx.db.get('contacts', merge.sourceContactId);
    if (source !== null) continue;
    deleted += await deleteOrCount(ctx, 'contactMerges', merge._id, dryRun);
  }
  return deleted;
}

type FormAction = 'delete' | 'block' | 'skip';

/** Block when the form links a real contact; otherwise it is deletable. */
async function blockOrDelete(ctx: MutationCtx, form: Doc<'reviewForms'>): Promise<FormAction> {
  return (await linkedRealContact(ctx, form)) !== null ? 'block' : 'delete';
}

/**
 * A form on the buddy edge belongs to the Junior Commander edge while that contact exists.
 * Otherwise it is deleted unless it links a real contact.
 */
async function buddyFormAction(ctx: MutationCtx, form: Doc<'reviewForms'>): Promise<FormAction> {
  if (form.juniorCommanderContactId === undefined) return blockOrDelete(ctx, form);
  const jcContact = await ctx.db.get('contacts', form.juniorCommanderContactId);
  if (jcContact === null) return blockOrDelete(ctx, form);
  return isE2eContactRow(jcContact) ? 'skip' : 'block';
}

/** Apply one action per form and keep the counters and blocked list in sync. */
async function applyFormPage(
  ctx: MutationCtx,
  forms: Doc<'reviewForms'>[],
  actionFor: (form: Doc<'reviewForms'>) => Promise<FormAction>,
  dryRun: boolean,
  counts: PurgeCounts,
  blocked: PurgeBlock[]
): Promise<void> {
  for (const form of forms) {
    const action = await actionFor(form);
    if (action === 'block') blockForm(blocked, form);
    if (action === 'delete') {
      counts.reviewForms += await deleteOrCount(ctx, 'reviewForms', form._id, dryRun);
    }
  }
}

/** Delete every form owned by one contact edge. */
async function deleteContactForms(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  dryRun: boolean,
  counts: PurgeCounts,
  blocked: PurgeBlock[]
): Promise<void> {
  const jcForms = await ctx.db
    .query('reviewForms')
    .withIndex('by_jc_contact', (q) => q.eq('juniorCommanderContactId', contactId))
    .take(CONTACT_FORM_ROWS_LIMIT);
  await applyFormPage(ctx, jcForms, (form) => blockOrDelete(ctx, form), dryRun, counts, blocked);

  const buddyForms = await ctx.db
    .query('reviewForms')
    .withIndex('by_buddy_contact', (q) => q.eq('buddyContactId', contactId))
    .take(CONTACT_FORM_ROWS_LIMIT);
  await applyFormPage(
    ctx,
    buddyForms,
    (form) => buddyFormAction(ctx, form),
    dryRun,
    counts,
    blocked
  );
}

/**
 * True when a form on either edge stays after this run, so its contact must stay too.
 *
 * A real link blocks the form. A buddy-edge form belongs to its Junior Commander until that
 * contact is gone; while the owner survives, the buddy contact keeps the pair readable. A
 * contact that stays because of this rule is not reported as a block: the form carries the
 * reason.
 */
async function hasRetainedForm(
  ctx: MutationCtx,
  contact: Doc<'contacts'>,
  seen: ReadonlySet<string>
): Promise<boolean> {
  return (
    (await hasJcEdgeFormThatStays(ctx, contact)) ||
    (await hasBuddyEdgeFormThatStays(ctx, contact, seen))
  );
}

/** True when a form on the Junior Commander edge is blocked by a real link. */
async function hasJcEdgeFormThatStays(
  ctx: MutationCtx,
  contact: Doc<'contacts'>
): Promise<boolean> {
  const forms = await ctx.db
    .query('reviewForms')
    .withIndex('by_jc_contact', (q) => q.eq('juniorCommanderContactId', contact._id))
    .take(CONTACT_FORM_ROWS_LIMIT);
  for (const form of forms) {
    if ((await blockOrDelete(ctx, form)) !== 'delete') return true;
  }
  return false;
}

/** True when a buddy-edge form belongs to a Junior Commander that survives this run. */
async function hasBuddyEdgeFormThatStays(
  ctx: MutationCtx,
  contact: Doc<'contacts'>,
  seen: ReadonlySet<string>
): Promise<boolean> {
  const forms = await ctx.db
    .query('reviewForms')
    .withIndex('by_buddy_contact', (q) => q.eq('buddyContactId', contact._id))
    .take(CONTACT_FORM_ROWS_LIMIT);
  for (const form of forms) {
    if (await buddyEdgeFormStays(ctx, form, seen)) return true;
  }
  return false;
}

/** True when one buddy-edge form stays: a real block, or a Junior Commander that survives. */
async function buddyEdgeFormStays(
  ctx: MutationCtx,
  form: Doc<'reviewForms'>,
  seen: ReadonlySet<string>
): Promise<boolean> {
  const action = await buddyFormAction(ctx, form);
  if (action === 'block') return true;
  if (action !== 'skip' || form.juniorCommanderContactId === undefined) return false;
  return await contactWillSurvive(ctx, form.juniorCommanderContactId, seen);
}

/**
 * Delete one e2e contact and every row that points at it, in dependency order.
 *
 * Every dependent row has exactly one owning contact phase, so a dry-run count equals the
 * real delete count.
 */
async function deleteContactCascade(
  ctx: MutationCtx,
  contact: Doc<'contacts'>,
  dryRun: boolean,
  counts: PurgeCounts,
  blocked: PurgeBlock[]
): Promise<void> {
  const contactId = contact._id;
  await deleteContactEdges(ctx, contactId, dryRun, counts);
  await deleteContactCandidates(ctx, contactId, dryRun, counts);
  await deleteContactMerges(ctx, contactId, dryRun, counts);
  await deleteContactForms(ctx, contactId, dryRun, counts, blocked);
  counts.contacts += await deleteOrCount(ctx, 'contacts', contactId, dryRun);
}

/**
 * Page the contact name-key range and delete each safe contact with its cascade.
 *
 * The range covers `[e2e , e2e!)`: `normalizeName` lower-cases and collapses spaces, so the
 * match is case- and space-insensitive. The epoch filter keeps a real contact whose name
 * happens to start with the prefix.
 */
export const purgeContactPage = internalMutation({
  args: { cursor: v.union(v.string(), v.null()), dryRun: v.boolean() },
  handler: async (ctx, args): Promise<PurgePage> => {
    requireE2eSeedingEnabled();
    const page = await ctx.db
      .query('contacts')
      .withIndex('by_name_key', (q) =>
        q.gte('nameKey', E2E_NAME_KEY_PREFIX).lt('nameKey', E2E_NAME_KEY_UPPER)
      )
      .filter((q) => q.gte(q.field('createdAt'), E2E_DATA_EPOCH_MS))
      .paginate({ numItems: CONTACT_PAGE_SIZE, cursor: args.cursor });

    const counts = emptyPurgeCounts();
    const blocked: PurgeBlock[] = [];
    for (const contact of page.page) {
      const reason = await blockReason(ctx, contact);
      if (reason !== null) {
        blocked.push({ table: 'contacts', id: contact._id, label: contact.memberId, reason });
        continue;
      }
      // A form that stays keeps its contact and the contact's dependents, so the pair and
      // the form link stay readable. The form sweep reports the blocked form.
      if (await hasRetainedForm(ctx, contact, new Set())) continue;
      await deleteContactCascade(ctx, contact, args.dryRun, counts, blocked);
    }
    return { isDone: page.isDone, continueCursor: page.continueCursor, counts, blocked };
  },
});

/** Every contact linked to a form that still exists. */
async function linkedContacts(
  ctx: MutationCtx,
  form: Doc<'reviewForms'>
): Promise<Doc<'contacts'>[]> {
  const contacts: Doc<'contacts'>[] = [];
  for (const contactId of [form.juniorCommanderContactId, form.buddyContactId]) {
    if (contactId === undefined) continue;
    const contact = await ctx.db.get('contacts', contactId);
    if (contact !== null) contacts.push(contact);
  }
  return contacts;
}

/** True when a form link points at a real contact. A missing link is not real. */
async function linkedRealContact(
  ctx: MutationCtx,
  form: Doc<'reviewForms'>
): Promise<Doc<'contacts'> | null> {
  const contacts = await linkedContacts(ctx, form);
  return contacts.find((contact) => !isE2eContactRow(contact)) ?? null;
}

/** True when either form name carries the e2e prefix. */
function formHasE2eName(form: Doc<'reviewForms'>): boolean {
  return (
    isE2eNameKey(normalizeName(form.juniorCommanderName)) ||
    isE2eNameKey(normalizeName(form.buddyName))
  );
}

/** True when the name and age rules make a form a name-only purge candidate. */
function isOrphanFormCandidate(form: Doc<'reviewForms'>): boolean {
  return form._creationTime >= E2E_FORM_EPOCH_MS && formHasE2eName(form);
}

/** What the orphan sweep does with one form: skip a real or linked form, or delete it. */
async function orphanFormAction(
  ctx: MutationCtx,
  form: Doc<'reviewForms'>
): Promise<'skip' | 'block' | 'delete'> {
  if (!isOrphanFormCandidate(form)) return 'skip';
  const linked = await linkedContacts(ctx, form);
  if (linked.length === 0) return 'delete';
  return linked.every((contact) => isE2eContactRow(contact)) ? 'skip' : 'block';
}

/**
 * Delete a form that only the name rule can identify: `E2E ` in either name, created on or
 * after the form epoch, and no contact link at all. A form linked to a real contact is
 * blocked; a form linked to an e2e contact belongs to that contact's cascade, so this sweep
 * skips it. That ownership rule keeps the dry-run count equal to the real delete count.
 *
 * The epoch check runs before the name rule, so a real form created before
 * `E2E_FORM_EPOCH_MS` survives even when its name starts with the prefix.
 */
export const purgeOrphanFormPage = internalMutation({
  args: { cursor: v.union(v.string(), v.null()), dryRun: v.boolean() },
  handler: async (ctx, args): Promise<PurgePage> => {
    requireE2eSeedingEnabled();
    const page = await ctx.db
      .query('reviewForms')
      .paginate({ numItems: FORM_PAGE_SIZE, cursor: args.cursor });

    const counts = emptyPurgeCounts();
    const blocked: PurgeBlock[] = [];
    for (const form of page.page) {
      const action = await orphanFormAction(ctx, form);
      if (action === 'block') blockForm(blocked, form);
      if (action === 'delete') {
        counts.reviewForms += await deleteOrCount(ctx, 'reviewForms', form._id, args.dryRun);
      }
    }
    return { isDone: page.isDone, continueCursor: page.continueCursor, counts, blocked };
  },
});

/** True when a contact id is missing or carries the e2e identity. */
function isE2eOrMissing(contact: Doc<'contacts'> | null): boolean {
  return contact === null || isE2eContactRow(contact);
}

/** True when this sweep owns the hint and should delete it. */
function suggestionIsDeletable(
  contact: Doc<'contacts'> | null,
  matched: Doc<'contacts'> | null
): boolean {
  if (contact !== null && isE2eContactRow(contact)) return false;
  return isE2eOrMissing(contact) || isE2eOrMissing(matched);
}

/**
 * Sweep duplicate hints after the contacts are gone.
 *
 * The table has no index on `matchedContactId`, so the page scans it in creation order.
 * A hint whose `contactId` is an e2e contact is owned by that contact's cascade, so this
 * sweep skips it. This sweep deletes a hint when its `contactId` no longer exists, or when
 * the matched side is missing or an e2e contact. A real-to-real hint survives.
 */
export const purgeSuggestionPage = internalMutation({
  args: { cursor: v.union(v.string(), v.null()), dryRun: v.boolean() },
  handler: async (ctx, args): Promise<PurgePage> => {
    requireE2eSeedingEnabled();
    const page = await ctx.db
      .query('contactDuplicateSuggestions')
      .paginate({ numItems: SUGGESTION_PAGE_SIZE, cursor: args.cursor });

    const counts = emptyPurgeCounts();
    for (const suggestion of page.page) {
      const contact = await ctx.db.get('contacts', suggestion.contactId);
      const matched = await ctx.db.get('contacts', suggestion.matchedContactId);
      if (!suggestionIsDeletable(contact, matched)) continue;
      counts.contactDuplicateSuggestions += await deleteOrCount(
        ctx,
        'contactDuplicateSuggestions',
        suggestion._id,
        args.dryRun
      );
    }
    return {
      isDone: page.isDone,
      continueCursor: page.continueCursor,
      counts,
      blocked: [],
    };
  },
});

/** True when an audit row records the exact e2e tag add or remove. */
function isTagResidueAudit(audit: Doc<'contactAuditEntries'>): boolean {
  if (audit.action !== 'tag_add' && audit.action !== 'tag_remove') return false;
  return audit.changes.some(
    (change) => change.field === 'tag' && (change.before === E2E_TAG || change.after === E2E_TAG)
  );
}

/** Running tally for one contact's audit scan. */
interface ResidueAuditScan {
  found: number;
  ids: Id<'contactAuditEntries'>[];
  seen: Set<string>;
}

/** Take one descending batch of a contact's audits after an optional `at` boundary. */
async function takeAuditBatch(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  boundary: number | null
): Promise<Doc<'contactAuditEntries'>[]> {
  return await ctx.db
    .query('contactAuditEntries')
    .withIndex('by_contact_at', (q) =>
      boundary === null
        ? q.eq('contactId', contactId)
        : q.eq('contactId', contactId).lte('at', boundary)
    )
    .order('desc')
    .take(DRAIN_BATCH_SIZE);
}

/** Mark one audit as seen and count it when it records the exact e2e tag. */
function markAudit(
  scan: ResidueAuditScan,
  audit: Doc<'contactAuditEntries'>,
  dryRun: boolean
): void {
  scan.seen.add(audit._id);
  if (!isTagResidueAudit(audit)) return;
  scan.found += 1;
  if (!dryRun) scan.ids.push(audit._id);
}

/** Mark a batch and return how many rows in it were new, so a repeated tie group stops. */
function markAuditBatch(
  scan: ResidueAuditScan,
  rows: Doc<'contactAuditEntries'>[],
  dryRun: boolean
): number {
  let fresh = 0;
  for (const audit of rows) {
    if (scan.seen.has(audit._id)) continue;
    markAudit(scan, audit, dryRun);
    fresh += 1;
  }
  return fresh;
}

/** True when the scan has read the contact's last audit or cannot advance. */
function auditScanIsDone(rows: Doc<'contactAuditEntries'>[], fresh: number): boolean {
  return rows.length < DRAIN_BATCH_SIZE || fresh === 0;
}

/**
 * Count or delete every tag audit on one contact.
 *
 * The function already paginates the tag rows, and Convex allows one `.paginate()` per
 * execution, so this scan walks the contact's `at` keys in descending batches. A dry run and
 * a real run read the same rows. Matching ids are deleted after the scan finishes.
 */
async function drainResidueAudits(
  ctx: MutationCtx,
  contactId: Id<'contacts'>,
  dryRun: boolean
): Promise<number> {
  const scan: ResidueAuditScan = { found: 0, ids: [], seen: new Set() };
  let boundary: number | null = null;
  for (;;) {
    const rows = await takeAuditBatch(ctx, contactId, boundary);
    const fresh = markAuditBatch(scan, rows, dryRun);
    if (auditScanIsDone(rows, fresh)) break;
    boundary = Math.min(...rows.map((row) => row.at));
  }
  for (const id of scan.ids) await ctx.db.delete('contactAuditEntries', id);
  return scan.found;
}

/** Keep the tag rows a real or missing contact owns; skip rows an e2e contact cascade owns. */
async function ownedTagResidue(
  ctx: MutationCtx,
  rows: Doc<'contactTags'>[]
): Promise<{ owned: Doc<'contactTags'>[]; contactIds: Set<Id<'contacts'>> }> {
  const owned: Doc<'contactTags'>[] = [];
  const contactIds = new Set<Id<'contacts'>>();
  for (const row of rows) {
    const contact = await ctx.db.get('contacts', row.contactId);
    if (contact !== null && isE2eContactRow(contact)) continue;
    owned.push(row);
    contactIds.add(row.contactId);
  }
  return { owned, contactIds };
}

/**
 * Delete the `jcep_batch:2099` tag rows and the audits that recorded them.
 *
 * The tag spec used to write this value to the first seeded contact and now writes it to a
 * contact it creates. The rows can sit on a real contact, so this phase identifies the exact
 * value and never touches another tag. A row on an e2e contact belongs to that contact's
 * cascade, so this phase skips it: the contact cascade deletes it in a real run, and the skip
 * keeps the dry-run count equal to the real delete count.
 *
 * The page carries a cursor like every other phase. It also returns the contacts whose audits
 * it scanned, and the action passes them back, so a contact that spans two pages is counted
 * once and its audits are never orphaned. The rule stays exact and never widens to another
 * year or namespace. Accepted risk: `2099` is valid product input, so a real contact could
 * hold it. The dry run lists the rows.
 */
export const purgeTagResidue = internalMutation({
  args: {
    cursor: v.union(v.string(), v.null()),
    dryRun: v.boolean(),
    auditedContactIds: v.array(v.id('contacts')),
  },
  handler: async (ctx, args): Promise<TagResiduePage> => {
    requireE2eSeedingEnabled();
    const page = await ctx.db
      .query('contactTags')
      .withIndex('by_namespace_value_active', (q) =>
        q.eq('namespace', BATCH_NAMESPACE).eq('value', E2E_BATCH_YEAR)
      )
      .paginate({ numItems: MAX_TAG_RESIDUE_ROWS, cursor: args.cursor });

    const counts = emptyPurgeCounts();
    const { owned, contactIds } = await ownedTagResidue(ctx, page.page);
    const audited = new Set(args.auditedContactIds);
    const auditedContactIds: Id<'contacts'>[] = [];
    for (const contactId of contactIds) {
      if (audited.has(contactId)) continue;
      counts.contactAuditEntries += await drainResidueAudits(ctx, contactId, args.dryRun);
      auditedContactIds.push(contactId);
    }

    for (const row of owned) {
      counts.contactTags += await deleteOrCount(ctx, 'contactTags', row._id, args.dryRun);
    }
    return {
      isDone: page.isDone,
      continueCursor: page.continueCursor,
      counts,
      blocked: [],
      auditedContactIds,
    };
  },
});
