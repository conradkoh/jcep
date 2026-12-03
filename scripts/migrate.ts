#!/usr/bin/env bun

/**
 * Database Migration Runner
 *
 * Runs all pending Convex database migrations using the @convex-dev/migrations framework.
 * Automatically targets:
 *   - LOCAL development server — when CONVEX_DEPLOY_KEY is not set (default)
 *   - PRODUCTION deployment    — when CONVEX_DEPLOY_KEY is set (e.g. in CI)
 *
 * All migrations are idempotent and track their own progress — safe to run multiple times.
 * If interrupted, they resume from where they left off on the next run.
 *
 * Usage:
 *   pnpm migrate                                     seed and poll the reference seed
 *   bun scripts/migrate.ts --verify-reference-seed   status-only check; runs no migration
 *
 * Run while `convex dev` is already running — no dev server restart required.
 * Agents: use this one-off command after schema changes that include backfill migrations.
 *
 * Environment:
 *   CONVEX_DEPLOY_KEY  — when set, targets production; otherwise targets local dev
 */

import { isLocalMigrationTarget, runMigrations, verifyReferenceSeed } from './migrate-lib';

const VERIFY_FLAG = '--verify-reference-seed';

const args = process.argv.slice(2);
const unknown = args.filter((arg) => arg !== VERIFY_FLAG);
if (unknown.length > 0) {
  console.error(`❌ Unknown argument${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}`);
  console.error(`   Usage: bun scripts/migrate.ts [${VERIFY_FLAG}]`);
  process.exit(2);
}

const verifyOnly = args.includes(VERIFY_FLAG);
const isLocal = isLocalMigrationTarget();

if (verifyOnly) {
  console.log(
    isLocal
      ? '🏠 Verifying the reference seed against LOCAL development server (status only).\n'
      : '☁️  Verifying the reference seed against PRODUCTION deployment (status only).\n'
  );
  try {
    await verifyReferenceSeed();
    console.log('✅ Reference seed verified: every group is complete.\n');
  } catch (err) {
    // Only our own fixed diagnostics are printed — never the runner's stderr.
    const message = err instanceof Error ? err.message : String(err);
    console.error(`\n❌ Reference seed verification failed:\n   ${message}\n`);
    process.exit(1);
  }
} else {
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
}
