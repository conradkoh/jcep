import { describe, expect, it } from 'vitest';

import {
  backendWith,
  createCredentialStore,
  deferred,
  liveState,
  SESSION_ID,
  runAuth,
} from './helpers';
import type { Deferred } from './helpers';
import {
  logoutNone,
  logoutSuccess,
  logoutUnreachable,
  logoutUnreachableHint,
  signingOut,
} from '../../src/modules/auth/copy';
import { CredentialStoreError } from '../../src/ports/CredentialStore';
import type { JcepBackend } from '../../src/ports/JcepBackend';
import { expectNoSecrets, oneJsonLine } from '../support/assertions';
import { createFakeClock } from '../support/fakeClock';
import { createFakeCredentialStore } from '../support/fakeCredentialStore';

describe('auth logout', () => {
  it('signs out and removes the stored login', async () => {
    const result = await runAuth(['auth', 'logout'], {
      credentials: createCredentialStore(),
      backend: backendWith(liveState()),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual([logoutSuccess('production')]);
    expect(result.stderr).toEqual(['Target: production']);
    expect(result.backendCalls.map((call) => call.method)).toEqual(['logout']);
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read', 'remove']);
    expect(result.credentialCalls[1].onlyIfSessionId).toBe(SESSION_ID);
    expect(result.credentials.files.has('prod')).toBe(false);
    expectNoSecrets(result, [SESSION_ID]);
  });

  it('prints the logged_out envelope in JSON mode', async () => {
    const result = await runAuth(['auth', 'logout', '--json'], {
      credentials: createCredentialStore(),
      backend: backendWith(liveState()),
    });

    expect(result.exitCode).toBe(0);
    expect(oneJsonLine(result)).toEqual({
      ok: true,
      target: 'prod',
      command: 'auth.logout',
      data: { status: 'logged_out' },
    });
  });

  it('does nothing when there is no stored login', async () => {
    const result = await runAuth(['auth', 'logout']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual([logoutNone('production')]);
    expect(result.backendCalls).toEqual([]);
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read']);
  });

  it('discards an unusable credential without contacting the backend', async () => {
    const credentials = createFakeCredentialStore({
      failRead: new CredentialStoreError('corrupt'),
    });
    const result = await runAuth(['auth', 'logout'], { credentials });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual([logoutNone('production')]);
    expect(result.backendCalls).toEqual([]);
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read', 'remove']);
    expect(result.credentialCalls[1].onlyIfSessionId).toBeUndefined();
  });

  it('removes the login and warns when the target is unreachable', async () => {
    const result = await runAuth(['auth', 'logout'], {
      credentials: createCredentialStore(),
      backend: backendWith(liveState(), { failures: { logout: 'unreachable' } }),
    });

    expect(result.exitCode).toBe(5);
    expect(result.stderr).toEqual([
      'Target: production',
      logoutUnreachable('production'),
      logoutUnreachableHint(),
    ]);
    expect(result.credentials.files.has('prod')).toBe(false);
  });

  it('carries the server-session warning in the JSON details with no stderr', async () => {
    const result = await runAuth(['auth', 'logout', '--json'], {
      credentials: createCredentialStore(),
      backend: backendWith(liveState(), { failures: { logout: 'unreachable' } }),
    });

    expect(result.exitCode).toBe(5);
    expect(oneJsonLine(result)).toMatchObject({
      error: {
        code: 'TARGET_UNAVAILABLE',
        details: { serverSessionMayBeActive: true },
      },
    });
  });

  it('treats any other backend failure as internal and still removes the login', async () => {
    const result = await runAuth(['auth', 'logout'], {
      credentials: createCredentialStore(),
      backend: backendWith(liveState(), { failures: { logout: 'forbidden' } }),
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toEqual([
      'Target: production',
      'Error: Unexpected internal error.',
      logoutUnreachableHint(),
    ]);
    expect(result.credentials.files.has('prod')).toBe(false);
  });

  it('fails when the credential cannot be removed', async () => {
    const credentials = createCredentialStore();
    credentials.failRemove = new CredentialStoreError('io');
    const result = await runAuth(['auth', 'logout'], {
      credentials,
      backend: backendWith(liveState()),
    });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toEqual([]);
    expect(result.stderr.at(-1)).toBe('Error: Unexpected internal error.');
  });
});

describe('auth logout: progress', () => {
  function gatedBackend(started: Deferred<void>, release: Deferred<void>): JcepBackend {
    const backend = backendWith(liveState());
    const logout = backend.logout.bind(backend);
    const gated: JcepBackend = {
      ...backend,
      logout: async (sessionId) => {
        started.resolve();
        await release.promise;
        return logout(sessionId);
      },
    };
    return gated;
  }

  it('prints the sign-out progress only after a second', async () => {
    const clock = createFakeClock();
    const started = deferred();
    const release = deferred();
    const pending = runAuth(['auth', 'logout'], {
      credentials: createCredentialStore(),
      backend: gatedBackend(started, release),
      clock,
    });
    await started.promise;
    expect(clock.pendingDelays()).toEqual([1000]);
    expect(clock.pendingDelays()).toHaveLength(1);
    clock.fireAll();
    release.resolve();
    const result = await pending;

    expect(result.exitCode).toBe(0);
    expect(result.stderr.filter((line) => line === signingOut('production'))).toHaveLength(1);
  });

  it('keeps stderr empty for progress in JSON mode', async () => {
    const clock = createFakeClock();
    const started = deferred();
    const release = deferred();
    const pending = runAuth(['auth', 'logout', '--json'], {
      credentials: createCredentialStore(),
      backend: gatedBackend(started, release),
      clock,
    });
    await started.promise;
    expect(clock.pendingDelays()).toEqual([]);
    clock.fireAll();
    release.resolve();
    const result = await pending;

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toEqual([]);
  });
});
