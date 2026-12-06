import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import type { SessionId } from 'convex-helpers/server/sessions';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import type { Doc, Id } from './_generated/dataModel';
import { type MutationCtx, type QueryCtx, mutation, query } from './_generated/server';
import {
  addRole,
  appendAudit,
  endRotationHistory,
  ensureApplicationContact,
  requireAssignableContact,
  startRotationHistory,
  updateOpenHistoryAgeGroup,
} from './directory/store';
import { resolveRotationLinkForCreate } from './reviewForms';
import { ROTATIONS_MANAGE_PERMISSION, requireAuthenticatedPermission } from '../application/auth';
import type { Page, RotationMetadata } from '../application/referenceOperatorContracts';
import { paginateReferencePage } from './utils/referencePagination';
import {
  invalidReferenceInput,
  referenceConflict,
  referenceInUse,
  referenceRowNotFound,
  requireNonblankName,
} from './utils/referenceWrites';
import { getAuthUser } from '../modules/auth/getAuthUser';

const ageGroupValidator = v.union(
  v.literal('RK'),
  v.literal('DR'),
  v.literal('AR'),
  v.literal('ER')
);

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** Shown when an application holds more than one membership and the target has no row yet. */
const MULTIPLE_MEMBERSHIPS_MESSAGE =
  'Application is on more than one rotation. Remove the intended assignment by participant ID, then try again.';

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

/** Guard a rotation read. Returns null when the rotation is missing. */
async function requireReadRotation(
  ctx: QueryCtx,
  args: { sessionId: SessionId; rotationId: Id<'rotations'> }
) {
  await requireRotationsManage(ctx, args);
  return await ctx.db.get('rotations', args.rotationId);
}

/**
 * Delete one roster row, clear its link from review forms, and end its open history row first,
 * in the same mutation. The forms stay. Archived forms are included. Only the participant link
 * is cleared. Both supported form link writers set `rotationId`, so the rotation index finds
 * every linked form.
 */
async function deleteParticipant(
  ctx: MutationCtx,
  participant: Pick<Doc<'rotationParticipants'>, '_id' | 'rotationId'>,
  endedBy: Id<'users'>,
  reason: 'removed' | 'moved'
): Promise<void> {
  const linkedForms = await ctx.db
    .query('reviewForms')
    .withIndex('by_rotation', (q) => q.eq('rotationId', participant.rotationId))
    .filter((q) => q.eq(q.field('rotationParticipantId'), participant._id))
    .collect();
  for (const form of linkedForms) {
    await ctx.db.patch('reviewForms', form._id, { rotationParticipantId: undefined });
  }
  await endRotationHistory(ctx, participant._id, endedBy, reason);
  await ctx.db.delete('rotationParticipants', participant._id);
}

/**
 * Insert a roster row, open its history row, add the junior-commander role, and record the
 * audit entry. The application name wins as the roster snapshot when an application is present.
 */
async function insertParticipant(
  ctx: MutationCtx,
  args: {
    rotation: Doc<'rotations'>;
    contact: Doc<'contacts'>;
    application?: Doc<'jcepApplications'>;
    ageGroup: Doc<'rotationParticipants'>['ageGroup'];
    addedBy: Id<'users'>;
  }
): Promise<Id<'rotationParticipants'>> {
  const { rotation, contact, application, ageGroup, addedBy } = args;
  if (contact.status === 'archived') throw invalidReferenceInput('Contact is archived');
  if (contact.status === 'merged') throw invalidReferenceInput('Contact was merged');

  const existing = await ctx.db
    .query('rotationParticipants')
    .withIndex('by_rotation_and_contact', (q) =>
      q.eq('rotationId', rotation._id).eq('contactId', contact._id)
    )
    .first();
  if (existing) throw referenceConflict('Contact is already on this rotation');

  const now = Date.now();
  const participantId = await ctx.db.insert('rotationParticipants', {
    rotationId: rotation._id,
    contactId: contact._id,
    applicationId: application?._id,
    fullName: application ? application.fullName : contact.displayName,
    ageGroup,
    addedAt: now,
    addedBy,
  });

  await startRotationHistory(ctx, {
    participantId,
    contactId: contact._id,
    rotation,
    ageGroup,
    applicationId: application?._id,
    startedAt: now,
    startedBy: addedBy,
  });

  await addRole(ctx, contact._id, 'junior_commander', {
    source: 'rotation',
    sourceRef: String(participantId),
    actor: { kind: 'user', userId: addedBy },
  });

  await appendAudit(ctx, {
    contactId: contact._id,
    action: 'link_participant',
    actor: { kind: 'user', userId: addedBy },
    changes: [{ field: 'rotationId', before: null, after: String(rotation._id) }],
    relatedId: String(participantId),
  });

  return participantId;
}

