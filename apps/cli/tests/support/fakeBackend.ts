import type {
  AgeGroup,
  ApplicationRecord,
  ApplicationRow,
  AuthState,
  BackendFailureKind,
  JcepBackend,
  VerifyLoginCodeResult,
} from '../../src/ports/JcepBackend';
import { BackendError } from '../../src/ports/JcepBackend';

export type FakeBackendMethod =
  | 'getState'
  | 'verifyLoginCode'
  | 'logout'
  | 'listApplications'
  | 'getApplication'
  | 'getApplicationsCountByYear'
  | 'archiveApplication'
  | 'unarchiveApplication';

export interface FakeIdentity {
  userId: string;
  name: string;
  accessLevel: 'user' | 'system_admin';
  authMethod: string | null;
  permissions: string[];
}

export type FakeLoginCode =
  | { outcome: 'grant'; identity: FakeIdentity }
  | {
      outcome: 'reject';
      reason: 'invalid_code' | 'code_expired' | 'rate_limited' | 'user_not_found';
      retryAfterSeconds?: number;
    }
  | { outcome: 'disabled' };

export interface FakeApplication {
  _id: string;
  submittedAt: number;
  submissionYear: number;
  fullName: string;
  ageGroupChoice1: AgeGroup;
  ageGroupChoice2: AgeGroup | null;
  archivedAt: number | null;
  archivedBy: string | null;
  contactNumber: string;
  reasonForChoice1: string;
  reasonForChoice2: string | null;
  acknowledgedMottoAndPledge: boolean;
  userId: string | null;
}

/** The server state a real deployment would hold. Serialisable so the spawned e2e can persist it. */
export interface FakeServerState {
  sessions: Record<string, FakeIdentity>;
  codes: Record<string, FakeLoginCode>;
  applications: FakeApplication[];
  unknownSessionReason: 'session_not_found' | 'session_deauthorized' | 'user_not_found';
}

export interface FakeBackendCall {
  method: FakeBackendMethod;
  args: unknown[];
}

export interface FakeBackend extends JcepBackend {
  readonly state: FakeServerState;
  readonly calls: FakeBackendCall[];
  serialise(): string;
}

export interface FakeBackendOptions {
  state?: FakeServerState;
  failures?: Partial<Record<FakeBackendMethod, BackendFailureKind>>;
  now?: () => number;
}

export const DEFAULT_FAKE_NOW = 1_800_000_000_000;

export function createEmptyFakeState(): FakeServerState {
  return { sessions: {}, codes: {}, applications: [], unknownSessionReason: 'session_not_found' };
}

export function parseFakeServerState(text: string): FakeServerState {
  const parsed = JSON.parse(text) as Partial<FakeServerState> | null;
  const empty = createEmptyFakeState();
  if (parsed === null || typeof parsed !== 'object') return empty;
  return {
    sessions: parsed.sessions ?? empty.sessions,
    codes: parsed.codes ?? empty.codes,
    applications: parsed.applications ?? empty.applications,
    unknownSessionReason: parsed.unknownSessionReason ?? empty.unknownSessionReason,
  };
}

const ID_PATTERN = /^[a-z0-9]{20,}$/;

