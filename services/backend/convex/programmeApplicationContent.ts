import { paginationOptsValidator } from 'convex/server';
import { ConvexError, v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import {
  SETTINGS_READ_PERMISSION,
  SETTINGS_WRITE_PERMISSION,
} from '../application/auth/permissions';
import { programmeApplicationCopyValidator } from '../application/programme/applicationContent';
import type {
  Page,
  ProgrammeApplicationCopy,
  ProgrammeContent,
} from '../application/referenceOperatorContracts';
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

/** A missing `programmeContentGeneration` field means generation 1 (design A15). */
export const BASELINE_PROGRAMME_CONTENT_GENERATION = 1;

const PAGE_MAX = 100;
const ID_PATTERN = /^[1-9]\d{0,8}$/;
const FIRST_ALLOCATABLE_GENERATION = 2; // generation 1 is the seeded baseline

const MAX_HEADING_LENGTH = 256;
const MAX_TITLE_LENGTH = 128;
const MAX_BODY_LENGTH = 2048;
const MAX_CODE_ENTRIES = 12;
const MAX_CODE_LABEL_LENGTH = 64;
const MAX_CODE_BODY_LENGTH = 512;

/** A partial update: each supplied top-level block replaces that whole block. */
const copyPatchValidator = v.object({
  heading: v.optional(programmeApplicationCopyValidator.fields.heading),
  motto: v.optional(programmeApplicationCopyValidator.fields.motto),
  pledge: v.optional(programmeApplicationCopyValidator.fields.pledge),
  code: v.optional(programmeApplicationCopyValidator.fields.code),
  acknowledgement: v.optional(programmeApplicationCopyValidator.fields.acknowledgement),
});

/** Public: latest published copy when `generation` is omitted, else that exact published revision. */
export const getPublished = query({
  args: { generation: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const row =
      args.generation === undefined
        ? await getLatestPublishedContent(ctx)
        : await getPublishedProgrammeContent(ctx, args.generation);
    return row === null
      ? { ready: false as const, code: 'NOT_FOUND' as const }
      : { ready: true as const, value: { ...row.content, generation: row.generation } };
  },
});

export const list = query({
  args: {
    ...SessionIdArg,
    paginationOpts: paginationOptsValidator,
    drafts: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<Page<ProgrammeContent>> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    const state = args.drafts === true ? 'draft' : 'published';
    const rows = ctx.db
      .query('programmeApplicationContent')
      .withIndex('by_state_generation', (q) => q.eq('state', state))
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
      items: page.page.map(toProgrammeContent),
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});

export const show = query({
  args: { ...SessionIdArg, id: v.string() },
  handler: async (ctx, args): Promise<ProgrammeContent | null> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    const generation = parseGeneration(args.id);
    const row = await findByGeneration(ctx, generation);
    return row === null || row.state === 'deleted' ? null : toProgrammeContent(row);
  },
});

export const create = mutation({
  args: { ...SessionIdArg, id: v.string(), content: programmeApplicationCopyValidator },
  handler: async (ctx, args): Promise<ProgrammeContent> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    return await insertDraftContent(ctx, parseGeneration(args.id), requireCopy(args.content));
  },
});

export const update = mutation({
  args: {
    ...SessionIdArg,
    id: v.string(),
    expectedRevision: v.number(),
    content: v.optional(copyPatchValidator),
  },
  handler: async (ctx, args): Promise<ProgrammeContent> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    const generation = parseGeneration(args.id);
    const existing = await requireDraft(ctx, generation);
    requireExpectedRevision(existing.revision, args.expectedRevision);
    const content = mergeCopy(existing.content, args.content);
    requireCopy(content);
    if (sameCopyContent(existing.content, content)) return toProgrammeContent(existing);
    const revision = existing.revision + 1;
    await ctx.db.patch('programmeApplicationContent', existing._id, { content, revision });
    return { ...toProgrammeContent(existing), content, revision };
  },
});

export const deleteContent = mutation({
  args: { ...SessionIdArg, id: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<{ id: string; deleted: true; revision: number }> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    return await removeDraftContent(ctx, {
      id: args.id,
      expectedRevision: args.expectedRevision,
    });
  },
});

