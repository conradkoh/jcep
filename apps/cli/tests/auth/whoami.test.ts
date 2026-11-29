import { describe, expect, it } from 'vitest';

import {
  backendWith,
  createCredentialStore,
  credential,
  deferred,
  JANE,
  liveState,
  SESSION_ID,
  runAuth,
} from './helpers';
import type { Deferred } from './helpers';
import { checkingLogin } from '../../src/modules/auth/copy';
import { renderWhoami } from '../../src/modules/auth/render';
import { CredentialStoreError } from '../../src/ports/CredentialStore';
import type { JcepBackend } from '../../src/ports/JcepBackend';
import { expectNoSecrets, oneJsonLine } from '../support/assertions';
import { createFakeClock } from '../support/fakeClock';
import { createFakeCredentialStore } from '../support/fakeCredentialStore';

const VIEW = {
  target: 'production' as const,
  name: 'Jane Tan',
  accessLevel: 'user' as const,
  authMethod: 'login_code',
  canManageApplications: true,
};

describe('auth whoami', () => {
  it('prints the identity rows with the target first and no banner', async () => {
    const result = await runAuth(['auth', 'whoami'], {
      credentials: createCredentialStore(),
      backend: backendWith(liveState()),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toEqual([]);
    expect(result.stdout).toEqual(renderWhoami(VIEW));
    expect(result.backendCalls).toEqual([{ method: 'getState', args: [SESSION_ID] }]);
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read']);
    expectNoSecrets(result, [SESSION_ID]);
  });

  it('prints the JSON identity without a stored credential in the payload', async () => {
    const result = await runAuth(['auth', 'whoami', '--json'], {
      credentials: createCredentialStore(),
      backend: backendWith(liveState()),
    });

    expect(result.exitCode).toBe(0);
    expect(oneJsonLine(result)).toEqual({
      ok: true,
      target: 'prod',
      command: 'auth.whoami',
      data: {
        name: 'Jane Tan',
        accessLevel: 'user',
        authMethod: 'login_code',
        canManageApplications: true,
      },
    });
  });

  it('refuses with no stored login and makes no backend call', async () => {
    const result = await runAuth(['auth', 'whoami']);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toEqual([
      'Error: Not logged in to production (no stored login). Run: pnpm jcep auth login',
    ]);
    expect(result.backendCalls).toEqual([]);
  });

  it('carries the reason in the JSON details', async () => {
    const result = await runAuth(['auth', 'whoami', '--json']);

    expect(result.exitCode).toBe(3);
    expect(oneJsonLine(result)).toMatchObject({
      error: {
        code: 'NOT_LOGGED_IN',
        details: { reason: 'no_stored_login', localCredentialRemoved: false },
      },
    });
  });

  it('removes a stale login with compare-and-delete', async () => {
    const result = await runAuth(['auth', 'whoami'], {
      credentials: createCredentialStore(credential('stale-0001')),
      backend: backendWith(liveState(JANE, 'other-session')),
    });

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toEqual([
      'Error: Not logged in to production (session not found). Run: pnpm jcep auth login',
      'Removed the stored login for production on this machine.',
    ]);
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read', 'remove']);
    expect(result.credentialCalls[1].onlyIfSessionId).toBe('stale-0001');
    expect(result.credentials.files.has('prod')).toBe(false);
    expectNoSecrets(result, ['stale-0001']);
  });

  it('reports a removed stale login in the JSON details', async () => {
    const result = await runAuth(['auth', 'whoami', '--json'], {
      credentials: createCredentialStore(credential('stale-0001')),
      backend: backendWith(liveState(JANE, 'other-session')),
    });

    expect(oneJsonLine(result)).toMatchObject({
      error: {
        code: 'NOT_LOGGED_IN',
        details: { reason: 'session_not_found', localCredentialRemoved: true },
      },
    });
  });

  it('refuses an unreadable credential without contacting the backend', async () => {
    const credentials = createFakeCredentialStore({
      failRead: new CredentialStoreError('insecure'),
    });
    const result = await runAuth(['auth', 'whoami'], { credentials });

    expect(result.exitCode).toBe(3);
    expect(result.backendCalls).toEqual([]);
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read']);
    expect(result.stderr[0]).toContain('stored login file is unreadable');
  });

  it('refuses a credential for another deployment without contacting the backend', async () => {
    const result = await runAuth(['auth', 'whoami'], {
      credentials: createCredentialStore(credential(SESSION_ID, 'https://other.convex.cloud')),
    });

    expect(result.exitCode).toBe(3);
    expect(result.backendCalls).toEqual([]);
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read']);
    expect(result.stderr[0]).toContain('stored login is for a different deployment');
  });

  it('keeps the credential when the target is unreachable', async () => {
    const result = await runAuth(['auth', 'whoami'], {
      credentials: createCredentialStore(),
      backend: backendWith(liveState(), { failures: { getState: 'unreachable' } }),
    });

    expect(result.exitCode).toBe(5);
    expect(result.stderr).toEqual([
      'Error: Could not reach production. Your stored login was kept. Try again when the network is available.',
    ]);
    expect(result.credentials.files.has('prod')).toBe(true);
  });

  it('uses the dev credential for --dev without touching the prod file', async () => {
    const credentials = createFakeCredentialStore({
      files: [
        ['prod', credential()],
        ['dev', credential('dev-session', 'https://dev.convex.cloud')],
      ],
    });
    const result = await runAuth(['auth', 'whoami', '--dev'], {
      credentials,
      backend: backendWith(liveState(JANE, 'dev-session')),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout[0]).toBe('Target              dev');
    expect(result.backendCalls).toEqual([{ method: 'getState', args: ['dev-session'] }]);
    expect(credentials.files.has('prod')).toBe(true);
  });

  it('refuses --yes because whoami never confirms a write', async () => {
    const result = await runAuth(['auth', 'whoami', '--yes']);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toEqual([
      'Error: --yes does not apply to auth.whoami. Run: pnpm jcep auth --help',
    ]);
    expect(result.backendCalls).toEqual([]);
    expect(result.credentialCalls).toEqual([]);
  });
});

describe('auth whoami: progress', () => {
  function gatedBackend(started: Deferred<void>, release: Deferred<void>): JcepBackend {
    const backend = backendWith(liveState());
    const getState = backend.getState.bind(backend);
    return {
      ...backend,
      getState: async (sessionId) => {
        started.resolve();
        await release.promise;
        return getState(sessionId);
      },
    };
  }

  it('prints the check progress only after a second', async () => {
    const clock = createFakeClock();
    const started = deferred();
    const release = deferred();
    const pending = runAuth(['auth', 'whoami'], {
      credentials: createCredentialStore(),
      backend: gatedBackend(started, release),
      clock,
    });
    await started.promise;
    expect(clock.pendingDelays()).toEqual([1000]);
    clock.fireAll();
    release.resolve();
    const result = await pending;

    expect(result.exitCode).toBe(0);
    expect(result.stderr.filter((line) => line === checkingLogin('production'))).toHaveLength(1);
  });

  it('keeps stderr empty for progress in JSON mode', async () => {
    const clock = createFakeClock();
    const started = deferred();
    const release = deferred();
    const pending = runAuth(['auth', 'whoami', '--json'], {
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
