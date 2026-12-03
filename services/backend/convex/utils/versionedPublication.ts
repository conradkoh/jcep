import { ConvexError } from 'convex/values';

import {
  invalidReferenceInput,
  referenceInUse,
  referenceRowNotFound,
  requireExpectedRevision,
} from './referenceWrites';
import type { Lifecycle } from '../../application/lifecycle';
import type { DeletedRow } from '../../application/referenceOperatorContracts';
import type { MutationCtx, QueryCtx } from '../_generated/server';

/** Generation 1 is the seeded baseline in every versioned table; drafts start at 2. */
export const FIRST_ALLOCATABLE_GENERATION = 2;

/** The fields every transition reads; a stored `Doc` fits this shape. */
export type PublicationRow<TContent> = {
  generation: number;
  state: Lifecycle;
  revision: number;
  content: TContent;
};

/** Changes a transition may apply; `revision` is always supplied by the transition. */
export type PublicationPatch<TContent> = {
  state?: Lifecycle;
  content?: TContent;
  revision: number;
};

/** Coded error text, so each dataset keeps its own wording while the rules stay shared. */
export type PublicationMessages = {
  invalidId: string;
  notFound: string;
  immutable: string;
  immutableDelete: string;
  generationTaken: string;
  newerPublication: string;
};

/** Everything that differs between two versioned tables. */
export interface PublicationTable<TContent, TRow extends PublicationRow<TContent>> {
  /** Ids this table accepts; capture group 1 is the generation. */
  readonly idPattern: RegExp;
  readonly messages: PublicationMessages;
  find(ctx: QueryCtx | MutationCtx, generation: number): Promise<TRow | null>;
  highestAllocated(ctx: QueryCtx | MutationCtx): Promise<TRow | null>;
  latestPublished(ctx: QueryCtx | MutationCtx): Promise<TRow | null>;
  insertDraft(ctx: MutationCtx, generation: number, content: TContent): Promise<void>;
  patch(ctx: MutationCtx, row: TRow, changes: PublicationPatch<TContent>): Promise<void>;
  sameContent(left: TContent, right: TContent): boolean;
  validate(content: TContent): TContent;
  merge(current: TContent, patch: Partial<TContent> | undefined): TContent;
}

/** `1:2` or `2`, depending on the table; an unparsable id is INVALID_INPUT. */
export function parseGeneration<TContent, TRow extends PublicationRow<TContent>>(
  table: PublicationTable<TContent, TRow>,
  id: string
): number {
  const match = table.idPattern.exec(id);
  if (match === null) throw invalidReferenceInput(table.messages.invalidId);
  const generation = Number(match[1]);
  if (!Number.isSafeInteger(generation)) throw invalidReferenceInput(table.messages.invalidId);
  return generation;
}

/** Draft only. An identical repeat at revision 1 returns the first result, not a second row. */
export async function createDraft<TContent, TRow extends PublicationRow<TContent>>(
  ctx: MutationCtx,
  table: PublicationTable<TContent, TRow>,
  generation: number,
  content: TContent
): Promise<PublicationRow<TContent>> {
  const validated = table.validate(content);
  const existing = await table.find(ctx, generation);
  if (existing !== null) return reuseDraft(table, existing, validated);
  assertAllocatable(table, generation, await table.highestAllocated(ctx));
  await table.insertDraft(ctx, generation, validated);
  return { generation, state: 'draft', revision: 1, content: validated };
}

/** Draft only; published is immutable, a stale revision is CONFLICT, same payload does not bump. */
export async function updateDraft<TContent, TRow extends PublicationRow<TContent>>(
  ctx: MutationCtx,
  table: PublicationTable<TContent, TRow>,
  input: { id: string; expectedRevision: number; content: Partial<TContent> | undefined }
): Promise<PublicationRow<TContent>> {
  const generation = parseGeneration(table, input.id);
  const existing = await requireDraft(ctx, table, generation);
  requireExpectedRevision(existing.revision, input.expectedRevision);
  const content = table.validate(table.merge(existing.content, input.content));
  if (table.sameContent(existing.content, content)) return existing;
  const revision = existing.revision + 1;
  await table.patch(ctx, existing, { content, revision });
  return { generation, state: existing.state, revision, content };
}

