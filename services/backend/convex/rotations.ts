import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import type { SessionId } from 'convex-helpers/server/sessions';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import { mutation, query } from './_generated/server';
import { resolveRotationLinkForCreate } from './reviewForms';
import { ROTATIONS_MANAGE_PERMISSION, requireAuthenticatedPermission } from '../application/auth';
import type { Page, RotationMetadata } from '../application/referenceOperatorContracts';
import { invalidReferenceInput } from './utils/referenceWrites';
import { getAuthUser } from '../modules/auth/getAuthUser';

const ageGroupValidator = v.union(
  v.literal('RK'),
  v.literal('DR'),
  v.literal('AR'),
  v.literal('ER')
);

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const OPERATOR_PAGE_MAX = 100;

async function requireRotationsManage(
  ctx: Parameters<typeof getAuthUser>[0],
  args: { sessionId: SessionId }
) {
  const user = await getAuthUser(ctx, args);
  requireAuthenticatedPermission(user, ROTATIONS_MANAGE_PERMISSION, {
    unauthorizedMessage: 'Admin only',
  });
  return user;
}

export const listRotations = query({
  args: {
    ...SessionIdArg,
  },
  handler: async (ctx, args) => {
    await requireRotationsManage(ctx, args);
    const rotations = await ctx.db.query('rotations').order('desc').collect();
    const sorted = rotations.sort((a, b) => {
      if (a.rotationYear !== b.rotationYear) return b.rotationYear - a.rotationYear;
      return b.rotationQuarter - a.rotationQuarter;
    });

    const rotationsWithCounts = await Promise.all(
      sorted.map(async (rotation) => {
        const participants = await ctx.db
          .query('rotationParticipants')
          .withIndex('by_rotation', (q) => q.eq('rotationId', rotation._id))
          .collect();
        return { ...rotation, participantCount: participants.length };
      })
    );

    return rotationsWithCounts;
  },
});

