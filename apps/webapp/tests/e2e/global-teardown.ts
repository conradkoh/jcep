import { sumPurgeCounts } from '@workspace/backend/application/e2e';

import { formatBlocked, purgeE2eData, releaseRunLock } from './support/e2e-purge';

/**
 * Remove the run's residue after the last test, including after a failing test.
 *
 * Playwright runs a configured teardown after normal exits, failing tests and one SIGINT.
 * It cannot run after SIGTERM or SIGKILL; the pre-run purge covers those cases.
 */
export default async function globalTeardown(): Promise<void> {
  try {
    const result = await purgeE2eData(false);
    if (result.blocked.length > 0) throw new Error(formatBlocked(result.blocked));
    console.log(
      `[e2e] teardown purge deleted ${sumPurgeCounts(result.counts)} rows in ${result.batches} batches`
    );
  } finally {
    releaseRunLock();
  }
}
