import path from 'path';
import { fileURLToPath } from 'url';

import { $ } from 'bun';

import {
  buildConvexRunArgs,
  type ConvexTarget,
  readBackendEnvFile,
  resolveConvexTarget,
} from './convex-target';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(__dirname, '../services/backend');

/** Poll interval for the deploy series. */
const POLL_MS = 5_000;
/** Default wait limit. Override with `MIGRATE_WAIT_MS`. */
const DEFAULT_WAIT_MS = 600_000;
/** Consecutive idle polls that prove the series stopped without finishing. */
const IDLE_POLL_LIMIT = 3;

/** Mirrors `RunAllStatus` in `services/backend/convex/migrations.ts`. */
export interface RunAllStatus {
  state: 'done' | 'running' | 'failed' | 'idle';
  pending: string[];
  failed: { name: string; error: string | null }[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function isRunAllState(value: unknown): value is RunAllStatus['state'] {
  return value === 'done' || value === 'running' || value === 'failed' || value === 'idle';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isFailedSteps(value: unknown): value is RunAllStatus['failed'] {
  return (
    Array.isArray(value) &&
    value.every((step) => {
      const record = asRecord(step);
      return (
        record !== null &&
        typeof record.name === 'string' &&
        (record.error === null || typeof record.error === 'string')
      );
    })
  );
}

function statusOutputMessage(raw: string): string {
  return `Unexpected migration status output: ${raw}`;
}

function isRunAllStatus(
  value: Record<string, unknown>
): value is Record<string, unknown> & RunAllStatus {
  return isRunAllState(value.state) && isStringArray(value.pending) && isFailedSteps(value.failed);
}

/** Read the JSON object from the CLI output. The CLI can print a notice before it. */
function parseStatusJson(raw: string): unknown {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error(statusOutputMessage(raw));
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    throw new Error(statusOutputMessage(raw));
  }
}

/**
 * Parse the CLI output of `migrations:getRunAllStatus`.
 * A value that does not match the status shape fails with one message, so a malformed
 * answer stops the wait instead of spinning until the time limit.
 */
// fallow-ignore-next-line unused-export
export function parseRunAllStatus(raw: string): RunAllStatus {
  const status = asRecord(parseStatusJson(raw));
  if (status === null || !isRunAllStatus(status)) throw new Error(statusOutputMessage(raw));
  return status;
}

/** Resolve the target for this run: production iff CONVEX_DEPLOY_KEY is set, else the dev deployment. */
export async function resolveMigrationTarget(): Promise<ConvexTarget> {
  return resolveConvexTarget({
    deployKey: process.env.CONVEX_DEPLOY_KEY,
    env: process.env,
    envFile: await readBackendEnvFile(),
  });
}

function isRecordWithStderr(err: unknown): err is { stderr: unknown } {
  return typeof err === 'object' && err !== null && (err as { stderr?: unknown }).stderr != null;
}

/** Trimmed stderr of a failed `convex run`, when the error carries one. */
function stderrText(err: unknown): string | undefined {
  const stderr = isRecordWithStderr(err) ? String(err.stderr).trim() : '';
  return stderr || undefined;
}

/** Text for a failed `convex run`: its stderr when present, else the error message. */
export function describeMigrationError(err: unknown): string {
  return stderrText(err) ?? (err instanceof Error ? err.message : String(err));
}

type AcceptOptions = { timeoutMs: number; intervalMs: number };

/** Reject if `work` does not settle within `ms`. The timer is cleared either way. */
async function settleWithin<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Call `probe` until it resolves. Fail after `timeoutMs` with the last probe error.
 * `probe` is the only port to the deployment: the Convex CLI in production, a fake in tests.
 * Every probe is bounded by the remaining time, so a probe that never settles cannot hang the wait.
 */
export async function waitForAcceptance(
  probe: () => Promise<unknown>,
  { timeoutMs, intervalMs }: AcceptOptions
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      await settleWithin(probe(), Math.max(1, deadline - Date.now()));
      return;
    } catch (error) {
      if (Date.now() >= deadline) {
        throw new Error(
          `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for the deployment to accept convex run: ${describeMigrationError(error)}`
        );
      }
    }
    await Bun.sleep(intervalMs);
  }
}

/** Read the status of the deploy series. */
export async function getMigrationStatus(target: ConvexTarget): Promise<RunAllStatus> {
  return parseRunAllStatus(await convexRun(target, 'migrations:getRunAllStatus'));
}

/** Run one internal function and return its raw standard output. */
async function convexRun(target: ConvexTarget, functionName: string): Promise<string> {
  return await $`npx convex ${buildConvexRunArgs(target, functionName)}`
    .cwd(BACKEND_DIR)
    .quiet()
    .text();
}

/**
 * Writes the reference-seed anchor, starts every migration, then waits until the series is done.
 * The anchor is the first row of an otherwise empty table, so it must be written before the runner
 * reads that table; a second run is a no-op because the anchor already exists.
 * A failed step stops the series, and this script then exits non-zero.
 */
export async function runMigrations(target: ConvexTarget): Promise<void> {
  await convexRun(target, 'migrations:ensureReferenceSeedAnchor');
  await convexRun(target, 'migrations:runAll');
  await waitForRunAll(target);
}

/**
 * Poll `migrations:getRunAllStatus` until it settles.
 * One rule: exit 0 only when every step is done. A failure, a halted series or the wait limit
 * throws, and `migrate.ts` turns that throw into exit code 1.
 */
// fallow-ignore-next-line complexity
async function waitForRunAll(target: ConvexTarget): Promise<void> {
  const limitMs = waitLimit();
  const startedAt = Date.now();
  let idlePolls = 0;
  for (;;) {
    const status = await getMigrationStatus(target);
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
      throw new Error(
        `Migrations still running after ${limitMs} ms. Check: ${statusCommand(target)}`
      );
    }
    console.log(`Waiting for ${status.pending.length} migration step(s)...`);
    await Bun.sleep(POLL_MS);
  }
}

/** `MIGRATE_WAIT_MS` when it is a positive number, otherwise the 10-minute default. */
function waitLimit(): number {
  const parsed = Number(process.env.MIGRATE_WAIT_MS ?? DEFAULT_WAIT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_WAIT_MS;
}

function statusCommand(target: ConvexTarget): string {
  return target.kind === 'production'
    ? 'npx convex run migrations:getRunAllStatus --prod'
    : 'npx convex run migrations:getRunAllStatus';
}
