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
}
