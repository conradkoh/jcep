import { runToCompletion } from '@convex-dev/migrations';
import component from '@convex-dev/migrations/test';
import type { SessionId } from 'convex-helpers/server/sessions';
import { convexTest } from 'convex-test';

import { api, components, internal } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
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
