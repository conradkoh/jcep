import { Migrations } from '@convex-dev/migrations';
import type { MigrationFunctionReference, MigrationStatus } from '@convex-dev/migrations';
import { getFunctionName } from 'convex/server';

import { components, internal } from './_generated/api.js';
import type { DataModel } from './_generated/dataModel.js';
import { internalMutation, internalQuery } from './_generated/server.js';
import type { MutationCtx } from './_generated/server.js';
import {
  candidateSeedCountsByBirthYear,
  candidateSeedRows,
  REFERENCE_SEED_KEY,
  SEED_GROUPS,
  type SeedGroup,
} from './migrationData/auditedDataV1.js';

export const migrations = new Migrations<DataModel>(components.migrations);

/**
 * General-purpose runner to execute any migration by name.
 * Usage: npx convex run migrations:run '{fn: "migrations:myMigration"}'
 */
export const run = migrations.runner();

// ========================================
// Migration Definitions
// ========================================

/**
 * Migration: Remove deprecated session expiration fields.
 * Sets `expiresAt` and `expiresAtLabel` to undefined on all sessions.
 */
export const unsetSessionExpiration = migrations.define({
  table: 'sessions',
  migrateOne: async (_ctx, session) => {
    if (session.expiresAt !== undefined || session.expiresAtLabel !== undefined) {
      return {
        expiresAt: undefined,
        expiresAtLabel: undefined,
      };
    }
  },
});

/**
 * Migration: Set default access level for users.
 * Sets `accessLevel` to 'user' for all users where it is undefined.
 */
export const setUserAccessLevelDefault = migrations.define({
  table: 'users',
  migrateOne: async (_ctx, user) => {
    if (user.accessLevel === undefined) {
      return {
        accessLevel: 'user' as const,
      };
    }
  },
});

/**
 * Migration: Backfill roleNames from legacy accessLevel.
 * system_admin → ['system_admin'], all others → ['user'].
 */
export const backfillUserRoleNames = migrations.define({
  table: 'users',
  migrateOne: async (_ctx, user) => {
    if (user.roleNames !== undefined) {
      return;
    }
    const roleNames =
      user.accessLevel === 'system_admin' ? (['system_admin'] as const) : (['user'] as const);
    return { roleNames: [...roleNames] };
  },
});

/**
 * Migration: Strip legacy `manager` role from roleNames.
 * Starter now ships only `user` and `system_admin`; forks add custom roles.
 */
export const stripManagerRoleNames = migrations.define({
  table: 'users',
  migrateOne: async (_ctx, user) => {
    if (!user.roleNames?.includes('manager')) {
      return;
    }
    const filtered = user.roleNames.filter((role) => role !== 'manager');
    return { roleNames: filtered.length > 0 ? filtered : ['user'] };
  },
});

/**
 * Migration: Backfill rotationNumber from rotationQuarter on review forms.
 * Copies the deprecated rotationQuarter value into rotationNumber when missing.
 */
export const backfillReviewFormRotationNumber = migrations.define({
  table: 'reviewForms',
  migrateOne: async (_ctx, form) => {
    if (form.rotationNumber === undefined) {
      return {
        rotationNumber: form.rotationQuarter,
      };
    }
  },
});

/**
 * Migration: Verify all review forms have rotationNumber populated.
 * Safety net after backfillReviewFormRotationNumber — backfills from rotationQuarter
 * if still missing, throws if neither field is set.
 */
export const verifyReviewFormRotationNumber = migrations.define({
  table: 'reviewForms',
  migrateOne: async (_ctx, form) => {
    if (form.rotationNumber === undefined) {
      if (form.rotationQuarter === undefined) {
        throw new Error(
          `Review form ${form._id} is missing both rotationNumber and rotationQuarter`
        );
      }
      return { rotationNumber: form.rotationQuarter };
    }
  },
});

// ========================================
// Batch Runners
// ========================================

/**
 * Run all migrations in order.
 * Usage: npx convex run migrations:runAll
 */
/**
 * Migration: Clear buddyUserId on admin-generated rotation forms where the
 * admin was incorrectly assigned as buddy (buddy is text-only).
 * Heuristic: rotationParticipantId is set (admin flow) AND buddyUserId === createdBy.
 */
export const clearMisassignedBuddyOnReviewForms = migrations.define({
  table: 'reviewForms',
  migrateOne: async (_ctx, form) => {
    if (
      form.rotationParticipantId !== undefined &&
      form.buddyUserId !== null &&
      form.buddyUserId === form.createdBy
    ) {
      return { buddyUserId: null };
    }
  },
});

// ========================================
// Reference data bootstrap
// ========================================

