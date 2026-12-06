import type { Id } from '@workspace/backend/convex/_generated/dataModel';

import type { AgeGroup } from '@/modules/jcep/types';

export type { AgeGroup };

export const UNASSIGNED_AGE_GROUP = '__unassigned__';

export type Rotation = {
  _id: Id<'rotations'>;
  _creationTime: number;
  rotationYear: number;
  rotationQuarter: number;
  evaluationDate: number;
  label?: string;
  createdAt: number;
  createdBy: Id<'users'>;
  participantCount?: number;
};

export type RotationParticipant = {
  _id: Id<'rotationParticipants'>;
  rotationId: Id<'rotations'>;
  /** Absent for a contact-only placement. */
  applicationId?: Id<'jcepApplications'>;
  fullName: string;
  ageGroup: AgeGroup;
  addedAt: number;
  addedBy: Id<'users'>;
};

/** How a roster row's assignment came to exist. Only an `application` row changes age group here. */
export type RosterPlacement = {
  participantId: Id<'rotationParticipants'>;
  ageGroup: AgeGroup;
  source: 'application' | 'contact';
};

export type RosterApplicant = {
  applicationId: Id<'jcepApplications'>;
  contactId: Id<'contacts'> | null;
  memberId: string | null;
  fullName: string;
  contactNumber: string;
  ageGroupChoice1: AgeGroup;
  submissionYear: number;
  submittedAt: number;
  /** Null when the person is not on this rotation. */
  placement: RosterPlacement | null;
};

/** A participant placed from the directory with no application record. */
export type ContactOnlyParticipant = {
  participantId: Id<'rotationParticipants'>;
  contactId: Id<'contacts'> | null;
  memberId: string | null;
  fullName: string;
  ageGroup: AgeGroup;
};

/** The minimum a roster Remove action needs, for either row kind. */
export type RemovalTarget = {
  participantId: Id<'rotationParticipants'>;
};

export type RotationRoster = {
  rotation: Rotation;
  applicants: RosterApplicant[];
  contactOnlyParticipants: ContactOnlyParticipant[];
  /** Forms linked to this rotation. A rotation with any form cannot be deleted. */
  reviewFormCount: number;
};

/** The roster fields the participant count and the delete guard read. */
export type RosterSummaryInput = Pick<
  RotationRoster,
  'applicants' | 'contactOnlyParticipants' | 'reviewFormCount'
>;

export type RotationYearParticipant = {
  participantId: Id<'rotationParticipants'>;
  contactId: Id<'contacts'> | null;
  memberId: string | null;
  fullName: string;
  ageGroup: AgeGroup;
  nextRotationPreference: AgeGroup | null;
  reviewFormId: Id<'reviewForms'> | null;
};

export type EndedRotationParticipant = {
  historyId: Id<'contactRotationHistory'>;
  contactId: Id<'contacts'>;
  memberId: string;
  fullName: string;
  ageGroup: AgeGroup;
  startedAt: number;
  endedAt: number;
  endReason: 'removed' | 'moved' | null;
};

export type RotationYearColumn = {
  rotation: Rotation;
  participants: RotationYearParticipant[];
  endedParticipants: EndedRotationParticipant[];
};

export type UnmatchedReviewForm = {
  formId: Id<'reviewForms'>;
  juniorCommanderName: string;
  juniorCommanderContactId: Id<'contacts'> | null;
  juniorCommanderMemberId: string | null;
  buddyName: string;
  buddyContactId: Id<'contacts'> | null;
  buddyMemberId: string | null;
  rotationYear: number;
  rotationNumber: number;
  rotationId?: Id<'rotations'>;
  ageGroup: AgeGroup;
};

export type RotationYearOverview = {
  year: number;
  rotations: RotationYearColumn[];
  unmatchedForms: UnmatchedReviewForm[];
};