export const publish = mutation({
  args: { ...SessionIdArg, id: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<ProgrammeContent> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    const generation = parseGeneration(args.id);
    const existing = await requireDraft(ctx, generation);
    requireExpectedRevision(existing.revision, args.expectedRevision);
    const head = await getLatestPublishedContent(ctx);
    if (head !== null && generation <= head.generation) {
      throw new ConvexError({ code: 'CONFLICT', message: 'A newer publication exists' });
    }
    requireCopy(existing.content);
    const revision = existing.revision + 1;
    await ctx.db.patch('programmeApplicationContent', existing._id, {
      state: 'published',
      revision,
    });
    return { ...toProgrammeContent(existing), state: 'published', revision };
  },
});

/** Internal: the exact published revision, or null. Used by submission validation. */
export async function getPublishedProgrammeContent(
  ctx: QueryCtx | MutationCtx,
  generation: number = BASELINE_PROGRAMME_CONTENT_GENERATION
): Promise<Doc<'programmeApplicationContent'> | null> {
  return await ctx.db
    .query('programmeApplicationContent')
    .withIndex('by_state_generation', (q) =>
      q.eq('state', 'published').eq('generation', generation)
    )
    .first();
}

async function getLatestPublishedContent(
  ctx: QueryCtx | MutationCtx
): Promise<Doc<'programmeApplicationContent'> | null> {
  return await ctx.db
    .query('programmeApplicationContent')
    .withIndex('by_state_generation', (q) => q.eq('state', 'published'))
    .order('desc')
    .first();
}

function parseGeneration(id: string): number {
  if (!ID_PATTERN.test(id)) throw invalidReferenceInput('Programme content id is invalid');
  const generation = Number(id);
  if (!Number.isSafeInteger(generation)) {
    throw invalidReferenceInput('Programme content id is invalid');
  }
  return generation;
}

async function findByGeneration(
  ctx: QueryCtx | MutationCtx,
  generation: number
): Promise<Doc<'programmeApplicationContent'> | null> {
  return await ctx.db
    .query('programmeApplicationContent')
    .withIndex('by_generation', (q) => q.eq('generation', generation))
    .first();
}

async function highestAllocated(
  ctx: QueryCtx | MutationCtx
): Promise<Doc<'programmeApplicationContent'> | null> {
  return await ctx.db
    .query('programmeApplicationContent')
    .withIndex('by_generation')
    .order('desc')
    .first();
}

async function requireDraft(
  ctx: MutationCtx,
  generation: number
): Promise<Doc<'programmeApplicationContent'>> {
  const existing = await findByGeneration(ctx, generation);
  if (existing === null || existing.state === 'deleted') {
    throw referenceRowNotFound('Programme content not found');
  }
  if (existing.state === 'published') {
    throw referenceInUse('Published programme content is immutable');
  }
  return existing;
}

function requirePageSize(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > PAGE_MAX) {
    throw invalidReferenceInput('Invalid page size');
  }
  return value;
}

