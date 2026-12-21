/**
 * JCEP Review Forms Backend API
 *
 * Manages the Junior Commander Exposure Programme rotation review forms.
 * Supports collaborative form completion between Buddies and Junior Commanders.
 */

import { paginationOptsValidator } from 'convex/server';
import { ConvexError, v } from 'convex/values';
import type { SessionId } from 'convex-helpers/server/sessions';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import type { Doc, Id } from './_generated/dataModel';
import { type MutationCtx, type QueryCtx, mutation, query } from './_generated/server';
import {
  compareContacts,
  lookupBySearchTerm,
  toPickerRow,
  type ContactPickerRow,
} from './directory/contacts';
import { resolveReviewViewer } from './directory/reviewAccess';
import {
  appendAudit,
  ensureApplicationContact,
  getContactForUser,
  insertContact,
  loadMemberIds,
  memberIdOf,
  requireAssignableContact,
  type AuditActor,
  type DuplicateMatch,
} from './directory/store';
import { getLatestPublishedBank } from './reviewQuestionBanks';
import { paginateReferencePage } from './utils/referencePagination';
import {
  invalidReferenceInput,
  referenceConflict,
  referenceInUse,
  referenceRowNotFound,
  requireNonblankName,
} from './utils/referenceWrites';
import { generateSecureToken, isTokenExpired } from './utils/tokenUtils';
import {
  DIRECTORY_MANAGE_PERMISSION,
  hasPermission,
  REVIEWS_MANAGE_PERMISSION,
  requireAuthenticatedPermission,
} from '../application/auth';
import { normalizeName } from '../application/directory/contract';
import type { Page } from '../application/referenceOperatorContracts';
import {
  BASELINE_QUESTION_BANK_GENERATION,
  CURRENT_REVIEW_SCHEMA_VERSION,
} from '../application/review/contract';
import { getSectionCompletionSummary } from '../application/review/sectionCompletion';
import { getAuthUser } from '../modules/auth/session';

// Schema version constant
export const CURRENT_SCHEMA_VERSION = 1;

/** Old clients send nothing; a protocol-aware client pins the latest published wording. */
const questionBankProtocolValidator = v.optional(v.literal(1));

/**
 * A legacy caller (no protocol) is refused only when the resolved form is pinned above the
 * baseline wording. Checked after the existing auth/token checks so it never leaks existence.
 * Also guards writes a cached client could reach without a fresh detail read.
 */
function requireLegacyReadableBank(form: Doc<'reviewForms'> | null, protocol: 1 | undefined): void {
  if (form === null || protocol === 1) return;
  const generation = form.questionBankGeneration ?? BASELINE_QUESTION_BANK_GENERATION;
  if (generation > BASELINE_QUESTION_BANK_GENERATION) {
    throw new ConvexError({ code: 'UPGRADE_REQUIRED', message: 'This form needs a newer client' });
  }
}

// Age group validator
const ageGroupValidator = v.union(
  v.literal('RK'),
  v.literal('DR'),
  v.literal('AR'),
  v.literal('ER')
);

function validateRotationNumber(rotationNumber: number): void {
  if (rotationNumber < 1 || rotationNumber > 4) {
    throw new Error('rotationNumber must be between 1 and 4');
  }
}

function applyRotationNumberUpdate(
  updates: Partial<Doc<'reviewForms'>>,
  rotationNumber: number
): void {
  validateRotationNumber(rotationNumber);
  updates.rotationNumber = rotationNumber;
}

// fallow-ignore-next-line complexity
export async function resolveRotationLinkForCreate(
  ctx: MutationCtx,
  rotationId: Id<'rotations'> | undefined,
  rotationParticipantId: Id<'rotationParticipants'> | undefined
): Promise<Id<'rotations'> | undefined> {
  if (!rotationParticipantId) {
    return rotationId;
  }

  const participant = await ctx.db.get('rotationParticipants', rotationParticipantId);
  if (!participant) {
    throw new Error('Rotation participant not found');
  }
  if (rotationId && participant.rotationId !== rotationId) {
    throw new Error('Participant does not belong to the specified rotation');
  }

  const formsOnRotation = await ctx.db
    .query('reviewForms')
    .withIndex('by_rotation', (q) => q.eq('rotationId', participant.rotationId))
    .collect();

  const existingForParticipant = formsOnRotation.find(
    (form) => form.rotationParticipantId === rotationParticipantId && form.archivedAt == null
  );

  if (existingForParticipant) {
    throw referenceInUse('A review form already exists for this participant');
  }

  return rotationId ?? participant.rotationId;
}

/**
 * Validates a token for a review form.
 * Token (link) access is intentional and needs no login.
 * See docs/application/review-form-link-access.md.
 *
 * Checks that the form exists, token matches, token is not expired, and form is not submitted.
 *
 * @param form - The review form document
 * @param accessToken - The access token to validate
 * @param expectedToken - The expected token value (buddyAccessToken or jcAccessToken)
 * @returns The validated form
 * @throws Error if validation fails
 */
function _validateTokenAccess(
  form: Doc<'reviewForms'> | null,
  accessToken: string,
  expectedToken: string | null
): Doc<'reviewForms'> {
  if (!form) {
    throw new Error('Form not found');
  }

  if (expectedToken !== accessToken) {
    throw new Error('Invalid access token');
  }

  if (isTokenExpired(form.tokenExpiresAt)) {
    throw new Error('Access token has expired');
  }

  if (form.status === 'submitted') {
    throw new Error('Cannot edit submitted form');
  }

  return form;
}

// Review form status validator
const reviewFormStatusValidator = v.union(
  v.literal('not_started'),
  v.literal('in_progress'),
  v.literal('complete'),
  v.literal('submitted')
);

// Question response validator (captures question text with answer)
const questionResponseValidator = v.object({
  questionText: v.string(),
  answer: v.string(),
});

/**
 * Calculates the form status based on completion of buddy and JC sections.
 * This centralizes the logic for determining form status:
 * - not_started: Neither buddy nor JC has started
 * - in_progress: Either buddy or JC has started but not both completed
 * - complete: Both buddy and JC sections are completed
 * - submitted: Form has been explicitly submitted (handled separately)
 *
 * Note: This function does not change 'submitted' status - once submitted, status
 * can only be changed by admin actions or explicit resubmission flows.
 */
function calculateFormStatus(
  form: Doc<'reviewForms'>
): 'not_started' | 'in_progress' | 'complete' | 'submitted' {
  // Don't change status if already submitted
  if (form.status === 'submitted') {
    return 'submitted';
  }

  const summary = getSectionCompletionSummary(form);

  // Both buddy and JC are complete; `allComplete` carries the same rule the old predicate did.
  if (summary.allComplete) {
    return 'complete';
  }

  // At least one has started (buddy has evaluation OR JC has reflection OR JC has feedback)
  if (summary.completedCount > 0) {
    return 'in_progress';
  }

  // Neither has started
  return 'not_started';
}

/**
 * Get a single review form by ID
 * Users can only access forms where they are the buddy or junior commander
 * Admins can access all forms
 */
export const getReviewForm = query({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
    questionBankProtocol: questionBankProtocolValidator,
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) {
      return null;
    }

    // Check access permissions
    const { isAdmin, isBuddy, isJC } = await resolveReviewViewer(ctx, form, user);
    const viewerAccess = { isAdmin, isBuddy, isJC };

    if (!isAdmin && !isBuddy && !isJC) {
      throw new Error('Not authorized to view this form');
    }

    requireLegacyReadableBank(form, args.questionBankProtocol);

    // Person-facing detail carries the linked contact member IDs, like the lists do.
    const [formWithMemberIds] = await withMemberIds(ctx, [form]);

    // V2: Filter responses based on visibility settings
    // Admins always see everything
    if (isAdmin) {
      return { ...formWithMemberIds, viewerAccess };
    }

    // Filter buddy responses if JC shouldn't see them
    if (isJC && !form.buddyResponsesVisibleToJC) {
      return {
        ...formWithMemberIds,
        buddyEvaluation: null,
        viewerAccess,
      };
    }

    // Filter JC responses if buddy shouldn't see them
    if (isBuddy && !form.jcResponsesVisibleToBuddy) {
      return {
        ...formWithMemberIds,
        jcReflection: null,
        jcFeedback: null,
        viewerAccess,
      };
    }

    return { ...formWithMemberIds, viewerAccess };
  },
});

/**
 * The bearer-token payload: every stored field except the two contact links, which are
 * projected as explicit nulls. `Omit` keeps the projection exhaustive, so a new schema field
 * must be listed here.
 */
type TokenFormBase = Omit<Doc<'reviewForms'>, 'juniorCommanderContactId' | 'buddyContactId'>;

/**
 * Token payload: the form's own two contact links and their member IDs, and no other directory
 * data (PRD R13, D18).
 */
type TokenForm = TokenFormBase & {
  buddyContactId: Id<'contacts'> | null;
  juniorCommanderContactId: Id<'contacts'> | null;
  buddyMemberId: string | null;
  juniorCommanderMemberId: string | null;
};

