import { Migrations } from '@convex-dev/migrations';
import type { MigrationFunctionReference, MigrationStatus } from '@convex-dev/migrations';
import { getFunctionName } from 'convex/server';

import { components, internal } from './_generated/api.js';
import type { DataModel, Doc } from './_generated/dataModel.js';
import { internalMutation, internalQuery } from './_generated/server.js';
import type { MutationCtx } from './_generated/server.js';
import {
  ageGroupOptionSeedRows,
  candidateSeedRows,
  programmeApplicationContentSeed,
  programmeScheduleSeed,
  REFERENCE_SEED_KEY,
  reviewQuestionBankSeed,
  SEED_GROUPS,
  type SeedGroup,
} from './migrationData/auditedDataV1.js';
import { upsertSessionActivity } from './sessionActivity.js';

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
 * Migration: Backfill the `sessionActivity` projection from the legacy
 * `sessions.lastActivityAt` mirror. Idempotent: delegates to the canonical
 * `upsertSessionActivity` helper (create-if-absent / repair-if-newer
 * max-wins). Returns no session patch.
 */
export const backfillSessionActivity = migrations.define({
  table: 'sessions',
  migrateOne: async (ctx, session) => {
    if (session.lastActivityAt === undefined) return;

    await upsertSessionActivity(ctx, session._id, session.lastActivityAt);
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
  'programme-schedule': internal.migrations.seedProgrammeSchedule,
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
  } else {
    requireSeedReviewBank(existing);
  }
  await requireSingleRow(ctx, 'reviewQuestionBanks');
}

function requireSeedReviewBank(existing: Doc<'reviewQuestionBanks'>): void {
  const matches =
    existing.state === 'published' &&
    sameQuestionContent(existing.content, reviewQuestionBankSeed.content);
  if (!matches) throw new Error('Reference seed conflict for review question bank');
}

function sameQuestionContent(
  left: Doc<'reviewQuestionBanks'>['content'],
  right: typeof reviewQuestionBankSeed.content
): boolean {
  return promptValues(left).every((value, index) => value === promptValues(right)[index]);
}

function promptValues(content: Doc<'reviewQuestionBanks'>['content']): string[] {
  return [
    content.buddyEvaluation.tasksParticipated,
    content.buddyEvaluation.strengths,
    content.buddyEvaluation.areasForImprovement,
    content.buddyEvaluation.wordsOfEncouragement,
    content.jcReflection.activitiesParticipated,
    content.jcReflection.learningsFromJCEP,
    content.jcReflection.whatToDoDifferently,
    content.jcReflection.goalsForNextRotation,
    content.jcFeedback.gratitudeToBuddy,
    content.jcFeedback.programFeedback,
  ];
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
      content: mutableProgrammeCopy(),
    });
  } else {
    requireSeedProgrammeContent(existing);
  }
  await requireSingleRow(ctx, 'programmeApplicationContent');
}

function mutableProgrammeCopy(): Doc<'programmeApplicationContent'>['content'] {
  return {
    ...programmeApplicationContentSeed.content,
    code: {
      ...programmeApplicationContentSeed.content.code,
      entries: programmeApplicationContentSeed.content.code.entries.map((entry) => ({
        ...entry,
      })),
    },
  };
}

function requireSeedProgrammeContent(existing: Doc<'programmeApplicationContent'>): void {
  const matches =
    existing.state === 'published' &&
    sameProgrammeContent(existing.content, programmeApplicationContentSeed.content);
  if (!matches) throw new Error('Reference seed conflict for programme content');
}

function sameProgrammeContent(
  left: Doc<'programmeApplicationContent'>['content'],
  right: typeof programmeApplicationContentSeed.content
): boolean {
  return copyValues(left).every((value, index) => value === copyValues(right)[index]);
}

function copyValues(content: {
  heading: string;
  motto: { title: string; emphasis: string; body: string };
  pledge: { title: string; body: string };
  code: { title: string; entries: readonly { label: string; body: string }[] };
  acknowledgement: string;
}): string[] {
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

async function requireSingleRow(
  ctx: MutationCtx,
  table: 'reviewQuestionBanks' | 'programmeApplicationContent'
): Promise<void> {
  const rows = await ctx.db.query(table).take(2);
  if (rows.length !== 1) {
    throw new Error(`Reference seed found unexpected ${table} rows`);
  }
}

// ========================================
// Batch Runners
// ========================================

/**
 * Every step the deploy runs, in dependency order. The standalone runners in
 * `directory/backfill.ts` and `candidates/backfill.ts` stay for a dry run and a reset rerun; they
 * share step names with this list, so the migration state is shared.
 * A failed step stops the series. Call this series again to resume it.
 * The tag steps read contacts and memberships from earlier steps and write no audit entry.
 * Usage: npx convex run migrations:runAll
 */
const RUN_ALL_STEPS: MigrationFunctionReference[] = [
  internal.migrations.unsetSessionExpiration,
  internal.migrations.setUserAccessLevelDefault,
  internal.migrations.backfillUserRoleNames,
  internal.migrations.stripManagerRoleNames,
  internal.migrations.backfillSessionActivity,
  internal.migrations.backfillReviewFormRotationNumber,
  internal.migrations.verifyReviewFormRotationNumber,
  internal.migrations.clearMisassignedBuddyOnReviewForms,
  internal.migrations.seedCandidates,
  internal.migrations.seedAgeGroupOptions,
  internal.migrations.seedProgrammeSchedule,
  internal.migrations.seedReviewQuestionBanks,
  internal.migrations.seedProgrammeContent,
  internal.directory.backfill.backfillCandidateContacts,
  internal.candidates.backfill.backfillCandidateMemberships,
  internal.candidates.backfill.convertCandidateBatches,
  internal.directory.backfill.backfillApplicationContacts,
  internal.directory.backfill.backfillParticipantContacts,
  internal.directory.backfill.backfillReviewFormContacts,
  internal.directory.backfill.backfillDuplicateSuggestions,
  internal.candidates.backfill.backfillCandidateRoles,
  internal.candidates.backfill.backfillCandidateTags,
];

export const runAll = migrations.runner(RUN_ALL_STEPS);

/** State of the deploy series. `failed` wins over `done`, `done` over `running`, `running` over `idle`. */
interface RunAllStatus {
  state: 'done' | 'running' | 'failed' | 'idle';
  /** Step names not done, in series order. */
  pending: string[];
  failed: { name: string; error: string | null }[];
}

/**
 * Read-only status of `runAll`. The deploy script polls this until it settles.
 * A canceled step counts as failed, because the series stopped without finishing.
 * A step that never ran reports `isDone: false`, so it counts as pending.
 */
export const getRunAllStatus = internalQuery({
  args: {},
  handler: async (ctx): Promise<RunAllStatus> => {
    // The component reverses named statuses. Restore series order before reporting them.
    const statuses = (await migrations.getStatus(ctx, { migrations: RUN_ALL_STEPS })).reverse();
    const failed = statuses
      .filter((status) => status.state === 'failed' || status.state === 'canceled')
      .map((status) => ({ name: status.name, error: status.error ?? null }));
    const pending = statuses.filter((status) => !status.isDone).map((status) => status.name);
    if (failed.length > 0) return { state: 'failed', pending, failed };
    if (pending.length === 0) return { state: 'done', pending, failed };
    const running = statuses.some((status) => status.state === 'inProgress');
    return { state: running ? 'running' : 'idle', pending, failed };
  },
});
