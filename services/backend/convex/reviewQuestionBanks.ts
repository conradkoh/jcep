import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import { REVIEWS_MANAGE_PERMISSION } from '../application/auth/permissions';
import type {
  DeletedRow,
  Page,
  QuestionBank,
  Questions,
} from '../application/referenceOperatorContracts';
import type { Doc } from './_generated/dataModel';
import type { MutationCtx, QueryCtx } from './_generated/server';
import { mutation, query } from './_generated/server';
import { paginateReferencePage } from './utils/referencePagination';
import {
  invalidReferenceInput,
  requireReferenceRead,
  requireReferenceWrite,
} from './utils/referenceWrites';
import {
  createDraft,
  parseGeneration,
  publishDraft,
  removeDraft,
  updateDraft,
  type PublicationTable,
} from './utils/versionedPublication';
import {
  CURRENT_REVIEW_SCHEMA_VERSION,
  buddyEvaluationQuestionKeys,
  jcFeedbackQuestionKeys,
  jcReflectionQuestionKeys,
  questionsValidator,
} from '../application/review/contract';

const MAX_TEXT_LENGTH = 512;
/** Structure 1 ids only: `<schemaVersion>:<generation>`. */
const ID_PATTERN = /^1:([1-9]\d{0,8})$/;

/** A partial update: omitted sections keep their stored text; supplied sections replace whole. */
const questionsPatchValidator = v.object({
  buddyEvaluation: v.optional(questionsValidator.fields.buddyEvaluation),
  jcReflection: v.optional(questionsValidator.fields.jcReflection),
  jcFeedback: v.optional(questionsValidator.fields.jcFeedback),
});

/** The one row shape the operator DTO reads; a stored `Doc` and a transition result both fit. */
type QuestionBankFields = Pick<
  Doc<'reviewQuestionBanks'>,
  'generation' | 'state' | 'revision' | 'content'
>;

/** Everything specific to review banks; the publication rules themselves are shared. */
const reviewBanks: PublicationTable<Questions, Doc<'reviewQuestionBanks'>> = {
  idPattern: ID_PATTERN,
  messages: {
    invalidId: 'Review bank id is invalid',
    notFound: 'Review bank not found',
    immutable: 'Published review banks are immutable',
    immutableDelete: 'Published review banks cannot be deleted',
    generationTaken: 'Review bank generation is already allocated',
    newerPublication: 'A newer publication exists',
  },
  find: async (ctx, generation) =>
    await ctx.db
      .query('reviewQuestionBanks')
      .withIndex('by_schema_generation', (q) =>
        q.eq('schemaVersion', CURRENT_REVIEW_SCHEMA_VERSION).eq('generation', generation)
      )
      .first(),
  highestAllocated: async (ctx) =>
    await ctx.db
      .query('reviewQuestionBanks')
      .withIndex('by_schema_generation', (q) =>
        q.eq('schemaVersion', CURRENT_REVIEW_SCHEMA_VERSION)
      )
      .order('desc')
      .first(),
  latestPublished: async (ctx) => await getLatestPublishedBank(ctx, CURRENT_REVIEW_SCHEMA_VERSION),
  insertDraft: async (ctx, generation, content) => {
    await ctx.db.insert('reviewQuestionBanks', {
      schemaVersion: CURRENT_REVIEW_SCHEMA_VERSION,
      generation,
      state: 'draft',
      revision: 1,
      content,
    });
  },
  patch: async (ctx, row, changes) => {
    await ctx.db.patch('reviewQuestionBanks', row._id, changes);
  },
  sameContent: sameQuestionContent,
  validate: requireQuestions,
  merge: mergeQuestions,
};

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
    const page = await paginateReferencePage(rows, args.paginationOpts);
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
    const row = await reviewBanks.find(ctx, parseGeneration(reviewBanks, args.id));
    return row === null || row.state === 'deleted' ? null : toQuestionBank(row);
  },
});

/** Draft only. Repeat create at revision 1 with identical content returns the first result. */
export const create = mutation({
  args: { ...SessionIdArg, id: v.string(), content: questionsValidator },
  handler: async (ctx, args): Promise<QuestionBank> => {
    await requireReferenceWrite(ctx, args, REVIEWS_MANAGE_PERMISSION);
    const generation = parseGeneration(reviewBanks, args.id);
    return toQuestionBank(await createDraft(ctx, reviewBanks, generation, args.content));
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
    return toQuestionBank(
      await updateDraft(ctx, reviewBanks, {
        id: args.id,
        expectedRevision: args.expectedRevision,
        content: args.content,
      })
    );
  },
});

/** Draft delete leaves a tombstone; repeat with the prior revision returns the original result. */
export const deleteBank = mutation({
  args: { ...SessionIdArg, id: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<DeletedRow> => {
    await requireReferenceWrite(ctx, args, REVIEWS_MANAGE_PERMISSION);
    return await removeDraft(ctx, reviewBanks, {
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
    return toQuestionBank(
      await publishDraft(ctx, reviewBanks, {
        id: args.id,
        expectedRevision: args.expectedRevision,
      })
    );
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

function toQuestionBank(row: QuestionBankFields): QuestionBank {
  return {
    id: `${CURRENT_REVIEW_SCHEMA_VERSION}:${row.generation}`,
    schemaVersion: CURRENT_REVIEW_SCHEMA_VERSION,
    generation: row.generation,
    state: row.state,
    revision: row.revision,
    content: row.content,
  };
}
