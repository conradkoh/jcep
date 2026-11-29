import { createFakeClock } from './fakeClock';
import { createFakeCredentialStore } from './fakeCredentialStore';
import type { CredentialCall } from './fakeCredentialStore';
import { createFakeTerminal } from './fakeTerminal';
import type { ModuleSpec } from '../../src/core/registry';
import { run } from '../../src/core/run';
import type { CliDeps } from '../../src/core/run';
import type { Deployment, DeploymentResolution, ExitCode, Target } from '../../src/core/types';
import type { JcepBackend } from '../../src/ports/JcepBackend';

export interface HarnessOptions {
  modules?: readonly ModuleSpec[];
  stdinIsTTY?: boolean;
  inputs?: readonly string[];
  resolveDeployment?: (target: Target) => DeploymentResolution;
}

export interface BackendCall {
  method: string;
  args: unknown[];
}

export interface HarnessResult {
  exitCode: ExitCode;
  stdout: string[];
  stderr: string[];
  backendCalls: BackendCall[];
  createBackendCalls: Deployment[];
  credentialCalls: CredentialCall[];
  resolveDeploymentCalls: Target[];
}

const BACKEND_METHODS = [
  'getState',
  'verifyLoginCode',
  'logout',
  'listApplications',
  'getApplication',
  'getApplicationsCountByYear',
  'archiveApplication',
  'unarchiveApplication',
] as const;

/** Runs the real dispatcher against fakes and returns everything a test asserts on. */
export async function runCli(
  argv: readonly string[],
  options: HarnessOptions = {}
): Promise<HarnessResult> {
  const modules = options.modules ?? [];
  const clock = createFakeClock();
  const credentials = createFakeCredentialStore();
  const backendCalls: BackendCall[] = [];
  const createBackendCalls: Deployment[] = [];
  const resolveDeploymentCalls: Target[] = [];

  const recordingBackend = Object.fromEntries(
    BACKEND_METHODS.map((method) => [
      method,
      async (...args: unknown[]) => {
        backendCalls.push({ method, args });
        throw new Error(`unexpected backend call: ${method}`);
      },
    ])
  ) as unknown as JcepBackend;

  let terminal = createFakeTerminal({ stdinIsTTY: options.stdinIsTTY, inputs: options.inputs });

  const deps: CliDeps = {
    modules,
    resolveDeployment: (target) => {
      resolveDeploymentCalls.push(target);
      if (options.resolveDeployment) return options.resolveDeployment(target);
      return { configured: true, deployment: { target, url: `https://${target}.convex.cloud` } };
    },
    createBackend: (deployment) => {
      createBackendCalls.push(deployment);
      return recordingBackend;
    },
    credentials,
    createTerminal: ({ json }) => {
      terminal = createFakeTerminal({
        stdinIsTTY: options.stdinIsTTY,
        json,
        inputs: options.inputs,
      });
      return terminal;
    },
    clock,
  };

  const exitCode = await run(argv, deps);
  return {
    exitCode,
    stdout: terminal.stdout,
    stderr: terminal.stderr,
    backendCalls,
    createBackendCalls,
    credentialCalls: credentials.calls,
    resolveDeploymentCalls,
  };
}
