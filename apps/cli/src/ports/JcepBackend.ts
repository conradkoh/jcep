import type {
  ContactRole,
  ContactStage,
  ContactStatus,
} from '@workspace/backend/application/directory/contract';
import type {
  ListInput,
  ListResult,
  Resource,
  RowMap,
  WritableResource,
  WriteInput,
  WriteResult,
} from '@workspace/backend/application/referenceOperatorContracts';

export type AgeGroup = 'RK' | 'DR' | 'AR' | 'ER';

export interface AuthenticatedIdentity {
  state: 'authenticated';
  name: string;
  accessLevel: 'user' | 'system_admin';
  authMethod: string | null;
  permissions: string[];
}

export type AuthState =
  | AuthenticatedIdentity
  | {
      state: 'unauthenticated';
      reason: 'session_not_found' | 'session_deauthorized' | 'user_not_found';
    };

export type VerifyLoginCodeResult =
  | { success: true; name: string }
  | {
      success: false;
      reason:
        'invalid_code' | 'code_expired' | 'rate_limited' | 'user_not_found' | 'feature_disabled';
      retryAfterSeconds?: number;
    };

/** Projection of a list row. Contact details and reasons are deliberately absent. */
export interface ApplicationRow {
  _id: string;
  submittedAt: number;
  submissionYear: number;
  fullName: string;
  ageGroupChoice1: AgeGroup;
  ageGroupChoice2: AgeGroup | null;
  archivedAt: number | null;
  /** Linked directory contact, or null for a row the backfill has not reached. */
  memberId: string | null;
}

/** One directory list row. Never carries a full phone number or an email address. */
export interface ContactRow {
  contactId: string;
  memberId: string;
  displayName: string;
  stage: ContactStage;
  status: ContactStatus;
  phoneLast4: string | null;
  hasAccount: boolean;
  /** Active tags as `ns:value`, ascending. */
  tags: string[];
}

export interface TagView {
  namespace: string;
  value: string;
  startedAt: number;
  endedAt: number | null;
}

/** The person record `contacts show` prints. The full phone and the email appear here only. */
export interface ContactDetail {
  contactId: string;
  memberId: string;
  displayName: string;
  phone: string | null;
  email: string | null;
  birthYear: number | null;
  stage: ContactStage;
  status: ContactStatus;
  mergedIntoMemberId: string | null;
  /** Role history, oldest first as the server returns it. `source` is the server's role source label. */
  roles: { role: ContactRole; startedAt: number; endedAt: number | null; source: string }[];
  account: { name: string; email: string | null } | null;
  tags: TagView[];
  legacyCandidateId: string | null;
}

/** One programme-candidate row. Identity is the member ID. */
export interface CandidateRow {
  memberId: string;
  fullName: string;
  birthYear: number | null;
  batchYears: number[];
}

export interface CandidateWriteResult extends CandidateRow {
  possibleDuplicates: ContactDuplicate[];
}

/** A duplicate hint an operator sees as a warning. It never blocks a write. */
export interface ContactDuplicate {
  memberId: string;
  reasons: string[];
}

/** One account the directory can link. Roles and access levels are absent by design. */
export interface AccountLinkRow {
  userId: string;
  name: string;
  email: string;
  /** The member ID of the contact that already holds this account, or null. */
  linkedMemberId: string | null;
}

export interface ContactPage {
  items: ContactRow[];
  nextCursor: string | null;
  /** true when a related-filter scope reached its scan limit. */
  truncated: boolean;
}

export interface ApplicationRecord extends ApplicationRow {
  contactNumber: string;
  reasonForChoice1: string;
  reasonForChoice2: string | null;
  acknowledgedMottoAndPledge: boolean;
  archivedBy: string | null;
  userId: string | null;
}

export type BackendFailureKind =
  | 'unreachable'
  | 'forbidden'
  | 'unauthenticated'
  | 'function_error'
  | 'not_found'
  | 'invalid_input'
  | 'conflict'
  | 'reference_in_use'
  | 'write_disabled';

