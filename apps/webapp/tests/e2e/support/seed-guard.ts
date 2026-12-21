import type { SessionId } from 'convex-helpers/server/sessions';

import { promoteSessionToSystemAdmin } from './convex-client';
import { runWithDeployRetry } from './deploy-retry';

const SETUP_INSTRUCTIONS =
  'E2E admin seeding is not enabled on this Convex deployment.\n' +
  'Run: cd services/backend && npx convex env set E2E_SEEDING_ENABLED true\n' +
  'Ensure the deployment matches NEXT_PUBLIC_CONVEX_URL in apps/webapp/.env.local';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function errorCode(error: unknown): string | null {
  const data = (error as { data?: { code?: unknown } } | undefined)?.data;
  return typeof data?.code === 'string' ? data.code : null;
}

function isSeedingDisabled(error: unknown): boolean {
  if (errorCode(error) === 'FORBIDDEN') return true;
  // Fallback for deployments running the pre-follow-up backend, whose
  // `message` still mentions the gate.
  return errorMessage(error).includes('FORBIDDEN');
}

/**
 * Fail-fast guard for the admin specs: verifies the E2E seeding mutation is actually enabled
 * on the Convex deployment before tests run, so a missing `E2E_SEEDING_ENABLED` surfaces as
 * an actionable error instead of an opaque Convex FORBIDDEN rejection.
 *
 * The probe session is a real, already-authenticated session (the caller's own), so when the
 * gate is enabled the call succeeds and promotes it.
 */
export async function assertE2eSeedingEnabled(probeSessionId: SessionId): Promise<void> {
  try {
    await runWithDeployRetry(() => promoteSessionToSystemAdmin(probeSessionId));
  } catch (error) {
    if (isSeedingDisabled(error)) throw new Error(SETUP_INSTRUCTIONS);
    throw error;
  }
}
