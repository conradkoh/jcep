import { runToCompletion } from '@convex-dev/migrations';
import component from '@convex-dev/migrations/test';
import type { SessionId } from 'convex-helpers/server/sessions';
import { convexTest } from 'convex-test';
import { vi } from 'vitest';

import { api, components, internal } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import { SEED_GROUPS } from '../convex/migrationData/auditedDataV1';
import { SEED_GROUP_MIGRATIONS } from '../convex/migrations';
import schema from '../convex/schema';
import { modules } from '../test.setup';

/** A fresh instance with the real migrations component registered. */
export function createReferenceTestConvex() {
  const t = convexTest(schema, modules);
  component.register(t);
  return t;
}

/** Anchor first, then the candidate group, exactly as `pnpm migrate` does. */
export async function seedAuditedData(
  t: ReturnType<typeof createReferenceTestConvex>
): Promise<void> {
  await t.mutation(internal.migrations.ensureReferenceSeedAnchor, {});
  await t.run(async (ctx) => {
    await runToCompletion(ctx, components.migrations, internal.migrations.seedCandidates);
  });
}

const IDENTITY_STEPS = [
  internal.candidates.backfill.seedCandidateIdCounter,
  internal.candidates.backfill.backfillCandidateMemberships,
  internal.candidates.backfill.convertCandidateBatches,
] as const;

/**
 * The identity steps that follow the frozen candidate seed: the id counter, the memberships and
 * the catalogue conversion. The contact backfill stays out, so contact counts stay unchanged.
 */
export async function seedCandidateIdentity(
  t: ReturnType<typeof createReferenceTestConvex>
): Promise<void> {
  for (const step of IDENTITY_STEPS) {
    await t.run(async (ctx) => {
      await runToCompletion(ctx, components.migrations, step);
    });
  }
}

/**
 * The tag steps only. A spec that needs a migrated candidate calls this after seeding the
 * audited data and the contact step; the tag steps need the contact link.
 */
export async function seedCandidateTags(
  t: ReturnType<typeof createReferenceTestConvex>
): Promise<void> {
  for (const step of [
    internal.candidates.backfill.backfillCandidateRoles,
    internal.candidates.backfill.backfillCandidateTags,
  ]) {
    await t.run(async (ctx) => {
      await runToCompletion(ctx, components.migrations, step);
    });
  }
}

/** The seeded candidate read model: frozen rows, the id counter and the memberships. */
export async function seedCandidatesWithIdentity(
  t: ReturnType<typeof createReferenceTestConvex>
): Promise<void> {
  await seedAuditedData(t);
  await seedCandidateIdentity(t);
}

/** Re-run the candidate group from the beginning, as `reset: true` would. */
export async function reseedAuditedData(
  t: ReturnType<typeof createReferenceTestConvex>
): Promise<void> {
  await t.run(async (ctx) => {
    await runToCompletion(ctx, components.migrations, internal.migrations.seedCandidates, {
      cursor: null,
    });
  });
}

/** Anchor first, then every seed group in `SEED_GROUPS` order, exactly as `pnpm migrate` does. */
export async function seedAllAuditedData(
  t: ReturnType<typeof createReferenceTestConvex>
): Promise<void> {
  await t.mutation(internal.migrations.ensureReferenceSeedAnchor, {});
  const migrations = SEED_GROUPS.map((group) => SEED_GROUP_MIGRATIONS[group]);
  for (const migration of migrations) {
    await t.run(async (ctx) => {
      await runToCompletion(ctx, components.migrations, migration);
    });
  }
}

/**
 * The production seed path: one `runAll` runner over every step of the deploy series, then drain
 * the batches the component schedules. The series covers the seed groups, the identity steps and
 * the contact backfill. A step that throws records a `failed` runner status and stops the series —
 * exactly what a failed production run leaves behind.
 */
export async function runSeedSeries(
  t: ReturnType<typeof createReferenceTestConvex>
): Promise<void> {
  vi.useFakeTimers();
  try {
    await t.mutation(internal.migrations.runAll, {});
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
  }
}

/** Restart every group from the beginning: the anchor marker makes each one an early return. */
export async function reseedAllAuditedData(
  t: ReturnType<typeof createReferenceTestConvex>
): Promise<void> {
  for (const group of SEED_GROUPS) {
    await t.run(async (ctx) => {
      await runToCompletion(ctx, components.migrations, SEED_GROUP_MIGRATIONS[group], {
        cursor: null,
      });
    });
  }
}

/** Login plus `jcep_admin` on a caller-owned instance. */
export async function loginAsAdmin(
  t: ReturnType<typeof createReferenceTestConvex>
): Promise<{ sessionId: SessionId; userId: Id<'users'> }> {
  const sessionId = `reference-admin-${Date.now()}-${Math.random()}` as SessionId;
  const login = await t.mutation(api.auth.loginAnon, { sessionId });
  if (login.success !== true) {
    throw new Error('Reference test login failed');
  }
  const userId = login.userId as Id<'users'>;
  await t.run(async (ctx) => {
    await ctx.db.patch('users', userId, { roleNames: ['jcep_admin'] });
  });
  return { sessionId, userId };
}

/** Login plus `system_admin` — the only role holding `settings:read` / `settings:write`. */
export async function loginAsSystemAdmin(
  t: ReturnType<typeof createReferenceTestConvex>
): Promise<{ sessionId: SessionId; userId: Id<'users'> }> {
  const sessionId = `reference-system-admin-${Date.now()}-${Math.random()}` as SessionId;
  const login = await t.mutation(api.auth.loginAnon, { sessionId });
  if (login.success !== true) throw new Error('Reference test login failed');
  const userId = login.userId as Id<'users'>;
  await t.run(async (ctx) => {
    await ctx.db.patch('users', userId, { accessLevel: 'system_admin' });
  });
  return { sessionId, userId };
}
