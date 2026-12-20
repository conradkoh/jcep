import type { OperatorMethodName } from './fakeBackend';
import { createFakeClock } from './fakeClock';
import type { FakeClock } from './fakeClock';
import { createFakeCredentialStore } from './fakeCredentialStore';
import type { CredentialCall, FakeCredentialStore } from './fakeCredentialStore';
import { createFakeTerminal } from './fakeTerminal';
import type { FakeTerminalRead } from './fakeTerminal';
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
  backend?: JcepBackend;
  credentials?: FakeCredentialStore;
  clock?: FakeClock;
  inputFiles?: Record<string, string>;
}

export interface BackendCall {
  method: string;
  args: unknown[];
}

export interface HarnessResult {
  exitCode: ExitCode;
  stdout: string[];
  stderr: string[];
  reads: FakeTerminalRead[];
  backendCalls: BackendCall[];
  createBackendCalls: Deployment[];
  credentialCalls: CredentialCall[];
  credentials: FakeCredentialStore;
  resolveDeploymentCalls: Target[];
  inputReadCalls: string[];
}

type OperatorPort = Pick<JcepBackend, OperatorMethodName>;

/**
 * Recorders for the roster and review form methods. Each records its arguments, then delegates to
 * the supplied backend. A missing delegate throws, so an unexpected call fails the test.
 */
function operatorRecorders(
  record: <T>(method: string, args: unknown[], work: () => Promise<T>) => Promise<T>,
  delegate: JcepBackend | undefined
): OperatorPort {
  const recorder = <K extends OperatorMethodName>(method: K): OperatorPort[K] =>
    ((...args: unknown[]) =>
      record(method, args, () => {
        if (delegate === undefined) throw new Error(`unexpected backend call: ${method}`);
        const target = delegate[method] as (...values: unknown[]) => Promise<unknown>;
        return target(...args);
      })) as OperatorPort[K];
  return {
    createRotation: recorder('createRotation'),
    updateRotation: recorder('updateRotation'),
    deleteRotation: recorder('deleteRotation'),
    listRotationParticipants: recorder('listRotationParticipants'),
    addRotationParticipant: recorder('addRotationParticipant'),
    addContactToRotation: recorder('addContactToRotation'),
    removeRotationParticipant: recorder('removeRotationParticipant'),
    assignRotationParticipant: recorder('assignRotationParticipant'),
    setRotationParticipantAgeGroup: recorder('setRotationParticipantAgeGroup'),
    listContacts: recorder('listContacts'),
    getContact: recorder('getContact'),
    createContact: recorder('createContact'),
    updateContact: recorder('updateContact'),
    archiveContact: recorder('archiveContact'),
    unarchiveContact: recorder('unarchiveContact'),
    findAccountsByEmail: recorder('findAccountsByEmail'),
    linkContactAccount: recorder('linkContactAccount'),
    unlinkContactAccount: recorder('unlinkContactAccount'),
    listCandidates: recorder('listCandidates'),
    createCandidate: recorder('createCandidate'),
    updateCandidate: recorder('updateCandidate'),
    deleteCandidate: recorder('deleteCandidate'),
    listReviewForms: recorder('listReviewForms'),
    getReviewForm: recorder('getReviewForm'),
    createReviewForm: recorder('createReviewForm'),
    updateReviewForm: recorder('updateReviewForm'),
    linkReviewForm: recorder('linkReviewForm'),
  };
}

/** Runs the real dispatcher against fakes and returns everything a test asserts on. */
export async function runCli(
  argv: readonly string[],
  options: HarnessOptions = {}
): Promise<HarnessResult> {
  const modules = options.modules ?? [];
  const clock = options.clock ?? createFakeClock();
  const credentials = options.credentials ?? createFakeCredentialStore();
  const delegate = options.backend;
  const backendCalls: BackendCall[] = [];
  const createBackendCalls: Deployment[] = [];
  const resolveDeploymentCalls: Target[] = [];
  const inputReadCalls: string[] = [];

  const record = <T>(method: string, args: unknown[], work: () => Promise<T>): Promise<T> => {
    backendCalls.push({ method, args });
    return Promise.resolve().then(work);
  };
  const unexpected = (method: string): Error => new Error(`unexpected backend call: ${method}`);

  const backend: JcepBackend = {
    getState: (sessionId) =>
      record('getState', [sessionId], () => {
        if (delegate === undefined) throw unexpected('getState');
        return delegate.getState(sessionId);
      }),
    verifyLoginCode: (input) =>
      record('verifyLoginCode', [input], () => {
        if (delegate === undefined) throw unexpected('verifyLoginCode');
        return delegate.verifyLoginCode(input);
      }),
    logout: (sessionId) =>
      record('logout', [sessionId], () => {
        if (delegate === undefined) throw unexpected('logout');
        return delegate.logout(sessionId);
      }),
    listApplications: (sessionId, includeArchived) =>
      record('listApplications', [sessionId, includeArchived], () => {
        if (delegate === undefined) throw unexpected('listApplications');
        return delegate.listApplications(sessionId, includeArchived);
      }),
    getApplication: (sessionId, applicationId) =>
      record('getApplication', [sessionId, applicationId], () => {
        if (delegate === undefined) throw unexpected('getApplication');
        return delegate.getApplication(sessionId, applicationId);
      }),
    getApplicationsCountByYear: (sessionId) =>
      record('getApplicationsCountByYear', [sessionId], () => {
        if (delegate === undefined) throw unexpected('getApplicationsCountByYear');
        return delegate.getApplicationsCountByYear(sessionId);
      }),
    archiveApplication: (sessionId, applicationId) =>
      record('archiveApplication', [sessionId, applicationId], () => {
        if (delegate === undefined) throw unexpected('archiveApplication');
        return delegate.archiveApplication(sessionId, applicationId);
      }),
    unarchiveApplication: (sessionId, applicationId) =>
      record('unarchiveApplication', [sessionId, applicationId], () => {
        if (delegate === undefined) throw unexpected('unarchiveApplication');
        return delegate.unarchiveApplication(sessionId, applicationId);
      }),
    listReference: (sessionId, resource, input) =>
      record('listReference', [sessionId, resource, input], () => {
        if (delegate === undefined) throw unexpected('listReference');
        return delegate.listReference(sessionId, resource, input);
      }),
    getReference: (sessionId, resource, id) =>
      record('getReference', [sessionId, resource, id], () => {
        if (delegate === undefined) throw unexpected('getReference');
        return delegate.getReference(sessionId, resource, id);
      }),
    writeReference: (sessionId, resource, input) =>
      record('writeReference', [sessionId, resource, input], () => {
        if (delegate === undefined) throw unexpected('writeReference');
        return delegate.writeReference(sessionId, resource, input);
      }),
    ...operatorRecorders(record, delegate),
  };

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
      return backend;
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
    readInput: async (path) => {
      inputReadCalls.push(path);
      const text = options.inputFiles?.[path];
      if (text === undefined) throw new Error(`no input file mapped: ${path}`);
      return text;
    },
  };

  const exitCode = await run(argv, deps);
  return {
    exitCode,
    stdout: terminal.stdout,
    stderr: terminal.stderr,
    reads: terminal.reads,
    backendCalls,
    createBackendCalls,
    credentialCalls: credentials.calls,
    credentials,
    resolveDeploymentCalls,
    inputReadCalls,
  };
}