/** Explicit field copy. Optional fields stay absent instead of holding `undefined`. */
// The exhaustive field list is intentional; it keeps the token payload stable.
// fallow-ignore-next-line complexity
function toTokenForm(form: Doc<'reviewForms'>): TokenFormBase {
  return {
    _id: form._id,
    _creationTime: form._creationTime,
    schemaVersion: form.schemaVersion,
    ...(form.questionBankGeneration === undefined
      ? {}
      : { questionBankGeneration: form.questionBankGeneration }),
    buddyAccessToken: form.buddyAccessToken,
    jcAccessToken: form.jcAccessToken,
    tokenExpiresAt: form.tokenExpiresAt,
    buddyResponsesVisibleToJC: form.buddyResponsesVisibleToJC,
    jcResponsesVisibleToBuddy: form.jcResponsesVisibleToBuddy,
    visibilityChangedAt: form.visibilityChangedAt,
    visibilityChangedBy: form.visibilityChangedBy,
    rotationYear: form.rotationYear,
    rotationNumber: form.rotationNumber,
    ...(form.rotationQuarter === undefined ? {} : { rotationQuarter: form.rotationQuarter }),
    buddyUserId: form.buddyUserId,
    buddyName: form.buddyName,
    juniorCommanderUserId: form.juniorCommanderUserId,
    juniorCommanderName: form.juniorCommanderName,
    ageGroup: form.ageGroup,
    evaluationDate: form.evaluationDate,
    ...(form.rotationId === undefined ? {} : { rotationId: form.rotationId }),
    ...(form.rotationParticipantId === undefined
      ? {}
      : { rotationParticipantId: form.rotationParticipantId }),
    nextRotationPreference: form.nextRotationPreference,
    buddyEvaluation: form.buddyEvaluation,
    jcReflection: form.jcReflection,
    jcFeedback: form.jcFeedback,
    status: form.status,
    submittedAt: form.submittedAt,
    submittedBy: form.submittedBy,
    createdBy: form.createdBy,
    ...(form.archivedAt === undefined ? {} : { archivedAt: form.archivedAt }),
    ...(form.archivedBy === undefined ? {} : { archivedBy: form.archivedBy }),
  };
}

/** Add the form's own contact links, null when unlinked, and their member IDs. */
async function toTokenView(ctx: QueryCtx, form: Doc<'reviewForms'>): Promise<TokenForm> {
  const identities = await loadMemberIds(ctx, [form.buddyContactId, form.juniorCommanderContactId]);
  return {
    ...toTokenForm(form),
    buddyContactId: form.buddyContactId ?? null,
    juniorCommanderContactId: form.juniorCommanderContactId ?? null,
    buddyMemberId: memberIdOf(identities, form.buddyContactId),
    juniorCommanderMemberId: memberIdOf(identities, form.juniorCommanderContactId),
  };
}

/**
 * Get a review form by access token (for anonymous access)
 * Returns the form with appropriate filtering based on token type
 *
 * Link access is intentional: the token is a bearer credential and no login is required.
 * Returning both role tokens and the other participant's submitted state is accepted by design.
 * See docs/application/review-form-link-access.md.
 */
export const getReviewFormByToken = query({
  args: {
    accessToken: v.string(),
    questionBankProtocol: questionBankProtocolValidator,
  },
  handler: async (ctx, args) => {
    // Try to find form by buddy token
    const formByBuddyToken = await ctx.db
      .query('reviewForms')
      .withIndex('by_buddy_access_token', (q) => q.eq('buddyAccessToken', args.accessToken))
      .first();

    if (formByBuddyToken) {
      if (isTokenExpired(formByBuddyToken.tokenExpiresAt)) {
        throw new Error('Access token has expired');
      }

      requireLegacyReadableBank(formByBuddyToken, args.questionBankProtocol);

      // V2: Filter JC responses if buddy shouldn't see them
      const tokenForm = await toTokenView(ctx, formByBuddyToken);
      const filteredForm = formByBuddyToken.jcResponsesVisibleToBuddy
        ? tokenForm
        : {
            ...tokenForm,
            jcReflection: null,
            jcFeedback: null,
          };

      // Return form with buddy access level
      return {
        form: filteredForm,
        accessLevel: 'buddy' as const,
      };
    }

    // Try to find form by JC token
    const formByJCToken = await ctx.db
      .query('reviewForms')
      .withIndex('by_jc_access_token', (q) => q.eq('jcAccessToken', args.accessToken))
      .first();

    if (formByJCToken) {
      if (isTokenExpired(formByJCToken.tokenExpiresAt)) {
        throw new Error('Access token has expired');
      }

      requireLegacyReadableBank(formByJCToken, args.questionBankProtocol);

      // V2: Filter buddy responses if JC shouldn't see them
      const tokenForm = await toTokenView(ctx, formByJCToken);
      const filteredForm = formByJCToken.buddyResponsesVisibleToJC
        ? tokenForm
        : {
            ...tokenForm,
            buddyEvaluation: null,
          };

      // Return form with JC access level
      return {
        form: filteredForm,
        accessLevel: 'jc' as const,
      };
    }

    // Token not found
    return null;
  },
});

/** Person-facing list rows carry both contact member IDs; an unlinked side is null. */
type ReviewFormWithMemberIds = Doc<'reviewForms'> & {
  juniorCommanderMemberId: string | null;
  buddyMemberId: string | null;
};

/** Add the member IDs the person-facing lists show. Never returns a name or a phone. */
async function withMemberIds(
  ctx: QueryCtx,
  forms: Doc<'reviewForms'>[]
): Promise<ReviewFormWithMemberIds[]> {
  const identities = await loadMemberIds(
    ctx,
    forms.flatMap((form) => [form.juniorCommanderContactId, form.buddyContactId])
  );
  return forms.map((form) => ({
    ...form,
    juniorCommanderMemberId: memberIdOf(identities, form.juniorCommanderContactId),
    buddyMemberId: memberIdOf(identities, form.buddyContactId),
  }));
}

/**
 * Get review forms by year for the current user
 * Returns forms where the user is either the buddy or junior commander
 */
export const getReviewFormsByYear = query({
  args: {
    ...SessionIdArg,
    year: v.number(),
    rotationNumber: v.optional(v.number()), // Optional rotation number filter (1-4)
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    let buddyForms: Doc<'reviewForms'>[];
    let jcForms: Doc<'reviewForms'>[];
    const contact = await getContactForUser(ctx, user._id);

    if (args.rotationNumber !== undefined) {
      const rotationNumber = args.rotationNumber; // Type narrowing
      // Get forms where user is buddy (with rotation number filter)
      buddyForms = await ctx.db
        .query('reviewForms')
        .withIndex('by_year_number_and_buddy', (q) =>
          q
            .eq('rotationYear', args.year)
            .eq('rotationNumber', rotationNumber)
            .eq('buddyUserId', user._id)
        )
        .collect();

      // Get forms where user is JC (with rotation number filter)
      jcForms = await ctx.db
        .query('reviewForms')
        .withIndex('by_year_number_and_jc', (q) =>
          q
            .eq('rotationYear', args.year)
            .eq('rotationNumber', rotationNumber)
            .eq('juniorCommanderUserId', user._id)
        )
        .collect();

      if (contact) {
        // The contact indexes have no rotation-number key, so filter that field in memory.
        const buddyByContact = await ctx.db
          .query('reviewForms')
          .withIndex('by_year_and_buddy_contact', (q) =>
            q.eq('rotationYear', args.year).eq('buddyContactId', contact._id)
          )
          .collect();
        buddyForms = [
          ...buddyForms,
          ...buddyByContact.filter((form) => form.rotationNumber === rotationNumber),
        ];

        const jcByContact = await ctx.db
          .query('reviewForms')
          .withIndex('by_year_and_jc_contact', (q) =>
            q.eq('rotationYear', args.year).eq('juniorCommanderContactId', contact._id)
          )
          .collect();
        jcForms = [
          ...jcForms,
          ...jcByContact.filter((form) => form.rotationNumber === rotationNumber),
        ];
      }
    } else {
      // Get forms where user is buddy (no rotation number filter)
      buddyForms = await ctx.db
        .query('reviewForms')
        .withIndex('by_year_and_buddy', (q) =>
          q.eq('rotationYear', args.year).eq('buddyUserId', user._id)
        )
        .collect();

      // Get forms where user is JC (no rotation number filter)
      jcForms = await ctx.db
        .query('reviewForms')
        .withIndex('by_year_and_jc', (q) =>
          q.eq('rotationYear', args.year).eq('juniorCommanderUserId', user._id)
        )
        .collect();

      if (contact) {
        buddyForms = [
          ...buddyForms,
          ...(await ctx.db
            .query('reviewForms')
            .withIndex('by_year_and_buddy_contact', (q) =>
              q.eq('rotationYear', args.year).eq('buddyContactId', contact._id)
            )
            .collect()),
        ];
        jcForms = [
          ...jcForms,
          ...(await ctx.db
            .query('reviewForms')
            .withIndex('by_year_and_jc_contact', (q) =>
              q.eq('rotationYear', args.year).eq('juniorCommanderContactId', contact._id)
            )
            .collect()),
        ];
      }
    }

    // Combine and deduplicate
    const allForms = [...buddyForms, ...jcForms];
    const uniqueForms = Array.from(new Map(allForms.map((form) => [form._id, form])).values());

    return await withMemberIds(
      ctx,
      uniqueForms.sort((a, b) => b._creationTime - a._creationTime)
    );
  },
});