function generationTaken(existing: Doc<'programmeApplicationContent'> | null) {
  return new ConvexError({
    code: 'CONFLICT',
    message: 'Programme content generation is already allocated',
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

/** Every block is text-only, non-empty after trim, and inside its documented length bound. */
function requireCopy(content: ProgrammeApplicationCopy): ProgrammeApplicationCopy {
  requireText(content.heading, MAX_HEADING_LENGTH);
  requireText(content.motto.title, MAX_TITLE_LENGTH);
  requireText(content.motto.emphasis, MAX_TITLE_LENGTH);
  requireText(content.motto.body, MAX_BODY_LENGTH);
  requireText(content.pledge.title, MAX_TITLE_LENGTH);
  requireText(content.pledge.body, MAX_BODY_LENGTH);
  requireText(content.code.title, MAX_TITLE_LENGTH);
  requireText(content.acknowledgement, MAX_BODY_LENGTH);
  if (content.code.entries.length < 1 || content.code.entries.length > MAX_CODE_ENTRIES) {
    throw invalidReferenceInput('Programme code entry count is invalid');
  }
  for (const entry of content.code.entries) {
    requireText(entry.label, MAX_CODE_LABEL_LENGTH);
    requireText(entry.body, MAX_CODE_BODY_LENGTH);
  }
  return content;
}

function requireText(value: string, maxLength: number): void {
  if (typeof value !== 'string' || value.trim() === '' || value.length > maxLength) {
    throw invalidReferenceInput('Programme content text is invalid');
  }
}

async function insertDraftContent(
  ctx: MutationCtx,
  generation: number,
  content: ProgrammeApplicationCopy
): Promise<ProgrammeContent> {
  const existing = await findByGeneration(ctx, generation);
  if (existing !== null) return reuseDraftContent(existing, content);
  assertAllocatable(generation, await highestAllocated(ctx));
  await ctx.db.insert('programmeApplicationContent', {
    generation,
    state: 'draft',
    revision: 1,
    content,
  });
  return { id: String(generation), generation, state: 'draft', revision: 1, content };
}

function reuseDraftContent(
  existing: Doc<'programmeApplicationContent'>,
  content: ProgrammeApplicationCopy
): ProgrammeContent {
  const reusable =
    existing.state === 'draft' &&
    existing.revision === 1 &&
    sameCopyContent(existing.content, content);
  if (reusable) return toProgrammeContent(existing);
  throw generationTaken(existing);
}

function assertAllocatable(
  generation: number,
  highest: Doc<'programmeApplicationContent'> | null
): void {
  if (generation < FIRST_ALLOCATABLE_GENERATION) {
    throw new ConvexError({ code: 'CONFLICT', message: 'Generation 1 is the seeded baseline' });
  }
  if (highest !== null && generation <= highest.generation) throw generationTaken(null);
}

async function removeDraftContent(
  ctx: MutationCtx,
  args: { id: string; expectedRevision: number }
): Promise<{ id: string; deleted: true; revision: number }> {
  const existing = await findByGeneration(ctx, parseGeneration(args.id));
  if (existing === null) throw referenceRowNotFound('Programme content not found');
  return await tombstoneContent(ctx, args, existing);
}

async function tombstoneContent(
  ctx: MutationCtx,
  args: { id: string; expectedRevision: number },
  existing: Doc<'programmeApplicationContent'>
): Promise<{ id: string; deleted: true; revision: number }> {
  if (existing.state === 'published') {
    throw referenceInUse('Published programme content cannot be deleted');
  }
  if (existing.state === 'deleted') return repeatDelete(args, existing.revision);
  requireExpectedRevision(existing.revision, args.expectedRevision);
  const revision = existing.revision + 1;
  await ctx.db.patch('programmeApplicationContent', existing._id, { state: 'deleted', revision });
  return { id: args.id, deleted: true, revision };
}

function repeatDelete(
  args: { id: string; expectedRevision: number },
  revision: number
): { id: string; deleted: true; revision: number } {
  if (args.expectedRevision !== revision) throw revisionConflict(args.expectedRevision, revision);
  return { id: args.id, deleted: true, revision };
}

/** A supplied block replaces that whole block; omitted blocks keep their stored text. */
function mergeCopy(
  current: ProgrammeApplicationCopy,
  patch: Partial<ProgrammeApplicationCopy> | undefined
): ProgrammeApplicationCopy {
  return { ...current, ...patch };
}

function sameCopyContent(left: ProgrammeApplicationCopy, right: ProgrammeApplicationCopy): boolean {
  return copyValues(left).every((value, index) => value === copyValues(right)[index]);
}

function copyValues(content: ProgrammeApplicationCopy): string[] {
  return [
    content.heading,
    content.motto.title,
    content.motto.emphasis,
    content.motto.body,
    content.pledge.title,
    content.pledge.body,
    content.code.title,
    ...content.code.entries.flatMap((entry) => [entry.label, entry.body]),
    content.acknowledgement,
  ];
}

function toProgrammeContent(row: Doc<'programmeApplicationContent'>): ProgrammeContent {
  return {
    id: String(row.generation),
    generation: row.generation,
    state: row.state,
    revision: row.revision,
    content: row.content,
  };
}
