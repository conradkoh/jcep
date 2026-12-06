/**
 * One-time contact backfill for candidates, applications, rotation participants and duplicate hints.
 *
 * The runner is deliberately separate from `migrations.runAll` until production approval.
 * Each migration is idempotent: a rerun with a reset cursor writes no new contact, changes no
 * member ID, adds no rotation-history row and adds no duplicate suggestion pair.
 *
 * The report is read-only. It pages every table in bounded batches of 200 rows and never writes.
 */
import { v } from 'convex/values';

import { internal } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import { internalAction, internalQuery } from '../_generated/server';
import type { ActionCtx, QueryCtx } from '../_generated/server';
import { migrations } from '../migrations';
import {
  addRole,
  appendAudit,
  ensureApplicationContact,
  findDuplicateMatches,
  getContactForUser,
  insertContact,
  recordDuplicateSuggestions,
  startRotationHistory,
} from './store';

const SYSTEM = { kind: 'system' } as const;

/** Page size for every report query. */
const REPORT_PAGE_SIZE = 200;
/** The account lookup accepts at most this many IDs per call. */
const REPORT_USER_CHUNK = 200;

/** Candidates: skip linked rows and deleted rows. */
export const backfillCandidateContacts = migrations.define({
  table: 'programmeCandidates',
  migrateOne: async (ctx, candidate) => {
    if (candidate.contactId !== undefined || candidate.deleted) return;
    const { contactId } = await insertContact(ctx, {
      displayName: candidate.fullName,
      birthYear: candidate.birthYear,
      actor: SYSTEM,
      initialRoles: [{ role: 'candidate', source: 'backfill', sourceRef: candidate.candidateId }],
    });
    return { contactId };
  },
});

/** Applications: `ensureApplicationContact` reuses an account-linked contact; it patches contactId. */
export const backfillApplicationContacts = migrations.define({
  table: 'jcepApplications',
  migrateOne: async (ctx, application) => {
    if (application.contactId !== undefined) return;
    await ensureApplicationContact(ctx, application, SYSTEM);
  },
});

/**
 * Participants: link through the application contact, open one history row, and add the
 * junior-commander role. A participant with no application stays pending and is reported.
 */
export const backfillParticipantContacts = migrations.define({
  table: 'rotationParticipants',
  migrateOne: async (ctx, participant) => {
    if (participant.contactId !== undefined) return;
    if (participant.applicationId === undefined) return;
    const application = await ctx.db.get('jcepApplications', participant.applicationId);
    if (!application) return; // stays pending; reported
    const rotation = await ctx.db.get('rotations', participant.rotationId);
    if (!rotation) return;
    const contact = await ensureApplicationContact(ctx, application, SYSTEM);
    await ctx.db.patch('rotationParticipants', participant._id, { contactId: contact._id });
    const existing = await ctx.db
      .query('contactRotationHistory')
      .withIndex('by_participant', (q) => q.eq('participantId', participant._id))
      .first();
    if (!existing) {
      await startRotationHistory(ctx, {
        participantId: participant._id,
        contactId: contact._id,
        rotation,
        ageGroup: participant.ageGroup,
        applicationId: application._id,
        startedAt: participant.addedAt,
        startedBy: participant.addedBy,
      });
    }
    await addRole(ctx, contact._id, 'junior_commander', {
      source: 'backfill',
      sourceRef: String(participant._id),
      startedAt: participant.addedAt,
      actor: SYSTEM,
    });
    await appendAudit(ctx, {
      contactId: contact._id,
      action: 'link_participant',
      actor: SYSTEM,
      changes: [{ field: 'rotationId', before: null, after: String(rotation._id) }],
      relatedId: String(participant._id),
    });
  },
});

/** Duplicates: suggestions only, upserted, never a merge or a link. */
export const backfillDuplicateSuggestions = migrations.define({
  table: 'contacts',
  migrateOne: async (ctx, contact) => {
    if (contact.status === 'merged') return;
    const matches = await findDuplicateMatches(
      ctx,
      {
        nameKey: contact.nameKey,
        phoneNormalized: contact.phoneNormalized,
        emailNormalized: contact.emailNormalized,
      },
      contact._id
    );
    await recordDuplicateSuggestions(ctx, contact._id, matches);
  },
});

/**
 * Run candidates, then applications, then participants, then duplicates. Later steps must see
 * every contact the earlier steps create.
 * Usage: `npx convex run directory/backfill:runContactBackfill`.
 */
export const runContactBackfill = migrations.runner([
  internal.directory.backfill.backfillCandidateContacts,
  internal.directory.backfill.backfillApplicationContacts,
  internal.directory.backfill.backfillParticipantContacts,
  internal.directory.backfill.backfillDuplicateSuggestions,
]);

