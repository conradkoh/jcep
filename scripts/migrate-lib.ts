import path from 'path';
import { fileURLToPath } from 'url';

import { $ } from 'bun';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(__dirname, '../services/backend');

const POLL_INTERVAL_MS = 2_000;
const POLL_DEADLINE_MS = 5 * 60 * 1_000;
const STATUS_FUNCTION = 'migrations:getReferenceSeedStatus';

interface ReferenceSeedStatus {
  completed: string[];
  pending: string[];
  failed: string[];
}

export function isLocalMigrationTarget(): boolean {
  return !process.env.CONVEX_DEPLOY_KEY;
}

/**
 * Runs the reference seed contract: create the bootstrap anchor, run every migration, then poll the
 * anchor-derived status until the seed groups settle. A runner invocation can return while batches
 * are still queued, so completion is never inferred from the runner's own output.
 */
export async function runMigrations(): Promise<void> {
  await runQuiet('migrations:ensureReferenceSeedAnchor'); // anchor before any seed group
  try {
    await runQuiet('migrations:runAll');
  } catch (error) {
    const status = await readStatus().catch(() => null);
    throw seedFailure(error, status);
  }
  await pollSeedCompletion();
}

// fallow-ignore-next-line complexity
async function pollSeedCompletion(): Promise<void> {
  const deadline = Date.now() + POLL_DEADLINE_MS;
  for (;;) {
    const status = await readStatus();
    if (status.failed.length > 0) throw new Error(failedDiagnostic(status.failed));
    if (status.pending.length === 0) return;
    if (Date.now() >= deadline) throw new Error(timeoutDiagnostic(status.pending));
    await sleep(POLL_INTERVAL_MS);
  }
}

function convexCommand(functionName: string) {
  const args = isLocalMigrationTarget() ? [] : ['--prod'];
  return args.length > 0
    ? $`npx convex run ${functionName} ${args[0]}`.cwd(BACKEND_DIR)
    : $`npx convex run ${functionName}`.cwd(BACKEND_DIR);
}

async function runQuiet(functionName: string): Promise<void> {
  await convexCommand(functionName).quiet();
}

async function readStatus(): Promise<ReferenceSeedStatus> {
  const output = await convexCommand(STATUS_FUNCTION).quiet();
  return parseJsonOutput(output.stdout.toString());
}

/**
 * Convex prints log lines before the JSON result, so slice the first object out of the output. Any
 * non-JSON output is a fixed error: diagnostics never echo command output or row contents.
 */
// fallow-ignore-next-line complexity
function parseJsonOutput(text: string): ReferenceSeedStatus {
  const cleaned = text.replace(ANSI_PATTERN, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) {
    throw new Error('Convex returned no JSON status object');
  }
  const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Partial<ReferenceSeedStatus> | null;
  if (
    parsed === null ||
    typeof parsed !== 'object' ||
    !isStringArray(parsed.completed) ||
    !isStringArray(parsed.pending) ||
    !isStringArray(parsed.failed)
  ) {
    throw new Error('Convex returned an unexpected JSON status object');
  }
  return { completed: parsed.completed, pending: parsed.pending, failed: parsed.failed };
}

function seedFailure(error: unknown, status: ReferenceSeedStatus | null): Error {
  if (status !== null && status.failed.length > 0) {
    return new Error(failedDiagnostic(status.failed));
  }
  // Fixed and content-free: never surface the runner's stderr through this script.
  return new Error(
    'Reference seed failed. Progress is saved; fix the cause and re-run pnpm migrate.'
  );
}

function failedDiagnostic(groups: readonly string[]): string {
  return `Reference seed group failed: ${groups.join(', ')}. Progress is saved; fix the cause and re-run pnpm migrate.`;
}

function timeoutDiagnostic(groups: readonly string[]): string {
  return `Reference seed timed out with groups pending: ${groups.join(', ')}. Progress is saved; re-run pnpm migrate.`;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const ANSI_PATTERN = /\u001b\[[0-?]*[ -/]*[@-~]/g;