/** One-way: only a draft newer than the published head can publish. */
export async function publishDraft<TContent, TRow extends PublicationRow<TContent>>(
  ctx: MutationCtx,
  table: PublicationTable<TContent, TRow>,
  input: { id: string; expectedRevision: number }
): Promise<PublicationRow<TContent>> {
  const generation = parseGeneration(table, input.id);
  const existing = await requireDraft(ctx, table, generation);
  requireExpectedRevision(existing.revision, input.expectedRevision);
  const head = await table.latestPublished(ctx);
  if (head !== null && generation <= head.generation) {
    throw new ConvexError({ code: 'CONFLICT', message: table.messages.newerPublication });
  }
  table.validate(existing.content);
  const revision = existing.revision + 1;
  await table.patch(ctx, existing, { state: 'published', revision });
  return { generation, state: 'published', revision, content: existing.content };
}

/** Draft delete leaves a tombstone; a repeat with the prior revision returns the same result. */
export async function removeDraft<TContent, TRow extends PublicationRow<TContent>>(
  ctx: MutationCtx,
  table: PublicationTable<TContent, TRow>,
  input: { id: string; expectedRevision: number }
): Promise<DeletedRow> {
  const existing = await table.find(ctx, parseGeneration(table, input.id));
  if (existing === null) throw referenceRowNotFound(table.messages.notFound);
  if (existing.state === 'published') throw referenceInUse(table.messages.immutableDelete);
  if (existing.state === 'deleted') return repeatDelete(input, existing.revision);
  requireExpectedRevision(existing.revision, input.expectedRevision);
  const revision = existing.revision + 1;
  await table.patch(ctx, existing, { state: 'deleted', revision });
  return { id: input.id, deleted: true, revision };
}

async function requireDraft<TContent, TRow extends PublicationRow<TContent>>(
  ctx: MutationCtx,
  table: PublicationTable<TContent, TRow>,
  generation: number
): Promise<TRow> {
  const existing = await table.find(ctx, generation);
  if (existing === null || existing.state === 'deleted') {
    throw referenceRowNotFound(table.messages.notFound);
  }
  if (existing.state === 'published') throw referenceInUse(table.messages.immutable);
  return existing;
}

function reuseDraft<TContent, TRow extends PublicationRow<TContent>>(
  table: PublicationTable<TContent, TRow>,
  existing: TRow,
  content: TContent
): PublicationRow<TContent> {
  const reusable =
    existing.state === 'draft' &&
    existing.revision === 1 &&
    table.sameContent(existing.content, content);
  if (reusable) return existing;
  throw generationTaken(table, existing);
}

function assertAllocatable<TContent, TRow extends PublicationRow<TContent>>(
  table: PublicationTable<TContent, TRow>,
  generation: number,
  highest: TRow | null
): void {
  if (generation < FIRST_ALLOCATABLE_GENERATION) {
    throw new ConvexError({ code: 'CONFLICT', message: 'Generation 1 is the seeded baseline' });
  }
  if (highest !== null && generation <= highest.generation) throw generationTaken(table, null);
}

function generationTaken<TContent, TRow extends PublicationRow<TContent>>(
  table: PublicationTable<TContent, TRow>,
  existing: TRow | null
): ConvexError<{ code: string; message: string }> {
  return new ConvexError({
    code: 'CONFLICT',
    message: table.messages.generationTaken,
    ...(existing === null ? {} : { currentRevision: existing.revision }),
  });
}

function repeatDelete(
  input: { id: string; expectedRevision: number },
  revision: number
): DeletedRow {
  requireExpectedRevision(revision, input.expectedRevision);
  return { id: input.id, deleted: true, revision };
}