export function createFakeBackend(options: FakeBackendOptions = {}): FakeBackend {
  const state = options.state ?? createEmptyFakeState();
  const failures = options.failures ?? {};
  const now = options.now ?? (() => DEFAULT_FAKE_NOW);
  const calls: FakeBackendCall[] = [];

  const record = (method: FakeBackendMethod, args: unknown[]): void => {
    calls.push({ method, args });
    const failure = failures[method];
    if (failure !== undefined) throw new BackendError(failure);
  };

  const identityFor = (sessionId: string): FakeIdentity | null => state.sessions[sessionId] ?? null;

  // The real data functions throw a plain Error (function_error) for an unknown session; only the
  // permission check is a typed FORBIDDEN. requireSession catches the stale case before a data call.
  const requireIdentity = (sessionId: string): FakeIdentity => {
    const identity = identityFor(sessionId);
    if (identity === null) throw new BackendError('function_error');
    return identity;
  };

  const requireApplication = (applicationId: string): FakeApplication => {
    if (!ID_PATTERN.test(applicationId)) throw new BackendError('function_error');
    const found = state.applications.find((candidate) => candidate._id === applicationId);
    if (found === undefined) throw new BackendError('function_error');
    return found;
  };

  const toRow = (application: FakeApplication): ApplicationRow => ({
    _id: application._id,
    submittedAt: application.submittedAt,
    submissionYear: application.submissionYear,
    fullName: application.fullName,
    ageGroupChoice1: application.ageGroupChoice1,
    ageGroupChoice2: application.ageGroupChoice2,
    archivedAt: application.archivedAt,
  });

  const toRecord = (application: FakeApplication): ApplicationRecord => ({
    ...toRow(application),
    contactNumber: application.contactNumber,
    reasonForChoice1: application.reasonForChoice1,
    reasonForChoice2: application.reasonForChoice2,
    acknowledgedMottoAndPledge: application.acknowledgedMottoAndPledge,
    archivedBy: application.archivedBy,
    userId: application.userId,
  });

  return {
    state,
    calls,
    serialise: () => JSON.stringify(state, null, 2),
    getState: async (sessionId): Promise<AuthState> => {
      record('getState', [sessionId]);
      const identity = identityFor(sessionId);
      if (identity === null) {
        return { state: 'unauthenticated', reason: state.unknownSessionReason };
      }
      return {
        state: 'authenticated',
        name: identity.name,
        accessLevel: identity.accessLevel,
        authMethod: identity.authMethod,
        permissions: [...identity.permissions],
      };
    },
    verifyLoginCode: async (input): Promise<VerifyLoginCodeResult> => {
      record('verifyLoginCode', [input]);
      const key = normaliseCode(input.code);
      const code = state.codes[key];
      if (code === undefined) return { success: false, reason: 'invalid_code' };
      if (code.outcome === 'disabled') return { success: false, reason: 'feature_disabled' };
      if (code.outcome === 'reject') {
        return code.retryAfterSeconds === undefined
          ? { success: false, reason: code.reason }
          : { success: false, reason: code.reason, retryAfterSeconds: code.retryAfterSeconds };
      }
      state.sessions[input.sessionId] = code.identity;
      delete state.codes[key];
      return { success: true, name: code.identity.name };
    },
    logout: async (sessionId) => {
      record('logout', [sessionId]);
      delete state.sessions[sessionId];
    },
    listApplications: async (sessionId, includeArchived) => {
      record('listApplications', [sessionId, includeArchived]);
      requireIdentity(sessionId);
      const visible = state.applications.filter((application) =>
        includeArchived ? application.archivedAt !== null : application.archivedAt === null
      );
      const groupedByYear: Record<number, ApplicationRow[]> = {};
      for (const application of visible) {
        groupedByYear[application.submissionYear] = [
          ...(groupedByYear[application.submissionYear] ?? []),
          toRow(application),
        ];
      }
      const years = Object.keys(groupedByYear)
        .map(Number)
        .sort((a, b) => b - a);
      return { groupedByYear, years, totalCount: visible.length };
    },
    getApplication: async (sessionId, applicationId) => {
      record('getApplication', [sessionId, applicationId]);
      requireIdentity(sessionId);
      const found = state.applications.find((candidate) => candidate._id === applicationId);
      return found === undefined ? null : toRecord(found);
    },
    getApplicationsCountByYear: async (sessionId) => {
      record('getApplicationsCountByYear', [sessionId]);
      requireIdentity(sessionId);
      const countByYear: Record<number, number> = {};
      for (const application of state.applications) {
        countByYear[application.submissionYear] =
          (countByYear[application.submissionYear] ?? 0) + 1;
      }
      const years = Object.keys(countByYear)
        .map(Number)
        .sort((a, b) => b - a);
      return { countByYear, years, totalCount: state.applications.length };
    },
    archiveApplication: async (sessionId, applicationId) => {
      record('archiveApplication', [sessionId, applicationId]);
      const identity = requireIdentity(sessionId);
      const application = requireApplication(applicationId);
      application.archivedAt = now();
      application.archivedBy = identity.userId;
    },
    unarchiveApplication: async (sessionId, applicationId) => {
      record('unarchiveApplication', [sessionId, applicationId]);
      requireIdentity(sessionId);
      const application = requireApplication(applicationId);
      application.archivedAt = null;
      application.archivedBy = null;
    },
  };
}

function normaliseCode(code: string): string {
  return code.replace(/-/g, '').toUpperCase();
}