export interface BackfillReport {
  contactsTotal: number;
  memberIdHighWater: number;
  /** Non-deleted candidates with no contact link. */
  pendingCandidates: number;
  /** Applications with no contact link. */
  pendingApplications: number;
  /** Rotation participants with no contact link. */
  pendingParticipants: number;
  /** Pending candidates plus the distinct contacts the pending applications would create. */
  wouldCreateContacts: number;
  /** Open directional rows in `contactDuplicateSuggestions`. */
  openDuplicateSuggestions: number;
}

type ReportTable =
  | 'programmeCandidates'
  | 'jcepApplications'
  | 'rotationParticipants'
  | 'contacts'
  | 'contactDuplicateSuggestions';

/** One bounded page of counts. Every counter is present so the action only sums. */
interface ReportPage {
  isDone: boolean;
  continueCursor: string;
  counts: ReportCounts;
}

interface ReportCounts {
  pendingCandidates: number;
  pendingApplications: number;
  pendingParticipants: number;
  /** Pending applications with no usable full account; each would create one contact. */
  accountless: number;
  contactsTotal: number;
  openDuplicateSuggestions: number;
  /** Distinct full accounts on this page; the action dedupes across pages. */
  userIds: Id<'users'>[];
}

function emptyCounts(): ReportCounts {
  return {
    pendingCandidates: 0,
    pendingApplications: 0,
    pendingParticipants: 0,
    accountless: 0,
    contactsTotal: 0,
    openDuplicateSuggestions: 0,
    userIds: [],
  };
}

async function candidatePage(ctx: QueryCtx, cursor: string | null): Promise<ReportPage> {
  const page = await ctx.db
    .query('programmeCandidates')
    .paginate({ numItems: REPORT_PAGE_SIZE, cursor });
  const counts = emptyCounts();
  for (const row of page.page) {
    if (!row.deleted && row.contactId === undefined) counts.pendingCandidates += 1;
  }
  return { isDone: page.isDone, continueCursor: page.continueCursor, counts };
}

/** The full account that would own a new contact, or null when the row counts as accountless. */
async function pendingAccount(
  ctx: QueryCtx,
  row: Doc<'jcepApplications'>
): Promise<Id<'users'> | null> {
  if (!row.userId) return null;
  const user = await ctx.db.get('users', row.userId);
  return user?.type === 'full' ? user._id : null;
}

async function applicationPage(ctx: QueryCtx, cursor: string | null): Promise<ReportPage> {
  const page = await ctx.db
    .query('jcepApplications')
    .paginate({ numItems: REPORT_PAGE_SIZE, cursor });
  const counts = emptyCounts();
  for (const row of page.page) {
    if (row.contactId !== undefined) continue;
    counts.pendingApplications += 1;
    const accountId = await pendingAccount(ctx, row);
    if (accountId === null) counts.accountless += 1;
    else counts.userIds.push(accountId);
  }
  return { isDone: page.isDone, continueCursor: page.continueCursor, counts };
}

async function participantPage(ctx: QueryCtx, cursor: string | null): Promise<ReportPage> {
  const page = await ctx.db
    .query('rotationParticipants')
    .paginate({ numItems: REPORT_PAGE_SIZE, cursor });
  const counts = emptyCounts();
  for (const row of page.page) {
    if (row.contactId === undefined) counts.pendingParticipants += 1;
  }
  return { isDone: page.isDone, continueCursor: page.continueCursor, counts };
}

async function contactPage(ctx: QueryCtx, cursor: string | null): Promise<ReportPage> {
  const page = await ctx.db.query('contacts').paginate({ numItems: REPORT_PAGE_SIZE, cursor });
  const counts = emptyCounts();
  counts.contactsTotal = page.page.length;
  return { isDone: page.isDone, continueCursor: page.continueCursor, counts };
}

async function suggestionPage(ctx: QueryCtx, cursor: string | null): Promise<ReportPage> {
  const page = await ctx.db
    .query('contactDuplicateSuggestions')
    .withIndex('by_status', (q) => q.eq('status', 'open'))
    .paginate({ numItems: REPORT_PAGE_SIZE, cursor });
  const counts = emptyCounts();
  counts.openDuplicateSuggestions = page.page.length;
  return { isDone: page.isDone, continueCursor: page.continueCursor, counts };
}

const REPORT_PAGES: Record<
  ReportTable,
  (ctx: QueryCtx, cursor: string | null) => Promise<ReportPage>
> = {
  programmeCandidates: candidatePage,
  jcepApplications: applicationPage,
  rotationParticipants: participantPage,
  contacts: contactPage,
  contactDuplicateSuggestions: suggestionPage,
};