/**
 * Get all review forms for a specific user (admin or self)
 */
export const getReviewFormsByUser = query({
  args: {
    ...SessionIdArg,
    userId: v.optional(v.id('users')),
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    const targetUserId = args.userId || user._id;

    // Only admins can view other users' forms
    if (targetUserId !== user._id && !hasPermission(user, REVIEWS_MANAGE_PERMISSION)) {
      throw new Error('Not authorized to view other users forms');
    }

    // Get forms where target user is buddy
    const buddyForms = await ctx.db
      .query('reviewForms')
      .withIndex('by_buddy', (q) => q.eq('buddyUserId', targetUserId))
      .collect();

    // Get forms where target user is JC
    const jcForms = await ctx.db
      .query('reviewForms')
      .withIndex('by_junior_commander', (q) => q.eq('juniorCommanderUserId', targetUserId))
      .collect();

    // A contact-linked account may have no user ID on the form. Union those reads.
    const contact = await getContactForUser(ctx, targetUserId);
    let allForms = [...buddyForms, ...jcForms];
    if (contact) {
      const buddyByContact = await ctx.db
        .query('reviewForms')
        .withIndex('by_buddy_contact', (q) => q.eq('buddyContactId', contact._id))
        .collect();
      const jcByContact = await ctx.db
        .query('reviewForms')
        .withIndex('by_jc_contact', (q) => q.eq('juniorCommanderContactId', contact._id))
        .collect();
      allForms = [...allForms, ...buddyByContact, ...jcByContact];
    }

    // Combine and deduplicate
    const uniqueForms = Array.from(new Map(allForms.map((form) => [form._id, form])).values());

    return await withMemberIds(
      ctx,
      uniqueForms.sort((a, b) => b._creationTime - a._creationTime)
    );
  },
});

/**
 * Get all review forms where the user is a buddy
 * V2: For buddy aggregated view
 */
export const getReviewFormsByBuddy = query({
  args: {
    ...SessionIdArg,
    year: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    // Get forms where user is buddy
    const query = ctx.db
      .query('reviewForms')
      .withIndex('by_buddy', (q) => q.eq('buddyUserId', user._id));

    const userIdForms = await query.collect();
    const contact = await getContactForUser(ctx, user._id);
    const contactForms = contact
      ? await ctx.db
          .query('reviewForms')
          .withIndex('by_buddy_contact', (q) => q.eq('buddyContactId', contact._id))
          .collect()
      : [];

    const forms = Array.from(
      new Map([...userIdForms, ...contactForms].map((form) => [form._id, form])).values()
    );

    // Filter by year if provided
    const filteredForms = args.year
      ? forms.filter((form) => form.rotationYear === args.year)
      : forms;

    return await withMemberIds(
      ctx,
      filteredForms.sort((a, b) => b._creationTime - a._creationTime)
    );
  },
});

/**
 * Get all review forms by year (admin only)
 * Supports optional filtering by status, age group, and archived status
 */
export const getAllReviewFormsByYear = query({
  args: {
    ...SessionIdArg,
    year: v.number(),
    rotationNumber: v.optional(v.number()), // Optional rotation number filter (1-4)
    status: v.optional(reviewFormStatusValidator),
    ageGroup: v.optional(ageGroupValidator),
    includeArchived: v.optional(v.boolean()), // true = show archived only, false/undefined = show active only
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    // Only admins can view all forms
    if (!hasPermission(user, REVIEWS_MANAGE_PERMISSION)) {
      throw new Error('Not authorized - admin access required');
    }

    // Query by year, rotation number (if provided), and optional status
    let forms: Doc<'reviewForms'>[];

    if (args.rotationNumber !== undefined && args.status !== undefined) {
      // Both rotation number and status specified - use combined index
      const rotationNumber = args.rotationNumber; // Type narrowing
      const status = args.status;
      forms = await ctx.db
        .query('reviewForms')
        .withIndex('by_year_number_and_status', (q) =>
          q.eq('rotationYear', args.year).eq('rotationNumber', rotationNumber).eq('status', status)
        )
        .collect();
    } else if (args.rotationNumber !== undefined) {
      // Only rotation number specified
      const rotationNumber = args.rotationNumber; // Type narrowing
      forms = await ctx.db
        .query('reviewForms')
        .withIndex('by_rotation_year_number', (q) =>
          q.eq('rotationYear', args.year).eq('rotationNumber', rotationNumber)
        )
        .collect();
    } else if (args.status !== undefined) {
      // Only status specified
      const status = args.status;
      forms = await ctx.db
        .query('reviewForms')
        .withIndex('by_year_and_status', (q) =>
          q.eq('rotationYear', args.year).eq('status', status)
        )
        .collect();
    } else {
      // Neither rotation number nor status specified
      forms = await ctx.db
        .query('reviewForms')
        .withIndex('by_rotation_year', (q) => q.eq('rotationYear', args.year))
        .collect();
    }

    // Filter by age group if specified
    if (args.ageGroup) {
      forms = forms.filter((form) => form.ageGroup === args.ageGroup);
    }

    // Filter by archived status
    if (args.includeArchived === true) {
      // Show only archived forms
      forms = forms.filter((form) => form.archivedAt != null);
    } else {
      // Show only active (non-archived) forms
      forms = forms.filter((form) => form.archivedAt == null);
    }

    return forms.sort((a, b) => b._creationTime - a._creationTime);
  },
});

/**
 * Get all review forms for a rotation (admin only).
 */
export const getReviewFormsByRotation = query({
  args: {
    ...SessionIdArg,
    rotationId: v.id('rotations'),
    includeArchived: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }
    if (!hasPermission(user, REVIEWS_MANAGE_PERMISSION)) {
      throw new Error('Not authorized - admin access required');
    }

    let forms = await ctx.db
      .query('reviewForms')
      .withIndex('by_rotation', (q) => q.eq('rotationId', args.rotationId))
      .collect();

    if (args.includeArchived === true) {
      forms = forms.filter((form) => form.archivedAt != null);
    } else {
      forms = forms.filter((form) => form.archivedAt == null);
    }

    return await withMemberIds(
      ctx,
      forms.sort((a, b) => a.juniorCommanderName.localeCompare(b.juniorCommanderName))
    );
  },
});

/** Creation fields the caller validates. The shared insert stores them as given. */
type CreateFormFields = Pick<
  Doc<'reviewForms'>,
  | 'rotationYear'
  | 'rotationNumber'
  | 'buddyUserId'
  | 'juniorCommanderUserId'
  | 'ageGroup'
  | 'evaluationDate'
  | 'rotationId'
  | 'rotationParticipantId'
> & {
  juniorCommanderContactId?: Id<'contacts'>;
  buddyContactId: Id<'contacts'>;
};

/**
 * Generate a buddy and junior commander token pair that no other form uses.
 * Shared by form creation and token regeneration.
 */
async function generateUniqueAccessTokens(
  ctx: MutationCtx
): Promise<{ buddyAccessToken: string; jcAccessToken: string }> {
  const buddyAccessToken = generateSecureToken();
  const jcAccessToken = generateSecureToken();

  const existingBuddyToken = await ctx.db
    .query('reviewForms')
    .withIndex('by_buddy_access_token', (q) => q.eq('buddyAccessToken', buddyAccessToken))
    .first();
  const existingJCToken = await ctx.db
    .query('reviewForms')
    .withIndex('by_jc_access_token', (q) => q.eq('jcAccessToken', jcAccessToken))
    .first();

  if (existingBuddyToken || existingJCToken) {
    throw new Error('Token collision detected. Please try again.');
  }
  return { buddyAccessToken, jcAccessToken };
}

/**
 * Resolve the two person links for a new form and snapshot their directory names.
 * A rotation participant supplies the Junior Commander contact. Every form needs a commander
 * buddy contact. This is the only place that writes the creation link rules, so no creation
 * path can record a typed name as the person link.
 */
