#!/usr/bin/env bun
import { createNodeTerminal } from './adapters/nodeTerminal';
import { systemClock } from './adapters/systemClock';
import { run } from './core/run';
import type { CliDeps } from './core/run';
import { MODULES } from './modules/index';

/**
 * Composition root. Stub wiring until the deployment resolver, credential store and backend
 * adapter land in the next commit; until then every target reports as not configured.
 */
const deps: CliDeps = {
  modules: MODULES,
  resolveDeployment: () => ({
    configured: false,
    missing: 'prod.convexUrl in apps/cli/deployments.json',
  }),
  createBackend: () => {
    throw new Error('backend adapter is not wired yet');
  },
  credentials: {
    read: async () => null,
    write: async () => undefined,
    remove: async () => undefined,
  },
  createTerminal: createNodeTerminal,
  clock: systemClock,
};

// `process.exitCode` rather than `process.exit()` so stdout flushes before the process ends.
process.exitCode = await run(process.argv.slice(2), deps);
