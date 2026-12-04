import path from 'path';
import { fileURLToPath } from 'url';

import { $ } from 'bun';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_DIR = path.resolve(__dirname, '../services/backend');

export function isLocalMigrationTarget(): boolean {
  return !process.env.CONVEX_DEPLOY_KEY;
}

/**
 * Writes the reference-seed anchor, then runs every migration. The anchor is the first row of an
 * otherwise empty table, so it must be written before the runner reads that table; a second run is
 * a no-op because the anchor already exists.
 */
export async function runMigrations(): Promise<void> {
  await runQuiet('migrations:ensureReferenceSeedAnchor');
  await runQuiet('migrations:runAll');
}

async function runQuiet(functionName: string): Promise<void> {
  const args = isLocalMigrationTarget() ? [] : ['--prod'];
  const cmd =
    args.length > 0
      ? $`npx convex run ${functionName} ${args[0]}`.cwd(BACKEND_DIR)
      : $`npx convex run ${functionName}`.cwd(BACKEND_DIR);
  await cmd.quiet();
}