/** Only the two revisions a CAS failure may disclose. No server message, no row content. */
export interface BackendFailureDetails {
  expectedRevision?: number;
  currentRevision?: number;
}

/**
 * The only error a `JcepBackend` method rejects with. The message is the kind string and nothing
 * else, so a server message (which could echo credentials) can never reach the terminal.
 */
export class BackendError extends Error {
  readonly details?: BackendFailureDetails;
  constructor(
    readonly kind: BackendFailureKind,
    options?: { cause?: unknown; details?: BackendFailureDetails }
  ) {
    super(kind, options);
    this.details = options?.details;
  }
}

/** Review form status values an operator can read or filter by. */
export type ReviewFormStatus = 'not_started' | 'in_progress' | 'complete' | 'submitted';

/** One roster row of a rotation. Application and participant ids are plain strings. */
export interface RotationParticipantRow {
  id: string;
  applicationId: string | null;
  contactId: string | null;
  /** Populated when the row has a contact link. */
  memberId: string | null;
  fullName: string;
  ageGroup: AgeGroup;
}

/** Operator projection of a review form. Access tokens and form content are never present. */
export interface ReviewFormRow {
  id: string;
  year: number;
  rotationNumber: number;
  rotationId: string | null;
  participantId: string | null;
  buddyName: string;
  juniorCommanderName: string;
  juniorCommanderMemberId: string | null;
  buddyMemberId: string | null;
  ageGroup: AgeGroup;
  evaluationDate: number;
  status: ReviewFormStatus;
}

export interface ReviewFormPage {
  items: ReviewFormRow[];
  nextCursor: string | null;
}

/** Every method may reject with `BackendError` only. */
export interface JcepBackend {
  getState(sessionId: string): Promise<AuthState>;
  verifyLoginCode(input: { code: string; sessionId: string }): Promise<VerifyLoginCodeResult>;
  logout(sessionId: string): Promise<void>;
  listApplications(
    sessionId: string,
    includeArchived: boolean
  ): Promise<{
    groupedByYear: Record<number, ApplicationRow[]>;
    years: number[];
    totalCount: number;
  }>;
  getApplication(sessionId: string, applicationId: string): Promise<ApplicationRecord | null>;
  getApplicationsCountByYear(
    sessionId: string
  ): Promise<{ countByYear: Record<number, number>; years: number[]; totalCount: number }>;
  archiveApplication(sessionId: string, applicationId: string): Promise<void>;
  unarchiveApplication(sessionId: string, applicationId: string): Promise<void>;
  listReference<K extends Resource>(
    sessionId: string,
    resource: K,
    input: ListInput<K>
  ): Promise<ListResult<K>>;
  getReference<K extends Resource>(
    sessionId: string,
    resource: K,
    id: string
  ): Promise<RowMap[K] | null>;
  writeReference<K extends WritableResource>(
    sessionId: string,
    resource: K,
    input: WriteInput<K>
  ): Promise<WriteResult<K>>;

  // Rotations and roster. Every method requires `rotations:manage` on the server.
  createRotation(
    sessionId: string,
    input: { year: number; slot: number; evaluationDate: number; label?: string }
  ): Promise<{ rotationId: string }>;
  updateRotation(
    sessionId: string,
    input: { rotationId: string; evaluationDate?: number; label?: string | null }
  ): Promise<{ rotationId: string }>;
  deleteRotation(sessionId: string, rotationId: string): Promise<void>;
  listRotationParticipants(
    sessionId: string,
    rotationId: string
  ): Promise<RotationParticipantRow[] | null>;
  addRotationParticipant(
    sessionId: string,
    input: { rotationId: string; applicationId: string; ageGroup: AgeGroup }
  ): Promise<{ participantId: string }>;
  removeRotationParticipant(sessionId: string, participantId: string): Promise<void>;
  assignRotationParticipant(
    sessionId: string,
    input: { applicationId: string; rotationId: string; ageGroup: AgeGroup }
  ): Promise<{ participantId: string | null }>;
  setRotationParticipantAgeGroup(
    sessionId: string,
    input: { rotationId: string; applicationId: string; ageGroup: AgeGroup | null }
  ): Promise<{ participantId: string | null }>;

