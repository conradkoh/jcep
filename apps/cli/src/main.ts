#!/usr/bin/env bun
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConvexBackend } from './adapters/convexBackend';
import { createDeploymentResolver } from './adapters/deploymentResolver';
import { createFileCredentialStore, defaultCredentialsDir } from './adapters/fileCredentialStore';
import { readInputFile } from './adapters/inputFile';
import { createNodeTerminal } from './adapters/nodeTerminal';
import { systemClock } from './adapters/systemClock';
import type { CliDeps } from './core/run';
import { start } from './core/start';
import { MODULES } from './modules/index';

const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));
const REPO_ROOT = resolve(PACKAGE_ROOT, '../..');

/** Composition root: the only place where concrete adapters are chosen. */
const deps: CliDeps = {
  modules: MODULES,
  resolveDeployment: createDeploymentResolver({
    deploymentsFile: join(PACKAGE_ROOT, 'deployments.json'),
    backendEnvFile: join(REPO_ROOT, 'services/backend/.env.local'),
  }),
  createBackend: (deployment) => createConvexBackend({ url: deployment.url }),
  credentials: createFileCredentialStore({ dir: defaultCredentialsDir(process.env, homedir()) }),
  createTerminal: createNodeTerminal,
  clock: systemClock,
  readInput: (path) => readInputFile(path),
};

// `process.exitCode` rather than `process.exit()` so stdout flushes before the process ends.
process.exitCode = await start(process.argv.slice(2), deps);