// fallow-ignore-next-line complexity
async function resolveFormContacts(
  ctx: MutationCtx,
  fields: CreateFormFields,
  createdBy: Id<'users'>
): Promise<{
  juniorCommanderContactId: Id<'contacts'>;
  buddyContactId: Id<'contacts'>;
  buddyName: string;
  juniorCommanderName: string;
}> {
  let juniorCommanderContactId: Id<'contacts'> | undefined;

  if (fields.rotationParticipantId) {
    const participant = await ctx.db.get('rotationParticipants', fields.rotationParticipantId);
    if (!participant) {
      throw invalidReferenceInput('Participant not found');
    }
    juniorCommanderContactId = participant.contactId;
    if (juniorCommanderContactId === undefined && participant.applicationId) {
      const application = await ctx.db.get('jcepApplications', participant.applicationId);
      if (application) {
        const contact = await ensureApplicationContact(ctx, application, {
          kind: 'user',
          userId: createdBy,
        });
        await ctx.db.patch('rotationParticipants', participant._id, { contactId: contact._id });
        juniorCommanderContactId = contact._id;
      }
    }
    if (juniorCommanderContactId === undefined) {
      throw invalidReferenceInput('Participant has no contact');
    }
    if (
      fields.juniorCommanderContactId !== undefined &&
      fields.juniorCommanderContactId !== juniorCommanderContactId
    ) {
      throw invalidReferenceInput('Junior Commander contact does not match the participant');
    }
  } else {
    if (fields.juniorCommanderContactId === undefined) {
      throw invalidReferenceInput('Junior Commander contact is required');
    }
    const juniorCommander = await ctx.db.get('contacts', fields.juniorCommanderContactId);
    if (!juniorCommander || juniorCommander.status !== 'active') {
      throw invalidReferenceInput('Junior Commander contact is not active');
    }
    juniorCommanderContactId = juniorCommander._id;
  }

  const juniorCommander = await ctx.db.get('contacts', juniorCommanderContactId);
  if (!juniorCommander) {
    throw invalidReferenceInput('Junior Commander contact not found');
  }

  const buddy = await ctx.db.get('contacts', fields.buddyContactId);
  if (!buddy || buddy.status !== 'active' || buddy.stage !== 'commander') {
    throw invalidReferenceInput('Buddy must be a commander contact');
  }

  return {
    juniorCommanderContactId,
    buddyContactId: buddy._id,
    buddyName: buddy.displayName,
    juniorCommanderName: juniorCommander.displayName,
  };
}

/**
 * Insert a review form with fresh access tokens. Owns user checks, the token collision guard,
 * the rotation link rules, the contact link rules, the question bank generation and the initial
 * section state. Both the legacy mutation and the operator mutation call this helper.
 */
// fallow-ignore-next-line complexity
export async function insertReviewForm(
  ctx: MutationCtx,
  fields: CreateFormFields,
  createdBy: Id<'users'>
): Promise<Id<'reviewForms'>> {
  // Verify buddy user exists if provided
  if (fields.buddyUserId !== null) {
    const buddyUser = await ctx.db.get('users', fields.buddyUserId);
    if (!buddyUser) {
      throw new Error('Buddy user not found');
    }
  }

  // Verify JC user exists if provided
  if (fields.juniorCommanderUserId) {
    const jcUser = await ctx.db.get('users', fields.juniorCommanderUserId);
    if (!jcUser) {
      throw new Error('Junior Commander user not found');
    }
  }

  const contacts = await resolveFormContacts(ctx, fields, createdBy);

  const { buddyAccessToken, jcAccessToken } = await generateUniqueAccessTokens(ctx);

  // Validate rotation number
  validateRotationNumber(fields.rotationNumber);

  let resolvedRotationId = fields.rotationId;

  if (fields.rotationParticipantId) {
    resolvedRotationId = await resolveRotationLinkForCreate(
      ctx,
      fields.rotationId,
      fields.rotationParticipantId
    );
  }

  const publishedBank = await getLatestPublishedBank(ctx, CURRENT_REVIEW_SCHEMA_VERSION);
  const questionBankGeneration = publishedBank?.generation ?? BASELINE_QUESTION_BANK_GENERATION;

  return ctx.db.insert('reviewForms', {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    questionBankGeneration,

    // V2: Access tokens
    buddyAccessToken,
    jcAccessToken,
    tokenExpiresAt: null, // No expiry by default

    // V2: Visibility control (default: hidden until admin reveals)
    buddyResponsesVisibleToJC: false,
    jcResponsesVisibleToBuddy: false,
    visibilityChangedAt: null,
    visibilityChangedBy: null,

    rotationYear: fields.rotationYear,
    rotationNumber: fields.rotationNumber,
    buddyUserId: fields.buddyUserId,
    buddyName: contacts.buddyName,
    juniorCommanderUserId: fields.juniorCommanderUserId,
    juniorCommanderName: contacts.juniorCommanderName,
    juniorCommanderContactId: contacts.juniorCommanderContactId,
    buddyContactId: contacts.buddyContactId,
    ageGroup: fields.ageGroup,
    evaluationDate: fields.evaluationDate,
    rotationId: resolvedRotationId,
    rotationParticipantId: fields.rotationParticipantId,
    nextRotationPreference: null,
    buddyEvaluation: null,
    jcReflection: null,
    jcFeedback: null,
    status: 'not_started',
    submittedAt: null,
    submittedBy: null,
    createdBy,
  });
}

/**
 * Create a new review form
 */
export const createReviewForm = mutation({
  args: {
    ...SessionIdArg,
    rotationYear: v.number(),
    rotationNumber: v.number(), // 1-4
    buddyUserId: v.union(v.id('users'), v.null()),
    buddyContactId: v.id('contacts'),
    juniorCommanderUserId: v.union(v.id('users'), v.null()),
    juniorCommanderContactId: v.optional(v.id('contacts')),
    ageGroup: ageGroupValidator,
    evaluationDate: v.number(),
    rotationId: v.optional(v.id('rotations')),
    rotationParticipantId: v.optional(v.id('rotationParticipants')),
    questionBankProtocol: questionBankProtocolValidator,
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }
    // Form creation is an admin task (R20). No path creates a form without reviews:manage.
    requireAuthenticatedPermission(user, REVIEWS_MANAGE_PERMISSION);

    const formId = await insertReviewForm(
      ctx,
      {
        rotationYear: args.rotationYear,
        rotationNumber: args.rotationNumber,
        buddyUserId: args.buddyUserId,
        buddyContactId: args.buddyContactId,
        juniorCommanderUserId: args.juniorCommanderUserId,
        juniorCommanderContactId: args.juniorCommanderContactId,
        ageGroup: args.ageGroup,
        evaluationDate: args.evaluationDate,
        rotationId: args.rotationId,
        rotationParticipantId: args.rotationParticipantId,
      },
      user._id
    );

    // Return form ID and tokens for admin to distribute
    const form = await ctx.db.get('reviewForms', formId);
    if (!form) {
      throw new Error('Failed to retrieve created form');
    }
    return {
      formId,
      buddyAccessToken: form.buddyAccessToken,
      jcAccessToken: form.jcAccessToken,
    };
  },
});

/**
 * Update the particulars section of a review form
 * Only the creator or admin can update particulars
 */
export const updateParticulars = mutation({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
    rotationYear: v.optional(v.number()),
    rotationNumber: v.optional(v.number()),
    buddyName: v.optional(v.string()),
    juniorCommanderName: v.optional(v.string()),
    ageGroup: v.optional(ageGroupValidator),
    evaluationDate: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) {
      throw new Error('Form not found');
    }

    // Check if form is submitted
    if (form.status === 'submitted') {
      throw new Error('Cannot edit submitted form');
    }

    // Check permissions
    const isAdmin = hasPermission(user, REVIEWS_MANAGE_PERMISSION);
    const isCreator = form.createdBy === user._id;

    if (!isAdmin && !isCreator) {
      throw new Error('Not authorized to update particulars');
    }

    refuseNameArguments(args);

    await ctx.db.patch('reviewForms', args.formId, buildParticularsPatch(args));
  },
});

/** Particulars fields a caller may change. Each omitted field keeps its stored value. */
type ParticularsFields = {
  rotationYear?: number;
  rotationNumber?: number;
  ageGroup?: 'RK' | 'DR' | 'AR' | 'ER';
  evaluationDate?: number;
};

/** Build the patch for the provided particulars only. Shared by the legacy and operator updates. */
// fallow-ignore-next-line complexity
function buildParticularsPatch(fields: ParticularsFields): Partial<Doc<'reviewForms'>> {
  const updates: Partial<Doc<'reviewForms'>> = {};
  if (fields.rotationYear !== undefined) updates.rotationYear = fields.rotationYear;
  if (fields.rotationNumber !== undefined)
    applyRotationNumberUpdate(updates, fields.rotationNumber);
  if (fields.ageGroup !== undefined) updates.ageGroup = fields.ageGroup;
  if (fields.evaluationDate !== undefined) updates.evaluationDate = fields.evaluationDate;
  return updates;
}

const contactFieldRoleValidator = v.union(v.literal('buddy'), v.literal('juniorCommander'));
type ContactFieldRole = 'buddy' | 'juniorCommander';

/** Refuse a contact that cannot link to this role. Reuses the directory refusal messages. */
async function requireLinkableContact(
  ctx: MutationCtx,
  role: ContactFieldRole,
  ref: string
): Promise<Doc<'contacts'>> {
  const contact = await requireAssignableContact(ctx, ref);
  if (role === 'buddy' && contact.stage !== 'commander') {
    throw invalidReferenceInput('Buddy must be a commander contact');
  }
  return contact;
}

