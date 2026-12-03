import { paginationOptsValidator } from 'convex/server';
import { v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import {
  SETTINGS_READ_PERMISSION,
  SETTINGS_WRITE_PERMISSION,
} from '../application/auth/permissions';
import { programmeApplicationCopyValidator } from '../application/programme/applicationContent';
import type {
  DeletedRow,
  Page,
  ProgrammeApplicationCopy,
  ProgrammeContent,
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

/** A missing `programmeContentGeneration` field means generation 1 (design A15). */
export const BASELINE_PROGRAMME_CONTENT_GENERATION = 1;

/** The operator id is the generation as a decimal string. */
const ID_PATTERN = /^([1-9]\d{0,8})$/;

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

type ProgrammeContentFields = Pick<
  Doc<'programmeApplicationContent'>,
  'generation' | 'state' | 'revision' | 'content'
>;

/** Everything specific to programme copy; the publication rules themselves are shared. */
const programmeContent: PublicationTable<
  ProgrammeApplicationCopy,
  Doc<'programmeApplicationContent'>
> = {
  idPattern: ID_PATTERN,
  messages: {
    invalidId: 'Programme content id is invalid',
    notFound: 'Programme content not found',
    immutable: 'Published programme content is immutable',
    immutableDelete: 'Published programme content cannot be deleted',
    generationTaken: 'Programme content generation is already allocated',
    newerPublication: 'A newer publication exists',
  },
  find: async (ctx, generation) =>
    await ctx.db
      .query('programmeApplicationContent')
      .withIndex('by_generation', (q) => q.eq('generation', generation))
      .first(),
  highestAllocated: async (ctx) =>
    await ctx.db
      .query('programmeApplicationContent')
      .withIndex('by_generation')
      .order('desc')
      .first(),
  latestPublished: async (ctx) => await getLatestPublishedContent(ctx),
  insertDraft: async (ctx, generation, content) => {
    await ctx.db.insert('programmeApplicationContent', {
      generation,
      state: 'draft',
      revision: 1,
      content,
    });
  },
  patch: async (ctx, row, changes) => {
    await ctx.db.patch('programmeApplicationContent', row._id, changes);
  },
  sameContent: sameCopyContent,
  validate: requireCopy,
  merge: mergeCopy,
};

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
    const page = await paginateReferencePage(rows, args.paginationOpts);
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
    const row = await programmeContent.find(ctx, parseGeneration(programmeContent, args.id));
    return row === null || row.state === 'deleted' ? null : toProgrammeContent(row);
  },
});

export const create = mutation({
  args: { ...SessionIdArg, id: v.string(), content: programmeApplicationCopyValidator },
  handler: async (ctx, args): Promise<ProgrammeContent> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    const generation = parseGeneration(programmeContent, args.id);
    return toProgrammeContent(await createDraft(ctx, programmeContent, generation, args.content));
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
    return toProgrammeContent(
      await updateDraft(ctx, programmeContent, {
        id: args.id,
        expectedRevision: args.expectedRevision,
        content: args.content,
      })
    );
  },
});

export const deleteContent = mutation({
  args: { ...SessionIdArg, id: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<DeletedRow> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    return await removeDraft(ctx, programmeContent, {
      id: args.id,
      expectedRevision: args.expectedRevision,
    });
  },
});

export const publish = mutation({
  args: { ...SessionIdArg, id: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<ProgrammeContent> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    return toProgrammeContent(
      await publishDraft(ctx, programmeContent, {
        id: args.id,
        expectedRevision: args.expectedRevision,
      })
    );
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

function toProgrammeContent(row: ProgrammeContentFields): ProgrammeContent {
  return {
    id: String(row.generation),
    generation: row.generation,
    state: row.state,
    revision: row.revision,
    content: row.content,
  };
}
