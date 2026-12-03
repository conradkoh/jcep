import { paginationOptsValidator } from 'convex/server';
import { ConvexError, v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import {
  SETTINGS_READ_PERMISSION,
  SETTINGS_WRITE_PERMISSION,
} from '../application/auth/permissions';
import type { AnonymousWord, DeletedRow, Page } from '../application/referenceOperatorContracts';
import type { Doc, Id } from './_generated/dataModel';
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

const KEY_PATTERN = /^(adjective|noun):[a-z0-9_-]{1,32}$/;
const WORD_PATTERN = /^[A-Za-z]{1,24}$/;
const MAX_ACTIVE_PER_KIND = 128;
const PAGE_MAX = 100;

/** One active page, stable key ascending. */
export const list = query({
  args: { ...SessionIdArg, paginationOpts: paginationOptsValidator },
  handler: async (ctx, args): Promise<Page<AnonymousWord>> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    const numItems = requirePageSize(args.paginationOpts.numItems);
    const page = await paginateActiveWords(ctx, { numItems, cursor: args.paginationOpts.cursor });
    return { items: page.page.map(toWord), nextCursor: page.isDone ? null : page.continueCursor };
  },
});

export const show = query({
  args: { ...SessionIdArg, key: v.string() },
  handler: async (ctx, args): Promise<AnonymousWord | null> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    const row = await findWord(ctx, args.key);
    return row === null || row.deleted ? null : toWord(row);
  },
});

export const create = mutation({
  args: { ...SessionIdArg, key: v.string(), word: v.string() },
  handler: async (ctx, args): Promise<AnonymousWord> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    const key = requireKey(args.key);
    const word = requireWord(args.word);
    const existing = await findWord(ctx, key);
    if (existing === null) return await insertWord(ctx, key, word);
    if (!existing.deleted) return requireMatchingWord(existing, key, word);
    return await reactivateWord(ctx, existing, word);
  },
});

export const update = mutation({
  args: {
    ...SessionIdArg,
    key: v.string(),
    expectedRevision: v.number(),
    word: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<AnonymousWord> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    const key = requireKey(args.key);
    const existing = await requireActiveWord(ctx, key);
    requireExpectedRevision(existing.revision, args.expectedRevision);
    const word = args.word === undefined ? existing.word : requireWord(args.word);
    if (word === existing.word) return toWord(existing);
    return await applyWordUpdate(ctx, existing, word);
  },
});

/** Tombstone delete; the last active word of each kind is protected. */
export const deleteWord = mutation({
  args: { ...SessionIdArg, key: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<DeletedRow> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    const key = requireKey(args.key);
    const existing = await findWord(ctx, key);
    if (existing === null) throw referenceRowNotFound('Word not found');
    requireExpectedRevision(existing.revision, args.expectedRevision);
    if (existing.deleted) {
      return { id: existing.key, deleted: true, revision: existing.revision };
    }
    await requireAnotherActiveWord(ctx, existing.kind);
    const revision = existing.revision + 1;
    await ctx.db.patch('anonymousNameWords', existing._id, { deleted: true, revision });
    return { id: existing.key, deleted: true, revision };
  },
});

function requirePageSize(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > PAGE_MAX) {
    throw invalidReferenceInput('Invalid page size');
  }
  return value;
}

async function paginateActiveWords(
  ctx: QueryCtx,
  options: { numItems: number; cursor: string | null }
) {
  const rows = ctx.db
    .query('anonymousNameWords')
    .withIndex('by_active_key', (q) => q.eq('deleted', false))
    .order('asc');
  try {
    return await rows.paginate(options);
  } catch {
    throw invalidReferenceInput('Invalid page cursor');
  }
}

async function insertWord(ctx: MutationCtx, key: string, word: string): Promise<AnonymousWord> {
  const kind = kindOf(key);
  await assertWordAvailable(ctx, kind, word, { excludeId: null, checkCapacity: true });
  await ctx.db.insert('anonymousNameWords', { key, kind, word, revision: 1, deleted: false });
  return { id: key, kind, word, revision: 1 };
}

function requireMatchingWord(
  existing: Doc<'anonymousNameWords'>,
  key: string,
  word: string
): AnonymousWord {
  if (existing.word === word && existing.kind === kindOf(key)) {
    return toWord(existing); // idempotent repeat
  }
  throw wordKeyTaken(existing);
}