/** Operator projection: never reads participants, review forms or applications (design B4/B7). */
export const listForOperator = query({
  args: {
    ...SessionIdArg,
    paginationOpts: paginationOptsValidator,
    year: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<Page<RotationMetadata>> => {
    await requireRotationsManage(ctx, args);
    const year = args.year === undefined ? undefined : requireYear(args.year);
    const rows =
      year === undefined
        ? ctx.db.query('rotations').withIndex('by_year_quarter')
        : ctx.db.query('rotations').withIndex('by_year_quarter', (q) => q.eq('rotationYear', year));
    let page;
    try {
      page = await rows.order('desc').paginate({
        numItems: requirePageSize(args.paginationOpts.numItems),
        cursor: args.paginationOpts.cursor,
      });
    } catch {
      throw invalidReferenceInput('Invalid page cursor');
    }
    return {
      items: page.page.map(toRotationMetadata),
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});

export const getForOperator = query({
  args: { ...SessionIdArg, id: v.string() },
  handler: async (ctx, args): Promise<RotationMetadata | null> => {
    await requireRotationsManage(ctx, args);
    const rotationId = ctx.db.normalizeId('rotations', args.id);
    if (rotationId === null) return null;
    const row = await ctx.db.get('rotations', rotationId);
    return row === null ? null : toRotationMetadata(row);
  },
});

export const getRotationWithParticipants = query({
  args: {
    ...SessionIdArg,
    rotationId: v.id('rotations'),
  },
  handler: async (ctx, args) => {
    await requireRotationsManage(ctx, args);
    const rotation = await ctx.db.get('rotations', args.rotationId);
    if (!rotation) return null;
    const participants = await ctx.db
      .query('rotationParticipants')
      .withIndex('by_rotation', (q) => q.eq('rotationId', args.rotationId))
      .collect();
    return { rotation, participants };
  },
});

function requireYear(value: number): number {
  if (!Number.isInteger(value)) throw invalidReferenceInput('Invalid rotation year');
  return value;
}

function requirePageSize(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > OPERATOR_PAGE_MAX) {
    throw invalidReferenceInput('Invalid page size');
  }
  return value;
}

function toRotationMetadata(row: {
  _id: string;
  rotationYear: number;
  rotationQuarter: number;
  evaluationDate: number;
  label?: string;
}): RotationMetadata {
  return {
    id: row._id,
    year: row.rotationYear,
    slot: row.rotationQuarter,
    evaluationDate: row.evaluationDate,
    label: row.label ?? null,
  };
}

export const createRotation = mutation({
  args: {
    ...SessionIdArg,
    rotationYear: v.number(),
    rotationQuarter: v.number(),
    evaluationDate: v.number(),
    label: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireRotationsManage(ctx, args);
    if (args.rotationQuarter < 1 || args.rotationQuarter > 4) {
      throw new Error('rotationQuarter must be between 1 and 4');
    }
    const existing = await ctx.db
      .query('rotations')
      .withIndex('by_year_quarter', (q) =>
        q.eq('rotationYear', args.rotationYear).eq('rotationQuarter', args.rotationQuarter)
      )
      .first();
    if (existing) {
      throw new Error('Rotation already exists for this year and rotation number');
    }
    const rotationId = await ctx.db.insert('rotations', {
      rotationYear: args.rotationYear,
      rotationQuarter: args.rotationQuarter,
      evaluationDate: args.evaluationDate,
      label: args.label,
      createdAt: Date.now(),
      createdBy: (await requireRotationsManage(ctx, args))._id,
    });
    return { rotationId };
  },
});

export const updateRotation = mutation({
  args: {
    ...SessionIdArg,
    rotationId: v.id('rotations'),
    evaluationDate: v.number(),
    label: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireRotationsManage(ctx, args);
    const rotation = await ctx.db.get('rotations', args.rotationId);
    if (!rotation) throw new Error('Rotation not found');
    await ctx.db.patch('rotations', args.rotationId, {
      evaluationDate: args.evaluationDate,
      label: args.label,
    });
  },
});

export const deleteRotation = mutation({
  args: {
    ...SessionIdArg,
    rotationId: v.id('rotations'),
  },
  handler: async (ctx, args) => {
    await requireRotationsManage(ctx, args);
    const rotation = await ctx.db.get('rotations', args.rotationId);
    if (!rotation) throw new Error('Rotation not found');
    const participants = await ctx.db
      .query('rotationParticipants')
      .withIndex('by_rotation', (q) => q.eq('rotationId', args.rotationId))
      .collect();
    if (participants.length > 0) {
      throw new Error('Cannot delete rotation with participants. Remove all participants first.');
    }
    await ctx.db.delete('rotations', args.rotationId);
  },
});

export const searchApplicants = query({
  args: {
    ...SessionIdArg,
    searchTerm: v.string(),
    rotationId: v.optional(v.id('rotations')),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireRotationsManage(ctx, args);
    const trimmed = args.searchTerm.trim();
    if (trimmed.length < 2) return [];
    const maxResults = args.limit ?? 20;
    const allApplications = await ctx.db
      .query('jcepApplications')
      .withIndex('by_submitted_at')
      .order('desc')
      .collect();
    const nonArchived = allApplications.filter((app) => app.archivedAt == null);
    const lowerTerm = trimmed.toLowerCase();
    let matched = nonArchived.filter((app) => app.fullName.toLowerCase().includes(lowerTerm));
    const rotationId = args.rotationId;
    if (rotationId) {
      const existingParticipants = await ctx.db
        .query('rotationParticipants')
        .withIndex('by_rotation', (q) => q.eq('rotationId', rotationId))
        .collect();
      const existingAppIds = new Set(existingParticipants.map((p) => p.applicationId));
      matched = matched.filter((app) => !existingAppIds.has(app._id));
    }
    return matched.slice(0, maxResults).map((app) => ({
      _id: app._id,
      fullName: app.fullName,
      contactNumber: app.contactNumber,
      ageGroupChoice1: app.ageGroupChoice1,
      submissionYear: app.submissionYear,
    }));
  },
});

export const addParticipant = mutation({
  args: {
    ...SessionIdArg,
    rotationId: v.id('rotations'),
    applicationId: v.id('jcepApplications'),
    ageGroup: v.optional(ageGroupValidator),
  },
  handler: async (ctx, args) => {
    const user = await requireRotationsManage(ctx, args);
    const rotation = await ctx.db.get('rotations', args.rotationId);
    if (!rotation) throw new Error('Rotation not found');
    const application = await ctx.db.get('jcepApplications', args.applicationId);
    if (!application) throw new Error('Application not found');
    if (application.archivedAt != null) {
      throw new Error('Cannot add archived application to rotation');
    }
    const existing = await ctx.db
      .query('rotationParticipants')
      .withIndex('by_rotation_and_application', (q) =>
        q.eq('rotationId', args.rotationId).eq('applicationId', args.applicationId)
      )
      .first();
    if (existing) {
      throw new Error('Participant already exists on this rotation');
    }
    const participantId = await ctx.db.insert('rotationParticipants', {
      rotationId: args.rotationId,
      applicationId: args.applicationId,
      fullName: application.fullName,
      ageGroup: args.ageGroup ?? application.ageGroupChoice1,
      addedAt: Date.now(),
      addedBy: user._id,
    });
    return { participantId };
  },
});

export const removeParticipant = mutation({
  args: {
    ...SessionIdArg,
    participantId: v.id('rotationParticipants'),
  },
  handler: async (ctx, args) => {
    await requireRotationsManage(ctx, args);
    const participant = await ctx.db.get('rotationParticipants', args.participantId);
    if (!participant) throw new Error('Participant not found');
    await ctx.db.delete('rotationParticipants', args.participantId);
  },
});

export const getRotationRoster = query({
  args: {
    ...SessionIdArg,
    rotationId: v.id('rotations'),
  },
  handler: async (ctx, args) => {
    await requireRotationsManage(ctx, args);
    const rotation = await ctx.db.get('rotations', args.rotationId);
    if (!rotation) return null;

    const cutoff = rotation.evaluationDate - ONE_YEAR_MS;

    const applications = await ctx.db
      .query('jcepApplications')
      .withIndex('by_submitted_at', (q) => q.gte('submittedAt', cutoff))
      .collect();
    const eligible = applications.filter((app) => app.archivedAt == null);

    const participantsOnRotation = await ctx.db
      .query('rotationParticipants')
      .withIndex('by_rotation', (q) => q.eq('rotationId', args.rotationId))
      .collect();
    const participantByApplication = new Map(
      participantsOnRotation.map((p) => [p.applicationId, p])
    );

    const applicants = eligible
      .sort((a, b) => a.fullName.localeCompare(b.fullName))
      .map((app) => {
        const participant = participantByApplication.get(app._id);
        return {
          applicationId: app._id,
          fullName: app.fullName,
          contactNumber: app.contactNumber,
          ageGroupChoice1: app.ageGroupChoice1,
          submissionYear: app.submissionYear,
          submittedAt: app.submittedAt,
          ageGroupOnRotation: participant?.ageGroup ?? null,
          participantId: participant?._id ?? null,
        };
      });

    return { rotation, applicants };
  },
});

export const setApplicantAssignment = mutation({
  args: {
    ...SessionIdArg,
    applicationId: v.id('jcepApplications'),
    rotationId: v.union(v.id('rotations'), v.null()),
    ageGroup: v.optional(ageGroupValidator),
  },
  handler: async (ctx, args) => {
    const user = await requireRotationsManage(ctx, args);
    const application = await ctx.db.get('jcepApplications', args.applicationId);
    if (!application) throw new Error('Application not found');
    if (application.archivedAt != null) {
      throw new Error('Cannot assign archived application');
    }

    const existing = await ctx.db
      .query('rotationParticipants')
      .withIndex('by_application', (q) => q.eq('applicationId', args.applicationId))
      .first();

    // Unassign
    if (args.rotationId === null) {
      if (existing) {
        await ctx.db.delete('rotationParticipants', existing._id);
      }
      return { participantId: null };
    }

    const rotation = await ctx.db.get('rotations', args.rotationId);
    if (!rotation) throw new Error('Rotation not found');

    const ageGroup = args.ageGroup ?? application.ageGroupChoice1;

    // Already on this rotation — update age group if changed
    if (existing && existing.rotationId === args.rotationId) {
      if (existing.ageGroup !== ageGroup) {
        await ctx.db.patch('rotationParticipants', existing._id, { ageGroup });
      }
      return { participantId: existing._id };
    }

    // Move from another rotation — remove old first
    if (existing) {
      await ctx.db.delete('rotationParticipants', existing._id);
    }

    const participantId = await ctx.db.insert('rotationParticipants', {
      rotationId: args.rotationId,
      applicationId: args.applicationId,
      fullName: application.fullName,
      ageGroup,
      addedAt: Date.now(),
      addedBy: user._id,
    });
    return { participantId };
  },
});

export const setRotationParticipantAgeGroup = mutation({
  args: {
    ...SessionIdArg,
    rotationId: v.id('rotations'),
    applicationId: v.id('jcepApplications'),
    ageGroup: v.union(ageGroupValidator, v.null()),
  },
  handler: async (ctx, args) => {
    const user = await requireRotationsManage(ctx, args);
    const rotation = await ctx.db.get('rotations', args.rotationId);
    if (!rotation) throw new Error('Rotation not found');

    const application = await ctx.db.get('jcepApplications', args.applicationId);
    if (!application) throw new Error('Application not found');
    if (application.archivedAt != null) {
      throw new Error('Cannot assign archived application');
    }

    const existingOnRotation = await ctx.db
      .query('rotationParticipants')
      .withIndex('by_rotation_and_application', (q) =>
        q.eq('rotationId', args.rotationId).eq('applicationId', args.applicationId)
      )
      .first();

    // Unassign from this rotation only
    if (args.ageGroup === null) {
      if (existingOnRotation) {
        await ctx.db.delete('rotationParticipants', existingOnRotation._id);
      }
      return { participantId: null };
    }

    // Already on this rotation — update age group if changed
    if (existingOnRotation) {
      if (existingOnRotation.ageGroup !== args.ageGroup) {
        await ctx.db.patch('rotationParticipants', existingOnRotation._id, {
          ageGroup: args.ageGroup,
        });
      }
      return { participantId: existingOnRotation._id };
    }

    // On a different rotation — move
    const existingAnywhere = await ctx.db
      .query('rotationParticipants')
      .withIndex('by_application', (q) => q.eq('applicationId', args.applicationId))
      .first();
    if (existingAnywhere) {
      await ctx.db.delete('rotationParticipants', existingAnywhere._id);
    }

    const participantId = await ctx.db.insert('rotationParticipants', {
      rotationId: args.rotationId,
      applicationId: args.applicationId,
      fullName: application.fullName,
      ageGroup: args.ageGroup,
      addedAt: Date.now(),
      addedBy: user._id,
    });
    return { participantId };
  },
});

/**
 * Year overview of rotations, their participants, and the JC's stated next
 * rotation preference from each participant's linked review form.
 * Also returns active review forms for the year that are not linked to any
 * participant ("unmatched forms").
 */
export const getRotationYearOverview = query({
  args: {
    ...SessionIdArg,
    year: v.number(),
  },
  handler: async (ctx, args) => {
    await requireRotationsManage(ctx, args);

    const rotations = await ctx.db
      .query('rotations')
      .withIndex('by_year', (q) => q.eq('rotationYear', args.year))
      .collect();
    const sortedRotations = rotations.sort((a, b) => a.rotationQuarter - b.rotationQuarter);

    const formsForYear = await ctx.db
      .query('reviewForms')
      .withIndex('by_rotation_year', (q) => q.eq('rotationYear', args.year))
      .collect();
    const activeForms = formsForYear.filter((form) => form.archivedAt == null);

    const columns = await Promise.all(
      sortedRotations.map(async (rotation) => {
        const participants = await ctx.db
          .query('rotationParticipants')
          .withIndex('by_rotation', (q) => q.eq('rotationId', rotation._id))
          .collect();
        const sortedParticipants = participants.sort((a, b) =>
          a.fullName.localeCompare(b.fullName)
        );

        const rows = sortedParticipants.map((participant) => {
          const linkedForm = activeForms.find(
            (form) => form.rotationParticipantId === participant._id
          );
          return {
            participantId: participant._id,
            fullName: participant.fullName,
            ageGroup: participant.ageGroup,
            nextRotationPreference: linkedForm?.nextRotationPreference ?? null,
            reviewFormId: linkedForm?._id ?? null,
          };
        });

        return { rotation, participants: rows };
      })
    );

    const unmatchedForms = activeForms
      .filter((form) => form.rotationParticipantId == null)
      .sort((a, b) => a.juniorCommanderName.localeCompare(b.juniorCommanderName))
      .map((form) => ({
        formId: form._id,
        juniorCommanderName: form.juniorCommanderName,
        rotationYear: form.rotationYear,
        rotationNumber: form.rotationNumber,
        rotationId: form.rotationId,
        ageGroup: form.ageGroup,
      }));

    return {
      year: args.year,
      rotations: columns,
      unmatchedForms,
    };
  },
});

/**
 * Link an existing review form to a rotation participant.
 * Enforces the at-most-one-active-linked-form-per-participant invariant via
 * resolveRotationLinkForCreate.
 */
export const linkReviewFormToParticipant = mutation({
  args: {
    ...SessionIdArg,
    formId: v.id('reviewForms'),
    participantId: v.id('rotationParticipants'),
  },
  handler: async (ctx, args) => {
    await requireRotationsManage(ctx, args);

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) throw new Error('Review form not found');
    if (form.archivedAt != null) throw new Error('Cannot link archived form');

    const participant = await ctx.db.get('rotationParticipants', args.participantId);
    if (!participant) throw new Error('Participant not found');

    const rotation = await ctx.db.get('rotations', participant.rotationId);
    if (!rotation) throw new Error('Rotation not found');

    if (form.rotationYear !== rotation.rotationYear) {
      throw new Error('Form year does not match participant rotation year');
    }
    if (form.rotationNumber !== rotation.rotationQuarter) {
      throw new Error('Form rotation number does not match participant rotation');
    }

    // Reject if form already linked to a different participant
    if (form.rotationParticipantId != null && form.rotationParticipantId !== args.participantId) {
      throw new Error('Form is already linked to another participant');
    }

    // Canonical duplicate check: participant must not have another active linked form
    await resolveRotationLinkForCreate(ctx, participant.rotationId, args.participantId);

    await ctx.db.patch('reviewForms', args.formId, {
      rotationParticipantId: args.participantId,
      rotationId: participant.rotationId,
    });

    return { formId: args.formId, participantId: args.participantId };
  },
});