/** One bounded page of report counts for the named table. */
export const reportPage = internalQuery({
  args: {
    table: v.union(
      v.literal('programmeCandidates'),
      v.literal('jcepApplications'),
      v.literal('rotationParticipants'),
      v.literal('contacts'),
      v.literal('contactDuplicateSuggestions')
    ),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args): Promise<ReportPage> => {
    return await REPORT_PAGES[args.table](ctx, args.cursor);
  },
});

/** High-water member ID. 0 when the counter row does not exist yet. */
export const reportCounter = internalQuery({
  args: {},
  handler: async (ctx): Promise<{ lastIssued: number }> => {
    const counter = await ctx.db
      .query('contactMemberIdCounter')
      .withIndex('by_key', (q) => q.eq('key', 'member'))
      .first();
    return { lastIssued: counter?.lastIssued ?? 0 };
  },
});

/** Count accounts on the list that have no contact. Bounded to `REPORT_USER_CHUNK` IDs per call. */
export const usersWithoutContact = internalQuery({
  args: { userIds: v.array(v.id('users')) },
  handler: async (ctx, args): Promise<number> => {
    let count = 0;
    for (const userId of args.userIds.slice(0, REPORT_USER_CHUNK)) {
      if ((await getContactForUser(ctx, userId)) === null) count += 1;
    }
    return count;
  },
});

type ReportTotals = Omit<ReportCounts, 'userIds'>;

/** Add one page to the running totals; the action only sums. */
function addCounts(totals: ReportTotals, accountIds: Set<Id<'users'>>, counts: ReportCounts): void {
  totals.pendingCandidates += counts.pendingCandidates;
  totals.pendingApplications += counts.pendingApplications;
  totals.pendingParticipants += counts.pendingParticipants;
  totals.accountless += counts.accountless;
  totals.contactsTotal += counts.contactsTotal;
  totals.openDuplicateSuggestions += counts.openDuplicateSuggestions;
  for (const userId of counts.userIds) accountIds.add(userId);
}

async function collectTable(
  ctx: ActionCtx,
  table: ReportTable,
  totals: ReportTotals,
  accountIds: Set<Id<'users'>>
): Promise<void> {
  let cursor: string | null = null;
  for (;;) {
    const page: ReportPage = await ctx.runQuery(internal.directory.backfill.reportPage, {
      table,
      cursor,
    });
    addCounts(totals, accountIds, page.counts);
    if (page.isDone) return;
    cursor = page.continueCursor;
  }
}

async function countUsersWithoutContact(ctx: ActionCtx, ids: Id<'users'>[]): Promise<number> {
  let count = 0;
  for (let start = 0; start < ids.length; start += REPORT_USER_CHUNK) {
    count += await ctx.runQuery(internal.directory.backfill.usersWithoutContact, {
      userIds: ids.slice(start, start + REPORT_USER_CHUNK),
    });
  }
  return count;
}

/**
 * Read-only dry-run report. `wouldCreateContacts` counts pending candidates, pending applications
 * without a usable account, and distinct full accounts on pending applications that have no contact
 * yet. It equals the number of contacts the backfill would create.
 *
 * Limitation: the account union is held in the action's memory, and each account lookup is bounded
 * to 200 IDs. A deployment with many pending accounts pays one query per 200 accounts.
 */
export const report = internalAction({
  args: {},
  handler: async (ctx): Promise<BackfillReport> => {
    const totals: ReportTotals = {
      pendingCandidates: 0,
      pendingApplications: 0,
      pendingParticipants: 0,
      accountless: 0,
      contactsTotal: 0,
      openDuplicateSuggestions: 0,
    };
    const accountIds = new Set<Id<'users'>>();
    const tables: ReportTable[] = [
      'programmeCandidates',
      'jcepApplications',
      'rotationParticipants',
      'contacts',
      'contactDuplicateSuggestions',
    ];
    for (const table of tables) {
      await collectTable(ctx, table, totals, accountIds);
    }

    const usersWithoutContactCount = await countUsersWithoutContact(ctx, [...accountIds]);
    const counter = await ctx.runQuery(internal.directory.backfill.reportCounter, {});

    return {
      contactsTotal: totals.contactsTotal,
      memberIdHighWater: counter.lastIssued,
      pendingCandidates: totals.pendingCandidates,
      pendingApplications: totals.pendingApplications,
      pendingParticipants: totals.pendingParticipants,
      wouldCreateContacts: totals.pendingCandidates + totals.accountless + usersWithoutContactCount,
      openDuplicateSuggestions: totals.openDuplicateSuggestions,
    };
  },
});
