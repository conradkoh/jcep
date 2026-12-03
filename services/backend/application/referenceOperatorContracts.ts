/**
 * Browser-free typed projections shared by the Convex reference wrappers and the operator CLI.
 *
 * Every operator resource is one entry in `RowMap`; `CreateMap`, `ListInputMap` and the
 * discriminated write input follow the same keys. This module is types only: no runtime code,
 * no data registry, no domain calls belong here.
 */
import type { EffectiveRole, UserType } from './auth/directoryContract';
import type { InviteStatus } from './auth/inviteContract';
import type { Permission } from './auth/permissions';
import type { Lifecycle } from './lifecycle';
import type { AgeGroup } from './programme/ageGroups';
import type { ReviewSectionKey, ReviewStatus } from './review/contract';
import type { SignupMethod } from '../config/signupMethods';

export type RowRevision = number;

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface Candidate {
  id: string;
  birthYear: number;
  fullName: string;
  revision: RowRevision;
}

export interface AgeOption {
  id: AgeGroup;
  reviewLabel: string;
  /** `null` means "no override": the review label is also the application description. */
  applicationDescriptionOverride: string | null;
  revision: RowRevision;
}

export interface DirectoryLabel {
  id: EffectiveRole | UserType;
  label: string;
  revision: RowRevision;
}

export interface AnonymousWord {
  id: string;
  kind: 'adjective' | 'noun';
  word: string;
  revision: RowRevision;
}

export interface Signup {
  id: 'signup';
  allowedMethods: SignupMethod[];
  revision: RowRevision;
}

export interface Schedule {
  id: 'schedule';
  url: string;
  title: string;
  description: string;
  revision: RowRevision;
}

export interface AppVersion {
  id: 'version';
  version: string;
  revision: RowRevision;
}

export interface Questions {
  buddyEvaluation: {
    tasksParticipated: string;
    strengths: string;
    areasForImprovement: string;
    wordsOfEncouragement: string;
  };
  jcReflection: {
    activitiesParticipated: string;
    learningsFromJCEP: string;
    whatToDoDifferently: string;
    goalsForNextRotation: string;
  };
  jcFeedback: { gratitudeToBuddy: string; programFeedback: string };
}

export interface QuestionBank {
  /** `schemaVersion:generation`, e.g. `1:1`. */
  id: string;
  schemaVersion: number;
  generation: number;
  state: Lifecycle;
  revision: RowRevision;
  content: Questions;
}

export interface ProgrammeApplicationCopy {
  heading: string;
  motto: { title: string; emphasis: string; body: string };
  pledge: { title: string; body: string };
  code: { title: string; entries: { label: string; body: string }[] };
  acknowledgement: string;
}

export interface ProgrammeContent {
  /** The generation as a string, e.g. `1`. */
  id: string;
  generation: number;
  state: Lifecycle;
  revision: RowRevision;
  content: ProgrammeApplicationCopy;
}

export interface RotationMetadata {
  id: string;
  year: number;
  slot: number;
  evaluationDate: number;
  label: string | null;
}

export interface InviteMetadata {
  id: string;
  createdAt: number;
  expiresAt: number | null;
  status: InviteStatus;
}

export interface ContractValueMap {
  'candidate-batch': { offset: number };
  'rotation-calendar': { monthDefaults: number[] };
  'rotation-slots': { options: { value: number; label: string }[] };
  'review-statuses': { statuses: { code: ReviewStatus; label: string; filterLabel: string }[] };
  'review-sections': {
    sections: { key: ReviewSectionKey; label: string; countsTowardCompletion: boolean }[];
  };
  'review-schema': { current: number; supported: number[] };
  roles: { roles: { role: string; permissions: string[] }[] };
  permissions: { permissions: { key: Permission; description: string }[] };
  'user-role-presets': { effectiveRoles: EffectiveRole[]; userTypes: UserType[] };
  'invite-statuses': { statuses: { code: InviteStatus; label: string }[] };
  'invite-expiry': { days: number };
  'review-years': { defaultCount: number; years: number[] };
  branding: {
    name: string;
    shortName: string;
    description: string;
    organization: string;
    pwaInitialFallback: string;
  };
  'signup-methods': { supported: SignupMethod[] };
}

export type ContractId = keyof ContractValueMap;
export type ContractSummary = { id: ContractId; title: string };
export type Contract = {
  [K in ContractId]: { id: K; title: string; value: ContractValueMap[K] };
}[ContractId];

/** One entry per operator resource. Later packages add keys; the generic surface stays fixed. */
export interface RowMap {
  'programme-candidates': Candidate;
  'age-groups': AgeOption;
  'review-questions': QuestionBank;
  'directory-labels': DirectoryLabel;
  'anonymous-name-words': AnonymousWord;
  'signup-settings': Signup;
  'programme-schedule': Schedule;
  'programme-content': ProgrammeContent;
  'app-version': AppVersion;
  rotations: RotationMetadata;
  invites: InviteMetadata;
  'reference-contracts': Contract;
}

export type Resource = keyof RowMap;
export type WritableResource = Exclude<Resource, 'rotations' | 'invites' | 'reference-contracts'>;

export interface CreateMap {
  'programme-candidates': Pick<Candidate, 'fullName' | 'birthYear'>;
  'age-groups': Omit<AgeOption, 'id' | 'revision'>;
  'review-questions': Questions;
  'directory-labels': { label: string };
  'anonymous-name-words': { word: string };
  'signup-settings': { allowedMethods: SignupMethod[] };
  'programme-schedule': Omit<Schedule, 'id' | 'revision'>;
  'programme-content': ProgrammeApplicationCopy;
  'app-version': { version: string };
  // Non-writable resources have no create or update payload.
  rotations: never;
  invites: never;
  'reference-contracts': never;
}

export type UpdateMap = {
  [K in Resource]: K extends WritableResource ? Partial<CreateMap[K]> : never;
};

export interface ListInputMap {
  'programme-candidates': { cursor: string | null; batchYear?: number };
  'age-groups': { cursor: string | null };
  'review-questions': { cursor: string | null; drafts?: boolean };
  'directory-labels': { cursor: string | null };
  'anonymous-name-words': { cursor: string | null };
  'signup-settings': { cursor: string | null };
  'programme-schedule': { cursor: string | null };
  'programme-content': { cursor: string | null; drafts?: boolean };
  'app-version': { cursor: string | null };
  rotations: { cursor: string | null; year?: number };
  invites: { cursor: string | null };
  'reference-contracts': { cursor: string | null };
}

export type ListInput<K extends Resource> = ListInputMap[K];

/** List rows are the row itself except for contracts, which list as id/title summaries. */
export type ListRowMap = Omit<RowMap, 'reference-contracts'> & {
  'reference-contracts': ContractSummary;
};
export type ListRow<K extends Resource> = ListRowMap[K];
export type ListResult<K extends Resource> = Page<ListRow<K>>;

type PublishVariant<K extends WritableResource> = K extends 'review-questions' | 'programme-content'
  ? { operation: 'publish'; id: string; expectedRevision: number }
  : never;

export type WriteInput<K extends WritableResource> =
  | { operation: 'create'; id: string; value: CreateMap[K] }
  | { operation: 'update'; id: string; expectedRevision: number; value: UpdateMap[K] }
  | { operation: 'delete'; id: string; expectedRevision: number }
  | PublishVariant<K>;

export interface DeletedRow {
  id: string;
  deleted: true;
  revision: RowRevision;
}

export type WriteResult<K extends WritableResource> = RowMap[K] | DeletedRow;