/** Refuse an exact active same-scope name match. Return the trimmed display name. */
async function requireFreshFieldName(
  ctx: QueryCtx,
  role: ContactFieldRole,
  typedName: string
): Promise<string> {
  const displayName = requireNonblankName(typedName, 'Display name');
  const nameKey = normalizeName(displayName);
  const existing =
    role === 'buddy'
      ? await ctx.db
          .query('contacts')
          .withIndex('by_status_stage_name', (q) =>
            q.eq('status', 'active').eq('stage', 'commander').eq('nameKey', nameKey)
          )
          .first()
      : await ctx.db
          .query('contacts')
          .withIndex('by_status_name', (q) => q.eq('status', 'active').eq('nameKey', nameKey))
          .first();
  if (existing) throw referenceConflict('Contact with this name already exists');
  return displayName;
}

/**
 * Write link_review_form audits for a link change and return the form patch that links the
 * role and refreshes the name snapshot. The caller commits the patch in the same transaction.
 * A same-contact save writes no audit row.
 */
async function applyFormContactLink(
  ctx: MutationCtx,
  form: Doc<'reviewForms'>,
  role: ContactFieldRole,
  target: { contactId: Id<'contacts'>; displayName: string },
  actor: AuditActor
): Promise<Partial<Doc<'reviewForms'>>> {
  const current = role === 'buddy' ? form.buddyContactId : form.juniorCommanderContactId;
  if (current !== target.contactId) {
    const changes = [
      {
        field: role === 'buddy' ? 'buddyFormLink' : 'juniorCommanderFormLink',
        before: current === undefined ? null : String(current),
        after: String(target.contactId),
      },
    ];
    await appendAudit(ctx, {
      contactId: target.contactId,
      action: 'link_review_form',
      actor,
      changes,
      relatedId: String(form._id),
    });
    if (current !== undefined) {
      await appendAudit(ctx, {
        contactId: current,
        action: 'link_review_form',
        actor,
        changes,
        relatedId: String(form._id),
      });
    }
  }
  return role === 'buddy'
    ? { buddyContactId: target.contactId, buddyName: target.displayName }
    : { juniorCommanderContactId: target.contactId, juniorCommanderName: target.displayName };
}

/** No particulars path accepts a name-only edit (PRD R7, R8). */
function refuseNameArguments(args: { buddyName?: string; juniorCommanderName?: string }): void {
  if (args.buddyName !== undefined) {
    throw invalidReferenceInput('Buddy name must change through a contact link');
  }
  if (args.juniorCommanderName !== undefined) {
    throw invalidReferenceInput('Junior Commander name must change through a contact link');
  }
}

/**
 * Link an existing contact, or create and link a new one, for one contact field of a form.
 * One transaction owns the contact create, role row, link, name snapshot, audit and hints.
 * `expectedContactId` is the link the field saw when it opened, so a concurrent link is a
 * CONFLICT rather than a silent overwrite.
 */
export const updateParticularsContact = mutation({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
    role: contactFieldRoleValidator,
    expectedContactId: v.union(v.id('contacts'), v.null()),
    save: v.union(
      v.object({ contactId: v.id('contacts') }),
      v.object({
        create: v.object({
          displayName: v.string(),
          phone: v.optional(v.string()),
          email: v.optional(v.string()),
          birthYear: v.optional(v.number()),
        }),
      })
    ),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    contactId: Id<'contacts'>;
    memberId: string;
    possibleDuplicates: DuplicateMatch[];
  }> => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    requireAuthenticatedPermission(user, DIRECTORY_MANAGE_PERMISSION);

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) throw referenceRowNotFound('Review form not found');

    const isAdmin = hasPermission(user, REVIEWS_MANAGE_PERMISSION);
    if (!isAdmin && form.createdBy !== user._id) {
      throw new ConvexError({
        code: 'FORBIDDEN',
        message: 'Not authorized to update particulars',
      });
    }
    if (form.status === 'submitted') throw referenceConflict('Form was submitted');

    const current = args.role === 'buddy' ? form.buddyContactId : form.juniorCommanderContactId;
    if ((current ?? null) !== args.expectedContactId) {
      throw referenceConflict('Form link changed');
    }

    const actor: AuditActor = { kind: 'user', userId: user._id };

    if ('create' in args.save) {
      const displayName = await requireFreshFieldName(ctx, args.role, args.save.create.displayName);
      const created = await insertContact(ctx, {
        displayName,
        phone: args.save.create.phone,
        email: args.save.create.email,
        birthYear: args.save.create.birthYear,
        actor,
        initialRoles:
          args.role === 'buddy' ? [{ role: 'commander', source: 'promotion' }] : undefined,
      });
      const linkPatch = await applyFormContactLink(
        ctx,
        form,
        args.role,
        { contactId: created.contactId, displayName },
        actor
      );
      await ctx.db.patch('reviewForms', form._id, linkPatch);
      return created;
    }

    const linked = await requireLinkableContact(ctx, args.role, args.save.contactId);
    const linkPatch = await applyFormContactLink(
      ctx,
      form,
      args.role,
      { contactId: linked._id, displayName: linked.displayName },
      actor
    );
    await ctx.db.patch('reviewForms', form._id, linkPatch);
    return { contactId: linked._id, memberId: linked.memberId, possibleDuplicates: [] };
  },
});

/** Token options search bounds: a 2-character minimum and 20 rows (PRD R12, D19). */
const CONTACT_OPTION_MIN_LENGTH = 2;
const CONTACT_OPTION_LIMIT = 20;

/** Why a token-scoped options request returned no rows. */
export type ContactOptionRefusal = 'invalid_token' | 'form_submitted';

/** Token-scoped picker options. Client-reachable refusals return as a value, never throw. */
export type TokenContactOptionsResult =
  { rows: ContactPickerRow[]; refusal: null } | { rows: []; refusal: ContactOptionRefusal };

/**
 * Public picker options for the token route (PRD R12). No session. Either valid token may
 * request either role scope. Never returns a full phone number, an email address, tags,
 * account data, a user id, audit data or form links.
 */
export const listContactOptionsByToken = query({
  args: {
    accessToken: v.string(),
    role: contactFieldRoleValidator,
    search: v.string(),
  },
  handler: async (ctx, args): Promise<TokenContactOptionsResult> => {
    const formByBuddyToken = await ctx.db
      .query('reviewForms')
      .withIndex('by_buddy_access_token', (q) => q.eq('buddyAccessToken', args.accessToken))
      .first();
    const form =
      formByBuddyToken ??
      (await ctx.db
        .query('reviewForms')
        .withIndex('by_jc_access_token', (q) => q.eq('jcAccessToken', args.accessToken))
        .first());
    if (!form) return { rows: [], refusal: 'invalid_token' };
    if (isTokenExpired(form.tokenExpiresAt)) return { rows: [], refusal: 'invalid_token' };
    if (form.status === 'submitted') return { rows: [], refusal: 'form_submitted' };

    const term = args.search.trim();
    if (term.length < CONTACT_OPTION_MIN_LENGTH) return { rows: [], refusal: null };

    const stage = args.role === 'buddy' ? 'commander' : undefined;
    const found = await lookupBySearchTerm(ctx, term, 'active', stage);
    // Only the name search index applies status and stage; the other index kinds return
    // unfiltered rows, so the role scope filter runs here for every lookup kind.
    const rows = found
      .filter(
        (contact) => contact.status === 'active' && (stage === undefined || contact.stage === stage)
      )
      .sort(compareContacts)
      .slice(0, CONTACT_OPTION_LIMIT)
      .map(toPickerRow);
    return { rows, refusal: null };
  },
});

/**
 * Require a valid, unexpired link token for the form. Either role token passes. The refusal is
 * the UNAUTHORIZED pair the token save refusal table names (PRD R8, R11).
 */
function requireLinkAccessToken(form: Doc<'reviewForms'>, accessToken: string): void {
  const matchesEitherRole =
    form.buddyAccessToken === accessToken || form.jcAccessToken === accessToken;
  if (!matchesEitherRole || isTokenExpired(form.tokenExpiresAt)) {
    throw new ConvexError({
      code: 'UNAUTHORIZED',
      message: 'Access link is invalid or has expired',
    });
  }
}

/**
 * Link an existing contact to one contact field of a form through its access link (PRD R8).
 * One transaction owns the token check, the link compare-and-set, the link, the name snapshot
 * and the audit rows. No session and no create path.
 */
export const updateParticularsContactByToken = mutation({
  args: {
    accessToken: v.string(),
    formId: v.id('reviewForms'),
    role: contactFieldRoleValidator,
    expectedContactId: v.union(v.id('contacts'), v.null()),
    contactId: v.id('contacts'),
  },
  handler: async (ctx, args): Promise<{ contactId: Id<'contacts'>; memberId: string }> => {
    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) throw referenceRowNotFound('Review form not found');
    requireLinkAccessToken(form, args.accessToken);

    if (form.status === 'submitted') throw referenceConflict('Form was submitted');

    const current = args.role === 'buddy' ? form.buddyContactId : form.juniorCommanderContactId;
    if ((current ?? null) !== args.expectedContactId) {
      throw referenceConflict('Form link changed');
    }

    const linked = await requireLinkableContact(ctx, args.role, args.contactId);
    const linkPatch = await applyFormContactLink(
      ctx,
      form,
      args.role,
      { contactId: linked._id, displayName: linked.displayName },
      { kind: 'access_link' }
    );
    await ctx.db.patch('reviewForms', form._id, linkPatch);
    return { contactId: linked._id, memberId: linked.memberId };
  },
});

