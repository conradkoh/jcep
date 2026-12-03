import { Migrations } from '@convex-dev/migrations';
import type { MigrationFunctionReference, MigrationStatus } from '@convex-dev/migrations';
import { getFunctionName } from 'convex/server';

import { sameSignupMethods } from '../config/signupMethods';
import { components, internal } from './_generated/api.js';
import type { DataModel, Doc } from './_generated/dataModel.js';
import { internalMutation, internalQuery } from './_generated/server.js';
import type { MutationCtx } from './_generated/server.js';
import {
  ageGroupOptionSeedRows,
  anonymousNameWordSeedRows,
  candidateSeedCountsByBirthYear,
  candidateSeedRows,
  directoryLabelSeedRows,
  FALLBACK_APP_VERSION,
  programmeApplicationContentSeed,
  programmeScheduleSeed,
  REFERENCE_SEED_KEY,
  reviewQuestionBankSeed,
  SEED_GROUPS,
  signupSettingsSeedMethods,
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

export const seedAgeGroupOptions = migrations.define({
  table: 'referenceDataBootstrap',
  batchSize: 1,
  migrateOne: async (ctx, anchor) => {
    if (anchor.key !== REFERENCE_SEED_KEY) return;
    if (anchor.completed.includes('age-groups')) return;
    await seedAgeGroupOptionGroup(ctx);
    return { completed: [...anchor.completed, 'age-groups'] };
  },
});

export const seedDirectoryLabels = migrations.define({
  table: 'referenceDataBootstrap',
  batchSize: 1,
  migrateOne: async (ctx, anchor) => {
    if (anchor.key !== REFERENCE_SEED_KEY) return;
    if (anchor.completed.includes('directory-labels')) return;
    await seedDirectoryLabelGroup(ctx);
    return { completed: [...anchor.completed, 'directory-labels'] };
  },
});

export const seedAnonymousNameWords = migrations.define({
  table: 'referenceDataBootstrap',
  batchSize: 1,
  migrateOne: async (ctx, anchor) => {
    if (anchor.key !== REFERENCE_SEED_KEY) return;
    if (anchor.completed.includes('anonymous-name-words')) return;
    await seedAnonymousNameWordGroup(ctx);
    return { completed: [...anchor.completed, 'anonymous-name-words'] };
  },
});

export const seedSignupSettings = migrations.define({
  table: 'referenceDataBootstrap',
  batchSize: 1,
  migrateOne: async (ctx, anchor) => {
    if (anchor.key !== REFERENCE_SEED_KEY) return;
    if (anchor.completed.includes('signup-settings')) return;
    await seedSignupSettingsGroup(ctx);
    return { completed: [...anchor.completed, 'signup-settings'] };
  },
});

export const seedProgrammeSchedule = migrations.define({
  table: 'referenceDataBootstrap',
  batchSize: 1,
  migrateOne: async (ctx, anchor) => {
    if (anchor.key !== REFERENCE_SEED_KEY) return;
    if (anchor.completed.includes('programme-schedule')) return;
    await seedProgrammeScheduleGroup(ctx);
    return { completed: [...anchor.completed, 'programme-schedule'] };
  },
});

export const seedAppVersion = migrations.define({
  table: 'referenceDataBootstrap',
  batchSize: 1,
  migrateOne: async (ctx, anchor) => {
    if (anchor.key !== REFERENCE_SEED_KEY) return;
    if (anchor.completed.includes('app-version')) return;
    await seedAppVersionGroup(ctx);
    return { completed: [...anchor.completed, 'app-version'] };
  },
});

export const seedReviewQuestionBanks = migrations.define({
  table: 'referenceDataBootstrap',
  batchSize: 1,
  migrateOne: async (ctx, anchor) => {
    if (anchor.key !== REFERENCE_SEED_KEY) return;
    if (anchor.completed.includes('review-questions')) return;
    await seedReviewQuestionBankGroup(ctx);
    return { completed: [...anchor.completed, 'review-questions'] };
  },
});

export const seedProgrammeContent = migrations.define({
  table: 'referenceDataBootstrap',
  batchSize: 1,
  migrateOne: async (ctx, anchor) => {
    if (anchor.key !== REFERENCE_SEED_KEY) return;
    if (anchor.completed.includes('programme-content')) return;
    await seedProgrammeContentGroup(ctx);
    return { completed: [...anchor.completed, 'programme-content'] };
  },
});

export const SEED_GROUP_MIGRATIONS: Record<SeedGroup, MigrationFunctionReference> = {
  candidates: internal.migrations.seedCandidates,
  'age-groups': internal.migrations.seedAgeGroupOptions,
  'directory-labels': internal.migrations.seedDirectoryLabels,
  'anonymous-name-words': internal.migrations.seedAnonymousNameWords,
  'signup-settings': internal.migrations.seedSignupSettings,
  'programme-schedule': internal.migrations.seedProgrammeSchedule,
  'app-version': internal.migrations.seedAppVersion,
  'review-questions': internal.migrations.seedReviewQuestionBanks,
  'programme-content': internal.migrations.seedProgrammeContent,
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

/** Seed one fixed catalogue atomically; matching rows are accepted and anything else fails. */
async function seedAgeGroupOptionGroup(ctx: MutationCtx): Promise<void> {
  for (const row of ageGroupOptionSeedRows) {
    await seedAgeGroupOptionRow(ctx, row);
  }
  const seeded = await ctx.db.query('ageGroupOptions').take(ageGroupOptionSeedRows.length + 1);
  if (seeded.length !== ageGroupOptionSeedRows.length) {
    throw new Error('Reference seed found unexpected age group rows');
  }
}

async function seedAgeGroupOptionRow(
  ctx: MutationCtx,
  row: (typeof ageGroupOptionSeedRows)[number]
): Promise<void> {
  const existing = await ctx.db
    .query('ageGroupOptions')
    .withIndex('by_code', (q) => q.eq('code', row.code))
    .first();
  if (existing === null) {
    await ctx.db.insert('ageGroupOptions', {
      code: row.code,
      reviewLabel: row.reviewLabel,
      applicationDescriptionOverride: row.applicationDescriptionOverride ?? undefined,
      revision: 1,
    });
    return;
  }
  if (!matchesAgeGroupOption(existing, row)) {
    throw new Error(`Reference seed conflict for age group ${row.code}`);
  }
}

function matchesAgeGroupOption(
  existing: { reviewLabel: string; applicationDescriptionOverride?: string },
  row: (typeof ageGroupOptionSeedRows)[number]
): boolean {
  return (
    existing.reviewLabel === row.reviewLabel &&
    (existing.applicationDescriptionOverride ?? null) === row.applicationDescriptionOverride
  );
}

/** Seed one fixed catalogue atomically; matching rows are accepted and anything else fails. */
async function seedDirectoryLabelGroup(ctx: MutationCtx): Promise<void> {
  for (const row of directoryLabelSeedRows) {
    await seedDirectoryLabelRow(ctx, row);
  }
  const seeded = await ctx.db.query('userDirectoryLabels').take(directoryLabelSeedRows.length + 1);
  if (seeded.length !== directoryLabelSeedRows.length) {
    throw new Error('Reference seed found unexpected directory label rows');
  }
}

async function seedDirectoryLabelRow(
  ctx: MutationCtx,
  row: (typeof directoryLabelSeedRows)[number]
): Promise<void> {
  const existing = await ctx.db
    .query('userDirectoryLabels')
    .withIndex('by_key', (q) => q.eq('key', row.key))
    .first();
  if (existing === null) {
    await ctx.db.insert('userDirectoryLabels', { key: row.key, label: row.label, revision: 1 });
    return;
  }
  if (existing.label !== row.label) {
    throw new Error(`Reference seed conflict for directory label ${row.key}`);
  }
}

/** Seed one fixed lexicon atomically; matching rows are accepted and anything else fails. */
async function seedAnonymousNameWordGroup(ctx: MutationCtx): Promise<void> {
  for (const row of anonymousNameWordSeedRows) {
    await seedAnonymousNameWordRow(ctx, row);
  }
  const seeded = await ctx.db
    .query('anonymousNameWords')
    .take(anonymousNameWordSeedRows.length + 1);
  if (seeded.length !== anonymousNameWordSeedRows.length) {
    throw new Error('Reference seed found unexpected word rows');
  }
}

async function seedAnonymousNameWordRow(
  ctx: MutationCtx,
  row: (typeof anonymousNameWordSeedRows)[number]
): Promise<void> {
  const existing = await ctx.db
    .query('anonymousNameWords')
    .withIndex('by_key', (q) => q.eq('key', row.key))
    .first();
  if (existing === null) {
    await ctx.db.insert('anonymousNameWords', {
      key: row.key,
      kind: row.kind,
      word: row.word,
      revision: 1,
      deleted: false,
    });
    return;
  }
  if (!matchesAnonymousWord(existing, row)) {
    throw new Error(`Reference seed conflict for word ${row.key}`);
  }
}

function matchesAnonymousWord(
  existing: { kind: 'adjective' | 'noun'; word: string; deleted: boolean },
  row: (typeof anonymousNameWordSeedRows)[number]
): boolean {
  return existing.kind === row.kind && existing.word === row.word && !existing.deleted;
}

/** Seed the signup policy singleton; array order is not part of the comparison. */
async function seedSignupSettingsGroup(ctx: MutationCtx): Promise<void> {
  const existing = await ctx.db
    .query('signupSettings')
    .withIndex('by_key', (q) => q.eq('key', 'signup'))
    .first();
  if (existing === null) {
    await ctx.db.insert('signupSettings', {
      key: 'signup',
      allowedMethods: [...signupSettingsSeedMethods],
      revision: 1,
    });
  } else if (!sameSignupMethods(existing.allowedMethods, signupSettingsSeedMethods)) {
    throw new Error('Reference seed conflict for signup settings');
  }
  const seeded = await ctx.db
    .query('signupSettings')
    .withIndex('by_key', (q) => q.eq('key', 'signup'))
    .take(2);
  if (seeded.length !== 1) throw new Error('Reference seed found duplicate signup rows');
}

/** Seed the schedule singleton, preserving an operator-identical row. */
async function seedProgrammeScheduleGroup(ctx: MutationCtx): Promise<void> {
  const existing = await ctx.db
    .query('programmeSchedule')
    .withIndex('by_key', (q) => q.eq('key', programmeScheduleSeed.key))
    .first();
  if (existing === null) {
    await ctx.db.insert('programmeSchedule', {
      key: programmeScheduleSeed.key,
      url: programmeScheduleSeed.url,
      title: programmeScheduleSeed.title,
      description: programmeScheduleSeed.description,
      revision: 1,
    });
  } else if (!matchesProgrammeSchedule(existing)) {
    throw new Error('Reference seed conflict for programme schedule');
  }
  const seeded = await ctx.db
    .query('programmeSchedule')
    .withIndex('by_key', (q) => q.eq('key', programmeScheduleSeed.key))
    .take(2);
  if (seeded.length !== 1) throw new Error('Reference seed found duplicate schedule rows');
}

function matchesProgrammeSchedule(existing: {
  url: string;
  title: string;
  description: string;
}): boolean {
  return (
    existing.url === programmeScheduleSeed.url &&
    existing.title === programmeScheduleSeed.title &&
    existing.description === programmeScheduleSeed.description
  );
}

/**
 * Adopts the row the legacy `first()` lookup reads, so `appinfo.get` keeps returning the same
 * value. A keyed version row wins; other pre-existing rows keep their data and stay inert.
 */
async function seedAppVersionGroup(ctx: MutationCtx): Promise<void> {
  const keyed = await ctx.db
    .query('appInfo')
    .withIndex('by_key', (q) => q.eq('key', 'version'))
    .take(2);
  if (keyed.length > 1) throw new Error('Reference seed found duplicate app version rows');
  if (keyed.length === 1) {
    requireNonEmptyVersion(keyed[0]);
    return; // an effective version already exists: preserve it and the rest of the table
  }
  await adoptLegacyVersionRow(ctx);
}

function requireNonEmptyVersion(row: Doc<'appInfo'> | undefined): void {
  if ((row?.latestVersion ?? '').trim() === '') {
    throw new Error('Reference seed found an empty app version');
  }
}

/** Seed one published baseline prompt bank atomically; extra rows or other content fail. */
async function seedReviewQuestionBankGroup(ctx: MutationCtx): Promise<void> {
  const existing = await ctx.db
    .query('reviewQuestionBanks')
    .withIndex('by_schema_generation', (q) =>
      q
        .eq('schemaVersion', reviewQuestionBankSeed.schemaVersion)
        .eq('generation', reviewQuestionBankSeed.generation)
    )
    .first();
  if (existing === null) {
    await ctx.db.insert('reviewQuestionBanks', {
      schemaVersion: reviewQuestionBankSeed.schemaVersion,
      generation: reviewQuestionBankSeed.generation,
      state: 'published',
      revision: 1,
      content: reviewQuestionBankSeed.content,
    });
  } else if (
    existing.state !== 'published' ||
    !sameQuestionContent(existing.content, reviewQuestionBankSeed.content)
  ) {
    throw new Error('Reference seed conflict for review question bank');
  }
  const seeded = await ctx.db.query('reviewQuestionBanks').take(2);
  if (seeded.length !== 1) throw new Error('Reference seed found unexpected review bank rows');
}

function sameQuestionContent(
  left: Doc<'reviewQuestionBanks'>['content'],
  right: typeof reviewQuestionBankSeed.content
): boolean {
  return (
    left.buddyEvaluation.tasksParticipated === right.buddyEvaluation.tasksParticipated &&
    left.buddyEvaluation.strengths === right.buddyEvaluation.strengths &&
    left.buddyEvaluation.areasForImprovement === right.buddyEvaluation.areasForImprovement &&
    left.buddyEvaluation.wordsOfEncouragement === right.buddyEvaluation.wordsOfEncouragement &&
    left.jcReflection.activitiesParticipated === right.jcReflection.activitiesParticipated &&
    left.jcReflection.learningsFromJCEP === right.jcReflection.learningsFromJCEP &&
    left.jcReflection.whatToDoDifferently === right.jcReflection.whatToDoDifferently &&
    left.jcReflection.goalsForNextRotation === right.jcReflection.goalsForNextRotation &&
    left.jcFeedback.gratitudeToBuddy === right.jcFeedback.gratitudeToBuddy &&
    left.jcFeedback.programFeedback === right.jcFeedback.programFeedback
  );
}

/** Seed one published baseline content revision atomically; extra rows or other copy fail. */
async function seedProgrammeContentGroup(ctx: MutationCtx): Promise<void> {
  const existing = await ctx.db
    .query('programmeApplicationContent')
    .withIndex('by_generation', (q) =>
      q.eq('generation', programmeApplicationContentSeed.generation)
    )
    .first();
  if (existing === null) {
    await ctx.db.insert('programmeApplicationContent', {
      generation: programmeApplicationContentSeed.generation,
      state: 'published',
      revision: 1,
      content: {
        ...programmeApplicationContentSeed.content,
        code: {
          ...programmeApplicationContentSeed.content.code,
          entries: programmeApplicationContentSeed.content.code.entries.map((entry) => ({
            ...entry,
          })),
        },
      },
    });
  } else if (
    existing.state !== 'published' ||
    !sameProgrammeContent(existing.content, programmeApplicationContentSeed.content)
  ) {
    throw new Error('Reference seed conflict for programme content');
  }
  const seeded = await ctx.db.query('programmeApplicationContent').take(2);
  if (seeded.length !== 1) {
    throw new Error('Reference seed found unexpected programme content rows');
  }
}

function sameProgrammeContent(
  left: Doc<'programmeApplicationContent'>['content'],
  right: typeof programmeApplicationContentSeed.content
): boolean {
  return (
    left.heading === right.heading &&
    left.motto.title === right.motto.title &&
    left.motto.emphasis === right.motto.emphasis &&
    left.motto.body === right.motto.body &&
    left.pledge.title === right.pledge.title &&
    left.pledge.body === right.pledge.body &&
    left.code.title === right.code.title &&
    left.code.entries.length === right.code.entries.length &&
    left.code.entries.every(
      (entry, index) =>
        entry.label === right.code.entries[index]?.label &&
        entry.body === right.code.entries[index]?.body
    ) &&
    left.acknowledgement === right.acknowledgement
  );
}

async function adoptLegacyVersionRow(ctx: MutationCtx): Promise<void> {
  const earliest = (await ctx.db.query('appInfo').take(1))[0];
  if (earliest === undefined) {
    await ctx.db.insert('appInfo', {
      key: 'version',
      latestVersion: FALLBACK_APP_VERSION,
      revision: 1,
    });
    return;
  }
  const version =
    earliest.latestVersion.trim() === '' ? FALLBACK_APP_VERSION : earliest.latestVersion;
  await ctx.db.patch('appInfo', earliest._id, {
    key: 'version',
    revision: earliest.revision ?? 1,
    latestVersion: version,
  });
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
  internal.migrations.seedAgeGroupOptions,
  internal.migrations.seedDirectoryLabels,
  internal.migrations.seedAnonymousNameWords,
  internal.migrations.seedSignupSettings,
  internal.migrations.seedProgrammeSchedule,
  internal.migrations.seedAppVersion,
  internal.migrations.seedReviewQuestionBanks,
  internal.migrations.seedProgrammeContent,
]);
