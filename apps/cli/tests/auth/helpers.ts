import { authModule } from '../../src/modules/auth';
import type { StoredCredential } from '../../src/ports/CredentialStore';
import { createFakeBackend } from '../support/fakeBackend';
import type { FakeBackendOptions, FakeIdentity, FakeServerState } from '../support/fakeBackend';
import { createFakeCredentialStore } from '../support/fakeCredentialStore';
import type { FakeCredentialStore } from '../support/fakeCredentialStore';
import { runCli } from '../support/harness';
import type { HarnessOptions } from '../support/harness';

export const PROD_URL = 'https://prod.convex.cloud';
export const DEV_URL = 'https://dev.convex.cloud';
export const SESSION_ID = 'session-0001';
export const LOGIN_CODE = 'ABCD-EFGH';
export const PLAIN_CODE = 'ABCDEFGH';
export const SAVED_AT = 1_690_000_000_000;

export const JANE: FakeIdentity = {
  userId: 'users_jane',
  name: 'Jane Tan',
  accessLevel: 'user',
  authMethod: 'login_code',
  permissions: ['applications:manage'],
};

export const VIEWER: FakeIdentity = {
  userId: 'users_viewer',
  name: 'Ben Lim',
  accessLevel: 'user',
  authMethod: 'login_code',
  permissions: [],
};

export function credential(sessionId = SESSION_ID, deploymentUrl = PROD_URL) {
  return { sessionId, deploymentUrl, savedAt: SAVED_AT };
}

export function grantCode(identity: FakeIdentity = JANE): FakeServerState['codes'] {
  return { [PLAIN_CODE]: { outcome: 'grant', identity } };
}

export function freshState(overrides: Partial<FakeServerState> = {}): FakeServerState {
  return {
    sessions: {},
    codes: grantCode(),
    applications: [],
    candidates: [],
    referenceWritesEnabled: true,
    unknownSessionReason: 'session_not_found',
    ...overrides,
  };
}

export function liveState(identity: FakeIdentity = JANE, sessionId = SESSION_ID): FakeServerState {
  return freshState({ sessions: { [sessionId]: identity } });
}

export function backendWith(
  state: FakeServerState,
  options: Omit<FakeBackendOptions, 'state'> = {}
) {
  return createFakeBackend({ ...options, state });
}

/** A credential store holding one production login, unless a different record is supplied. */
export function createCredentialStore(
  stored: StoredCredential = credential()
): FakeCredentialStore {
  return createFakeCredentialStore({ files: [['prod', stored]] });
}

export function runAuth(argv: readonly string[], options: HarnessOptions = {}) {
  return runCli(argv, { modules: [authModule], ...options });
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

export function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}