  // Contact directory. Every method requires `directory:manage` on the server.
  listContacts(
    sessionId: string,
    input: {
      search?: string;
      stage?: ContactStage;
      status?: ContactStatus;
      tags?: string[];
      cursor: string | null;
    }
  ): Promise<ContactPage>;
  getContact(sessionId: string, ref: string): Promise<ContactDetail | null>;
  createContact(
    sessionId: string,
    input: {
      displayName: string;
      phone?: string;
      email?: string;
      birthYear?: number;
      asCommander?: boolean;
    }
  ): Promise<{ contactId: string; memberId: string; possibleDuplicates: ContactDuplicate[] }>;
  updateContact(
    sessionId: string,
    ref: string,
    patch: {
      displayName?: string;
      phone?: string | null;
      email?: string | null;
      birthYear?: number | null;
    }
  ): Promise<{ contactId: string; memberId: string; possibleDuplicates: ContactDuplicate[] }>;
  archiveContact(
    sessionId: string,
    ref: string
  ): Promise<{ contactId: string; status: ContactStatus }>;
  unarchiveContact(
    sessionId: string,
    ref: string
  ): Promise<{ contactId: string; status: ContactStatus }>;
  findAccountsByEmail(sessionId: string, email: string): Promise<AccountLinkRow[]>;
  linkContactAccount(
    sessionId: string,
    ref: string,
    userId: string
  ): Promise<{ contactId: string; userId: string }>;
  unlinkContactAccount(sessionId: string, ref: string): Promise<{ contactId: string }>;
  /** Place a contact with no application on a rotation. Needs `rotations:manage`. */
  addContactToRotation(
    sessionId: string,
    input: { rotationId: string; contact: string; ageGroup: AgeGroup }
  ): Promise<{ participantId: string }>;

  // Programme candidates. Every method requires `directory:manage` and skips the reference write gate.
  listCandidates(
    sessionId: string,
    input: { batchYear?: number; cursor: string | null }
  ): Promise<{ items: CandidateRow[]; nextCursor: string | null; truncated: boolean }>;
  createCandidate(
    sessionId: string,
    input: { fullName?: string; birthYear?: number; batchYears?: number[]; memberId?: string }
  ): Promise<CandidateWriteResult & { createdContact: boolean }>;
  updateCandidate(
    sessionId: string,
    input: { member: string; fullName?: string; birthYear?: number; batchYears?: number[] }
  ): Promise<CandidateWriteResult>;
  deleteCandidate(
    sessionId: string,
    input: { member: string }
  ): Promise<{ memberId: string; roleEnded: boolean }>;

  // Review forms. Reads and writes require `reviews:manage`, except link, which needs `rotations:manage`.
  listReviewForms(
    sessionId: string,
    input: {
      year: number;
      rotationNumber?: number;
      status?: ReviewFormStatus;
      cursor: string | null;
    }
  ): Promise<ReviewFormPage>;
  getReviewForm(sessionId: string, formId: string): Promise<ReviewFormRow | null>;
  createReviewForm(
    sessionId: string,
    input: { participantId: string; buddyContact: string }
  ): Promise<{ formId: string }>;
  updateReviewForm(
    sessionId: string,
    input: {
      formId: string;
      evaluationDate?: number;
      buddyContact?: string;
      juniorCommanderContact?: string;
      ageGroup?: AgeGroup;
    }
  ): Promise<{ formId: string }>;
  linkReviewForm(
    sessionId: string,
    input: { formId: string; participantId: string }
  ): Promise<{ formId: string; participantId: string }>;
}