/**
 * A tombstone keeps its key *and* its word. Re-creating the key with any other word would put new
 * content behind a retired id, so it is refused exactly like an active key claimed by another word.
 */
async function reactivateWord(
  ctx: MutationCtx,
  existing: Doc<'anonymousNameWords'>,
  word: string
): Promise<AnonymousWord> {
  if (existing.word !== word) throw wordKeyTaken(existing);
  // The word matches the tombstone, so the case-folded duplicate check can only find another row.
  await assertWordAvailable(ctx, existing.kind, word, {
    excludeId: existing._id,
    checkCapacity: true,
  });
  const revision = existing.revision + 1;
  await ctx.db.patch('anonymousNameWords', existing._id, { deleted: false, revision });
  return { id: existing.key, kind: existing.kind, word: existing.word, revision };
}

/** The one coded failure for a key another word already claims, live or tombstoned. */
function wordKeyTaken(existing: Doc<'anonymousNameWords'>) {
  return new ConvexError({
    code: 'CONFLICT',
    message: 'Word key is already taken',
    currentRevision: existing.revision,
  });
}

async function requireActiveWord(ctx: QueryCtx | MutationCtx, key: string) {
  const existing = await findWord(ctx, key);
  if (existing === null || existing.deleted) throw referenceRowNotFound('Word not found');
  return existing;
}

async function applyWordUpdate(
  ctx: MutationCtx,
  existing: Doc<'anonymousNameWords'>,
  word: string
): Promise<AnonymousWord> {
  await assertWordAvailable(ctx, existing.kind, word, {
    excludeId: existing._id,
    checkCapacity: false,
  });
  const revision = existing.revision + 1;
  await ctx.db.patch('anonymousNameWords', existing._id, { word, revision });
  return { id: existing.key, kind: existing.kind, word, revision };
}

async function requireAnotherActiveWord(
  ctx: MutationCtx,
  kind: 'adjective' | 'noun'
): Promise<void> {
  const active = await activeWordsOfKind(ctx, kind);
  if (active.length <= 1) {
    throw referenceInUse('The last word of its kind cannot be deleted');
  }
}

function requireKey(value: string): string {
  if (!KEY_PATTERN.test(value)) throw invalidReferenceInput('Invalid word key');
  return value;
}

/** ASCII letters only, 1–24; casing is preserved exactly. */
function requireWord(value: string): string {
  if (!WORD_PATTERN.test(value)) throw invalidReferenceInput('Invalid word');
  return value;
}

function kindOf(key: string): 'adjective' | 'noun' {
  return key.startsWith('adjective:') ? 'adjective' : 'noun';
}

async function findWord(
  ctx: QueryCtx | MutationCtx,
  key: string
): Promise<Doc<'anonymousNameWords'> | null> {
  return await ctx.db
    .query('anonymousNameWords')
    .withIndex('by_key', (q) => q.eq('key', key))
    .first();
}

async function activeWordsOfKind(
  ctx: QueryCtx | MutationCtx,
  kind: 'adjective' | 'noun'
): Promise<Doc<'anonymousNameWords'>[]> {
  return await ctx.db
    .query('anonymousNameWords')
    .withIndex('by_kind_active', (q) => q.eq('kind', kind).eq('deleted', false))
    .take(MAX_ACTIVE_PER_KIND + 1);
}

/** Capacity and case-folded uniqueness within the active words of one kind. */
async function assertWordAvailable(
  ctx: QueryCtx | MutationCtx,
  kind: 'adjective' | 'noun',
  word: string,
  options: { excludeId: Id<'anonymousNameWords'> | null; checkCapacity: boolean }
): Promise<void> {
  const active = await activeWordsOfKind(ctx, kind);
  if (options.checkCapacity && active.length >= MAX_ACTIVE_PER_KIND) {
    throw invalidReferenceInput('Too many active words');
  }
  const others = active.filter((row) => row._id !== options.excludeId);
  if (others.some((row) => row.word.toLowerCase() === word.toLowerCase())) {
    throw new ConvexError({ code: 'CONFLICT', message: 'Word already exists for this kind' });
  }
}

function toWord(doc: Doc<'anonymousNameWords'>): AnonymousWord {
  return { id: doc.key, kind: doc.kind, word: doc.word, revision: doc.revision };
}
