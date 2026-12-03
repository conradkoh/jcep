/**
 * Browser-free typed projections shared by the Convex reference wrappers and the operator CLI.
 *
 * P2 lands the slice for the candidate resource. Later packages extend `RowMap`, `CreateMap` and
 * `ListInputMap` with new keys and touch nothing else: no runtime code, no data registry, no domain
 * calls belong in this module.
 */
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

/** One entry per operator resource. Later packages add keys; the generic surface stays fixed. */
export interface RowMap {
  'programme-candidates': Candidate;
}

export type Resource = keyof RowMap;
export type WritableResource = Exclude<Resource, 'rotations' | 'invites' | 'reference-contracts'>;

export interface CreateMap {
  'programme-candidates': Pick<Candidate, 'fullName' | 'birthYear'>;
}

export type UpdateMap = { [K in WritableResource]: Partial<CreateMap[K]> };

export interface ListInputMap {
  'programme-candidates': { cursor: string | null; batchYear?: number };
}

// fallow-ignore-next-line unused-type
export type ListInput<K extends Resource> = ListInputMap[K];

// fallow-ignore-next-line unused-type
export type ListResult<K extends Resource> = Page<RowMap[K]>;

type PublishVariant<K extends WritableResource> = K extends 'review-questions' | 'programme-content'
  ? { operation: 'publish'; id: string; expectedRevision: number }
  : never;

// fallow-ignore-next-line unused-type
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

// fallow-ignore-next-line unused-type
export type WriteResult<K extends WritableResource> = RowMap[K] | DeletedRow;
