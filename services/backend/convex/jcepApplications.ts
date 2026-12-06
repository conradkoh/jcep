import { v } from 'convex/values';
import type { SessionId } from 'convex-helpers/server/sessions';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import type { Id } from './_generated/dataModel';
import { mutation, query } from './_generated/server';
import type { QueryCtx } from './_generated/server';
import { ensureApplicationContact, loadMemberIds } from './directory/store';
import {
  BASELINE_PROGRAMME_CONTENT_GENERATION,
  getPublishedProgrammeContent,
} from './programmeApplicationContent';
import { invalidReferenceInput } from './utils/referenceWrites';
import {
  APPLICATIONS_MANAGE_PERMISSION,
  requireAuthenticatedPermission,
} from '../application/auth';
import { ageGroupValidator, type AgeGroup } from '../application/programme/ageGroups';
import { getAuthUser, getAuthUserOptional } from '../modules/auth/getAuthUser';

/** The read-only contact facts an application row carries. No phone or email leaves this projection. */
export type ApplicationContactProjection = {
  contactId: Id<'contacts'>;
  memberId: string;
  hasAccount: boolean;
  possibleDuplicate: boolean;
} | null;

async function projectApplicationContact(
  ctx: QueryCtx,
  contactId: Id<'contacts'> | undefined
): Promise<ApplicationContactProjection> {
  if (!contactId) return null;
  const identity = (await loadMemberIds(ctx, [contactId])).get(contactId);
  if (identity === undefined) return null;
  const open = await ctx.db
    .query('contactDuplicateSuggestions')
    .withIndex('by_contact_status', (q) => q.eq('contactId', contactId).eq('status', 'open'))
    .first();
  return {
    contactId,
    memberId: identity.memberId,
    hasAccount: identity.userId !== undefined,
    possibleDuplicate: open !== null,
  };
}

/**
 * Public mutation to submit a JCEP application form.
 * Does NOT require authentication - anyone can submit.
 * If a sessionId is provided and the user is logged in, associates the user with the submission.
 * The submission creates a contact, or reuses the contact linked to a signed-in user,
 * and returns that contact's member ID.
 */
export const submitApplication = mutation({
  args: {
    sessionId: v.optional(v.string()), // Optional session ID to associate logged-in user
    fullName: v.string(),
    contactNumber: v.string(),
    ageGroupChoice1: ageGroupValidator,
    reasonForChoice1: v.string(),
    ageGroupChoice2: v.optional(ageGroupValidator),
    reasonForChoice2: v.optional(v.string()),
    acknowledgedMottoAndPledge: v.boolean(),
    /** The revision the applicant saw and assented to; absent means generation 1. */
    programmeContentGeneration: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Validation
    if (!args.fullName.trim()) {
      throw new Error('Full name is required');
    }
    if (!args.contactNumber.trim()) {
      throw new Error('Contact number is required');
    }
    if (!args.reasonForChoice1.trim()) {
      throw new Error('Reason for choice 1 is required');
    }
    if (!args.acknowledgedMottoAndPledge) {
      throw new Error('You must acknowledge the Royal Rangers Motto, Pledge, and Code');
    }

    // If choice 2 is provided, reason 2 must also be provided
    if (args.ageGroupChoice2 && !args.reasonForChoice2?.trim()) {
      throw new Error('Reason for choice 2 is required when age group choice 2 is selected');
    }

    if (args.programmeContentGeneration !== undefined) {
      const revision = await getPublishedProgrammeContent(ctx, args.programmeContentGeneration);
      if (revision === null) {
        throw invalidReferenceInput('Unknown programme content revision');
      }
    }

    // Try to get user if sessionId provided (optional - don't fail if not logged in)
    let userId = null;
    if (args.sessionId) {
      const user = await getAuthUserOptional(ctx, {
        sessionId: args.sessionId as SessionId,
      });
      if (user) {
        userId = user._id;
      }
    }

    const now = Date.now();
    const submissionYear = new Date(now).getFullYear();

    const applicationId = await ctx.db.insert('jcepApplications', {
      submittedAt: now,
      submissionYear,
      programmeContentGeneration:
        args.programmeContentGeneration ?? BASELINE_PROGRAMME_CONTENT_GENERATION,
      userId,
      fullName: args.fullName.trim(),
      contactNumber: args.contactNumber.trim(),
      ageGroupChoice1: args.ageGroupChoice1,
      reasonForChoice1: args.reasonForChoice1.trim(),
      ageGroupChoice2: args.ageGroupChoice2 ?? null,
      reasonForChoice2: args.reasonForChoice2?.trim() ?? null,
      acknowledgedMottoAndPledge: args.acknowledgedMottoAndPledge,
    });

    const application = await ctx.db.get('jcepApplications', applicationId);
    if (!application) {
      throw new Error('Application not found');
    }
    const contact = await ensureApplicationContact(ctx, application, {
      kind: 'public_application',
      userId,
    });

    return { success: true, applicationId, memberId: contact.memberId };
  },
});