/**
 * Put an application on a rotation and return the roster row id.
 * - A row already on the rotation keeps its id and takes the requested age group.
 * - One other membership moves to the rotation. Its link cleanup runs first.
 * - Two or more other memberships are ambiguous, so the move is refused with CONFLICT.
 *   The operator removes the intended source by participant ID instead.
 */
async function placeApplicantOnRotation(
  ctx: MutationCtx,
  args: {
    application: Doc<'jcepApplications'>;
    rotationId: Id<'rotations'>;
    ageGroup: Doc<'rotationParticipants'>['ageGroup'];
    addedBy: Id<'users'>;
  }
): Promise<Id<'rotationParticipants'>> {
  const { application, rotationId, ageGroup, addedBy } = args;
  const rotation = await ctx.db.get('rotations', rotationId);
  if (!rotation) throw referenceRowNotFound('Rotation not found');

  const onRotation = await ctx.db
    .query('rotationParticipants')
    .withIndex('by_rotation_and_application', (q) =>
      q.eq('rotationId', rotationId).eq('applicationId', application._id)
    )
    .first();
  if (onRotation) {
    if (onRotation.ageGroup !== ageGroup) {
      await ctx.db.patch('rotationParticipants', onRotation._id, { ageGroup });
      await updateOpenHistoryAgeGroup(ctx, onRotation._id, ageGroup);
    }
    return onRotation._id;
  }

  const contact = await ensureApplicationContact(ctx, application, {
    kind: 'user',
    userId: addedBy,
  });
  await clearSingleMembership(ctx, application._id, addedBy);
  return insertParticipant(ctx, { rotation, contact, application, ageGroup, addedBy });
}

/**
 * Remove the one membership that a move starts from. Reads at most two rows, so the query stays
 * bounded. Two memberships are ambiguous, and the move is refused before any write.
 */
async function clearSingleMembership(
  ctx: MutationCtx,
  applicationId: Id<'jcepApplications'>,
  endedBy: Id<'users'>
) {
  const memberships = await ctx.db
    .query('rotationParticipants')
    .withIndex('by_application', (q) => q.eq('applicationId', applicationId))
    .take(2);
  if (memberships.length > 1) throw referenceConflict(MULTIPLE_MEMBERSHIPS_MESSAGE);
  for (const membership of memberships) {
    await deleteParticipant(ctx, membership, endedBy, 'moved');
  }
}

