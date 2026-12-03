import { jcepBatchYearToBirthYear } from '@workspace/backend/application/programme/candidateBatches';
import type {
  ListInput,
  ListResult,
  ProgrammeApplicationCopy,
  Questions,
  Resource,
  RowMap,
  WritableResource,
  WriteInput,
  WriteResult,
} from '@workspace/backend/application/referenceOperatorContracts';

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

const REFERENCE_PAGE_SIZE = 50;

export type FakeBackendMethod =
  | 'getState'
  | 'verifyLoginCode'
  | 'logout'
  | 'listApplications'
  | 'getApplication'
  | 'getApplicationsCountByYear'
  | 'archiveApplication'
  | 'unarchiveApplication'
  | 'listReference'
  | 'getReference'
  | 'writeReference';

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

export interface FakeCandidate {
  id: string;
  fullName: string;
  birthYear: number;
  revision: number;
  deleted: boolean;
}

export interface FakeAgeGroupOption {
  id: string;
  reviewLabel: string;
  applicationDescriptionOverride: string | null;
  revision: number;
}

export interface FakeDirectoryLabel {
  id: string;
  label: string;
  revision: number;
}

export interface FakeAnonymousWord {
  id: string;
  kind: 'adjective' | 'noun';
  word: string;
  revision: number;
  deleted: boolean;
}

export interface FakeSignup {
  id: 'signup';
  allowedMethods: ('self' | 'invite')[];
  revision: number;
}

export interface FakeSchedule {
  id: 'schedule';
  url: string;
  title: string;
  description: string;
  revision: number;
}

export interface FakeAppVersion {
  id: 'version';
  version: string;
  revision: number;
}

export interface FakeQuestionBank {
  id: string;
  schemaVersion: number;
  generation: number;
  state: 'draft' | 'published' | 'deleted';
  revision: number;
  content: Questions;
}

export interface FakeProgrammeContent {
  id: string;
  generation: number;
  state: 'draft' | 'published' | 'deleted';
  revision: number;
  content: ProgrammeApplicationCopy;
}

export interface FakeRotation {
  id: string;
  year: number;
  slot: number;
  evaluationDate: number;
  label: string | null;
}

export interface FakeInvite {
  id: string;
  createdAt: number;
  expiresAt: number | null;
  status: 'active' | 'disabled' | 'expired' | 'used';
}

export interface FakeContract {
  id: string;
  title: string;
  value: unknown;
}

/** The server state a real deployment would hold. Serialisable so the spawned e2e can persist it. */
export interface FakeServerState {
  sessions: Record<string, FakeIdentity>;
  codes: Record<string, FakeLoginCode>;
  applications: FakeApplication[];
  candidates: FakeCandidate[];
  /** Optional so existing fixtures and literals stay valid; the fake normalises them to arrays. */
  ageGroupOptions?: FakeAgeGroupOption[];
  directoryLabels?: FakeDirectoryLabel[];
  anonymousNameWords?: FakeAnonymousWord[];
  signupSettings?: FakeSignup[];
  programmeSchedules?: FakeSchedule[];
  appVersions?: FakeAppVersion[];
  questionBanks?: FakeQuestionBank[];
  programmeContent?: FakeProgrammeContent[];
  rotations?: FakeRotation[];
  invites?: FakeInvite[];
  contracts?: FakeContract[];
  referenceWritesEnabled: boolean;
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
  return {
    sessions: {},
    codes: {},
    applications: [],
    candidates: [],
    ageGroupOptions: [],
    directoryLabels: [],
    anonymousNameWords: [],
    signupSettings: [],
    programmeSchedules: [],
    appVersions: [],
    questionBanks: [],
    programmeContent: [],
    rotations: [],
    invites: [],
    contracts: [],
    referenceWritesEnabled: true,
    unknownSessionReason: 'session_not_found',
  };
}