/**
 * Query to list all JCEP applications, grouped by submission year.
 * Requires authentication and system_admin access.
 * Supports filtering by archived status.
 */
export const listApplications = query({
  args: {
    ...SessionIdArg,
    includeArchived: v.optional(v.boolean()), // true = show archived only, false/undefined = show active only
  },
  handler: async (ctx, args) => {
    // Check authentication
    const user = await getAuthUser(ctx, args);
    if (!user) {
      throw new Error('You must be logged in to view applications');
    }

    // Check admin access
    requireAuthenticatedPermission(user, APPLICATIONS_MANAGE_PERMISSION);

    // Fetch all applications, sorted by submitted date (descending)
    let applications = await ctx.db
      .query('jcepApplications')
      .withIndex('by_submitted_at')
      .order('desc')
      .collect();

    // Filter by archived status
    if (args.includeArchived === true) {
      // Show only archived applications
      applications = applications.filter((app) => app.archivedAt != null);
    } else {
      // Show only active (non-archived) applications
      applications = applications.filter((app) => app.archivedAt == null);
    }

    // Group by year
    const groupedByYear: Record<
      number,
      {
        _id: string;
        _creationTime: number;
        submittedAt: number;
        submissionYear: number;
        fullName: string;
        contactNumber: string;
        ageGroupChoice1: AgeGroup;
        reasonForChoice1: string;
        ageGroupChoice2: AgeGroup | null;
        reasonForChoice2: string | null;
        acknowledgedMottoAndPledge: boolean;
        archivedAt?: number | null;
        archivedBy?: string | null;
        contact: ApplicationContactProjection;
      }[]
    > = {};

    for (const app of applications) {
      if (!groupedByYear[app.submissionYear]) {
        groupedByYear[app.submissionYear] = [];
      }
      groupedByYear[app.submissionYear].push({
        ...app,
        contact: await projectApplicationContact(ctx, app.contactId),
      });
    }

    // Sort years in descending order
    const years = Object.keys(groupedByYear)
      .map(Number)
      .sort((a, b) => b - a);

    return {
      groupedByYear,
      years,
      totalCount: applications.length,
    };
  },
});

/**
 * Archive a JCEP application (admin only).
 * Moves an application to the archived tab.
 */
export const archiveApplication = mutation({
  args: {
    ...SessionIdArg,
    applicationId: v.id('jcepApplications'),
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, args);
    if (!user) {
      throw new Error('Not authenticated');
    }

    // Only admins can archive applications
    requireAuthenticatedPermission(user, APPLICATIONS_MANAGE_PERMISSION);

    const application = await ctx.db.get('jcepApplications', args.applicationId);
    if (!application) {
      throw new Error('Application not found');
    }

    await ctx.db.patch('jcepApplications', args.applicationId, {
      archivedAt: Date.now(),
      archivedBy: user._id,
    });
  },
});

/**
 * Unarchive a JCEP application (admin only).
 * Restores an archived application back to the active list.
 */
