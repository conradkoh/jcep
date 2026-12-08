import { sumPurgeCounts } from '@workspace/backend/application/e2e';

import { acquireRunLock, formatBlocked, purgeE2eData, releaseRunLock } from './support/e2e-purge';

/**
 * Clean slate before the first test.
 *
 * The pre-run purge is the only reliable clean-slate guard: Playwright cannot run teardown
 * after SIGTERM or SIGKILL, so a killed run must leave nothing the next run cannot remove.
 * A blocked row is a real-world relationship the purge refuses to break; fail the run so a
 * person can decide.
 */
export default async function globalSetup(): Promise<void> {
  acquireRunLock();
  try {
    const result = await purgeE2eData(false);
    if (result.blocked.length > 0) throw new Error(formatBlocked(result.blocked));
    console.log(
      `[e2e] pre-run purge deleted ${sumPurgeCounts(result.counts)} rows in ${result.batches} batches`
    );
  } catch (error) {
    releaseRunLock();
    throw error;
  }
}
