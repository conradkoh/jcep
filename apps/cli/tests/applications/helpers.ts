import { applicationsModule } from '../../src/modules/applications';
import type { StoredCredential } from '../../src/ports/CredentialStore';
import { createFakeBackend } from '../support/fakeBackend';
import type {
  FakeApplication,
  FakeBackend,
  FakeBackendOptions,
  FakeIdentity,
  FakeServerState,
} from '../support/fakeBackend';
import { createFakeCredentialStore } from '../support/fakeCredentialStore';
import type { FakeCredentialStore } from '../support/fakeCredentialStore';
import { runCli } from '../support/harness';
import type { HarnessOptions } from '../support/harness';

export const PROD_URL = 'https://prod.convex.cloud';
export const DEV_URL = 'https://dev.convex.cloud';
export const SESSION_ID = 'session-apps-0001';
export const SAVED_AT = 1_690_000_000_000;

export const OPERATOR: FakeIdentity = {
  userId: 'users_operator',
  name: 'Jane Tan',
  accessLevel: 'user',
  authMethod: 'login_code',
  permissions: ['applications:manage'],
};

export function credential(sessionId = SESSION_ID, deploymentUrl = PROD_URL): StoredCredential {
  return { sessionId, deploymentUrl, savedAt: SAVED_AT };
}

export function createCredentialStore(
  stored: StoredCredential = credential()
): FakeCredentialStore {
  return createFakeCredentialStore({ files: [['prod', stored]] });
}

export function createDevCredentialStore(
  stored: StoredCredential = credential(SESSION_ID, DEV_URL)
): FakeCredentialStore {
  return createFakeCredentialStore({ files: [['dev', stored]] });
}

export function applicationsState(
  applications: FakeApplication[],
  overrides: Partial<FakeServerState> = {}
): FakeServerState {
  return {
    sessions: { [SESSION_ID]: OPERATOR },
    codes: {},
    applications,
    candidates: [],
    referenceWritesEnabled: true,
    unknownSessionReason: 'session_not_found',
    ...overrides,
  };
}

export function backendWith(
  state: FakeServerState,
  options: Omit<FakeBackendOptions, 'state'> = {}
): FakeBackend {
  return createFakeBackend({ ...options, state });
}

export function runApps(argv: readonly string[], options: HarnessOptions = {}) {
  return runCli(argv, { modules: [applicationsModule], ...options });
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