/** Normalize a rotation id for an operator write. A malformed id is refused as invalid input. */
function requireRotationId(ctx: MutationCtx, id: string): Id<'rotations'> {
  const rotationId = ctx.db.normalizeId('rotations', id);
  if (rotationId === null) throw invalidReferenceInput('Invalid rotation ID');
  return rotationId;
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
    const page = await paginateReferencePage(rows.order('desc'), args.paginationOpts);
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
    const rotation = await requireReadRotation(ctx, args);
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
    const user = await requireRotationsManage(ctx, args);
    requireYear(args.rotationYear);
    if (
      !Number.isInteger(args.rotationQuarter) ||
      args.rotationQuarter < 1 ||
      args.rotationQuarter > 4
    ) {
      throw invalidReferenceInput('rotationQuarter must be between 1 and 4');
    }
    const existing = await ctx.db
      .query('rotations')
      .withIndex('by_year_quarter', (q) =>
        q.eq('rotationYear', args.rotationYear).eq('rotationQuarter', args.rotationQuarter)
      )
      .first();
    if (existing) {
      throw referenceConflict('Rotation already exists for this year and rotation number');
    }
    const rotationId = await ctx.db.insert('rotations', {
      rotationYear: args.rotationYear,
      rotationQuarter: args.rotationQuarter,
      evaluationDate: args.evaluationDate,
      label: args.label,
      createdAt: Date.now(),
      createdBy: user._id,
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

/**
 * Operator update of a rotation. Omitted fields keep their stored values.
 * A null label clears it. Unlike the legacy `updateRotation`, this never clears a field by omission.
 */
export const updateForOperator = mutation({
  args: {
    ...SessionIdArg,
    rotationId: v.string(),
    evaluationDate: v.optional(v.number()),
    label: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args): Promise<{ rotationId: Id<'rotations'> }> => {
    await requireRotationsManage(ctx, args);
    if (args.evaluationDate === undefined && args.label === undefined) {
      throw invalidReferenceInput('At least one field must be provided');
    }
    if (args.evaluationDate !== undefined && !Number.isInteger(args.evaluationDate)) {
      throw invalidReferenceInput('Invalid evaluation date');
    }

    const rotationId = requireRotationId(ctx, args.rotationId);
    const rotation = await ctx.db.get('rotations', rotationId);
    if (!rotation) throw referenceRowNotFound('Rotation not found');

    const patch: Partial<Doc<'rotations'>> = {};
    if (args.evaluationDate !== undefined) patch.evaluationDate = args.evaluationDate;
    if (args.label !== undefined) {
      patch.label = args.label === null ? undefined : requireNonblankName(args.label, 'Label');
    }
    await ctx.db.patch('rotations', rotationId, patch);
    return { rotationId };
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
    if (!rotation) throw referenceRowNotFound('Rotation not found');
    const participants = await ctx.db
      .query('rotationParticipants')
      .withIndex('by_rotation', (q) => q.eq('rotationId', args.rotationId))
      .collect();
    if (participants.length > 0) {
      throw referenceInUse(
        'Cannot delete rotation with participants. Remove all participants first.'
      );
    }
    // Forms keep their year and slot. Only the rotation link is cleared.
    const linkedForms = await ctx.db
      .query('reviewForms')
      .withIndex('by_rotation', (q) => q.eq('rotationId', args.rotationId))
      .collect();
    for (const form of linkedForms) {
      await ctx.db.patch('reviewForms', form._id, {
        rotationId: undefined,
        rotationParticipantId: undefined,
      });
    }
    await ctx.db.delete('rotations', args.rotationId);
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
    if (!rotation) throw referenceRowNotFound('Rotation not found');
    const application = await ctx.db.get('jcepApplications', args.applicationId);
    if (!application) throw referenceRowNotFound('Application not found');
    if (application.archivedAt != null) {
      throw invalidReferenceInput('Cannot add archived application to rotation');
    }
    const existing = await ctx.db
      .query('rotationParticipants')
      .withIndex('by_rotation_and_application', (q) =>
        q.eq('rotationId', args.rotationId).eq('applicationId', args.applicationId)
      )
      .first();
    if (existing) {
      throw referenceConflict('Participant already exists on this rotation');
    }
    const contact = await ensureApplicationContact(ctx, application, {
      kind: 'user',
      userId: user._id,
    });
    const participantId = await insertParticipant(ctx, {
      rotation,
      contact,
      application,
      ageGroup: args.ageGroup ?? application.ageGroupChoice1,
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
    const user = await requireRotationsManage(ctx, args);
    const participant = await ctx.db.get('rotationParticipants', args.participantId);
    if (!participant) throw referenceRowNotFound('Participant not found');
    await deleteParticipant(ctx, participant, user._id, 'removed');
  },
});

/** Place a contact that has no application on a rotation. Other memberships do not move. */
export const addContactToRotation = mutation({
  args: {
    ...SessionIdArg,
    rotationId: v.id('rotations'),
    contact: v.string(),
    ageGroup: ageGroupValidator,
    applicationId: v.optional(v.id('jcepApplications')),
  },
  handler: async (ctx, args): Promise<{ participantId: Id<'rotationParticipants'> }> => {
    const user = await requireRotationsManage(ctx, args);
    const rotation = await ctx.db.get('rotations', args.rotationId);
    if (!rotation) throw referenceRowNotFound('Rotation not found');

    const contact = await requireAssignableContact(ctx, args.contact);
    let application: Doc<'jcepApplications'> | undefined;
    if (args.applicationId !== undefined) {
      const row = await ctx.db.get('jcepApplications', args.applicationId);
      if (!row) throw referenceRowNotFound('Application not found');
      if (row.contactId !== contact._id) {
        throw invalidReferenceInput('Application belongs to another contact');
      }
      application = row;
    }

    const participantId = await insertParticipant(ctx, {
      rotation,
      contact,
      application,
      ageGroup: args.ageGroup,
      addedBy: user._id,
    });
    return { participantId };
  },
});

/** Look up each distinct contact once. Missing legacy rows are absent from the map. */
async function memberIdsByContact(
  ctx: QueryCtx,
  ids: (Id<'contacts'> | undefined)[]
): Promise<Map<Id<'contacts'>, string>> {
  const unique = [...new Set(ids.filter((id): id is Id<'contacts'> => id !== undefined))];
  const memberIds = new Map<Id<'contacts'>, string>();
  for (const id of unique) {
    const contact = await ctx.db.get('contacts', id);
    if (contact) memberIds.set(id, contact.memberId);
  }
  return memberIds;
}

/** One person's applications in the roster window, newest first. */
interface PersonApplications {
  newest: Doc<'jcepApplications'>;
  applications: Doc<'jcepApplications'>[];
}

/** Newest first, by `submittedAt` then id, so one person always has one order. */
function compareNewestFirst(a: Doc<'jcepApplications'>, b: Doc<'jcepApplications'>): number {
  if (a.submittedAt !== b.submittedAt) return b.submittedAt - a.submittedAt;
  if (a._id === b._id) return 0;
  return a._id > b._id ? -1 : 1;
}

/**
 * Group applications by person, so the roster shows one row per person. The person is the
 * `contactId`. An application with no contact keeps its own row, so nobody is hidden.
 */
// fallow-ignore-next-line complexity
function applicationsByPerson(applications: Doc<'jcepApplications'>[]): PersonApplications[] {
  const groups = new Map<string, Doc<'jcepApplications'>[]>();
  for (const application of applications) {
    const key = application.contactId ?? `application:${application._id}`;
    const group = groups.get(key);
    if (group) group.push(application);
    else groups.set(key, [application]);
  }
  const people: PersonApplications[] = [];
  for (const group of groups.values()) {
    const ordered = [...group].sort(compareNewestFirst);
    people.push({ newest: ordered[0], applications: ordered });
  }
  return people;
}

/**
 * Operator roster read. Returns only the requested rotation's rows, ordered by name and then id.
 * Returns null for a malformed or missing rotation id.
 */
export const listParticipantsForOperator = query({
  args: {
    ...SessionIdArg,
    id: v.string(),
  },
  handler: async (ctx, args) => {
    await requireRotationsManage(ctx, args);
    const rotationId = ctx.db.normalizeId('rotations', args.id);
    if (rotationId === null) return null;
    const rotation = await ctx.db.get('rotations', rotationId);
    if (!rotation) return null;
    const rows = await ctx.db
      .query('rotationParticipants')
      .withIndex('by_rotation', (q) => q.eq('rotationId', rotationId))
      .collect();
    const memberIds = await memberIdsByContact(
      ctx,
      rows.map((row) => row.contactId)
    );
    return rows
      .sort((a, b) => a.fullName.localeCompare(b.fullName) || a._id.localeCompare(b._id))
      .map((row) => ({
        id: row._id,
        applicationId: row.applicationId ?? null,
        contactId: row.contactId ?? null,
        memberId: row.contactId ? (memberIds.get(row.contactId) ?? null) : null,
        fullName: row.fullName,
        ageGroup: row.ageGroup,
      }));
  },
});

/**
 * Rotation roster for the detail page. One row per person: a participant row shows on at most
 * one applicant row, and an applicant row claims a directory placement of the same contact.
 * Claimed rows are not repeated in `contactOnlyParticipants`. `reviewFormCount` feeds the
 * delete guard, because deleting a rotation unlinks its forms. A contact with more than one
 * application in the window shows once, on its newest application.
 */
export const getRotationRoster = query({
  args: {
    ...SessionIdArg,
    rotationId: v.id('rotations'),
  },
  handler: async (ctx, args) => {
    const rotation = await requireReadRotation(ctx, args);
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
    const participantByApplication = new Map<Id<'jcepApplications'>, Doc<'rotationParticipants'>>();
    const participantByContact = new Map<Id<'contacts'>, Doc<'rotationParticipants'>>();
    for (const participant of participantsOnRotation) {
      if (participant.applicationId) {
        participantByApplication.set(participant.applicationId, participant);
      }
      if (participant.contactId) {
        participantByContact.set(participant.contactId, participant);
      }
    }

    const reviewFormsOnRotation = await ctx.db
      .query('reviewForms')
      .withIndex('by_rotation', (q) => q.eq('rotationId', args.rotationId))
      .collect();

    const memberIds = await memberIdsByContact(ctx, [
      ...eligible.map((app) => app.contactId),
      ...participantsOnRotation.map((participant) => participant.contactId),
    ]);

    // One applicant row per person, so a contact with two applications is listed once.
    const people = applicationsByPerson(eligible);
    const claimedParticipantIds = new Set<Id<'rotationParticipants'>>();
    // fallow-ignore-next-line complexity
    const claimPlacement = (person: PersonApplications) => {
      // Any application of the person can hold the placement. The newest one is tried first.
      for (const application of person.applications) {
        const byApplication = participantByApplication.get(application._id);
        if (byApplication && !claimedParticipantIds.has(byApplication._id)) {
          claimedParticipantIds.add(byApplication._id);
          return { participant: byApplication, source: 'application' as const };
        }
      }
      const byContact = person.newest.contactId
        ? participantByContact.get(person.newest.contactId)
        : undefined;
      if (byContact && !claimedParticipantIds.has(byContact._id)) {
        claimedParticipantIds.add(byContact._id);
        return { participant: byContact, source: 'contact' as const };
      }
      return null;
    };

    const applicants = people
      // fallow-ignore-next-line complexity
      .map((person) => {
        // The newest application carries the row identity; an older one can hold the placement.
        const application = person.newest;
        const claimed = claimPlacement(person);
        return {
          applicationId: application._id,
          contactId: application.contactId ?? null,
          memberId: application.contactId ? (memberIds.get(application.contactId) ?? null) : null,
          fullName: application.fullName,
          contactNumber: application.contactNumber,
          ageGroupChoice1: application.ageGroupChoice1,
          submissionYear: application.submissionYear,
          submittedAt: application.submittedAt,
          placement:
            claimed === null
              ? null
              : {
                  participantId: claimed.participant._id,
                  ageGroup: claimed.participant.ageGroup,
                  source: claimed.source,
                },
        };
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    const contactOnlyParticipants = participantsOnRotation
      .filter(
        (participant) =>
          participant.applicationId === undefined && !claimedParticipantIds.has(participant._id)
      )
      .map((participant) => ({
        participantId: participant._id,
        contactId: participant.contactId ?? null,
        memberId: participant.contactId ? (memberIds.get(participant.contactId) ?? null) : null,
        fullName: participant.fullName,
        ageGroup: participant.ageGroup,
      }))
      .sort(
        (a, b) =>
          a.fullName.localeCompare(b.fullName) || a.participantId.localeCompare(b.participantId)
      );

    return {
      rotation,
      applicants,
      contactOnlyParticipants,
      reviewFormCount: reviewFormsOnRotation.length,
    };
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
    if (!application) throw referenceRowNotFound('Application not found');
    if (application.archivedAt != null) {
      throw invalidReferenceInput('Cannot assign archived application');
    }

    // Unassign removes the first membership only. This matches the legacy behaviour.
    if (args.rotationId === null) {
      const existing = await ctx.db
        .query('rotationParticipants')
        .withIndex('by_application', (q) => q.eq('applicationId', args.applicationId))
        .first();
      if (existing) {
        await deleteParticipant(ctx, existing, user._id, 'removed');
      }
      return { participantId: null };
    }

    const rotation = await ctx.db.get('rotations', args.rotationId);
    if (!rotation) throw referenceRowNotFound('Rotation not found');

    const participantId = await placeApplicantOnRotation(ctx, {
      application,
      rotationId: args.rotationId,
      ageGroup: args.ageGroup ?? application.ageGroupChoice1,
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
    if (!rotation) throw referenceRowNotFound('Rotation not found');

    const application = await ctx.db.get('jcepApplications', args.applicationId);
    if (!application) throw referenceRowNotFound('Application not found');
    if (application.archivedAt != null) {
      throw invalidReferenceInput('Cannot assign archived application');
    }

    // Unassign from this rotation only
    if (args.ageGroup === null) {
      const existingOnRotation = await ctx.db
        .query('rotationParticipants')
        .withIndex('by_rotation_and_application', (q) =>
          q.eq('rotationId', args.rotationId).eq('applicationId', args.applicationId)
        )
        .first();
      if (existingOnRotation) {
        await deleteParticipant(ctx, existingOnRotation, user._id, 'removed');
      }
      return { participantId: null };
    }

    const participantId = await placeApplicantOnRotation(ctx, {
      application,
      rotationId: args.rotationId,
      ageGroup: args.ageGroup,
      addedBy: user._id,
    });
    return { participantId };
  },
});

/** Ended placements listed per rotation column; one rotation cannot hold more. */
const ENDED_PER_ROTATION = 100;

/** One ended placement on a rotation, for the roster's ENDED group (R11, ux-design). */
export interface EndedRotationParticipant {
  historyId: Id<'contactRotationHistory'>;
  contactId: Id<'contacts'>;
  memberId: string;
  fullName: string;
  ageGroup: Doc<'rotationParticipants'>['ageGroup'];
  startedAt: number;
  endedAt: number;
  endReason: 'removed' | 'moved' | null;
}

/**
 * Ended placements on one rotation, newest end first.
 *
 * Reads `contactRotationHistory.by_rotation` so a removed participant stays visible after the
 * roster row is deleted. `fullName` is the live contact display name.
 */
async function endedParticipantsForRotation(
  ctx: QueryCtx,
  rotationId: Id<'rotations'>
): Promise<EndedRotationParticipant[]> {
  const rows = await ctx.db
    .query('contactRotationHistory')
    .withIndex('by_rotation', (q) => q.eq('rotationId', rotationId))
    .take(ENDED_PER_ROTATION);
  const ended: EndedRotationParticipant[] = [];
  for (const row of rows) {
    if (row.endedAt === undefined) continue;
    const contact = await ctx.db.get('contacts', row.contactId);
    if (!contact) continue;
    ended.push(toEndedParticipant(row, contact, row.endedAt));
  }
  return ended.sort((a, b) => b.endedAt - a.endedAt);
}

function toEndedParticipant(
  row: Doc<'contactRotationHistory'>,
  contact: Doc<'contacts'>,
  endedAt: number
): EndedRotationParticipant {
  return {
    historyId: row._id,
    contactId: row.contactId,
    memberId: contact.memberId,
    fullName: contact.displayName,
    ageGroup: row.ageGroup,
    startedAt: row.startedAt,
    endedAt,
    endReason: row.endReason ?? null,
  };
}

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
        const memberIds = await memberIdsByContact(
          ctx,
          sortedParticipants.map((participant) => participant.contactId)
        );

        const rows = sortedParticipants.map((participant) => {
          const linkedForm = activeForms.find(
            (form) => form.rotationParticipantId === participant._id
          );
          return {
            participantId: participant._id,
            contactId: participant.contactId ?? null,
            memberId: participant.contactId ? (memberIds.get(participant.contactId) ?? null) : null,
            fullName: participant.fullName,
            ageGroup: participant.ageGroup,
            nextRotationPreference: linkedForm?.nextRotationPreference ?? null,
            reviewFormId: linkedForm?._id ?? null,
          };
        });

        return {
          rotation,
          participants: rows,
          endedParticipants: await endedParticipantsForRotation(ctx, rotation._id),
        };
      })
    );

    const unmatchedFormsForYear = activeForms.filter((form) => form.rotationParticipantId == null);
    const unmatchedContactMemberIds = await memberIdsByContact(
      ctx,
      unmatchedFormsForYear.flatMap((form) => [form.juniorCommanderContactId, form.buddyContactId])
    );
    const unmatchedForms = unmatchedFormsForYear
      .sort((a, b) => a.juniorCommanderName.localeCompare(b.juniorCommanderName))
      .map((form) => ({
        formId: form._id,
        juniorCommanderName: form.juniorCommanderName,
        juniorCommanderContactId: form.juniorCommanderContactId ?? null,
        juniorCommanderMemberId: form.juniorCommanderContactId
          ? (unmatchedContactMemberIds.get(form.juniorCommanderContactId) ?? null)
          : null,
        buddyName: form.buddyName,
        buddyContactId: form.buddyContactId ?? null,
        buddyMemberId: form.buddyContactId
          ? (unmatchedContactMemberIds.get(form.buddyContactId) ?? null)
          : null,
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
    const user = await requireRotationsManage(ctx, args);

    const form = await ctx.db.get('reviewForms', args.formId);
    if (!form) throw referenceRowNotFound('Review form not found');
    if (form.archivedAt != null) throw invalidReferenceInput('Cannot link archived form');

    const participant = await ctx.db.get('rotationParticipants', args.participantId);
    if (!participant) throw referenceRowNotFound('Participant not found');

    const rotation = await ctx.db.get('rotations', participant.rotationId);
    if (!rotation) throw referenceRowNotFound('Rotation not found');

    if (form.rotationYear !== rotation.rotationYear) {
      throw invalidReferenceInput('Form year does not match participant rotation year');
    }
    if (form.rotationNumber !== rotation.rotationQuarter) {
      throw invalidReferenceInput('Form rotation number does not match participant rotation');
    }

    // A link to a deleted participant is stale. Only a link to a live participant blocks the move.
    if (
      form.rotationParticipantId != null &&
      form.rotationParticipantId !== args.participantId &&
      (await ctx.db.get('rotationParticipants', form.rotationParticipantId))
    ) {
      throw referenceConflict('Form is already linked to another participant');
    }

    // Canonical duplicate check: participant must not have another active linked form
    await resolveRotationLinkForCreate(ctx, participant.rotationId, args.participantId);

    const participantContactId = participant.contactId;
    const previousJcContactId = form.juniorCommanderContactId;
    const patch: Partial<Doc<'reviewForms'>> = {
      rotationParticipantId: args.participantId,
      rotationId: participant.rotationId,
    };
    // The participant contact is the strongest evidence for the Junior Commander (PRD R13).
    // A legacy participant with no contact keeps today's behaviour; this mutation creates no contact.
    if (participantContactId !== undefined) {
      patch.juniorCommanderContactId = participantContactId;
    }
    await ctx.db.patch('reviewForms', args.formId, patch);

    if (participantContactId !== undefined && participantContactId !== previousJcContactId) {
      await appendAudit(ctx, {
        contactId: participantContactId,
        action: 'link_review_form',
        actor: { kind: 'user', userId: user._id },
        changes: [
          {
            field: 'juniorCommanderFormLink',
            before: previousJcContactId === undefined ? null : String(previousJcContactId),
            after: String(participantContactId),
          },
        ],
        relatedId: String(args.formId),
      });
    }

    return { formId: args.formId, participantId: args.participantId };
  },
});
