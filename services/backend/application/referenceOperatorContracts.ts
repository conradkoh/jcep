/**
 * Browser-free typed projections shared by the Convex reference wrappers and the operator CLI.
 *
 * Every operator resource is one entry in `RowMap`; `CreateMap`, `ListInputMap` and the
 * discriminated write input follow the same keys. This module is types only: no runtime code,
 * no data registry, no domain calls belong here.
 */
import type { EffectiveRole, UserType } from './auth/directoryContract';
import type { Lifecycle } from './lifecycle';
import type { AgeGroup } from './programme/ageGroups';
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

/** One entry per operator resource. Later packages add keys; the generic surface stays fixed. */
export interface RowMap {
  'programme-candidates': Candidate;
  'age-groups': AgeOption;
  'directory-labels': DirectoryLabel;
  'anonymous-name-words': AnonymousWord;
  'signup-settings': Signup;
  'programme-schedule': Schedule;
  'app-version': AppVersion;
}

export type Resource = keyof RowMap;
export type WritableResource = Exclude<Resource, 'rotations' | 'invites' | 'reference-contracts'>;

export interface CreateMap {
  'programme-candidates': Pick<Candidate, 'fullName' | 'birthYear'>;
  'age-groups': Omit<AgeOption, 'id' | 'revision'>;
  'directory-labels': { label: string };
  'anonymous-name-words': { word: string };
  'signup-settings': { allowedMethods: SignupMethod[] };
  'programme-schedule': Omit<Schedule, 'id' | 'revision'>;
  'app-version': { version: string };
}

export type UpdateMap = { [K in WritableResource]: Partial<CreateMap[K]> };

export interface ListInputMap {
  'programme-candidates': { cursor: string | null; batchYear?: number };
  'age-groups': { cursor: string | null };
  'directory-labels': { cursor: string | null };
  'anonymous-name-words': { cursor: string | null };
  'signup-settings': { cursor: string | null };
  'programme-schedule': { cursor: string | null };
  'app-version': { cursor: string | null };
}

export type ListInput<K extends Resource> = ListInputMap[K];
export type ListResult<K extends Resource> = Page<RowMap[K]>;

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