export const unarchiveApplication = mutation({
  args: {
    ...SessionIdArg,
    applicationId: v.id('jcepApplications'),
  },
  handler: async (ctx, args) => {
    const user = await getAuthUser(ctx, args);
    if (!user) {
      throw new Error('Not authenticated');
    }

    // Only admins can unarchive applications
    requireAuthenticatedPermission(user, APPLICATIONS_MANAGE_PERMISSION);

    const application = await ctx.db.get('jcepApplications', args.applicationId);
    if (!application) {
      throw new Error('Application not found');
    }

    await ctx.db.patch('jcepApplications', args.applicationId, {
      archivedAt: null,
      archivedBy: null,
    });
  },
});

/**
 * Query to get a single JCEP application by ID.
 * Requires authentication and system_admin access.
 */
export const getApplication = query({
  args: {
    ...SessionIdArg,
    applicationId: v.id('jcepApplications'),
  },
  handler: async (ctx, args) => {
    // Check authentication
    const user = await getAuthUser(ctx, args);
    if (!user) {
      throw new Error('You must be logged in to view applications');
    }

    // Check admin access
    requireAuthenticatedPermission(user, APPLICATIONS_MANAGE_PERMISSION);

    const application = await ctx.db.get('jcepApplications', args.applicationId);
    if (!application) {
      return null;
    }

    return {
      ...application,
      contact: await projectApplicationContact(ctx, application.contactId),
    };
  },
});

/**
 * Mutation to update a JCEP application.
 * Requires authentication and system_admin access.
 */
export const updateApplication = mutation({
  args: {
    ...SessionIdArg,
    applicationId: v.id('jcepApplications'),
    fullName: v.string(),
    contactNumber: v.string(),
    ageGroupChoice1: ageGroupValidator,
    reasonForChoice1: v.string(),
    ageGroupChoice2: v.optional(ageGroupValidator),
    reasonForChoice2: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Check authentication
    const user = await getAuthUser(ctx, args);
    if (!user) {
      throw new Error('You must be logged in to update applications');
    }

    // Check admin access
    requireAuthenticatedPermission(user, APPLICATIONS_MANAGE_PERMISSION);

    // Validation
    if (!args.fullName.trim()) {
      throw new Error('Full name is required');
    }
    if (!args.contactNumber.trim()) {
      throw new Error('Contact number is required');
    }
    if (!args.reasonForChoice1.trim()) {
      throw new Error('Reason for choice 1 is required');
    }

    // If choice 2 is provided, reason 2 must also be provided
    if (args.ageGroupChoice2 && !args.reasonForChoice2?.trim()) {
      throw new Error('Reason for choice 2 is required when age group choice 2 is selected');
    }

    const application = await ctx.db.get('jcepApplications', args.applicationId);
    if (!application) {
      throw new Error('Application not found');
    }

    await ctx.db.patch('jcepApplications', args.applicationId, {
      fullName: args.fullName.trim(),
      contactNumber: args.contactNumber.trim(),
      ageGroupChoice1: args.ageGroupChoice1,
      reasonForChoice1: args.reasonForChoice1.trim(),
      ageGroupChoice2: args.ageGroupChoice2 ?? null,
      reasonForChoice2: args.reasonForChoice2?.trim() ?? null,
    });

    return { success: true };
  },
});

/**
 * Query to get applications count by year (for dashboard summary).
 * Requires authentication and system_admin access.
 */
export const getApplicationsCountByYear = query({
  args: {
    ...SessionIdArg,
  },
  handler: async (ctx, args) => {
    // Check authentication
    const user = await getAuthUser(ctx, args);
    if (!user) {
      throw new Error('You must be logged in to view application counts');
    }

    // Check admin access
    requireAuthenticatedPermission(user, APPLICATIONS_MANAGE_PERMISSION);

    // Fetch all applications
    const applications = await ctx.db.query('jcepApplications').collect();

    // Count by year
    const countByYear: Record<number, number> = {};
    for (const app of applications) {
      countByYear[app.submissionYear] = (countByYear[app.submissionYear] || 0) + 1;
    }

    // Sort years in descending order
    const years = Object.keys(countByYear)
      .map(Number)
      .sort((a, b) => b - a);

    return {
      countByYear,
      years,
      totalCount: applications.length,
    };
  },
});