/** Idempotent first row for an otherwise empty new table; must run before `runAll`. */
export const ensureReferenceSeedAnchor = internalMutation({
  args: {},
  handler: async (ctx) => {
    const existing = await ctx.db
      .query('referenceDataBootstrap')
      .withIndex('by_key', (q) => q.eq('key', REFERENCE_SEED_KEY))
      .first();
    if (existing !== null) return null;
    await ctx.db.insert('referenceDataBootstrap', {
      key: REFERENCE_SEED_KEY,
      completed: [],
    });
    return null;
  },
});

/**
 * Seeds every audited candidate in one transaction. The anchor marker makes the group a no-op on a
 * rerun, so operator edits and deletions made after seeding survive both a rerun and a reset.
 */
export const seedCandidates = migrations.define({
  table: 'referenceDataBootstrap',
  batchSize: 1,
  migrateOne: async (ctx, anchor) => {
    if (anchor.key !== REFERENCE_SEED_KEY) return;
    if (anchor.completed.includes('candidates')) return;
    await seedCandidateGroup(ctx);
    return { completed: [...anchor.completed, 'candidates'] };
  },
});

export const SEED_GROUP_MIGRATIONS: Record<SeedGroup, MigrationFunctionReference> = {
  candidates: internal.migrations.seedCandidates,
};

export const getReferenceSeedStatus = internalQuery({
  args: {},
  handler: async (
    ctx
  ): Promise<{ completed: SeedGroup[]; pending: SeedGroup[]; failed: SeedGroup[] }> => {
    const anchor = await ctx.db
      .query('referenceDataBootstrap')
      .withIndex('by_key', (q) => q.eq('key', REFERENCE_SEED_KEY))
      .first();
    const completed = SEED_GROUPS.filter((group) => anchor?.completed.includes(group) ?? false);
    const statuses = await migrations.getStatus(ctx, {
      migrations: SEED_GROUPS.map((group) => SEED_GROUP_MIGRATIONS[group]),
    });
    const stateByName = new Map<string, MigrationStatus['state']>(
      statuses.map((status): [string, MigrationStatus['state']] => [status.name, status.state])
    );
    const failed = SEED_GROUPS.filter((group) => {
      const name = getFunctionName(SEED_GROUP_MIGRATIONS[group]);
      const state = stateByName.get(name);
      return state === 'failed' || state === 'canceled';
    });
    const pending = SEED_GROUPS.filter((group) => !completed.includes(group));
    return { completed, pending, failed };
  },
});

/** Accepts matching baseline rows, inserts missing ones, fails on anything else. Runs atomically. */
// fallow-ignore-next-line complexity
async function seedCandidateGroup(ctx: MutationCtx): Promise<void> {
  for (const row of candidateSeedRows) {
    const existing = await ctx.db
      .query('programmeCandidates')
      .withIndex('by_candidate_id', (q) => q.eq('candidateId', row.candidateId))
      .first();
    if (existing === null) {
      await ctx.db.insert('programmeCandidates', {
        candidateId: row.candidateId,
        fullName: row.fullName,
        birthYear: row.birthYear,
        revision: 1,
        deleted: false,
      });
      continue;
    }
    if (
      existing.fullName !== row.fullName ||
      existing.birthYear !== row.birthYear ||
      existing.deleted
    ) {
      throw new Error(`Reference seed conflict for ${row.candidateId}`);
    }
  }
  // Nothing outside the frozen snapshot may exist before the group completes.
  const seeded = await ctx.db.query('programmeCandidates').take(candidateSeedRows.length + 1);
  if (seeded.length !== candidateSeedRows.length) {
    throw new Error('Reference seed found unexpected candidate rows');
  }
  for (const [birthYear, expectedCount] of candidateSeedCountsByBirthYear) {
    const existing = await ctx.db
      .query('programmeCandidateBatches')
      .withIndex('by_birth_year', (q) => q.eq('birthYear', birthYear))
      .first();
    if (existing === null) {
      await ctx.db.insert('programmeCandidateBatches', {
        birthYear,
        activeCount: expectedCount,
      });
      continue;
    }
    if (existing.activeCount !== expectedCount) {
      throw new Error(`Reference seed count conflict for birth year ${birthYear}`);
    }
  }
}

export const runAll = migrations.runner([
  internal.migrations.unsetSessionExpiration,
  internal.migrations.setUserAccessLevelDefault,
  internal.migrations.backfillUserRoleNames,
  internal.migrations.stripManagerRoleNames,
  internal.migrations.backfillReviewFormRotationNumber,
  internal.migrations.verifyReviewFormRotationNumber,
  internal.migrations.clearMisassignedBuddyOnReviewForms,
  internal.migrations.seedCandidates,
]);