/**
 * Update the buddy evaluation section
 * Only the buddy or admin can update this section
 */
export const updateBuddyEvaluation = mutation({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
    tasksParticipated: questionResponseValidator,
    strengths: questionResponseValidator,
    areasForImprovement: questionResponseValidator,
    wordsOfEncouragement: questionResponseValidator,
    questionBankProtocol: questionBankProtocolValidator,
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) {
      throw new Error('Form not found');
    }

    // Check if form is submitted
    if (form.status === 'submitted') {
      throw new Error('Cannot edit submitted form');
    }

    // Check permissions
    const { isAdmin, isBuddy } = await resolveReviewViewer(ctx, form, user);

    if (!isAdmin && !isBuddy) {
      throw new Error('Not authorized to update buddy evaluation');
    }

    requireLegacyReadableBank(form, args.questionBankProtocol);

    await ctx.db.patch('reviewForms', args.formId, {
      buddyEvaluation: {
        tasksParticipated: args.tasksParticipated,
        strengths: args.strengths,
        areasForImprovement: args.areasForImprovement,
        wordsOfEncouragement: args.wordsOfEncouragement,
        completedAt: Date.now(),
        completedBy: user._id,
      },
    });

    // Recalculate status based on completion
    const updatedForm = await ctx.db.get('reviewForms', args.formId);
    if (updatedForm) {
      const newStatus = calculateFormStatus(updatedForm);
      await ctx.db.patch('reviewForms', args.formId, { status: newStatus });
    }
  },
});

/**
 * Update the Junior Commander reflection section
 * Only the JC or admin can update this section
 */
export const updateJCReflection = mutation({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
    nextRotationPreference: ageGroupValidator,
    activitiesParticipated: questionResponseValidator,
    learningsFromJCEP: questionResponseValidator,
    whatToDoDifferently: questionResponseValidator,
    goalsForNextRotation: questionResponseValidator,
    questionBankProtocol: questionBankProtocolValidator,
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) {
      throw new Error('Form not found');
    }

    // Check if form is submitted
    if (form.status === 'submitted') {
      throw new Error('Cannot edit submitted form');
    }

    // Check permissions
    const { isAdmin, isJC } = await resolveReviewViewer(ctx, form, user);

    if (!isAdmin && !isJC) {
      throw new Error('Not authorized to update JC reflection');
    }

    requireLegacyReadableBank(form, args.questionBankProtocol);

    await ctx.db.patch('reviewForms', args.formId, {
      nextRotationPreference: args.nextRotationPreference,
      jcReflection: {
        activitiesParticipated: args.activitiesParticipated,
        learningsFromJCEP: args.learningsFromJCEP,
        whatToDoDifferently: args.whatToDoDifferently,
        goalsForNextRotation: args.goalsForNextRotation,
        completedAt: Date.now(),
        completedBy: user._id,
      },
    });

    // Recalculate status based on completion
    const updatedForm = await ctx.db.get('reviewForms', args.formId);
    if (updatedForm) {
      const newStatus = calculateFormStatus(updatedForm);
      await ctx.db.patch('reviewForms', args.formId, { status: newStatus });
    }
  },
});

/**
 * Update the Junior Commander feedback section
 * Only the JC or admin can update this section
 */
export const updateJCFeedback = mutation({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
    gratitudeToBuddy: questionResponseValidator,
    programFeedback: questionResponseValidator,
    questionBankProtocol: questionBankProtocolValidator,
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) {
      throw new Error('Form not found');
    }

    // Check if form is submitted
    if (form.status === 'submitted') {
      throw new Error('Cannot edit submitted form');
    }

    // Check permissions
    const { isAdmin, isJC } = await resolveReviewViewer(ctx, form, user);

    if (!isAdmin && !isJC) {
      throw new Error('Not authorized to update JC feedback');
    }

    requireLegacyReadableBank(form, args.questionBankProtocol);

    await ctx.db.patch('reviewForms', args.formId, {
      jcFeedback: {
        gratitudeToBuddy: args.gratitudeToBuddy,
        programFeedback: args.programFeedback,
        completedAt: Date.now(),
        completedBy: user._id,
      },
    });

    // Recalculate status based on completion
    const updatedForm = await ctx.db.get('reviewForms', args.formId);
    if (updatedForm) {
      const newStatus = calculateFormStatus(updatedForm);
      await ctx.db.patch('reviewForms', args.formId, { status: newStatus });
    }
  },
});

/**
 * Submit a review form
 * Either the buddy or JC can submit once all sections are complete
 */
export const submitReviewForm = mutation({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) {
      throw new Error('Form not found');
    }

    // Check if already submitted
    if (form.status === 'submitted') {
      throw new Error('Form already submitted');
    }

    // Check permissions
    const { isAdmin, isBuddy, isJC } = await resolveReviewViewer(ctx, form, user);

    if (!isAdmin && !isBuddy && !isJC) {
      throw new Error('Not authorized to submit this form');
    }

    // Verify all sections are complete
    if (!form.buddyEvaluation) {
      throw new Error('Buddy evaluation section is incomplete');
    }
    if (!form.jcReflection) {
      throw new Error('Junior Commander reflection section is incomplete');
    }
    if (!form.jcFeedback) {
      throw new Error('Junior Commander feedback section is incomplete');
    }

    await ctx.db.patch('reviewForms', args.formId, {
      status: 'submitted',
      submittedAt: Date.now(),
      submittedBy: user._id,
    });
  },
});

/**
 * Delete a review form
 * Only the creator or admin can delete
 */
export const deleteReviewForm = mutation({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) {
      throw new Error('Form not found');
    }

    // Check permissions
    const isAdmin = hasPermission(user, REVIEWS_MANAGE_PERMISSION);
    const isCreator = form.createdBy === user._id;

    if (!isAdmin && !isCreator) {
      throw new Error('Not authorized to delete this form');
    }

    await ctx.db.delete('reviewForms', args.formId);
  },
});

/**
 * Regenerate access tokens for a review form (admin only)
 * Invalidates old tokens and generates new ones
 */
export const regenerateAccessTokens = mutation({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    // Only admins can regenerate tokens
    if (!hasPermission(user, REVIEWS_MANAGE_PERMISSION)) {
      throw new Error('Only admins can regenerate access tokens');
    }

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) {
      throw new Error('Form not found');
    }

    // Generate new tokens
    const { buddyAccessToken, jcAccessToken } = await generateUniqueAccessTokens(ctx);

    // Update form with new tokens
    await ctx.db.patch('reviewForms', args.formId, {
      buddyAccessToken,
      jcAccessToken,
    });

    return {
      buddyAccessToken,
      jcAccessToken,
    };
  },
});

/**
 * Archive a review form (admin only)
 * Archives a form that has been submitted correctly, moving it to the archived tab
 */
export const archiveReviewForm = mutation({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    // Only admins can archive forms
    if (!hasPermission(user, REVIEWS_MANAGE_PERMISSION)) {
      throw new Error('Only admins can archive review forms');
    }

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) {
      throw new Error('Form not found');
    }

    // Update archive status
    await ctx.db.patch('reviewForms', args.formId, {
      archivedAt: Date.now(),
      archivedBy: user._id,
    });
  },
});

/**
 * Unarchive a review form (admin only)
 * Restores an archived form back to the active list
 */
export const unarchiveReviewForm = mutation({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    // Only admins can unarchive forms
    if (!hasPermission(user, REVIEWS_MANAGE_PERMISSION)) {
      throw new Error('Only admins can unarchive review forms');
    }

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) {
      throw new Error('Form not found');
    }

    // Clear archive status
    await ctx.db.patch('reviewForms', args.formId, {
      archivedAt: null,
      archivedBy: null,
    });
  },
});

/**
 * Toggle response visibility (admin only)
 * Controls whether buddy responses are visible to JC and vice versa
 */
export const toggleResponseVisibility = mutation({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
    buddyResponsesVisibleToJC: v.optional(v.boolean()),
    jcResponsesVisibleToBuddy: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, { sessionId: args.sessionId });
    if (!user) {
      throw new Error('Not authenticated');
    }

    // Only admins can toggle visibility
    if (!hasPermission(user, REVIEWS_MANAGE_PERMISSION)) {
      throw new Error('Only admins can toggle response visibility');
    }

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) {
      throw new Error('Form not found');
    }

    // At least one visibility flag must be provided
    if (
      args.buddyResponsesVisibleToJC === undefined &&
      args.jcResponsesVisibleToBuddy === undefined
    ) {
      throw new Error('At least one visibility flag must be provided');
    }

    // Update visibility settings
    const updates: Partial<Doc<'reviewForms'>> = {
      visibilityChangedAt: Date.now(),
      visibilityChangedBy: user._id,
    };

    if (args.buddyResponsesVisibleToJC !== undefined) {
      updates.buddyResponsesVisibleToJC = args.buddyResponsesVisibleToJC;
    }

    if (args.jcResponsesVisibleToBuddy !== undefined) {
      updates.jcResponsesVisibleToBuddy = args.jcResponsesVisibleToBuddy;
    }

    await ctx.db.patch('reviewForms', args.formId, updates);
  },
});

