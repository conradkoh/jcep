import { paginationOptsValidator } from 'convex/server';
import { ConvexError, v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import { REVIEWS_MANAGE_PERMISSION } from '../application/auth/permissions';
import type { Page, QuestionBank, Questions } from '../application/referenceOperatorContracts';
import type { Doc } from './_generated/dataModel';
import type { MutationCtx, QueryCtx } from './_generated/server';
import { mutation, query } from './_generated/server';
import {
  invalidReferenceInput,
  referenceInUse,
  referenceRowNotFound,
  requireExpectedRevision,
  requireReferenceRead,
  requireReferenceWrite,
} from './utils/referenceWrites';
import {
  CURRENT_REVIEW_SCHEMA_VERSION,
  buddyEvaluationQuestionKeys,
  jcFeedbackQuestionKeys,
  jcReflectionQuestionKeys,
  questionsValidator,
} from '../application/review/contract';

const PAGE_MAX = 100;
const MAX_TEXT_LENGTH = 512;
const ID_PATTERN = /^1:([1-9]\d{0,8})$/;
const FIRST_ALLOCATABLE_GENERATION = 2; // generation 1 is the seeded baseline

/** A partial update: omitted sections keep their stored text; supplied sections replace whole. */
const questionsPatchValidator = v.object({
  buddyEvaluation: v.optional(questionsValidator.fields.buddyEvaluation),
  jcReflection: v.optional(questionsValidator.fields.jcReflection),
  jcFeedback: v.optional(questionsValidator.fields.jcFeedback),
});

/** Public: only immutable published prompts, already shipped in the old client bundle. */
export const getPublished = query({
  args: { schemaVersion: v.number(), generation: v.number() },
  handler: async (ctx, args) => {
    const row = await getPublishedBank(ctx, args.schemaVersion, args.generation);
    return row === null
      ? { ready: false as const, code: 'NOT_FOUND' as const }
      : { ready: true as const, value: row.content };
  },
});

/** Operator list: published generations descending by default, drafts with `drafts: true`. */
export const list = query({
  args: {
    ...SessionIdArg,
    paginationOpts: paginationOptsValidator,
    drafts: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<Page<QuestionBank>> => {
    await requireReferenceRead(ctx, args, REVIEWS_MANAGE_PERMISSION);
    const state = args.drafts === true ? 'draft' : 'published';
    const rows = ctx.db
      .query('reviewQuestionBanks')
      .withIndex('by_schema_state_generation', (q) =>
        q.eq('schemaVersion', CURRENT_REVIEW_SCHEMA_VERSION).eq('state', state)
      )
      .order('desc');
    let page;
    try {
      page = await rows.paginate({
        numItems: requirePageSize(args.paginationOpts.numItems),
        cursor: args.paginationOpts.cursor,
      });
    } catch {
      throw invalidReferenceInput('Invalid page cursor');
    }
    return {
      items: page.page.map(toQuestionBank),
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});

/** `1:2`-style ids; a deleted or absent id is null. */
export const show = query({
  args: { ...SessionIdArg, id: v.string() },
  handler: async (ctx, args): Promise<QuestionBank | null> => {
    await requireReferenceRead(ctx, args, REVIEWS_MANAGE_PERMISSION);
    const generation = parseGeneration(args.id);
    const row = await findBySchemaAndGeneration(ctx, CURRENT_REVIEW_SCHEMA_VERSION, generation);
    return row === null || row.state === 'deleted' ? null : toQuestionBank(row);
  },
});

/** Draft only. Repeat create at revision 1 with identical content returns the first result. */
export const create = mutation({
  args: { ...SessionIdArg, id: v.string(), content: questionsValidator },
  handler: async (ctx, args): Promise<QuestionBank> => {
    await requireReferenceWrite(ctx, args, REVIEWS_MANAGE_PERMISSION);
    return await insertDraftBank(ctx, parseGeneration(args.id), requireQuestions(args.content));
  },
});

/** Draft only; published → REFERENCE_IN_USE; same-payload update at the expected revision does not bump. */
export const update = mutation({
  args: {
    ...SessionIdArg,
    id: v.string(),
    expectedRevision: v.number(),
    content: v.optional(questionsPatchValidator),
  },
  handler: async (ctx, args): Promise<QuestionBank> => {
    await requireReferenceWrite(ctx, args, REVIEWS_MANAGE_PERMISSION);
    const generation = parseGeneration(args.id);
    const existing = await requireDraft(ctx, generation);
    requireExpectedRevision(existing.revision, args.expectedRevision);
    const content = mergeQuestions(existing.content, args.content);
    requireQuestions(content);
    if (sameQuestionContent(existing.content, content)) return toQuestionBank(existing);
    const revision = existing.revision + 1;
    await ctx.db.patch('reviewQuestionBanks', existing._id, { content, revision });
    return { ...toQuestionBank(existing), content, revision };
  },
});

/** Draft delete leaves a tombstone; repeat with the prior revision returns the original result. */
export const deleteBank = mutation({
  args: { ...SessionIdArg, id: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<{ id: string; deleted: true; revision: number }> => {
    await requireReferenceWrite(ctx, args, REVIEWS_MANAGE_PERMISSION);
    return await removeDraftBank(ctx, {
      id: args.id,
      expectedRevision: args.expectedRevision,
    });
  },
});

/** One-way: only a draft newer than the published head can publish. */
export const publish = mutation({
  args: { ...SessionIdArg, id: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<QuestionBank> => {
    await requireReferenceWrite(ctx, args, REVIEWS_MANAGE_PERMISSION);
    const generation = parseGeneration(args.id);
    const existing = await requireDraft(ctx, generation);
    requireExpectedRevision(existing.revision, args.expectedRevision);
    const head = await getLatestPublishedBank(ctx, CURRENT_REVIEW_SCHEMA_VERSION);
    if (head !== null && generation <= head.generation) {
      throw new ConvexError({ code: 'CONFLICT', message: 'A newer publication exists' });
    }
    requireQuestions(existing.content);
    const revision = existing.revision + 1;
    await ctx.db.patch('reviewQuestionBanks', existing._id, { state: 'published', revision });
    return { ...toQuestionBank(existing), state: 'published', revision };
  },
});

/** Internal: exact published generation, or null. */
export async function getPublishedBank(
  ctx: QueryCtx | MutationCtx,
  schemaVersion: number,
  generation: number
): Promise<Doc<'reviewQuestionBanks'> | null> {
  return await ctx.db
    .query('reviewQuestionBanks')
    .withIndex('by_schema_state_generation', (q) =>
      q.eq('schemaVersion', schemaVersion).eq('state', 'published').eq('generation', generation)
    )
    .first();
}

/** Internal: highest published generation for a structure, or null. */
export async function getLatestPublishedBank(
  ctx: QueryCtx | MutationCtx,
  schemaVersion: number
): Promise<Doc<'reviewQuestionBanks'> | null> {
  return await ctx.db
    .query('reviewQuestionBanks')
    .withIndex('by_schema_state_generation', (q) =>
      q.eq('schemaVersion', schemaVersion).eq('state', 'published')
    )
    .order('desc')
    .first();
}

function parseGeneration(id: string): number {
  const match = ID_PATTERN.exec(id);
  if (match === null) throw invalidReferenceInput('Review bank id is invalid');
  const generation = Number(match[1]);
  if (!Number.isSafeInteger(generation)) {
    throw invalidReferenceInput('Review bank id is invalid');
  }
  return generation;
}

async function findBySchemaAndGeneration(
  ctx: QueryCtx | MutationCtx,
  schemaVersion: number,
  generation: number
): Promise<Doc<'reviewQuestionBanks'> | null> {
  return await ctx.db
    .query('reviewQuestionBanks')
    .withIndex('by_schema_generation', (q) =>
      q.eq('schemaVersion', schemaVersion).eq('generation', generation)
    )
    .first();
}

async function highestAllocated(
  ctx: QueryCtx | MutationCtx,
  schemaVersion: number
): Promise<Doc<'reviewQuestionBanks'> | null> {
  return await ctx.db
    .query('reviewQuestionBanks')
    .withIndex('by_schema_generation', (q) => q.eq('schemaVersion', schemaVersion))
    .order('desc')
    .first();
}

async function requireDraft(
  ctx: MutationCtx,
  generation: number
): Promise<Doc<'reviewQuestionBanks'>> {
  const existing = await findBySchemaAndGeneration(ctx, CURRENT_REVIEW_SCHEMA_VERSION, generation);
  if (existing === null || existing.state === 'deleted') {
    throw referenceRowNotFound('Review bank not found');
  }
  if (existing.state === 'published') {
    throw referenceInUse('Published review banks are immutable');
  }
  return existing;
}

function requirePageSize(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > PAGE_MAX) {
    throw invalidReferenceInput('Invalid page size');
  }
  return value;
}

function generationTaken(existing: Doc<'reviewQuestionBanks'> | null) {
  return new ConvexError({
    code: 'CONFLICT',
    message: 'Review bank generation is already allocated',
    ...(existing === null ? {} : { currentRevision: existing.revision }),
  });
}

function revisionConflict(expectedRevision: number, currentRevision: number) {
  return new ConvexError({
    code: 'CONFLICT',
    message: 'Revision mismatch',
    expectedRevision,
    currentRevision,
  });
}

async function insertDraftBank(
  ctx: MutationCtx,
  generation: number,
  content: Questions
): Promise<QuestionBank> {
  const existing = await findBySchemaAndGeneration(ctx, CURRENT_REVIEW_SCHEMA_VERSION, generation);
  if (existing !== null) return reuseDraftBank(existing, content);
  assertAllocatable(generation, await highestAllocated(ctx, CURRENT_REVIEW_SCHEMA_VERSION));
  await ctx.db.insert('reviewQuestionBanks', {
    schemaVersion: CURRENT_REVIEW_SCHEMA_VERSION,
    generation,
    state: 'draft',
    revision: 1,
    content,
  });
  return {
    id: `${CURRENT_REVIEW_SCHEMA_VERSION}:${generation}`,
    schemaVersion: CURRENT_REVIEW_SCHEMA_VERSION,
    generation,
    state: 'draft',
    revision: 1,
    content,
  };
}

function reuseDraftBank(existing: Doc<'reviewQuestionBanks'>, content: Questions): QuestionBank {
  const reusable =
    existing.state === 'draft' &&
    existing.revision === 1 &&
    sameQuestionContent(existing.content, content);
  if (reusable) return toQuestionBank(existing);
  throw generationTaken(existing);
}

function assertAllocatable(generation: number, highest: Doc<'reviewQuestionBanks'> | null): void {
  if (generation < FIRST_ALLOCATABLE_GENERATION) {
    throw new ConvexError({ code: 'CONFLICT', message: 'Generation 1 is the seeded baseline' });
  }
  if (highest !== null && generation <= highest.generation) throw generationTaken(null);
}

async function removeDraftBank(
  ctx: MutationCtx,
  args: { id: string; expectedRevision: number }
): Promise<{ id: string; deleted: true; revision: number }> {
  const existing = await findBySchemaAndGeneration(
    ctx,
    CURRENT_REVIEW_SCHEMA_VERSION,
    parseGeneration(args.id)
  );
  if (existing === null) throw referenceRowNotFound('Review bank not found');
  return await tombstoneBank(ctx, args, existing);
}

async function tombstoneBank(
  ctx: MutationCtx,
  args: { id: string; expectedRevision: number },
  existing: Doc<'reviewQuestionBanks'>
): Promise<{ id: string; deleted: true; revision: number }> {
  if (existing.state === 'published') {
    throw referenceInUse('Published review banks cannot be deleted');
  }
  if (existing.state === 'deleted') return repeatDelete(args, existing.revision);
  requireExpectedRevision(existing.revision, args.expectedRevision);
  const revision = existing.revision + 1;
  await ctx.db.patch('reviewQuestionBanks', existing._id, { state: 'deleted', revision });
  return { id: args.id, deleted: true, revision };
}

function repeatDelete(
  args: { id: string; expectedRevision: number },
  revision: number
): { id: string; deleted: true; revision: number } {
  if (args.expectedRevision !== revision) throw revisionConflict(args.expectedRevision, revision);
  return { id: args.id, deleted: true, revision };
}

/** All ten prompts: non-empty after trim, at most 512 characters each. */
function requireQuestions(content: Questions): Questions {
  const values = [
    ...buddyEvaluationQuestionKeys.map((key) => content.buddyEvaluation[key]),
    ...jcReflectionQuestionKeys.map((key) => content.jcReflection[key]),
    ...jcFeedbackQuestionKeys.map((key) => content.jcFeedback[key]),
  ];
  if (values.some(isInvalidPrompt)) {
    throw invalidReferenceInput('Review prompt text is invalid');
  }
  return content;
}

function isInvalidPrompt(value: string): boolean {
  return value.trim() === '' || value.length > MAX_TEXT_LENGTH;
}

/** A supplied section replaces that whole section map; omitted sections keep their text. */
function mergeQuestions(current: Questions, patch: Partial<Questions> | undefined): Questions {
  return { ...current, ...patch };
}

function sameQuestionContent(left: Questions, right: Questions): boolean {
  return questionValues(left).every((value, index) => value === questionValues(right)[index]);
}

function questionValues(content: Questions): string[] {
  return [
    ...buddyEvaluationQuestionKeys.map((key) => content.buddyEvaluation[key]),
    ...jcReflectionQuestionKeys.map((key) => content.jcReflection[key]),
    ...jcFeedbackQuestionKeys.map((key) => content.jcFeedback[key]),
  ];
}

function toQuestionBank(row: Doc<'reviewQuestionBanks'>): QuestionBank {
  return {
    id: `${row.schemaVersion}:${row.generation}`,
    schemaVersion: row.schemaVersion,
    generation: row.generation,
    state: row.state,
    revision: row.revision,
    content: row.content,
  };
}