export function parseFakeServerState(text: string): FakeServerState {
  const parsed = JSON.parse(text) as Partial<FakeServerState> | null;
  const empty = createEmptyFakeState();
  if (parsed === null || typeof parsed !== 'object') return empty;
  return {
    sessions: parsed.sessions ?? empty.sessions,
    codes: parsed.codes ?? empty.codes,
    applications: parsed.applications ?? empty.applications,
    candidates: parsed.candidates ?? empty.candidates,
    ageGroupOptions: parsed.ageGroupOptions ?? empty.ageGroupOptions,
    directoryLabels: parsed.directoryLabels ?? empty.directoryLabels,
    anonymousNameWords: parsed.anonymousNameWords ?? empty.anonymousNameWords,
    signupSettings: parsed.signupSettings ?? empty.signupSettings,
    programmeSchedules: parsed.programmeSchedules ?? empty.programmeSchedules,
    appVersions: parsed.appVersions ?? empty.appVersions,
    questionBanks: parsed.questionBanks ?? empty.questionBanks,
    programmeContent: parsed.programmeContent ?? empty.programmeContent,
    rotations: parsed.rotations ?? empty.rotations,
    invites: parsed.invites ?? empty.invites,
    contracts: parsed.contracts ?? empty.contracts,
    referenceWritesEnabled: parsed.referenceWritesEnabled ?? empty.referenceWritesEnabled,
    unknownSessionReason: parsed.unknownSessionReason ?? empty.unknownSessionReason,
  };
}

const ID_PATTERN = /^[a-z0-9]{20,}$/;

