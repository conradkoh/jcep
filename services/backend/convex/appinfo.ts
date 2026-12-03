import { ConvexError, v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import {
  SETTINGS_READ_PERMISSION,
  SETTINGS_WRITE_PERMISSION,
} from '../application/auth/permissions';
import type { AppVersion } from '../application/referenceOperatorContracts';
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

// Public interfaces and types
export interface AppInfo {
  version: string;
  googleAuthAvailable: boolean;
  googleAuthDetails: GoogleAuthDetails;
}

export interface GoogleAuthDetails {
  isConfiguredInDatabase: boolean;
  isEnabled: boolean;
  hasClientId: boolean;
  hasClientSecret: boolean;
}

// Internal types
interface _GoogleAuthConfig {
  clientId?: string;
  clientSecret?: string;
  enabled?: boolean;
}

/**
 * Gets application information including version and authentication configuration.
 * Provides frontend components with app metadata and Google Auth availability status.
 */
export const get = query({
  args: {},
  handler: async (ctx, _args): Promise<AppInfo> => {
    const appInfo = await ctx.db.query('appInfo').first();

    // Get Google Auth configuration from database
    const googleAuthConfig = await ctx.db
      .query('auth_providerConfigs')
      .withIndex('by_type', (q) => q.eq('type', 'google'))
      .first();

    // Compute configuration status
    const googleAuthDetails = _computeGoogleAuthDetails(googleAuthConfig);

    return {
      version: appInfo?.latestVersion || '1.0.0',
      googleAuthAvailable: googleAuthDetails.isConfiguredInDatabase && googleAuthDetails.isEnabled,
      googleAuthDetails,
    };
  },
});

const VERSION_KEY = 'version' as const;
const MAX_VERSION_LENGTH = 64;

export const listVersion = query({
  args: { ...SessionIdArg },
  handler: async (ctx, args): Promise<AppVersion[]> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    const rows = await ctx.db
      .query('appInfo')
      .withIndex('by_key', (q) => q.eq('key', VERSION_KEY))
      .take(1);
    return rows.map(toAppVersion);
  },
});

export const getVersionForOperator = query({
  args: { ...SessionIdArg, id: v.string() },
  handler: async (ctx, args): Promise<AppVersion | null> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    if (args.id !== VERSION_KEY) return null;
    const row = await findVersion(ctx);
    return row === null ? null : toAppVersion(row);
  },
});

export const createVersion = mutation({
  args: { ...SessionIdArg, id: v.string(), version: v.string() },
  handler: async (ctx, args): Promise<AppVersion> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    requireVersionKey(args.id);
    const version = validateVersion(args.version);
    const existing = await findVersion(ctx);
    if (existing !== null) {
      if (existing.latestVersion === version) return toAppVersion(existing);
      throw new ConvexError({
        code: 'CONFLICT',
        message: 'App version already exists',
        currentRevision: existing.revision ?? 1,
      });
    }
    await ctx.db.insert('appInfo', { key: VERSION_KEY, latestVersion: version, revision: 1 });
    return { id: VERSION_KEY, version, revision: 1 };
  },
});

export const updateVersion = mutation({
  args: { ...SessionIdArg, id: v.string(), expectedRevision: v.number(), version: v.string() },
  handler: async (ctx, args): Promise<AppVersion> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    requireVersionKey(args.id);
    const existing = await findVersion(ctx);
    if (existing === null) throw referenceRowNotFound('App version not found');
    requireExpectedRevision(existing.revision ?? 1, args.expectedRevision);
    const version = validateVersion(args.version);
    if (existing.latestVersion === version) return toAppVersion(existing);
    const revision = (existing.revision ?? 1) + 1;
    await ctx.db.patch('appInfo', existing._id, { latestVersion: version, revision });
    return { id: VERSION_KEY, version, revision };
  },
});

export const deleteVersion = mutation({
  args: { ...SessionIdArg, id: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<never> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    requireVersionKey(args.id);
    throw referenceInUse('The app version row is required');
  },
});

function requireVersionKey(value: string): typeof VERSION_KEY {
  if (value !== VERSION_KEY) throw invalidReferenceInput('Unknown version key');
  return VERSION_KEY;
}

function validateVersion(value: string): string {
  const version = value.trim();
  if (version === '' || Array.from(version).length > MAX_VERSION_LENGTH) {
    throw invalidReferenceInput('Invalid version');
  }
  return version;
}

async function findVersion(ctx: QueryCtx): Promise<Doc<'appInfo'> | null> {
  return await ctx.db
    .query('appInfo')
    .withIndex('by_key', (q) => q.eq('key', VERSION_KEY))
    .first();
}

function toAppVersion(doc: Doc<'appInfo'>): AppVersion {
  return { id: 'version', version: doc.latestVersion, revision: doc.revision ?? 1 };
}

// Internal helper functions
/**
 * Computes Google Auth configuration details from database config.
 */
function _computeGoogleAuthDetails(googleAuthConfig: _GoogleAuthConfig | null): GoogleAuthDetails {
  const isConfiguredInDatabase = !!(googleAuthConfig?.clientId && googleAuthConfig?.clientSecret);
  const isEnabled = googleAuthConfig?.enabled || false;

  return {
    isConfiguredInDatabase,
    isEnabled,
    hasClientId: !!googleAuthConfig?.clientId,
    hasClientSecret: !!googleAuthConfig?.clientSecret,
  };
}
