#!/usr/bin/env bun

/**
 * Database Migration Runner
 *
 * Starts every migration, then waits until all steps finish or one fails.
 * Automatically targets:
 *   - LOCAL development server — when CONVEX_DEPLOY_KEY is not set (default)
 *   - PRODUCTION deployment    — when CONVEX_DEPLOY_KEY is set (e.g. in CI)
 *
 * All migrations are idempotent and track their own progress — safe to run multiple times.
 * If interrupted, they resume from where they left off on the next run.
 * Exit code 0 means every step is done. Exit code 1 means a step failed, the series stopped, or
 * the wait limit passed.
 *
 * Usage:
 *   pnpm migrate
 *
 * Run while `convex dev` is already running — no dev server restart required.
 *
 * Environment:
 *   CONVEX_DEPLOY_KEY  — when set, targets production; otherwise targets local dev
 *   MIGRATE_WAIT_MS    — wait limit in milliseconds; default 600000
 */

import { isLocalMigrationTarget, runMigrations } from './migrate-lib';

const isLocal = isLocalMigrationTarget();

if (isLocal) {
  console.log('🏠 Running migrations against LOCAL development server.');
  console.log('   Requires `convex dev` to be running (no restart needed).\n');
} else {
  console.log('☁️  Running migrations against PRODUCTION deployment.\n');
}

console.log('🚀 Running all migrations via @convex-dev/migrations...\n');

try {
  await runMigrations();
  console.log('\n✅ All migrations completed successfully.\n');
} catch (err) {
  const error = err as { stderr?: Buffer; message?: string };
  const stderr = error.stderr?.toString().trim() ?? error.message ?? String(err);
  console.error(`\n❌ Migration failed:\n   ${stderr}\n`);
  process.exit(1);
}