/**
 * Token-based mutations for anonymous access
 */

/**
 * Update Buddy Evaluation section via anonymous access token.
 *
 * @description
 * This mutation allows Buddies to evaluate their Junior Commander using a
 * secure access token. It saves all evaluation fields atomically.
 *
 * Security:
 * - Token-based authentication (no user session required)
 * - Validates token matches form.buddyAccessToken
 * - Checks token expiration
 * - Prevents editing of submitted forms
 *
 * Critical:
 * ALL 4 fields are required. Missing fields will cause data loss. Frontend
 * MUST pass all current values using refs to avoid stale closures.
 * See apps/webapp/src/modules/review/components/v1/BuddyEvaluationSection.tsx
 *
 * @param accessToken - The Buddy's access token for this form
 * @param formId - The review form ID
 * @param tasksParticipated - Response describing JC's participation
 * @param strengths - Response describing JC's strengths with examples
 * @param areasForImprovement - Response describing areas to improve with examples
 * @param wordsOfEncouragement - Response with advice and encouragement
 *
 * @throws Error if token is invalid, expired, form not found, or form is submitted
 *
 * Link access is intentional: no login is required. See docs/application/review-form-link-access.md.
 */
export const updateBuddyEvaluationByToken = mutation({
  args: {
    accessToken: v.string(),
    formId: v.id('reviewForms'),
    tasksParticipated: questionResponseValidator,
    strengths: questionResponseValidator,
    areasForImprovement: questionResponseValidator,
    wordsOfEncouragement: questionResponseValidator,
    questionBankProtocol: questionBankProtocolValidator,
  },
  handler: async (ctx, args) => {
    const form = await ctx.db.get('reviewForms', args.formId);
    _validateTokenAccess(form, args.accessToken, form?.buddyAccessToken ?? null);
    requireLegacyReadableBank(form, args.questionBankProtocol);

    await ctx.db.patch('reviewForms', args.formId, {
      buddyEvaluation: {
        tasksParticipated: args.tasksParticipated,
        strengths: args.strengths,
        areasForImprovement: args.areasForImprovement,
        wordsOfEncouragement: args.wordsOfEncouragement,
        completedAt: Date.now(),
        completedBy: null, // Anonymous access
      },
    });

    // Recalculate status based on completion
    const updatedForm = await ctx.db.get('reviewForms', args.formId);
    if (updatedForm) {
      const newStatus = calculateFormStatus(updatedForm);
      await ctx.db.patch('reviewForms', args.formId, { status: newStatus });
    }
  },
});

/**
 * Update JC Reflection section via anonymous access token.
 *
 * @description
 * This mutation allows Junior Commanders to update their reflection responses
 * using a secure access token. It saves all reflection fields including the
 * next rotation preference.
 *
 * Security:
 * - Token-based authentication (no user session required)
 * - Validates token matches form.jcAccessToken
 * - Checks token expiration
 * - Prevents editing of submitted forms
 *
 * Critical:
 * ALL fields are required, including nextRotationPreference. Missing fields
 * will cause data loss. Frontend MUST pass all current values, not just the
 * changed field. See apps/webapp/src/modules/review/components/v1/JCReflectionSection.tsx
 * for the correct implementation using refs to avoid stale closures.
 *
 * @param accessToken - The JC's access token for this form
 * @param formId - The review form ID
 * @param nextRotationPreference - Age group preference for next rotation (RK/DR/AR/ER)
 * @param activitiesParticipated - Response with question text and answer
 * @param learningsFromJCEP - Response with question text and answer
 * @param whatToDoDifferently - Response with question text and answer
 * @param goalsForNextRotation - Response with question text and answer
 *
 * @throws Error if token is invalid, expired, form not found, or form is submitted
 *
 * Link access is intentional: no login is required. See docs/application/review-form-link-access.md.
 */
export const updateJCReflectionByToken = mutation({
  args: {
    accessToken: v.string(),
    formId: v.id('reviewForms'),
    nextRotationPreference: ageGroupValidator,
    activitiesParticipated: questionResponseValidator,
    learningsFromJCEP: questionResponseValidator,
    whatToDoDifferently: questionResponseValidator,
    goalsForNextRotation: questionResponseValidator,
    questionBankProtocol: questionBankProtocolValidator,
  },
  handler: async (ctx, args) => {
    const form = await ctx.db.get('reviewForms', args.formId);
    _validateTokenAccess(form, args.accessToken, form?.jcAccessToken ?? null);
    requireLegacyReadableBank(form, args.questionBankProtocol);

    await ctx.db.patch('reviewForms', args.formId, {
      nextRotationPreference: args.nextRotationPreference,
      jcReflection: {
        activitiesParticipated: args.activitiesParticipated,
        learningsFromJCEP: args.learningsFromJCEP,
        whatToDoDifferently: args.whatToDoDifferently,
        goalsForNextRotation: args.goalsForNextRotation,
        completedAt: Date.now(),
        completedBy: null, // Anonymous access
      },
    });

    // Recalculate status based on completion
    const updatedForm = await ctx.db.get('reviewForms', args.formId);
    if (updatedForm) {
      const newStatus = calculateFormStatus(updatedForm);
      await ctx.db.patch('reviewForms', args.formId, { status: newStatus });
    }
  },
});

/**
 * Update JC Feedback section via anonymous access token.
 *
 * @description
 * This mutation allows Junior Commanders to provide feedback to their Buddy
 * and the program using a secure access token. It saves both feedback fields.
 *
 * Security:
 * - Token-based authentication (no user session required)
 * - Validates token matches form.jcAccessToken
 * - Checks token expiration
 * - Prevents editing of submitted forms
 *
 * Critical:
 * BOTH fields are required. Missing fields will cause data loss. Frontend
 * MUST pass all current values using refs to avoid stale closures.
 * See apps/webapp/src/modules/review/components/v1/JCFeedbackSection.tsx
 *
 * @param accessToken - The JC's access token for this form
 * @param formId - The review form ID
 * @param gratitudeToBuddy - Response expressing gratitude to Buddy
 * @param programFeedback - Response providing feedback on the program
 *
 * @throws Error if token is invalid, expired, form not found, or form is submitted
 *
 * Link access is intentional: no login is required. See docs/application/review-form-link-access.md.
 */
export const updateJCFeedbackByToken = mutation({
  args: {
    accessToken: v.string(),
    formId: v.id('reviewForms'),
    gratitudeToBuddy: questionResponseValidator,
    programFeedback: questionResponseValidator,
    questionBankProtocol: questionBankProtocolValidator,
  },
  handler: async (ctx, args) => {
    const form = await ctx.db.get('reviewForms', args.formId);
    _validateTokenAccess(form, args.accessToken, form?.jcAccessToken ?? null);
    requireLegacyReadableBank(form, args.questionBankProtocol);

    await ctx.db.patch('reviewForms', args.formId, {
      jcFeedback: {
        gratitudeToBuddy: args.gratitudeToBuddy,
        programFeedback: args.programFeedback,
        completedAt: Date.now(),
        completedBy: null, // Anonymous access
      },
    });

    // Recalculate status based on completion
    const updatedForm = await ctx.db.get('reviewForms', args.formId);
    if (updatedForm) {
      const newStatus = calculateFormStatus(updatedForm);
      await ctx.db.patch('reviewForms', args.formId, { status: newStatus });
    }
  },
});

/**
 * Update particulars section via anonymous access token.
 * Allows editing form metadata (rotation, names, age group, date) via token access.
 * Either buddy or JC token can be used to update particulars.
 *
 * Link access is intentional: no login is required. See docs/application/review-form-link-access.md.
 */
export const updateParticularsByToken = mutation({
  args: {
    accessToken: v.string(),
    formId: v.id('reviewForms'),
    rotationYear: v.optional(v.number()),
    rotationNumber: v.optional(v.number()),
    buddyName: v.optional(v.string()),
    juniorCommanderName: v.optional(v.string()),
    ageGroup: v.optional(ageGroupValidator),
    evaluationDate: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) {
      throw new Error('Form not found');
    }

    // Check if form is submitted
    if (form.status === 'submitted') {
      throw new Error('Cannot edit submitted form');
    }

    // Validate token - allow either buddy or JC token
    const isBuddyToken = form.buddyAccessToken === args.accessToken;
    const isJCToken = form.jcAccessToken === args.accessToken;

    if (!isBuddyToken && !isJCToken) {
      throw new Error('Invalid access token');
    }

    // Check token expiration
    if (form.tokenExpiresAt && form.tokenExpiresAt < Date.now()) {
      throw new Error('Access token has expired');
    }

    refuseNameArguments(args);

    await ctx.db.patch('reviewForms', args.formId, buildParticularsPatch(args));
  },
});

