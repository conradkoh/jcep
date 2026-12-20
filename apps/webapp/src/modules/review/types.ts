/**
 * Frontend types for JCEP Review Forms
 */

import type { Id } from '@workspace/backend/convex/_generated/dataModel';

import type { AgeGroup } from '@/modules/jcep/types';

export type { AgeGroup };

// Form completion status
export type ReviewFormStatus = 'not_started' | 'in_progress' | 'complete' | 'submitted';

// Schema version for form structure
export type ReviewFormSchemaVersion = 1; // Increment for breaking changes

// Section completion tracking
export interface SectionCompletion {
  particulars: boolean;
  buddyEvaluation: boolean;
  jcReflection: boolean;
  jcFeedback: boolean;
}

// Question with captured text for versioning
export interface QuestionResponse {
  questionText: string; // The question as it was when answered
  answer: string;
}

// Access level for token-based access
export type TokenAccessLevel = 'buddy' | 'jc';

// Review form entity (Version 1)
export interface ReviewForm {
  _id: Id<'reviewForms'>;
  _creationTime: number;

  // Schema version for data migration and UI routing
  schemaVersion: ReviewFormSchemaVersion;

  // V2: Secret access tokens for anonymous access
  buddyAccessToken: string;
  jcAccessToken: string;
  tokenExpiresAt: number | null;

  // V2: Response visibility control
  buddyResponsesVisibleToJC: boolean;
  jcResponsesVisibleToBuddy: boolean;
  visibilityChangedAt: number | null;
  visibilityChangedBy: Id<'users'> | null;

  // Particulars
  rotationYear: number;
  rotationNumber: number; // Rotation number within the year (1-4)
  buddyUserId: Id<'users'> | null; // Null when buddy is text-only (token access)
  buddyName: string;
  juniorCommanderUserId: Id<'users'> | null; // Null if JC is not a registered user
  juniorCommanderName: string;
  juniorCommanderContactId?: Id<'contacts'> | null;
  buddyContactId?: Id<'contacts'> | null;
  juniorCommanderMemberId?: string | null;
  buddyMemberId?: string | null;
  ageGroup: AgeGroup;
  evaluationDate: number; // timestamp
  rotationId?: Id<'rotations'>;
  rotationParticipantId?: Id<'rotationParticipants'>;

  // Next rotation preference (filled by JC)
  nextRotationPreference: AgeGroup | null;

  // Buddy Evaluation Section (with question text captured)
  buddyEvaluation: {
    tasksParticipated: QuestionResponse;
    strengths: QuestionResponse;
    areasForImprovement: QuestionResponse;
    wordsOfEncouragement: QuestionResponse;
    completedAt: number | null;
    completedBy: Id<'users'> | null;
  } | null;

  // Junior Commander Reflection Section (with question text captured)
  jcReflection: {
    activitiesParticipated: QuestionResponse;
    learningsFromJCEP: QuestionResponse;
    whatToDoDifferently: QuestionResponse;
    goalsForNextRotation: QuestionResponse;
    completedAt: number | null;
    completedBy: Id<'users'> | null;
  } | null;

  // Junior Commander Feedback Section (with question text captured)
  jcFeedback: {
    gratitudeToBuddy: QuestionResponse;
    programFeedback: QuestionResponse;
    completedAt: number | null;
    completedBy: Id<'users'> | null;
  } | null;

  // Meta
  status: ReviewFormStatus;
  submittedAt: number | null;
  submittedBy: Id<'users'> | null;
  createdBy: Id<'users'>;

  // Archive metadata (admin feature)
  archivedAt?: number | null;
  archivedBy?: Id<'users'> | null;

  /** Signed-in access result. Token reads never carry this field. */
  viewerAccess?: { isAdmin: boolean; isBuddy: boolean; isJC: boolean };
}

// Hook return types
export interface ReviewFormHookReturn {
  form: ReviewForm | undefined | null;
  isLoading: boolean;
  error: string | null;
  sectionCompletion: SectionCompletion;
  canEditBuddySection: boolean;
  canEditJCSection: boolean;
  isAdmin: boolean;
}

export interface ReviewFormsByYearReturn {
  forms: ReviewForm[] | undefined;
  isLoading: boolean;
  error: string | null;
}

export interface AllReviewFormsReturn {
  forms: ReviewForm[] | undefined;
  isLoading: boolean;
  error: string | null;
  totalCount: number;
}

// Contact field types for the Buddy and Junior Commander fields
export type ContactFieldRole = 'buddy' | 'juniorCommander';

/** The fields for a contact created inside the contact field dialog. */
export interface ContactFieldCreate {
  displayName: string;
  phone?: string;
  email?: string;
  birthYear?: number;
}

export type ContactFieldSave = { contactId: Id<'contacts'> } | { create: ContactFieldCreate };

export interface ContactFieldSaveResult {
  contactId: Id<'contacts'>;
  memberId: string;
  duplicateMemberIds: string[];
}

// Mutation parameter types
export interface CreateReviewFormParams {
  rotationYear: number;
  rotationNumber: number; // 1-4
  buddyUserId: Id<'users'> | null;
  buddyContactId: Id<'contacts'>;
  juniorCommanderUserId: Id<'users'> | null;
  juniorCommanderContactId?: Id<'contacts'>;
  ageGroup: AgeGroup;
  evaluationDate: number;
  rotationId?: Id<'rotations'>;
  rotationParticipantId?: Id<'rotationParticipants'>;
}

export interface UpdateParticularsParams {
  formId: Id<'reviewForms'>;
  rotationYear?: number;
  rotationNumber?: number;
  ageGroup?: AgeGroup;
  evaluationDate?: number;
}

export interface UpdateBuddyEvaluationParams {
  formId: Id<'reviewForms'>;
  tasksParticipated: QuestionResponse;
  strengths: QuestionResponse;
  areasForImprovement: QuestionResponse;
  wordsOfEncouragement: QuestionResponse;
}

export interface UpdateJCReflectionParams {
  formId: Id<'reviewForms'>;
  nextRotationPreference: AgeGroup;
  activitiesParticipated: QuestionResponse;
  learningsFromJCEP: QuestionResponse;
  whatToDoDifferently: QuestionResponse;
  goalsForNextRotation: QuestionResponse;
}

export interface UpdateJCFeedbackParams {
  formId: Id<'reviewForms'>;
  gratitudeToBuddy: QuestionResponse;
  programFeedback: QuestionResponse;
}

// V2: Token-based access types
export interface TokenAccessResponse {
  form: ReviewForm;
  accessLevel: TokenAccessLevel;
}

export interface CreateReviewFormResponse {
  formId: Id<'reviewForms'>;
  buddyAccessToken: string;
  jcAccessToken: string;
}

export interface RegenerateTokensResponse {
  buddyAccessToken: string;
  jcAccessToken: string;
}
