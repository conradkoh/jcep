import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { PurgeBlock, PurgeE2eResult } from '@workspace/backend/application/e2e';
import { api } from '@workspace/backend/convex/_generated/api';

import { runWithDeployRetry } from './deploy-retry';
import { referenceClient } from './reference-data';

const GATE_INSTRUCTIONS =
  'E2E purging is not enabled on this Convex deployment.\n' +
  'Run: cd services/backend && npx convex env set E2E_SEEDING_ENABLED true\n' +
  'Ensure the deployment matches NEXT_PUBLIC_CONVEX_URL in apps/webapp/.env.local';

/** One lock per machine serializes the purge lifecycle. */
const LOCK_PATH = path.join(os.tmpdir(), 'jcep-e2e-purge.lock');
/** A lock older than this is stale: a killed run cannot hold it for ever. */
const STALE_LOCK_MS = 2 * 60 * 60 * 1000;

interface RunLock {
  pid: number;
  startedAt: number;
}

/** Call the gated purge. `dryRun` false deletes; true reports only. */
export async function purgeE2eData(dryRun: boolean): Promise<PurgeE2eResult> {
  const client = referenceClient();
  try {
    return await runWithDeployRetry(() => client.action(api.e2e.purgeE2eData, { dryRun }));
  } catch (error) {
    const code = (error as { data?: { code?: string } }).data?.code;
    if (code === 'FORBIDDEN') throw new Error(GATE_INSTRUCTIONS);
    throw error;
  }
}

function readLock(): RunLock | null {
  try {
    const raw = fs.readFileSync(LOCK_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<RunLock>;
    if (typeof parsed.pid !== 'number' || typeof parsed.startedAt !== 'number') return null;
    return { pid: parsed.pid, startedAt: parsed.startedAt };
  } catch {
    return null;
  }
}

function writeLock(): void {
  const lock: RunLock = { pid: process.pid, startedAt: Date.now() };
  fs.writeFileSync(LOCK_PATH, JSON.stringify(lock), { flag: 'wx' });
}

/** True when a process id still exists. `EPERM` means another user owns it, so it is alive. */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

/**
 * Take the machine lock before the pre-run purge.
 *
 * A live lock fails the run at once, so two local runs cannot interleave their purges.
 * A lock whose recorded pid no longer exists, or one older than two hours, is stale and
 * replaced: a hard kill must not block the next run. The lock does not cover a second
 * machine: that remains the documented residual risk.
 */
export function acquireRunLock(): void {
  try {
    writeLock();
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }

  const lock = readLock();
  const stale =
    lock === null || Date.now() - lock.startedAt >= STALE_LOCK_MS || !isProcessAlive(lock.pid);
  if (!stale) {
    throw new Error(
      `Another e2e run holds ${LOCK_PATH} (pid ${lock.pid}, started ${new Date(lock.startedAt).toISOString()}).\n` +
        'Stop that run, or delete the lock file if the process is gone.'
    );
  }
  fs.rmSync(LOCK_PATH, { force: true });
  writeLock();
}

/** Release the machine lock. Safe when no lock exists. */
export function releaseRunLock(): void {
  fs.rmSync(LOCK_PATH, { force: true });
}

/** One line per blocked row, so the lifecycle error names every row that needs a decision. */
export function formatBlocked(blocked: PurgeBlock[]): string {
  const lines = blocked.map(
    (block) => `  ${block.table} ${block.id} (${block.label}): ${block.reason}`
  );
  return `E2E purge blocked ${blocked.length} row(s):\n${lines.join('\n')}`;
}