export function createFakeBackend(options: FakeBackendOptions = {}): FakeBackend {
  const state = options.state ?? createEmptyFakeState();
  const failures = options.failures ?? {};
  const now = options.now ?? (() => DEFAULT_FAKE_NOW);
  const calls: FakeBackendCall[] = [];
  const ageGroupOptions = (state.ageGroupOptions ??= []);
  const directoryLabels = (state.directoryLabels ??= []);
  const anonymousNameWords = (state.anonymousNameWords ??= []);
  const signupSettings = (state.signupSettings ??= []);
  const programmeSchedules = (state.programmeSchedules ??= []);
  const appVersions = (state.appVersions ??= []);
  const questionBanks = (state.questionBanks ??= []);
  const programmeContent = (state.programmeContent ??= []);
  const rotations = (state.rotations ??= []);
  const invites = (state.invites ??= []);
  const contracts = (state.contracts ??= []);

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

  const toCandidateRow = (candidate: FakeCandidate): RowMap['programme-candidates'] => ({
    id: candidate.id,
    fullName: candidate.fullName,
    birthYear: candidate.birthYear,
    revision: candidate.revision,
  });

  const toAgeGroupRow = (option: FakeAgeGroupOption): RowMap['age-groups'] => ({
    id: option.id as RowMap['age-groups']['id'],
    reviewLabel: option.reviewLabel,
    applicationDescriptionOverride: option.applicationDescriptionOverride,
    revision: option.revision,
  });

  const AGE_GROUP_ORDER = ['RK', 'DR', 'AR', 'ER'];
  const ageGroupOrder = (id: string): number => {
    const index = AGE_GROUP_ORDER.indexOf(id);
    return index === -1 ? AGE_GROUP_ORDER.length : index;
  };

  const toDirectoryLabelRow = (label: FakeDirectoryLabel): RowMap['directory-labels'] => ({
    id: label.id as RowMap['directory-labels']['id'],
    label: label.label,
    revision: label.revision,
  });

  const DIRECTORY_LABEL_ORDER = [
    'standard_user',
    'jcep_admin',
    'system_admin',
    'full',
    'anonymous',
  ];
  const directoryLabelOrder = (id: string): number => {
    const index = DIRECTORY_LABEL_ORDER.indexOf(id);
    return index === -1 ? DIRECTORY_LABEL_ORDER.length : index;
  };

  const toAnonymousWordRow = (word: FakeAnonymousWord): RowMap['anonymous-name-words'] => ({
    id: word.id,
    kind: word.kind,
    word: word.word,
    revision: word.revision,
  });

  const toSignupRow = (signup: FakeSignup): RowMap['signup-settings'] => ({
    id: 'signup',
    allowedMethods: [...signup.allowedMethods],
    revision: signup.revision,
  });

  const toScheduleRow = (schedule: FakeSchedule): RowMap['programme-schedule'] => ({
    id: 'schedule',
    url: schedule.url,
    title: schedule.title,
    description: schedule.description,
    revision: schedule.revision,
  });

  const toAppVersionRow = (version: FakeAppVersion): RowMap['app-version'] => ({
    id: 'version',
    version: version.version,
    revision: version.revision,
  });

  function paginate<T>(
    rows: T[],
    cursor: string | null
  ): { items: T[]; nextCursor: string | null } {
    const start = cursor === null ? 0 : Number(cursor);
    if (!Number.isInteger(start) || start < 0) throw new BackendError('function_error');
    const end = Math.min(start + REFERENCE_PAGE_SIZE, rows.length);
    return {
      items: rows.slice(start, end),
      nextCursor: end < rows.length ? String(end) : null,
    };
  }

  const compareDescendingId = (left: string, right: string): number => {
    if (left === right) return 0;
    return left < right ? 1 : -1;
  };

  const listReferenceFor = async (
    sessionId: string,
    resource: Resource,
    input: ListInput<Resource>
  ): Promise<ListResult<Resource>> => {
    record('listReference', [sessionId, resource, input]);
    requireIdentity(sessionId);
    switch (resource) {
      case 'programme-candidates': {
        const specific = input as ListInput<'programme-candidates'>;
        const rows = state.candidates
          .filter(
            (candidate) =>
              !candidate.deleted &&
              (specific.batchYear === undefined ||
                candidate.birthYear === jcepBatchYearToBirthYear(specific.batchYear))
          )
          .sort(
            (left, right) =>
              right.birthYear - left.birthYear || compareDescendingId(left.id, right.id)
          );
        const start = specific.cursor === null ? 0 : Number(specific.cursor);
        if (!Number.isInteger(start) || start < 0) throw new BackendError('function_error');
        const end = Math.min(start + REFERENCE_PAGE_SIZE, rows.length);
        return {
          items: rows.slice(start, end).map(toCandidateRow),
          nextCursor: end < rows.length ? String(end) : null,
        };
      }
      case 'age-groups': {
        const rows = [...ageGroupOptions].sort(
          (left, right) => ageGroupOrder(left.id) - ageGroupOrder(right.id)
        );
        return { items: rows.map(toAgeGroupRow), nextCursor: null };
      }
      case 'directory-labels': {
        const rows = [...directoryLabels].sort(
          (left, right) => directoryLabelOrder(left.id) - directoryLabelOrder(right.id)
        );
        return { items: rows.map(toDirectoryLabelRow), nextCursor: null };
      }
      case 'anonymous-name-words': {
        const specific = input as ListInput<'anonymous-name-words'>;
        const rows = anonymousNameWords
          .filter((word) => !word.deleted)
          .sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
        const start = specific.cursor === null ? 0 : Number(specific.cursor);
        if (!Number.isInteger(start) || start < 0) throw new BackendError('function_error');
        const end = Math.min(start + REFERENCE_PAGE_SIZE, rows.length);
        return {
          items: rows.slice(start, end).map(toAnonymousWordRow),
          nextCursor: end < rows.length ? String(end) : null,
        };
      }
      case 'signup-settings':
        return { items: signupSettings.map(toSignupRow), nextCursor: null };
      case 'programme-schedule':
        return { items: programmeSchedules.map(toScheduleRow), nextCursor: null };
      case 'app-version':
        return { items: appVersions.map(toAppVersionRow), nextCursor: null };
      case 'review-questions': {
        const specific = input as ListInput<'review-questions'>;
        const state = specific.drafts === true ? 'draft' : 'published';
        const rows = questionBanks
          .filter((bank) => bank.state === state)
          .sort((left, right) => right.generation - left.generation);
        return paginate(rows, specific.cursor);
      }
      case 'programme-content': {
        const specific = input as ListInput<'programme-content'>;
        const state = specific.drafts === true ? 'draft' : 'published';
        const rows = programmeContent
          .filter((row) => row.state === state)
          .sort((left, right) => right.generation - left.generation);
        return paginate(rows, specific.cursor);
      }
      case 'rotations': {
        const specific = input as ListInput<'rotations'>;
        const rows = rotations
          .filter((rotation) => specific.year === undefined || rotation.year === specific.year)
          .sort((left, right) => right.year - left.year || right.slot - left.slot);
        return paginate(rows, specific.cursor);
      }
      case 'invites':
        return paginate(
          [...invites].sort((left, right) => right.createdAt - left.createdAt),
          input.cursor
        );
      case 'reference-contracts':
        return {
          items: contracts.map((contract) => ({ id: contract.id, title: contract.title })),
          nextCursor: null,
        } as ListResult<'reference-contracts'>;
      default:
        throw new BackendError('function_error');
    }
  };

  const getReferenceFor = async (
    sessionId: string,
    resource: Resource,
    id: string
  ): Promise<RowMap[Resource] | null> => {
    record('getReference', [sessionId, resource, id]);
    requireIdentity(sessionId);
    switch (resource) {
      case 'programme-candidates': {
        const found = state.candidates.find(
          (candidate) => candidate.id === id && !candidate.deleted
        );
        return found === undefined ? null : toCandidateRow(found);
      }
      case 'age-groups': {
        const found = ageGroupOptions.find((option) => option.id === id);
        return found === undefined ? null : toAgeGroupRow(found);
      }
      case 'directory-labels': {
        const found = directoryLabels.find((label) => label.id === id);
        return found === undefined ? null : toDirectoryLabelRow(found);
      }
      case 'anonymous-name-words': {
        const found = anonymousNameWords.find((word) => word.id === id && !word.deleted);
        return found === undefined ? null : toAnonymousWordRow(found);
      }
      case 'signup-settings': {
        if (id !== 'signup') return null;
        const found = signupSettings[0];
        return found === undefined ? null : toSignupRow(found);
      }
      case 'programme-schedule': {
        if (id !== 'schedule') return null;
        const found = programmeSchedules[0];
        return found === undefined ? null : toScheduleRow(found);
      }
      case 'app-version': {
        if (id !== 'version') return null;
        const found = appVersions[0];
        return found === undefined ? null : toAppVersionRow(found);
      }
      case 'review-questions': {
        const found = questionBanks.find((bank) => bank.id === id && bank.state !== 'deleted');
        return found === undefined ? null : found;
      }
      case 'programme-content': {
        const found = programmeContent.find((row) => row.id === id && row.state !== 'deleted');
        return found === undefined ? null : found;
      }
      case 'rotations': {
        const found = rotations.find((rotation) => rotation.id === id);
        return found === undefined ? null : found;
      }
      case 'invites': {
        const found = invites.find((invite) => invite.id === id);
        return found === undefined ? null : found;
      }
      case 'reference-contracts': {
        const found = contracts.find((contract) => contract.id === id);
        return found === undefined ? null : (found as RowMap['reference-contracts']);
      }
      default:
        throw new BackendError('function_error');
    }
  };

  const writeReferenceFor = async (
    sessionId: string,
    resource: WritableResource,
    input: WriteInput<WritableResource>
  ): Promise<WriteResult<WritableResource>> => {
    record('writeReference', [sessionId, resource, input]);
    requireIdentity(sessionId);
    if (!state.referenceWritesEnabled) throw new BackendError('write_disabled');
    switch (resource) {
      case 'programme-candidates':
        return writeCandidate(input as WriteInput<'programme-candidates'>);
      case 'age-groups':
        return writeAgeGroup(input as WriteInput<'age-groups'>);
      case 'directory-labels':
        return writeDirectoryLabel(input as WriteInput<'directory-labels'>);
      case 'anonymous-name-words':
        return writeAnonymousWord(input as WriteInput<'anonymous-name-words'>);
      case 'signup-settings':
        return writeSignupSettings(input as WriteInput<'signup-settings'>);
      case 'programme-schedule':
        return writeProgrammeSchedule(input as WriteInput<'programme-schedule'>);
      case 'app-version':
        return writeAppVersion(input as WriteInput<'app-version'>);
      case 'review-questions':
        return writeQuestionBank(input as WriteInput<'review-questions'>);
      case 'programme-content':
        return writeProgrammeContent(input as WriteInput<'programme-content'>);
      default:
        throw new BackendError('function_error');
    }
  };

  const writeAgeGroup = (
    input: WriteInput<'age-groups'>
  ): RowMap['age-groups'] | WriteResult<'age-groups'> => {
    const existing = ageGroupOptions.find((option) => option.id === input.id);
    switch (input.operation) {
      case 'create': {
        if (existing !== undefined) {
          if (
            existing.reviewLabel === input.value.reviewLabel &&
            existing.applicationDescriptionOverride === input.value.applicationDescriptionOverride
          ) {
            return toAgeGroupRow(existing);
          }
          throw new BackendError('conflict', {
            details: { currentRevision: existing.revision },
          });
        }
        const created: FakeAgeGroupOption = {
          id: input.id,
          reviewLabel: input.value.reviewLabel,
          applicationDescriptionOverride: input.value.applicationDescriptionOverride,
          revision: 1,
        };
        ageGroupOptions.push(created);
        return toAgeGroupRow(created);
      }
      case 'update': {
        if (existing === undefined) throw new BackendError('not_found');
        requireRevision(existing.revision, input.expectedRevision);
        const reviewLabel = input.value.reviewLabel ?? existing.reviewLabel;
        const override =
          input.value.applicationDescriptionOverride === undefined
            ? existing.applicationDescriptionOverride
            : input.value.applicationDescriptionOverride;
        if (
          reviewLabel === existing.reviewLabel &&
          override === existing.applicationDescriptionOverride
        ) {
          return toAgeGroupRow(existing);
        }
        existing.reviewLabel = reviewLabel;
        existing.applicationDescriptionOverride = override;
        existing.revision += 1;
        return toAgeGroupRow(existing);
      }
      case 'delete':
        throw new BackendError('reference_in_use');
    }
  };

  const writeDirectoryLabel = (
    input: WriteInput<'directory-labels'>
  ): RowMap['directory-labels'] | WriteResult<'directory-labels'> => {
    const existing = directoryLabels.find((label) => label.id === input.id);
    switch (input.operation) {
      case 'create': {
        if (existing !== undefined) {
          if (existing.label === input.value.label) return toDirectoryLabelRow(existing);
          throw new BackendError('conflict', {
            details: { currentRevision: existing.revision },
          });
        }
        const created: FakeDirectoryLabel = {
          id: input.id,
          label: input.value.label,
          revision: 1,
        };
        directoryLabels.push(created);
        return toDirectoryLabelRow(created);
      }
      case 'update': {
        if (existing === undefined) throw new BackendError('not_found');
        // Mirrors the server: this mutation requires its only field, so the double must not default it.
        if (input.value.label === undefined) throw new BackendError('invalid_input');
        requireRevision(existing.revision, input.expectedRevision);
        const label = input.value.label;
        if (existing.label === label) return toDirectoryLabelRow(existing);
        existing.label = label;
        existing.revision += 1;
        return toDirectoryLabelRow(existing);
      }
      case 'delete':
        throw new BackendError('reference_in_use');
    }
  };

  const writeAnonymousWord = (
    input: WriteInput<'anonymous-name-words'>
  ): RowMap['anonymous-name-words'] | WriteResult<'anonymous-name-words'> => {
    const existing = anonymousNameWords.find((word) => word.id === input.id);
    switch (input.operation) {
      case 'create': {
        const kind = input.id.startsWith('adjective:') ? 'adjective' : 'noun';
        if (existing !== undefined) {
          if (existing.word !== input.value.word) {
            throw new BackendError('conflict', {
              details: { currentRevision: existing.revision },
            });
          }
          if (!existing.deleted) return toAnonymousWordRow(existing);
          existing.deleted = false;
          existing.revision += 1;
          return toAnonymousWordRow(existing);
        }
        const created: FakeAnonymousWord = {
          id: input.id,
          kind,
          word: input.value.word,
          revision: 1,
          deleted: false,
        };
        anonymousNameWords.push(created);
        return toAnonymousWordRow(created);
      }
      case 'update': {
        if (existing === undefined || existing.deleted) throw new BackendError('not_found');
        requireRevision(existing.revision, input.expectedRevision);
        const word = input.value.word ?? existing.word;
        if (word === existing.word) return toAnonymousWordRow(existing);
        existing.word = word;
        existing.revision += 1;
        return toAnonymousWordRow(existing);
      }
      case 'delete': {
        if (existing === undefined) throw new BackendError('not_found');
        requireRevision(existing.revision, input.expectedRevision);
        if (existing.deleted) {
          return { id: existing.id, deleted: true, revision: existing.revision };
        }
        const activeKind = anonymousNameWords.filter(
          (word) => !word.deleted && word.kind === existing.kind
        );
        if (activeKind.length <= 1) throw new BackendError('reference_in_use');
        existing.deleted = true;
        existing.revision += 1;
        return { id: existing.id, deleted: true, revision: existing.revision };
      }
    }
  };

  const writeSignupSettings = (
    input: WriteInput<'signup-settings'>
  ): RowMap['signup-settings'] | WriteResult<'signup-settings'> => {
    const existing = signupSettings[0];
    switch (input.operation) {
      case 'create': {
        if (input.id !== 'signup') throw new BackendError('invalid_input');
        if (existing !== undefined) {
          if (sameMethods(existing.allowedMethods, input.value.allowedMethods)) {
            return toSignupRow(existing);
          }
          throw new BackendError('conflict', {
            details: { currentRevision: existing.revision },
          });
        }
        const created: FakeSignup = {
          id: 'signup',
          allowedMethods: [...input.value.allowedMethods],
          revision: 1,
        };
        signupSettings.push(created);
        return toSignupRow(created);
      }
      case 'update': {
        if (existing === undefined) throw new BackendError('not_found');
        if (input.value.allowedMethods === undefined) throw new BackendError('invalid_input');
        requireRevision(existing.revision, input.expectedRevision);
        const methods = input.value.allowedMethods;
        if (sameMethods(existing.allowedMethods, methods)) {
          return toSignupRow(existing);
        }
        existing.allowedMethods = [...methods];
        existing.revision += 1;
        return toSignupRow(existing);
      }
      case 'delete':
        throw new BackendError('reference_in_use');
    }
  };

  const writeProgrammeSchedule = (
    input: WriteInput<'programme-schedule'>
  ): RowMap['programme-schedule'] | WriteResult<'programme-schedule'> => {
    const existing = programmeSchedules[0];
    switch (input.operation) {
      case 'create': {
        if (input.id !== 'schedule') throw new BackendError('invalid_input');
        if (existing !== undefined) {
          if (
            existing.url === input.value.url &&
            existing.title === input.value.title &&
            existing.description === input.value.description
          ) {
            return toScheduleRow(existing);
          }
          throw new BackendError('conflict', {
            details: { currentRevision: existing.revision },
          });
        }
        const created: FakeSchedule = {
          id: 'schedule',
          url: input.value.url,
          title: input.value.title,
          description: input.value.description,
          revision: 1,
        };
        programmeSchedules.push(created);
        return toScheduleRow(created);
      }
      case 'update': {
        if (existing === undefined) throw new BackendError('not_found');
        requireRevision(existing.revision, input.expectedRevision);
        const url = input.value.url ?? existing.url;
        const title = input.value.title ?? existing.title;
        const description = input.value.description ?? existing.description;
        if (
          url === existing.url &&
          title === existing.title &&
          description === existing.description
        ) {
          return toScheduleRow(existing);
        }
        existing.url = url;
        existing.title = title;
        existing.description = description;
        existing.revision += 1;
        return toScheduleRow(existing);
      }
      case 'delete':
        throw new BackendError('reference_in_use');
    }
  };

  const writeAppVersion = (
    input: WriteInput<'app-version'>
  ): RowMap['app-version'] | WriteResult<'app-version'> => {
    const existing = appVersions[0];
    switch (input.operation) {
      case 'create': {
        if (input.id !== 'version') throw new BackendError('invalid_input');
        if (existing !== undefined) {
          if (existing.version === input.value.version) return toAppVersionRow(existing);
          throw new BackendError('conflict', {
            details: { currentRevision: existing.revision },
          });
        }
        const created: FakeAppVersion = {
          id: 'version',
          version: input.value.version,
          revision: 1,
        };
        appVersions.push(created);
        return toAppVersionRow(created);
      }
      case 'update': {
        if (existing === undefined) throw new BackendError('not_found');
        if (input.value.version === undefined) throw new BackendError('invalid_input');
        requireRevision(existing.revision, input.expectedRevision);
        const version = input.value.version;
        if (existing.version === version) return toAppVersionRow(existing);
        existing.version = version;
        existing.revision += 1;
        return toAppVersionRow(existing);
      }
      case 'delete':
        throw new BackendError('reference_in_use');
    }
  };

  const writeQuestionBank = (
    input: WriteInput<'review-questions'>
  ): RowMap['review-questions'] | WriteResult<'review-questions'> => {
    const existing = questionBanks.find((bank) => bank.id === input.id);
    switch (input.operation) {
      case 'create': {
        if (existing !== undefined) {
          if (
            existing.state === 'draft' &&
            existing.revision === 1 &&
            sameJson(existing.content, input.value)
          ) {
            return existing;
          }
          throw new BackendError('conflict', { details: { currentRevision: existing.revision } });
        }
        const generation = Number(input.id.split(':')[1] ?? '0');
        if (!Number.isInteger(generation) || generation < 2) {
          throw new BackendError('conflict');
        }
        const created: FakeQuestionBank = {
          id: input.id,
          schemaVersion: 1,
          generation,
          state: 'draft',
          revision: 1,
          content: input.value,
        };
        questionBanks.push(created);
        return created;
      }
      case 'update': {
        const draft = requireDraftRow(existing);
        requireRevision(draft.revision, input.expectedRevision);
        const content = { ...draft.content, ...input.value };
        if (sameJson(content, draft.content)) return draft;
        draft.content = content;
        draft.revision += 1;
        return draft;
      }
      case 'delete': {
        if (existing === undefined) throw new BackendError('not_found');
        if (existing.state === 'published') throw new BackendError('reference_in_use');
        requireRevision(existing.revision, input.expectedRevision);
        if (existing.state === 'deleted') {
          return { id: existing.id, deleted: true, revision: existing.revision };
        }
        existing.state = 'deleted';
        existing.revision += 1;
        return { id: existing.id, deleted: true, revision: existing.revision };
      }
      case 'publish': {
        const draft = requireDraftRow(existing);
        requireRevision(draft.revision, input.expectedRevision);
        const publishedHead = questionBanks
          .filter((bank) => bank.state === 'published')
          .reduce((highest, bank) => Math.max(highest, bank.generation), 0);
        if (publishedHead >= draft.generation) throw new BackendError('conflict');
        draft.state = 'published';
        draft.revision += 1;
        return draft;
      }
    }
  };

  const writeProgrammeContent = (
    input: WriteInput<'programme-content'>
  ): RowMap['programme-content'] | WriteResult<'programme-content'> => {
    const existing = programmeContent.find((row) => row.id === input.id);
    switch (input.operation) {
      case 'create': {
        if (existing !== undefined) {
          if (
            existing.state === 'draft' &&
            existing.revision === 1 &&
            sameJson(existing.content, input.value)
          ) {
            return existing;
          }
          throw new BackendError('conflict', { details: { currentRevision: existing.revision } });
        }
        const generation = Number(input.id);
        if (!Number.isInteger(generation) || generation < 2) {
          throw new BackendError('conflict');
        }
        const created: FakeProgrammeContent = {
          id: input.id,
          generation,
          state: 'draft',
          revision: 1,
          content: input.value,
        };
        programmeContent.push(created);
        return created;
      }
      case 'update': {
        const draft = requireDraftRow(existing);
        requireRevision(draft.revision, input.expectedRevision);
        const content = { ...draft.content, ...input.value };
        if (sameJson(content, draft.content)) return draft;
        draft.content = content;
        draft.revision += 1;
        return draft;
      }
      case 'delete': {
        if (existing === undefined) throw new BackendError('not_found');
        if (existing.state === 'published') throw new BackendError('reference_in_use');
        if (existing.state === 'deleted') {
          requireRevision(existing.revision, input.expectedRevision);
          return { id: existing.id, deleted: true, revision: existing.revision };
        }
        requireRevision(existing.revision, input.expectedRevision);
        existing.state = 'deleted';
        existing.revision += 1;
        return { id: existing.id, deleted: true, revision: existing.revision };
      }
      case 'publish': {
        const draft = requireDraftRow(existing);
        requireRevision(draft.revision, input.expectedRevision);
        const publishedHead = programmeContent
          .filter((row) => row.state === 'published')
          .reduce((highest, row) => Math.max(highest, row.generation), 0);
        if (publishedHead >= draft.generation) throw new BackendError('conflict');
        draft.state = 'published';
        draft.revision += 1;
        return draft;
      }
    }
  };

  const writeCandidate = (
    input: WriteInput<'programme-candidates'>
  ): RowMap['programme-candidates'] | WriteResult<'programme-candidates'> => {
    const existing = state.candidates.find((candidate) => candidate.id === input.id);
    switch (input.operation) {
      case 'create': {
        if (existing !== undefined) {
          if (
            !existing.deleted &&
            existing.fullName === input.value.fullName &&
            existing.birthYear === input.value.birthYear
          ) {
            return toCandidateRow(existing);
          }
          throw new BackendError('conflict', {
            details: { currentRevision: existing.revision },
          });
        }
        const created: FakeCandidate = {
          id: input.id,
          fullName: input.value.fullName,
          birthYear: input.value.birthYear,
          revision: 1,
          deleted: false,
        };
        state.candidates.push(created);
        return toCandidateRow(created);
      }
      case 'update': {
        if (existing === undefined || existing.deleted) throw new BackendError('not_found');
        requireRevision(existing.revision, input.expectedRevision);
        const fullName = input.value.fullName ?? existing.fullName;
        const birthYear = input.value.birthYear ?? existing.birthYear;
        if (fullName === existing.fullName && birthYear === existing.birthYear) {
          return toCandidateRow(existing);
        }
        existing.fullName = fullName;
        existing.birthYear = birthYear;
        existing.revision += 1;
        return toCandidateRow(existing);
      }
      case 'delete': {
        if (existing === undefined) throw new BackendError('not_found');
        requireRevision(existing.revision, input.expectedRevision);
        if (existing.deleted) {
          return { id: existing.id, deleted: true, revision: existing.revision };
        }
        existing.deleted = true;
        existing.revision += 1;
        return { id: existing.id, deleted: true, revision: existing.revision };
      }
    }
  };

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
    listReference: listReferenceFor as JcepBackend['listReference'],
    getReference: getReferenceFor as JcepBackend['getReference'],
    writeReference: writeReferenceFor as JcepBackend['writeReference'],
  };
}

function requireDraftRow<T extends { state: 'draft' | 'published' | 'deleted'; revision: number }>(
  existing: T | undefined
): T {
  if (existing === undefined || existing.state === 'deleted') throw new BackendError('not_found');
  if (existing.state === 'published') throw new BackendError('reference_in_use');
  return existing;
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function requireRevision(current: number, expected: number): void {
  if (current === expected) return;
  throw new BackendError('conflict', {
    details: { expectedRevision: expected, currentRevision: current },
  });
}

function sameMethods(left: readonly string[], right: readonly string[]): boolean {
  const leftSet = new Set(left);
  const rightSet = new Set(right);
  return leftSet.size === rightSet.size && [...leftSet].every((method) => rightSet.has(method));
}

function normaliseCode(code: string): string {
  return code.replace(/-/g, '').toUpperCase();
}
