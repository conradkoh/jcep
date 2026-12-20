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
  ContactDetail,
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
  | 'writeReference'
  | OperatorMethodName;

/** Roster, directory and review form methods. Each has a typed default a test can override. */
export type OperatorMethodName =
  | 'createRotation'
  | 'updateRotation'
  | 'deleteRotation'
  | 'listRotationParticipants'
  | 'addRotationParticipant'
  | 'addContactToRotation'
  | 'removeRotationParticipant'
  | 'assignRotationParticipant'
  | 'setRotationParticipantAgeGroup'
  | 'listContacts'
  | 'getContact'
  | 'createContact'
  | 'updateContact'
  | 'archiveContact'
  | 'unarchiveContact'
  | 'findAccountsByEmail'
  | 'linkContactAccount'
  | 'unlinkContactAccount'
  | 'listCandidates'
  | 'createCandidate'
  | 'updateCandidate'
  | 'deleteCandidate'
  | 'listReviewForms'
  | 'getReviewForm'
  | 'createReviewForm'
  | 'updateReviewForm'
  | 'linkReviewForm';

export const FAKE_ROTATION_ID = 'rotation-fake-default';
export const FAKE_PARTICIPANT_ID = 'participant-fake-default';
export const FAKE_FORM_ID = 'form-fake-default';
export const FAKE_CONTACT_ID = 'contact-fake-default';
export const FAKE_CONTACT_MEMBER_ID = 'M00042';
export const FAKE_ACCOUNT_ID = 'users_fake_account';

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
  /** Optional so existing fixtures stay valid; the fake normalises it to null. */
  memberId?: string | null;
}

export interface FakeTag {
  namespace: string;
  value: string;
  startedAt: number;
  endedAt?: number;
}

/** A contact in the fake directory. The member ID is the identity. */
export interface FakeContact {
  contactId: string;
  memberId: string;
  displayName: string;
  birthYear?: number | null;
  status?: 'active' | 'archived' | 'merged';
  roles?: { role: string; startedAt: number; endedAt?: number }[];
  tags?: FakeTag[];
  legacyCandidateId?: string | null;
}

export interface FakeAgeGroupOption {
  id: string;
  reviewLabel: string;
  applicationDescriptionOverride: string | null;
  revision: number;
}

export interface FakeSchedule {
  id: 'schedule';
  url: string;
  title: string;
  description: string;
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
  /** Optional so existing literals stay valid; the fake normalises it to an array. */
  contacts?: FakeContact[];
  /** Optional so existing fixtures and literals stay valid; the fake normalises them to arrays. */
  ageGroupOptions?: FakeAgeGroupOption[];
  programmeSchedules?: FakeSchedule[];
  questionBanks?: FakeQuestionBank[];
  programmeContent?: FakeProgrammeContent[];
  rotations?: FakeRotation[];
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
  /** Replaces the typed default of one roster or review form method. Other methods keep their defaults. */
  overrides?: Partial<Pick<JcepBackend, OperatorMethodName>>;
}

export const DEFAULT_FAKE_NOW = 1_800_000_000_000;