// ---------------------------------------------------------------------------
// Operator endpoints (CLI). Each one requires reviews:manage and reads or writes only
// after that check. They sit outside the reference-data write gate.
// ---------------------------------------------------------------------------

type ReviewFormStatus = Doc<'reviewForms'>['status'];

/**
 * Operator projection of a review form. Built with explicit keys so the access tokens,
 * question responses and section content never reach an operator result.
 */
// fallow-ignore-next-line complexity
async function toOperatorForm(ctx: QueryCtx, form: Doc<'reviewForms'>) {
  const {
    _id,
    rotationYear,
    rotationNumber,
    rotationId,
    rotationParticipantId,
    buddyName,
    juniorCommanderName,
    ageGroup,
    evaluationDate,
    status,
  } = form;
  const juniorCommanderContact = form.juniorCommanderContactId
    ? await ctx.db.get('contacts', form.juniorCommanderContactId)
    : null;
  const buddyContact = form.buddyContactId
    ? await ctx.db.get('contacts', form.buddyContactId)
    : null;
  return {
    id: _id,
    year: rotationYear,
    rotationNumber,
    rotationId: rotationId ?? null,
    participantId: rotationParticipantId ?? null,
    buddyName,
    juniorCommanderName,
    juniorCommanderMemberId: juniorCommanderContact?.memberId ?? null,
    buddyMemberId: buddyContact?.memberId ?? null,
    ageGroup,
    evaluationDate,
    status,
  };
}

async function requireReviewsManage(
  ctx: Parameters<typeof getAuthUser>[0],
  args: { sessionId: SessionId }
) {
  const user = await getAuthUser(ctx, args);
  requireAuthenticatedPermission(user, REVIEWS_MANAGE_PERMISSION);
  return user;
}

function requireOperatorYear(value: number): number {
  if (!Number.isInteger(value)) throw invalidReferenceInput('Invalid review form year');
  return value;
}

function requireOperatorRotationNumber(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 4) {
    throw invalidReferenceInput('rotationNumber must be between 1 and 4');
  }
  return value;
}

function requireFormId(ctx: MutationCtx, id: string): Id<'reviewForms'> {
  const formId = ctx.db.normalizeId('reviewForms', id);
  if (formId === null) throw invalidReferenceInput('Invalid review form ID');
  return formId;
}

/** Pick one of the four year, slot and status indexes, the same choice getAllReviewFormsByYear makes. */
function operatorFormRows(
  ctx: QueryCtx,
  year: number,
  rotationNumber: number | undefined,
  status: ReviewFormStatus | undefined
) {
  if (rotationNumber !== undefined && status !== undefined) {
    return ctx.db
      .query('reviewForms')
      .withIndex('by_year_number_and_status', (q) =>
        q.eq('rotationYear', year).eq('rotationNumber', rotationNumber).eq('status', status)
      );
  }
  if (rotationNumber !== undefined) {
    return ctx.db
      .query('reviewForms')
      .withIndex('by_rotation_year_number', (q) =>
        q.eq('rotationYear', year).eq('rotationNumber', rotationNumber)
      );
  }
  if (status !== undefined) {
    return ctx.db
      .query('reviewForms')
      .withIndex('by_year_and_status', (q) => q.eq('rotationYear', year).eq('status', status));
  }
  return ctx.db
    .query('reviewForms')
    .withIndex('by_rotation_year', (q) => q.eq('rotationYear', year));
}

export const listForOperator = query({
  args: {
    ...SessionIdArg,
    year: v.number(),
    rotationNumber: v.optional(v.number()),
    status: v.optional(reviewFormStatusValidator),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args): Promise<Page<Awaited<ReturnType<typeof toOperatorForm>>>> => {
    await requireReviewsManage(ctx, args);
    const year = requireOperatorYear(args.year);
    const rotationNumber =
      args.rotationNumber === undefined
        ? undefined
        : requireOperatorRotationNumber(args.rotationNumber);
    const rows = operatorFormRows(ctx, year, rotationNumber, args.status)
      .filter((q) =>
        q.or(q.eq(q.field('archivedAt'), null), q.eq(q.field('archivedAt'), undefined))
      )
      .order('desc');
    const page = await paginateReferencePage(rows, args.paginationOpts);
    return {
      items: await Promise.all(page.page.map((form) => toOperatorForm(ctx, form))),
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});

export const getForOperator = query({
  args: { ...SessionIdArg, id: v.string() },
  handler: async (ctx, args) => {
    await requireReviewsManage(ctx, args);
    const formId = ctx.db.normalizeId('reviewForms', args.id);
    if (formId === null) return null;
    const form = await ctx.db.get('reviewForms', formId);
    return form === null ? null : await toOperatorForm(ctx, form);
  },
});

/**
 * Create a review form for a rotation participant. The year, slot, evaluation date and junior
 * commander name come from the participant and its rotation. Both user IDs stay null. The buddy
 * must be an assignable commander contact; its member ID is returned with the new form.
 */
export const createForOperator = mutation({
  args: {
    ...SessionIdArg,
    participantId: v.string(),
    buddyContact: v.string(),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    formId: Id<'reviewForms'>;
    juniorCommanderMemberId: string | null;
    buddyMemberId: string | null;
  }> => {
    const user = await requireReviewsManage(ctx, args);
    const participantId = ctx.db.normalizeId('rotationParticipants', args.participantId);
    if (participantId === null) throw invalidReferenceInput('Invalid participant ID');

    const participant = await ctx.db.get('rotationParticipants', participantId);
    if (!participant) throw referenceRowNotFound('Participant not found');
    const rotation = await ctx.db.get('rotations', participant.rotationId);
    if (!rotation) throw referenceRowNotFound('Rotation not found');

    const buddy = await requireAssignableContact(ctx, args.buddyContact);
    const formId = await insertReviewForm(
      ctx,
      {
        rotationYear: rotation.rotationYear,
        rotationNumber: rotation.rotationQuarter,
        buddyUserId: null,
        buddyContactId: buddy._id,
        juniorCommanderUserId: null,
        ageGroup: participant.ageGroup,
        evaluationDate: rotation.evaluationDate,
        rotationId: rotation._id,
        rotationParticipantId: participant._id,
      },
      user._id
    );

    const form = await ctx.db.get('reviewForms', formId);
    const juniorCommanderContact = form?.juniorCommanderContactId
      ? await ctx.db.get('contacts', form.juniorCommanderContactId)
      : null;
    return {
      formId,
      juniorCommanderMemberId: juniorCommanderContact?.memberId ?? null,
      buddyMemberId: buddy.memberId,
    };
  },
});

/**
 * Update the particulars of a review form. Only the provided fields change. A submitted
 * form refuses every change.
 */
export const updateParticularsForOperator = mutation({
  args: {
    ...SessionIdArg,
    formId: v.string(),
    evaluationDate: v.optional(v.number()),
    buddyContact: v.optional(v.string()),
    juniorCommanderContact: v.optional(v.string()),
    ageGroup: v.optional(ageGroupValidator),
  },
  handler: async (ctx, args): Promise<{ formId: Id<'reviewForms'> }> => {
    const user = await requireReviewsManage(ctx, args);

    const provided = [
      args.evaluationDate,
      args.buddyContact,
      args.juniorCommanderContact,
      args.ageGroup,
    ].some((value) => value !== undefined);
    if (!provided) throw invalidReferenceInput('At least one field must be provided');
    if (args.evaluationDate !== undefined && !Number.isInteger(args.evaluationDate)) {
      throw invalidReferenceInput('Invalid evaluation date');
    }

    const formId = requireFormId(ctx, args.formId);
    const form = await ctx.db.get('reviewForms', formId);
    if (!form) throw referenceRowNotFound('Review form not found');
    if (form.status === 'submitted') throw invalidReferenceInput('Cannot edit submitted form');

    // Resolve and validate every contact before the first write.
    const buddy =
      args.buddyContact === undefined
        ? null
        : await requireLinkableContact(ctx, 'buddy', args.buddyContact);
    const juniorCommander =
      args.juniorCommanderContact === undefined
        ? null
        : await requireLinkableContact(ctx, 'juniorCommander', args.juniorCommanderContact);

    const actor: AuditActor = { kind: 'user', userId: user._id };
    const patch: Partial<Doc<'reviewForms'>> = buildParticularsPatch({
      evaluationDate: args.evaluationDate,
      ageGroup: args.ageGroup,
    });
    if (buddy) {
      Object.assign(
        patch,
        await applyFormContactLink(
          ctx,
          form,
          'buddy',
          { contactId: buddy._id, displayName: buddy.displayName },
          actor
        )
      );
    }
    if (juniorCommander) {
      Object.assign(
        patch,
        await applyFormContactLink(
          ctx,
          form,
          'juniorCommander',
          { contactId: juniorCommander._id, displayName: juniorCommander.displayName },
          actor
        )
      );
    }
    await ctx.db.patch('reviewForms', formId, patch);
    return { formId };
  },
});
