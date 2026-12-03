import { ConvexError, v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import {
  SETTINGS_READ_PERMISSION,
  SETTINGS_WRITE_PERMISSION,
} from '../application/auth/permissions';
import type { Ready } from '../application/ready';
import type { Schedule } from '../application/referenceOperatorContracts';
import type { Doc } from './_generated/dataModel';
import type { QueryCtx } from './_generated/server';
import { mutation, query } from './_generated/server';
import {
  invalidReferenceInput,
  referenceInUse,
  referenceRowNotFound,
  requireExpectedRevision,
  requireReferenceRead,
  requireReferenceWrite,
} from './utils/referenceWrites';
import { getAuthUser } from '../modules/auth/getAuthUser';

const SCHEDULE_KEY = 'schedule' as const;
const MAX_URL_LENGTH = 2048;
const MAX_TITLE_LENGTH = 160;
const MAX_DESCRIPTION_LENGTH = 512;

export const list = query({
  args: { ...SessionIdArg },
  handler: async (ctx, args): Promise<Schedule[]> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    const rows = await ctx.db
      .query('programmeSchedule')
      .withIndex('by_key', (q) => q.eq('key', SCHEDULE_KEY))
      .take(1);
    return rows.map(toSchedule);
  },
});

export const show = query({
  args: { ...SessionIdArg, key: v.string() },
  handler: async (ctx, args): Promise<Schedule | null> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    if (args.key !== SCHEDULE_KEY) return null;
    const row = await findSchedule(ctx);
    return row === null ? null : toSchedule(row);
  },
});

/**
 * The Quick Links schedule card (design A12/A13). Any authenticated dashboard user may read the
 * three presentation fields; the revision stays operator-only. A missing singleton row is a typed
 * readiness failure, never a fabricated link.
 */
export const getDashboardSchedule = query({
  args: { ...SessionIdArg },
  handler: async (
    ctx,
    args
  ): Promise<Ready<{ url: string; title: string; description: string }>> => {
    await getAuthUser(ctx, args);
    const row = await findSchedule(ctx);
    if (row === null) return { ready: false, code: 'CONFIG_NOT_READY' };
    return { ready: true, value: { url: row.url, title: row.title, description: row.description } };
  },
});

export const create = mutation({
  args: {
    ...SessionIdArg,
    key: v.string(),
    url: v.string(),
    title: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args): Promise<Schedule> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    requireScheduleKey(args.key);
    const url = validateUrl(args.url);
    const title = validateTitle(args.title);
    const description = validateDescription(args.description);
    const existing = await findSchedule(ctx);
    if (existing !== null) {
      if (matchesSchedule(existing, { url, title, description })) {
        return toSchedule(existing);
      }
      throw new ConvexError({
        code: 'CONFLICT',
        message: 'Programme schedule already exists',
        currentRevision: existing.revision,
      });
    }
    await ctx.db.insert('programmeSchedule', {
      key: SCHEDULE_KEY,
      url,
      title,
      description,
      revision: 1,
    });
    return { id: SCHEDULE_KEY, url, title, description, revision: 1 };
  },
});

export const update = mutation({
  args: {
    ...SessionIdArg,
    key: v.string(),
    expectedRevision: v.number(),
    url: v.optional(v.string()),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Schedule> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    requireScheduleKey(args.key);
    const existing = await findSchedule(ctx);
    if (existing === null) throw referenceRowNotFound('Programme schedule not found');
    requireExpectedRevision(existing.revision, args.expectedRevision);
    const next = resolveSchedulePatch(existing, args);
    if (matchesSchedule(existing, next)) {
      return toSchedule(existing);
    }
    const revision = existing.revision + 1;
    await ctx.db.patch('programmeSchedule', existing._id, { ...next, revision });
    return { id: SCHEDULE_KEY, ...next, revision };
  },
});

export const deleteSchedule = mutation({
  args: { ...SessionIdArg, key: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<never> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    requireScheduleKey(args.key);
    throw referenceInUse('The programme schedule row is required');
  },
});

function requireScheduleKey(value: string): typeof SCHEDULE_KEY {
  if (value !== SCHEDULE_KEY) throw invalidReferenceInput('Unknown schedule key');
  return SCHEDULE_KEY;
}

/** Absolute HTTPS URL, no credentials, at most 2048 characters. Stored verbatim. */
function validateUrl(value: string): string {
  const url = value.trim();
  if (url.length === 0 || url.length > MAX_URL_LENGTH) {
    throw invalidReferenceInput('Invalid schedule URL');
  }
  requireHttpsUrl(url);
  return url;
}

function requireHttpsUrl(url: string): void {
  const parsed = parseUrl(url);
  if (parsed.protocol !== 'https:') throw invalidReferenceInput('Schedule URL must use https');
  requireNoCredentials(parsed);
}

function parseUrl(url: string): URL {
  try {
    return new URL(url);
  } catch {
    throw invalidReferenceInput('Invalid schedule URL');
  }
}

function requireNoCredentials(parsed: URL): void {
  if (parsed.username !== '' || parsed.password !== '') {
    throw invalidReferenceInput('Invalid schedule URL');
  }
}

function validateTitle(value: string): string {
  const title = value.trim();
  if (title === '' || Array.from(title).length > MAX_TITLE_LENGTH) {
    throw invalidReferenceInput('Invalid schedule title');
  }
  return title;
}

function validateDescription(value: string): string {
  const description = value.trim();
  if (description === '' || Array.from(description).length > MAX_DESCRIPTION_LENGTH) {
    throw invalidReferenceInput('Invalid schedule description');
  }
  return description;
}

/** Omitted fields keep the current value. */
function resolveSchedulePatch(
  existing: Doc<'programmeSchedule'>,
  patch: { url?: string; title?: string; description?: string }
): { url: string; title: string; description: string } {
  return {
    url: patch.url === undefined ? existing.url : validateUrl(patch.url),
    title: patch.title === undefined ? existing.title : validateTitle(patch.title),
    description:
      patch.description === undefined
        ? existing.description
        : validateDescription(patch.description),
  };
}

function matchesSchedule(
  existing: { url: string; title: string; description: string },
  values: { url: string; title: string; description: string }
): boolean {
  return (
    existing.url === values.url &&
    existing.title === values.title &&
    existing.description === values.description
  );
}

async function findSchedule(ctx: QueryCtx): Promise<Doc<'programmeSchedule'> | null> {
  return await ctx.db
    .query('programmeSchedule')
    .withIndex('by_key', (q) => q.eq('key', SCHEDULE_KEY))
    .first();
}

function toSchedule(doc: Doc<'programmeSchedule'>): Schedule {
  return {
    id: SCHEDULE_KEY,
    url: doc.url,
    title: doc.title,
    description: doc.description,
    revision: doc.revision,
  };
}
