import path from 'path';
import { fileURLToPath } from 'url';

import { $ } from 'bun';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(__dirname, '../services/backend');

/** Poll interval for the deploy series. */
const POLL_MS = 5_000;
/** Default wait limit. Override with `MIGRATE_WAIT_MS`. */
const DEFAULT_WAIT_MS = 600_000;
/** Consecutive idle polls that prove the series stopped without finishing. */
const IDLE_POLL_LIMIT = 3;

/** Mirrors `RunAllStatus` in `services/backend/convex/migrations.ts`. */
interface RunAllStatus {
  state: 'done' | 'running' | 'failed' | 'idle';
  pending: string[];
  failed: { name: string; error: string | null }[];
}

export function isLocalMigrationTarget(): boolean {
  return !process.env.CONVEX_DEPLOY_KEY;
}

/**
 * Writes the reference-seed anchor, starts every migration, then waits until the series is done.
 * The anchor is the first row of an otherwise empty table, so it must be written before the runner
 * reads that table; a second run is a no-op because the anchor already exists.
 * A failed step stops the series, and this script then exits non-zero.
 */
export async function runMigrations(): Promise<void> {
  await runQuiet('migrations:ensureReferenceSeedAnchor');
  await runQuiet('migrations:runAll');
  await waitForRunAll();
}

/**
 * Poll `migrations:getRunAllStatus` until it settles.
 * One rule: exit 0 only when every step is done. A failure, a halted series or the wait limit
 * throws, and `migrate.ts` turns that throw into exit code 1.
 */
// fallow-ignore-next-line complexity
async function waitForRunAll(): Promise<void> {
  const limitMs = waitLimit();
  const startedAt = Date.now();
  let idlePolls = 0;
  for (;;) {
    const status = await readStatus();
    if (status.state === 'done') return;
    if (status.state === 'failed') {
      const detail = status.failed.map((step) => `${step.name}: ${step.error ?? 'no error'}`);
      throw new Error(`Migration failed. ${detail.join('; ')}`);
    }
    idlePolls = status.state === 'idle' ? idlePolls + 1 : 0;
    if (idlePolls >= IDLE_POLL_LIMIT) {
      throw new Error(
        `Migrations stopped and are not finished. Pending: ${status.pending.join(', ')}`
      );
    }
    if (Date.now() - startedAt > limitMs) {
      throw new Error(`Migrations still running after ${limitMs} ms. Check: ${statusCommand()}`);
    }
    console.log(`Waiting for ${status.pending.length} migration step(s)...`);
    await new Promise<void>((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** `MIGRATE_WAIT_MS` when it is a positive number, otherwise the 10-minute default. */
function waitLimit(): number {
  const parsed = Number(process.env.MIGRATE_WAIT_MS ?? DEFAULT_WAIT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_WAIT_MS;
}

function statusCommand(): string {
  return isLocalMigrationTarget()
    ? 'npx convex run migrations:getRunAllStatus'
    : 'npx convex run migrations:getRunAllStatus --prod';
}

async function readStatus(): Promise<RunAllStatus> {
  const raw = await convexRun('migrations:getRunAllStatus');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error(`Unexpected status output: ${raw}`);
  return JSON.parse(raw.slice(start, end + 1)) as RunAllStatus;
}

async function runQuiet(functionName: string): Promise<void> {
  await convexRun(functionName);
}

/** Run one internal function and return its raw standard output. */
async function convexRun(functionName: string): Promise<string> {
  const prod = isLocalMigrationTarget() ? [] : ['--prod'];
  const cmd =
    prod.length > 0
      ? $`npx convex run ${functionName} ${prod[0]}`.cwd(BACKEND_DIR)
      : $`npx convex run ${functionName}`.cwd(BACKEND_DIR);
  return await cmd.quiet().text();
}
