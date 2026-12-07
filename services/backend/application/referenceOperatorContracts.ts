// fallow-ignore-file code-duplication
/**
 * Browser-free typed projections shared by the Convex reference wrappers and the operator CLI.
 *
 * Every operator resource is one entry in `RowMap`; `CreateMap`, `ListInputMap` and the
 * discriminated write input follow the same keys. This module is types only: no runtime code,
 * no data registry, no domain calls belong here.
 */
import type { Lifecycle } from './lifecycle';
import type { AgeGroup } from './programme/ageGroups';
import type { ReviewSectionKey, ReviewStatus } from './review/contract';

export type RowRevision = number;

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface Candidate {
  id: string;
  /** Member ID of the linked contact; null only for an active row not yet linked. */
  memberId: string | null;
  fullName: string;
  birthYear: number;
  /** Active batch years, ascending. */
  batchYears: number[];
  revision: RowRevision;
}

/** A candidate membership period that has ended. Show rows carry the history; list rows do not. */
export interface CandidateMembershipPeriod {
  batchYear: number;
  startedAt: number;
  endedAt: number;
}

/** A candidate read row: the write row plus the batch history. */
export interface CandidateRow extends Candidate {
  endedBatches?: CandidateMembershipPeriod[];
}

export interface AgeOption {
  id: AgeGroup;
  reviewLabel: string;
  /** `null` means "no override": the review label is also the application description. */
  applicationDescriptionOverride: string | null;
  revision: RowRevision;
}

export interface Schedule {
  id: 'schedule';
  url: string;
  title: string;
  description: string;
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

export interface ContractValueMap {
  'rotation-calendar': { monthDefaults: number[] };
  'rotation-slots': { options: { value: number; label: string }[] };
  'review-statuses': { statuses: { code: ReviewStatus; label: string; filterLabel: string }[] };
  'review-sections': {
    sections: { key: ReviewSectionKey; label: string; countsTowardCompletion: boolean }[];
  };
  'review-schema': { current: number; supported: number[] };
  'review-years': { defaultCount: number; years: number[] };
}

export type ContractId = keyof ContractValueMap;
export type ContractSummary = { id: ContractId; title: string };
export type Contract = {
  [K in ContractId]: { id: K; title: string; value: ContractValueMap[K] };
}[ContractId];

/** One entry per operator resource. Later packages add keys; the generic surface stays fixed. */
export interface RowMap {
  'programme-candidates': CandidateRow;
  'age-groups': AgeOption;
  'review-questions': QuestionBank;
  'programme-schedule': Schedule;
  'programme-content': ProgrammeContent;
  rotations: RotationMetadata;
  'reference-contracts': Contract;
}

export type Resource = keyof RowMap;
export type WritableResource = Exclude<Resource, 'rotations' | 'reference-contracts'>;

export interface CreateMap {
  'programme-candidates': { fullName: string; birthYear: number; batchYears: number[] };
  'age-groups': Omit<AgeOption, 'id' | 'revision'>;
  'review-questions': Questions;
  'programme-schedule': Omit<Schedule, 'id' | 'revision'>;
  'programme-content': ProgrammeApplicationCopy;
  rotations: never;
  'reference-contracts': never;
}

export type UpdateMap = {
  [K in Resource]: K extends WritableResource ? Partial<CreateMap[K]> : never;
};

export interface ListInputMap {
  'programme-candidates': { cursor: string | null; batchYear?: number };
  'age-groups': { cursor: string | null };
  'review-questions': { cursor: string | null; drafts?: boolean };
  'programme-schedule': { cursor: string | null };
  'programme-content': { cursor: string | null; drafts?: boolean };
  rotations: { cursor: string | null; year?: number };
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

/** `programme-candidates` create carries no id: the server allocates it. */
type CreateVariant<K extends WritableResource> = K extends 'programme-candidates'
  ? { operation: 'create'; value: CreateMap[K] }
  : { operation: 'create'; id: string; value: CreateMap[K] };

export type WriteInput<K extends WritableResource> =
  | CreateVariant<K>
  | { operation: 'update'; id: string; expectedRevision: number; value: UpdateMap[K] }
  | { operation: 'delete'; id: string; expectedRevision: number }
  | PublishVariant<K>;

export interface DeletedRow {
  id: string;
  deleted: true;
  revision: RowRevision;
}

/** Write results are the row the write produced; a delete returns the tombstone. */
export type WriteResult<K extends WritableResource> = RowMap[K] | DeletedRow;