export function createEmptyFakeState(): FakeServerState {
  return {
    sessions: {},
    codes: {},
    applications: [],
    contacts: [],
    ageGroupOptions: [],
    programmeSchedules: [],
    questionBanks: [],
    programmeContent: [],
    rotations: [],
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
    contacts: parsed.contacts ?? empty.contacts,
    ageGroupOptions: parsed.ageGroupOptions ?? empty.ageGroupOptions,
    programmeSchedules: parsed.programmeSchedules ?? empty.programmeSchedules,
    questionBanks: parsed.questionBanks ?? empty.questionBanks,
    programmeContent: parsed.programmeContent ?? empty.programmeContent,
    rotations: parsed.rotations ?? empty.rotations,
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
  const contacts = (state.contacts ??= []);
  const ageGroupOptions = (state.ageGroupOptions ??= []);
  const programmeSchedules = (state.programmeSchedules ??= []);
  const questionBanks = (state.questionBanks ??= []);
  const programmeContent = (state.programmeContent ??= []);
  const rotations = (state.rotations ??= []);
  const contracts = (state.contracts ??= []);

  function nextMemberId(): string {
    const sequence = contacts.reduce((highest, row) => {
      const match = /^M(\d+)$/.exec(row.memberId);
      return match === null ? highest : Math.max(highest, Number(match[1]));
    }, 0);
    return `M${String(sequence + 1).padStart(5, '0')}`;
  }

  function normalizeBatchYears(years: readonly number[]): number[] {
    return [...new Set(years)].sort((a, b) => a - b);
  }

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
    memberId: application.memberId ?? null,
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

  const toScheduleRow = (schedule: FakeSchedule): RowMap['programme-schedule'] => ({
    id: 'schedule',
    url: schedule.url,
    title: schedule.title,
    description: schedule.description,
    revision: schedule.revision,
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

  const listReferenceFor = async (
    sessionId: string,
    resource: Resource,
    input: ListInput<Resource>
  ): Promise<ListResult<Resource>> => {
    record('listReference', [sessionId, resource, input]);
    requireIdentity(sessionId);
    switch (resource) {
      case 'age-groups': {
        const rows = [...ageGroupOptions].sort(
          (left, right) => ageGroupOrder(left.id) - ageGroupOrder(right.id)
        );
        return { items: rows.map(toAgeGroupRow), nextCursor: null };
      }
      case 'programme-schedule':
        return { items: programmeSchedules.map(toScheduleRow), nextCursor: null };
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
      case 'age-groups': {
        const found = ageGroupOptions.find((option) => option.id === id);
        return found === undefined ? null : toAgeGroupRow(found);
      }
      case 'programme-schedule': {
        if (id !== 'schedule') return null;
        const found = programmeSchedules[0];
        return found === undefined ? null : toScheduleRow(found);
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
      case 'age-groups':
        return writeAgeGroup(input as WriteInput<'age-groups'>);
      case 'programme-schedule':
        return writeProgrammeSchedule(input as WriteInput<'programme-schedule'>);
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

  const activeYears = (contact: FakeContact): number[] =>
    (contact.tags ?? [])
      .filter((tag) => tag.endedAt === undefined && tag.namespace === 'jcep_batch')
      .map((tag) => Number(tag.value))
      .sort((left, right) => left - right);

  const findContact = (ref: string): FakeContact => {
    const found = contacts.find((contact) => contact.memberId === ref.trim().toUpperCase());
    if (found === undefined) throw new BackendError('not_found');
    return found;
  };

  const contactStageOf = (contact: FakeContact): ContactDetail['stage'] => {
    if (hasOpenRole(contact, 'commander')) return 'commander';
    if (hasOpenRole(contact, 'junior_commander')) return 'junior_commander';
    if (hasOpenRole(contact, 'candidate')) return 'candidate';
    if (hasOpenRole(contact, 'applicant')) return 'applicant';
    return 'contact_only';
  };

  const hasOpenRole = (contact: FakeContact, role: string): boolean =>
    (contact.roles ?? []).some((row) => row.role === role && row.endedAt === undefined);

  const hasCandidateRole = (contact: FakeContact): boolean =>
    (contact.roles ?? []).some((role) => role.role === 'candidate' && role.endedAt === undefined);

  const hasAnyCandidateRole = (contact: FakeContact): boolean =>
    (contact.roles ?? []).some((role) => role.role === 'candidate');

  const setYears = (contact: FakeContact, years: readonly number[]): void => {
    const tags = (contact.tags ??= []);
    const next = normalizeBatchYears(years);
    for (const tag of tags) {
      if (
        tag.namespace === 'jcep_batch' &&
        tag.endedAt === undefined &&
        !next.includes(Number(tag.value))
      ) {
        tag.endedAt = now();
      }
    }
    for (const year of next) {
      if (
        !tags.some(
          (tag) =>
            tag.namespace === 'jcep_batch' &&
            tag.value === String(year) &&
            tag.endedAt === undefined
        )
      ) {
        tags.push({ namespace: 'jcep_batch', value: String(year), startedAt: now() });
      }
    }
  };

  const toCandidateRow = (contact: FakeContact) => ({
    memberId: contact.memberId,
    fullName: contact.displayName,
    birthYear: contact.birthYear ?? null,
    batchYears: activeYears(contact),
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
    listReference: listReferenceFor as JcepBackend['listReference'],
    getReference: getReferenceFor as JcepBackend['getReference'],
    writeReference: writeReferenceFor as JcepBackend['writeReference'],
    ...operatorDefaults(record),

    listContacts: async (sessionId, input) => {
      record('listContacts', [sessionId, input]);
      const selected = (input.tags ?? []).map((tag) => tag.trim());
      const visible = contacts.filter(
        (contact) =>
          (contact.status ?? 'active') === (input.status ?? 'active') &&
          (input.stage === undefined || contactStageOf(contact) === input.stage) &&
          (selected.length === 0 ||
            selected.some((tag) =>
              (contact.tags ?? []).some(
                (row) => row.endedAt === undefined && `${row.namespace}:${row.value}` === tag
              )
            ))
      );
      const start = input.cursor === null ? 0 : Number(input.cursor);
      if (!Number.isInteger(start) || start < 0) {
        return { items: [], nextCursor: null, truncated: false };
      }
      const end = Math.min(start + REFERENCE_PAGE_SIZE, visible.length);
      return {
        items: visible.slice(start, end).map((contact) => ({
          contactId: contact.contactId,
          memberId: contact.memberId,
          displayName: contact.displayName,
          stage: contactStageOf(contact),
          status: (contact.status ?? 'active') as 'active' | 'archived' | 'merged',
          phoneLast4: null,
          hasAccount: false,
          tags: (contact.tags ?? [])
            .filter((tag) => tag.endedAt === undefined)
            .map((tag) => `${tag.namespace}:${tag.value}`)
            .sort(),
        })),
        nextCursor: end < visible.length ? String(end) : null,
        truncated: false,
      };
    },

    getContact: async (sessionId, ref) => {
      record('getContact', [sessionId, ref]);
      const contact = contacts.find((row) => row.memberId === ref.trim().toUpperCase());
      if (contact === undefined) return null;
      return {
        contactId: contact.contactId,
        memberId: contact.memberId,
        displayName: contact.displayName,
        phone: null,
        email: null,
        birthYear: contact.birthYear ?? null,
        stage: contactStageOf(contact),
        status: (contact.status ?? 'active') as 'active' | 'archived' | 'merged',
        mergedIntoMemberId: null,
        roles: (contact.roles ?? []).map((role) => ({
          role: role.role as 'applicant' | 'candidate' | 'junior_commander' | 'commander',
          startedAt: role.startedAt,
          endedAt: role.endedAt ?? null,
          source: 'candidate',
        })),
        account: null,
        tags: (contact.tags ?? []).map((tag) => ({
          namespace: tag.namespace,
          value: tag.value,
          startedAt: tag.startedAt,
          endedAt: tag.endedAt ?? null,
        })),
        legacyCandidateId: contact.legacyCandidateId ?? null,
      };
    },

    listCandidates: async (sessionId, input) => {
      record('listCandidates', [sessionId, input]);
      if (input.batchYear !== undefined && !Number.isInteger(input.batchYear)) {
        throw new BackendError('invalid_input');
      }
      const rows = contacts
        .filter((contact) => hasCandidateRole(contact) && (contact.status ?? 'active') === 'active')
        .filter(
          (contact) =>
            input.batchYear === undefined || activeYears(contact).includes(input.batchYear)
        )
        .sort(
          (left, right) =>
            (right.birthYear ?? 0) - (left.birthYear ?? 0) ||
            left.memberId.localeCompare(right.memberId)
        );
      const start = input.cursor === null ? 0 : Number(input.cursor);
      if (!Number.isInteger(start) || start < 0) throw new BackendError('function_error');
      const end = Math.min(start + REFERENCE_PAGE_SIZE, rows.length);
      return {
        items: rows.slice(start, end).map(toCandidateRow),
        nextCursor: end < rows.length ? String(end) : null,
        truncated: false,
      };
    },

    createCandidate: async (sessionId, input) => {
      record('createCandidate', [sessionId, input]);
      if (input.memberId !== undefined) {
        if (input.fullName !== undefined || input.birthYear !== undefined) {
          throw new BackendError('invalid_input');
        }
        const contact = findContact(input.memberId);
        if (
          (contact.roles ?? []).every(
            (role) => role.endedAt !== undefined || role.role !== 'candidate'
          )
        ) {
          (contact.roles ??= []).push({ role: 'candidate', startedAt: now() });
        }
        setYears(contact, input.batchYears ?? []);
        return { ...toCandidateRow(contact), createdContact: false, possibleDuplicates: [] };
      }
      if (input.fullName === undefined || input.birthYear === undefined) {
        throw new BackendError('invalid_input');
      }
      if (input.fullName.trim() === '' || !Number.isInteger(input.birthYear)) {
        throw new BackendError('invalid_input');
      }
      const created: FakeContact = {
        contactId: `contact-${contacts.length + 1}`,
        memberId: nextMemberId(),
        displayName: input.fullName.trim(),
        birthYear: input.birthYear,
        status: 'active',
        roles: [{ role: 'candidate', startedAt: now() }],
        tags: [],
      };
      setYears(created, input.batchYears ?? []);
      contacts.push(created);
      return { ...toCandidateRow(created), createdContact: true, possibleDuplicates: [] };
    },

    updateCandidate: async (sessionId, input) => {
      record('updateCandidate', [sessionId, input]);
      const contact = findContact(input.member);
      if (!hasAnyCandidateRole(contact)) throw new BackendError('not_found');
      if (input.fullName !== undefined) {
        if (input.fullName.trim() === '') throw new BackendError('invalid_input');
        contact.displayName = input.fullName.trim();
      }
      if (input.birthYear !== undefined) {
        if (!Number.isInteger(input.birthYear)) throw new BackendError('invalid_input');
        contact.birthYear = input.birthYear;
      }
      if (input.batchYears !== undefined) setYears(contact, input.batchYears);
      return { ...toCandidateRow(contact), possibleDuplicates: [] };
    },

    deleteCandidate: async (sessionId, input) => {
      record('deleteCandidate', [sessionId, input]);
      const contact = findContact(input.member);
      if (!hasAnyCandidateRole(contact)) throw new BackendError('not_found');
      const open = (contact.roles ?? []).find(
        (role) => role.role === 'candidate' && role.endedAt === undefined
      );
      if (open !== undefined) open.endedAt = now();
      return { memberId: contact.memberId, roleEnded: open !== undefined };
    },

    ...options.overrides,
  };
}

/** Typed defaults for roster and review form methods. Stateful behaviour lives in Convex tests. */
function operatorDefaults(
  record: (method: FakeBackendMethod, args: unknown[]) => void
): Pick<JcepBackend, OperatorMethodName> {
  return {
    createRotation: async (sessionId, input) => {
      record('createRotation', [sessionId, input]);
      return { rotationId: FAKE_ROTATION_ID };
    },
    updateRotation: async (sessionId, input) => {
      record('updateRotation', [sessionId, input]);
      return { rotationId: input.rotationId };
    },
    deleteRotation: async (sessionId, rotationId) => {
      record('deleteRotation', [sessionId, rotationId]);
    },
    listRotationParticipants: async (sessionId, rotationId) => {
      record('listRotationParticipants', [sessionId, rotationId]);
      return [];
    },
    addRotationParticipant: async (sessionId, input) => {
      record('addRotationParticipant', [sessionId, input]);
      return { participantId: FAKE_PARTICIPANT_ID };
    },
    addContactToRotation: async (sessionId, input) => {
      record('addContactToRotation', [sessionId, input]);
      return { participantId: FAKE_PARTICIPANT_ID };
    },
    removeRotationParticipant: async (sessionId, participantId) => {
      record('removeRotationParticipant', [sessionId, participantId]);
    },
    assignRotationParticipant: async (sessionId, input) => {
      record('assignRotationParticipant', [sessionId, input]);
      return { participantId: FAKE_PARTICIPANT_ID };
    },
    setRotationParticipantAgeGroup: async (sessionId, input) => {
      record('setRotationParticipantAgeGroup', [sessionId, input]);
      return { participantId: FAKE_PARTICIPANT_ID };
    },
    listContacts: async (sessionId, input) => {
      record('listContacts', [sessionId, input]);
      return { items: [], nextCursor: null, truncated: false };
    },
    getContact: async (sessionId, ref) => {
      record('getContact', [sessionId, ref]);
      return null;
    },
    createContact: async (sessionId, input) => {
      record('createContact', [sessionId, input]);
      return {
        contactId: FAKE_CONTACT_ID,
        memberId: FAKE_CONTACT_MEMBER_ID,
        possibleDuplicates: [],
      };
    },
    updateContact: async (sessionId, ref, patch) => {
      record('updateContact', [sessionId, ref, patch]);
      return {
        contactId: FAKE_CONTACT_ID,
        memberId: FAKE_CONTACT_MEMBER_ID,
        possibleDuplicates: [],
      };
    },
    archiveContact: async (sessionId, ref) => {
      record('archiveContact', [sessionId, ref]);
      return { contactId: FAKE_CONTACT_ID, status: 'archived' as const };
    },
    unarchiveContact: async (sessionId, ref) => {
      record('unarchiveContact', [sessionId, ref]);
      return { contactId: FAKE_CONTACT_ID, status: 'active' as const };
    },
    findAccountsByEmail: async (sessionId, email) => {
      record('findAccountsByEmail', [sessionId, email]);
      return [];
    },
    linkContactAccount: async (sessionId, ref, userId) => {
      record('linkContactAccount', [sessionId, ref, userId]);
      return { contactId: FAKE_CONTACT_ID, userId };
    },
    unlinkContactAccount: async (sessionId, ref) => {
      record('unlinkContactAccount', [sessionId, ref]);
      return { contactId: FAKE_CONTACT_ID };
    },
    listCandidates: async (sessionId, input) => {
      record('listCandidates', [sessionId, input]);
      return { items: [], nextCursor: null, truncated: false };
    },
    createCandidate: async (sessionId, input) => {
      record('createCandidate', [sessionId, input]);
      return {
        memberId: FAKE_CONTACT_MEMBER_ID,
        fullName: input.fullName ?? '',
        birthYear: input.birthYear ?? null,
        batchYears: [],
        createdContact: false,
        possibleDuplicates: [],
      };
    },
    updateCandidate: async (sessionId, input) => {
      record('updateCandidate', [sessionId, input]);
      return {
        memberId: input.member,
        fullName: input.fullName ?? '',
        birthYear: input.birthYear ?? null,
        batchYears: [],
        possibleDuplicates: [],
      };
    },
    deleteCandidate: async (sessionId, input) => {
      record('deleteCandidate', [sessionId, input]);
      return { memberId: input.member, roleEnded: true };
    },
    listReviewForms: async (sessionId, input) => {
      record('listReviewForms', [sessionId, input]);
      return { items: [], nextCursor: null };
    },
    getReviewForm: async (sessionId, formId) => {
      record('getReviewForm', [sessionId, formId]);
      return null;
    },
    createReviewForm: async (sessionId, input) => {
      record('createReviewForm', [sessionId, input]);
      return { formId: FAKE_FORM_ID };
    },
    updateReviewForm: async (sessionId, input) => {
      record('updateReviewForm', [sessionId, input]);
      return { formId: input.formId };
    },
    linkReviewForm: async (sessionId, input) => {
      record('linkReviewForm', [sessionId, input]);
      return { formId: input.formId, participantId: input.participantId };
    },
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

function normaliseCode(code: string): string {
  return code.replace(/-/g, '').toUpperCase();
}
