#!/usr/bin/env bun
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';

import {
  createFileCredentialStore,
  defaultCredentialsDir,
} from '../../src/adapters/fileCredentialStore';
import { readInputFile } from '../../src/adapters/inputFile';
import { createNodeTerminal } from '../../src/adapters/nodeTerminal';
import { systemClock } from '../../src/adapters/systemClock';
import { run } from '../../src/core/run';
import type { CliDeps } from '../../src/core/run';
import type { Target } from '../../src/core/types';
import { MODULES } from '../../src/modules/index';
import {
  createEmptyFakeState,
  createFakeBackend,
  parseFakeServerState,
} from '../support/fakeBackend';
import type { FakeBackend, FakeServerState } from '../support/fakeBackend';

/** Persisted server state; the e2e test sets this per scenario. */
const SERVER_STATE_PATH = process.env.JCEP_E2E_SERVER_STATE;
/** Both targets resolve here. Never contacted: the fake backend is in-process. */
const DEPLOYMENT_URL = 'https://fixture-deployment.convex.cloud';

function loadState(): FakeServerState {
  if (SERVER_STATE_PATH === undefined) return createEmptyFakeState();
  try {
    return parseFakeServerState(readFileSync(SERVER_STATE_PATH, 'utf8'));
  } catch {
    return createEmptyFakeState();
  }
}

const state = loadState();
const runtime: { backend: FakeBackend | null } = { backend: null };

// Test-only guarantee: a stray network call fails loudly instead of reaching a deployment.
globalThis.fetch = () => Promise.reject(new Error('e2e entry must not use the network'));

const deps: CliDeps = {
  modules: MODULES,
  resolveDeployment: (target: Target) => ({
    configured: true,
    deployment: { target, url: DEPLOYMENT_URL },
  }),
  createBackend: () => {
    const created = createFakeBackend({ state });
    runtime.backend = created;
    return created;
  },
  credentials: createFileCredentialStore({ dir: defaultCredentialsDir(process.env, homedir()) }),
  createTerminal: createNodeTerminal,
  clock: systemClock,
  readInput: readInputFile,
};

process.exitCode = await run(process.argv.slice(2), deps);

if (runtime.backend !== null && SERVER_STATE_PATH !== undefined) {
  writeFileSync(SERVER_STATE_PATH, runtime.backend.serialise());
}
