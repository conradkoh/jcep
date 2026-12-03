import { ConvexError, v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import { requireAuthenticatedPermission } from '../../application/auth';
import { directoryLabelKeys, isDirectoryLabelKey } from '../../application/auth/directoryContract';
import type {
  DirectoryLabelKey,
  EffectiveRole as EffectiveRoleKey,
} from '../../application/auth/directoryContract';
import {
  SETTINGS_READ_PERMISSION,
  SETTINGS_WRITE_PERMISSION,
} from '../../application/auth/permissions';
import type { DirectoryLabel } from '../../application/referenceOperatorContracts';
import { getAuthUser } from '../../modules/auth/session';
import type { Doc, Id } from '../_generated/dataModel';
import { mutation, query, type MutationCtx, type QueryCtx } from '../_generated/server';
import {
  invalidReferenceInput,
  referenceInUse,
  referenceRowNotFound,
  requireExpectedRevision,
  requireReferenceRead,
  requireReferenceWrite,
} from '../utils/referenceWrites';

/**
 * System User Role Management
 *
 * All functions are guarded by permission keys (not role-name checks):
 * - `listUsers`       requires `users:list`  (system admins hold this via systemAdminPermissions).
 * - `updateUserRoles` requires `users:write` (system admins hold this).
 *
 * Starter ships two built-in roles only (user, system_admin). JCEP fork extends
 * roleDefinitions and this UI with the jcep_admin preset.
 */

const USERS_LIST = 'users:list' as const;
const USERS_WRITE = 'users:write' as const;

/** Effective role preset — maps to the built-in starter roles plus the JCEP fork role */
export type EffectiveRole = EffectiveRoleKey;

export interface UserSummary {
  _id: Id<'users'>;
  name: string;
  email?: string;
  type: 'full' | 'anonymous';
  accessLevel: 'user' | 'system_admin';
  roleNames: string[];
  effectiveRole: EffectiveRole;
}

function toEffectiveRole(user: {
  accessLevel?: 'user' | 'system_admin';
  roleNames?: string[];
}): EffectiveRole {
  if (user.accessLevel === 'system_admin') return 'system_admin';
  if (user.roleNames?.includes('jcep_admin')) return 'jcep_admin';
  return 'standard_user';
}

function presetToStorage(effectiveRole: EffectiveRole): {
  accessLevel: 'user' | 'system_admin';
  roleNames?: string[];
} {
  switch (effectiveRole) {
    case 'system_admin':
      return { accessLevel: 'system_admin', roleNames: undefined };
    case 'jcep_admin':
      return { accessLevel: 'user', roleNames: ['jcep_admin'] };
    case 'standard_user':
      return { accessLevel: 'user', roleNames: ['user'] };
  }
}

/**
 * Last-admin guard: blocks demoting the sole system administrator.
 * Passing a non-demotion preset is a no-op.
 */
async function assertNotLastSystemAdmin(
  ctx: MutationCtx,
  target: Doc<'users'>,
  effectiveRole: EffectiveRole
): Promise<void> {
  if (target.accessLevel !== 'system_admin' || effectiveRole === 'system_admin') {
    return;
  }
  const adminCount = (await ctx.db.query('users').collect()).filter(
    (u) => u.accessLevel === 'system_admin'
  ).length;
  if (adminCount <= 1) {
    throw new ConvexError({
      code: 'FORBIDDEN',
      message: 'Cannot remove the last system administrator',
    });
  }
}

/**
 * Lists all users (including anonymous) with their effective role.
 * Permission: `users:list` — system admins only in the starter; forks may grant via custom roles.
 */
export const listUsers = query({
  args: { ...SessionIdArg },
  handler: async (ctx, args): Promise<UserSummary[]> => {
    const actor = await getAuthUser(ctx, args);
    requireAuthenticatedPermission(actor, USERS_LIST, {
      unauthorizedMessage: 'You must be logged in to list users',
    });

    const users = await ctx.db.query('users').collect();

    return users
      .map((user) => ({
        _id: user._id,
        name: user.name,
        email: user.type === 'full' ? user.email : undefined,
        type: user.type,
        accessLevel: user.accessLevel ?? 'user',
        roleNames: user.roleNames ?? [],
        effectiveRole: toEffectiveRole(user),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

/**
 * Assigns an effective role preset to a user.
 * Permission: `users:write` — system admins hold this.
 */
export const updateUserRoles = mutation({
  args: {
    userId: v.id('users'),
    effectiveRole: v.union(
      v.literal('standard_user'),
      v.literal('jcep_admin'),
      v.literal('system_admin')
    ),
    ...SessionIdArg,
  },
  handler: async (ctx, args) => {
    const actor = await getAuthUser(ctx, args);
    requireAuthenticatedPermission(actor, USERS_WRITE, {
      unauthorizedMessage: 'You must be logged in to update user roles',
    });

    const target = await ctx.db.get('users', args.userId);
    if (!target) {
      throw new ConvexError({ code: 'NOT_FOUND', message: 'User not found' });
    }

    await assertNotLastSystemAdmin(ctx, target, args.effectiveRole);
    // Clearing roleNames (undefined) on system_admin promotion matches the migrations unset pattern.
    await ctx.db.patch('users', args.userId, presetToStorage(args.effectiveRole));
  },
});

const MAX_CONFIG_ROWS = 16;
const MAX_LABEL_LENGTH = 128;

/** Complete catalogue read: presets first, then user types, bounded. */
export const listDirectoryLabels = query({
  args: { ...SessionIdArg },
  handler: async (ctx, args): Promise<DirectoryLabel[]> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    const rows = await ctx.db.query('userDirectoryLabels').take(MAX_CONFIG_ROWS);
    return rows
      .sort((left, right) => keyOrder(left.key) - keyOrder(right.key))
      .map(toDirectoryLabel);
  },
});

export const getDirectoryLabel = query({
  args: { ...SessionIdArg, key: v.string() },
  handler: async (ctx, args): Promise<DirectoryLabel | null> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    const row = await findLabel(ctx, args.key);
    return row === null ? null : toDirectoryLabel(row);
  },
});

export const createDirectoryLabel = mutation({
  args: { ...SessionIdArg, key: v.string(), label: v.string() },
  handler: async (ctx, args): Promise<DirectoryLabel> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    const key = requireDirectoryKey(args.key);
    const label = validateLabel(args.label);
    const existing = await findLabel(ctx, key);
    if (existing !== null) {
      if (existing.label === label) return toDirectoryLabel(existing);
      throw new ConvexError({
        code: 'CONFLICT',
        message: 'Directory label already exists',
        currentRevision: existing.revision,
      });
    }
    await ctx.db.insert('userDirectoryLabels', { key, label, revision: 1 });
    return { id: key, label, revision: 1 };
  },
});

export const updateDirectoryLabel = mutation({
  args: { ...SessionIdArg, key: v.string(), expectedRevision: v.number(), label: v.string() },
  handler: async (ctx, args): Promise<DirectoryLabel> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    const key = requireDirectoryKey(args.key);
    const existing = await findLabel(ctx, key);
    if (existing === null) throw referenceRowNotFound('Directory label not found');
    requireExpectedRevision(existing.revision, args.expectedRevision);
    const label = validateLabel(args.label);
    if (label === existing.label) return toDirectoryLabel(existing);
    const revision = existing.revision + 1;
    await ctx.db.patch('userDirectoryLabels', existing._id, { label, revision });
    return { id: existing.key, label, revision };
  },
});

/** Every directory key is required, so no label row can be deleted. */
export const deleteDirectoryLabel = mutation({
  args: { ...SessionIdArg, key: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<never> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    requireDirectoryKey(args.key);
    throw referenceInUse('Directory labels are required');
  },
});

function keyOrder(key: DirectoryLabelKey): number {
  return directoryLabelKeys.indexOf(key);
}

function requireDirectoryKey(value: string): DirectoryLabelKey {
  if (!isDirectoryLabelKey(value)) throw invalidReferenceInput('Unknown directory key');
  return value;
}

function validateLabel(value: string): string {
  const label = value.trim();
  if (label === '' || Array.from(label).length > MAX_LABEL_LENGTH) {
    throw invalidReferenceInput('Invalid label');
  }
  return label;
}

async function findLabel(
  ctx: QueryCtx | MutationCtx,
  key: string
): Promise<Doc<'userDirectoryLabels'> | null> {
  return await ctx.db
    .query('userDirectoryLabels')
    .withIndex('by_key', (q) => q.eq('key', key as DirectoryLabelKey))
    .first();
}

function toDirectoryLabel(doc: Doc<'userDirectoryLabels'>): DirectoryLabel {
  return { id: doc.key, label: doc.label, revision: doc.revision };
}
