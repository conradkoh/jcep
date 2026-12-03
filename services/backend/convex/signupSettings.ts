import { ConvexError, v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import {
  SETTINGS_READ_PERMISSION,
  SETTINGS_WRITE_PERMISSION,
} from '../application/auth/permissions';
import type { Signup } from '../application/referenceOperatorContracts';
import { isSignupMethod, normalizeSignupMethods, sameSignupMethods } from '../config/signupMethods';
import type { SignupMethod } from '../config/signupMethods';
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

const SIGNUP_KEY = 'signup' as const;

export const list = query({
  args: { ...SessionIdArg },
  handler: async (ctx, args): Promise<Signup[]> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    const rows = await ctx.db
      .query('signupSettings')
      .withIndex('by_key', (q) => q.eq('key', SIGNUP_KEY))
      .take(1);
    return rows.map(toSignup);
  },
});

export const show = query({
  args: { ...SessionIdArg, key: v.string() },
  handler: async (ctx, args): Promise<Signup | null> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    if (args.key !== SIGNUP_KEY) return null;
    const row = await findSignup(ctx);
    return row === null ? null : toSignup(row);
  },
});

export const create = mutation({
  args: {
    ...SessionIdArg,
    key: v.string(),
    // Validated in the handler: an unsupported token must reach the caller as a coded
    // INVALID_INPUT, not as a Convex argument error the CLI can only report as INTERNAL.
    allowedMethods: v.array(v.string()),
  },
  handler: async (ctx, args): Promise<Signup> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    requireSignupKey(args.key);
    const allowedMethods = requireMethods(args.allowedMethods);
    const existing = await findSignup(ctx);
    if (existing !== null) {
      if (sameSignupMethods(existing.allowedMethods, allowedMethods)) return toSignup(existing);
      throw new ConvexError({
        code: 'CONFLICT',
        message: 'Signup settings already exist',
        currentRevision: existing.revision,
      });
    }
    await ctx.db.insert('signupSettings', { key: SIGNUP_KEY, allowedMethods, revision: 1 });
    return { id: SIGNUP_KEY, allowedMethods, revision: 1 };
  },
});

export const update = mutation({
  args: {
    ...SessionIdArg,
    key: v.string(),
    expectedRevision: v.number(),
    // Validated in the handler, as with create.
    allowedMethods: v.array(v.string()),
  },
  handler: async (ctx, args): Promise<Signup> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    requireSignupKey(args.key);
    const existing = await findSignup(ctx);
    if (existing === null) throw referenceRowNotFound('Signup settings not found');
    requireExpectedRevision(existing.revision, args.expectedRevision);
    const allowedMethods = requireMethods(args.allowedMethods);
    if (sameSignupMethods(existing.allowedMethods, allowedMethods)) return toSignup(existing);
    const revision = existing.revision + 1;
    await ctx.db.patch('signupSettings', existing._id, { allowedMethods, revision });
    return { id: SIGNUP_KEY, allowedMethods, revision };
  },
});

/** The policy row is required: it cannot be deleted, and an empty array is a deliberate disable. */
export const deleteSignupSettings = mutation({
  args: { ...SessionIdArg, key: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<never> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    requireSignupKey(args.key);
    throw referenceInUse('The signup settings row is required');
  },
});

function requireSignupKey(value: string): typeof SIGNUP_KEY {
  if (value !== SIGNUP_KEY) throw invalidReferenceInput('Unknown signup settings key');
  return SIGNUP_KEY;
}

/** Accepts `[]` (deliberate disable) and rejects any token outside `self`/`invite`. */
function requireMethods(value: readonly string[]): SignupMethod[] {
  for (const method of value) {
    if (!isSignupMethod(method)) throw invalidReferenceInput('Unsupported signup method');
  }
  return normalizeSignupMethods(value as readonly SignupMethod[]);
}

async function findSignup(ctx: QueryCtx): Promise<Doc<'signupSettings'> | null> {
  return await ctx.db
    .query('signupSettings')
    .withIndex('by_key', (q) => q.eq('key', SIGNUP_KEY))
    .first();
}

function toSignup(doc: Doc<'signupSettings'>): Signup {
  return { id: SIGNUP_KEY, allowedMethods: doc.allowedMethods, revision: doc.revision };
}
