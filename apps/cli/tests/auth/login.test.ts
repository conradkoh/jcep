import { describe, expect, it } from 'vitest';

import {
  backendWith,
  credential,
  deferred,
  DEV_URL,
  freshState,
  grantCode,
  liveState,
  LOGIN_CODE,
  PLAIN_CODE,
  PROD_URL,
  SESSION_ID,
  VIEWER,
  runAuth,
} from './helpers';
import {
  loginDisabled,
  loginExpired,
  loginForceFailed,
  loginForceSigningOut,
  loginGuide,
  loginInvalidCode,
  loginNoPermission,
  loginProgress,
  loginRateLimited,
  loginSaveFailed,
  loginSavedIdentityFailed,
  loginSuccess,
  loginUnreachable,
  loginUserMissing,
  loginValidity,
  usageCodeEmpty,
  usageCodeRequired,
} from '../../src/modules/auth/copy';
import { CredentialStoreError } from '../../src/ports/CredentialStore';
import type { StoredCredential } from '../../src/ports/CredentialStore';
import type { JcepBackend } from '../../src/ports/JcepBackend';
import { expectNoSecrets, oneJsonLine } from '../support/assertions';
import type { FakeServerState } from '../support/fakeBackend';
import { createFakeClock } from '../support/fakeClock';
import { createFakeCredentialStore } from '../support/fakeCredentialStore';
import type { FakeCredentialStore } from '../support/fakeCredentialStore';
import type { HarnessResult } from '../support/harness';

function createStoreWithCredential(stored: StoredCredential = credential()): FakeCredentialStore {
  return createFakeCredentialStore({ files: [['prod', stored]] });
}

function storedCredential(result: HarnessResult): StoredCredential {
  const stored = result.credentials.files.get('prod');
  if (stored === undefined) throw new Error('expected a stored prod credential');
  return stored;
}

function sessionIdFrom(result: HarnessResult): string {
  const call = result.backendCalls.find((entry) => entry.method === 'verifyLoginCode');
  if (call === undefined) throw new Error('expected a verifyLoginCode call');
  const input = call.args[0] as { sessionId: string };
  return input.sessionId;
}

describe('auth login: success', () => {
  it('verifies the code, saves the login and prints the success line', async () => {
    const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE], {
      backend: backendWith(freshState()),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual([loginSuccess('production', 'Jane Tan', 'user')]);
    expect(result.stderr).toEqual(['Target: production']);
    expect(result.reads).toEqual([]);
    expect(result.backendCalls.map((call) => call.method)).toEqual(['verifyLoginCode', 'getState']);
    const stored = storedCredential(result);
    expect(result.backendCalls[0].args[0]).toEqual({
      code: LOGIN_CODE,
      sessionId: stored.sessionId,
    });
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read', 'write']);
    expect(stored).toEqual({
      sessionId: stored.sessionId,
      deploymentUrl: PROD_URL,
      savedAt: 1_700_000_000_000,
    });
    expectNoSecrets(result, [LOGIN_CODE, stored.sessionId]);
  });

  it('prints one JSON envelope and nothing on stderr in JSON mode', async () => {
    const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE, '--json'], {
      backend: backendWith(freshState()),
    });

    expect(result.exitCode).toBe(0);
    expect(oneJsonLine(result)).toEqual({
      ok: true,
      target: 'prod',
      command: 'auth.login',
      data: {
        status: 'logged_in',
        name: 'Jane Tan',
        accessLevel: 'user',
        canManageApplications: true,
        replacedExistingLogin: false,
      },
    });
  });
});

describe('auth login: code entry', () => {
  it('prompts with hidden input on a TTY', async () => {
    const result = await runAuth(['auth', 'login'], {
      stdinIsTTY: true,
      inputs: [LOGIN_CODE],
      backend: backendWith(freshState()),
    });

    expect(result.exitCode).toBe(0);
    expect(result.reads).toEqual([
      { kind: 'hidden', prompt: 'Login code (8 characters, dash optional): ' },
    ]);
    expect(result.stderr).toEqual(['Target: production', loginGuide(), loginValidity()]);
    expectNoSecrets(result, [LOGIN_CODE, storedCredential(result).sessionId]);
  });

  it('refuses an empty prompt answer without touching the backend', async () => {
    const result = await runAuth(['auth', 'login'], {
      stdinIsTTY: true,
      inputs: [''],
      backend: backendWith(freshState()),
    });

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toEqual([
      'Target: production',
      loginGuide(),
      loginValidity(),
      usageCodeEmpty(),
    ]);
    expect(result.backendCalls).toEqual([]);
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read']);
  });

  it('refuses a missing code in a non-interactive shell with no backend call', async () => {
    const result = await runAuth(['auth', 'login']);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toEqual(['Target: production', usageCodeRequired()]);
    expect(result.backendCalls).toEqual([]);
    expect(result.createBackendCalls).toHaveLength(1);
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read']);
  });

  it('refuses a missing code in JSON mode with one envelope line', async () => {
    const result = await runAuth(['auth', 'login', '--json']);

    expect(result.exitCode).toBe(2);
    expect(oneJsonLine(result)).toMatchObject({
      ok: false,
      target: 'prod',
      command: 'auth.login',
      error: { code: 'USAGE_CODE_REQUIRED' },
    });
  });

  it('refuses an empty --code value', async () => {
    const result = await runAuth(['auth', 'login', '--code=']);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toEqual(['Target: production', usageCodeRequired()]);
    expect(result.backendCalls).toEqual([]);
  });
});

describe('auth login: stored credential policy', () => {
  it('reports an existing valid login and does not verify another code', async () => {
    const result = await runAuth(['auth', 'login'], {
      credentials: createStoreWithCredential(),
      backend: backendWith(liveState()),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual([
      'Already logged in to production as Jane Tan (user). Use --force to log in again.',
    ]);
    expect(result.backendCalls.map((call) => call.method)).toEqual(['getState']);
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read']);
  });

  it('reports an existing valid login in JSON mode without writing', async () => {
    const result = await runAuth(['auth', 'login', '--json'], {
      credentials: createStoreWithCredential(),
      backend: backendWith(liveState()),
    });

    expect(result.exitCode).toBe(0);
    expect(oneJsonLine(result)).toMatchObject({
      ok: true,
      data: { status: 'already_logged_in', replacedExistingLogin: false },
    });
  });

  it('keeps the stored login when the target is unreachable', async () => {
    const result = await runAuth(['auth', 'login'], {
      credentials: createStoreWithCredential(),
      backend: backendWith(liveState(), { failures: { getState: 'unreachable' } }),
    });

    expect(result.exitCode).toBe(5);
    expect(result.stderr).toEqual([
      'Target: production',
      'Error: Could not reach production. Your stored login was kept. Try again when the network is available.',
    ]);
    expect(result.credentials.files.has('prod')).toBe(true);
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read']);
  });

  it('removes a stale stored login and logs in again', async () => {
    const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE], {
      credentials: createStoreWithCredential(credential('stale-0001')),
      backend: backendWith(freshState()),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain(
      'Stored login for production is no longer valid (session not found). Logging in again.'
    );
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read', 'remove', 'write']);
    expect(result.credentialCalls[1].onlyIfSessionId).toBe('stale-0001');
    expect(result.backendCalls.map((call) => call.method)).toEqual([
      'getState',
      'verifyLoginCode',
      'getState',
    ]);
  });

  it('ignores a credential for another deployment and overwrites it', async () => {
    const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE], {
      credentials: createStoreWithCredential(credential(SESSION_ID, 'https://other.convex.cloud')),
      backend: backendWith(freshState()),
    });

    expect(result.exitCode).toBe(0);
    expect(result.backendCalls[0].method).toBe('verifyLoginCode');
    expect(storedCredential(result).deploymentUrl).toBe(PROD_URL);
  });

  it('signs out the existing login first with --force', async () => {
    const result = await runAuth(['auth', 'login', '--force', '--code', LOGIN_CODE], {
      credentials: createStoreWithCredential(),
      backend: backendWith(liveState()),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain(loginForceSigningOut('production'));
    expect(result.backendCalls.map((call) => call.method)).toEqual([
      'logout',
      'verifyLoginCode',
      'getState',
    ]);
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read', 'remove', 'write']);
    expect(result.credentialCalls[1].onlyIfSessionId).toBe(SESSION_ID);
  });

  it('marks --force logins as replaced in JSON mode', async () => {
    const result = await runAuth(['auth', 'login', '--force', '--code', LOGIN_CODE, '--json'], {
      credentials: createStoreWithCredential(),
      backend: backendWith(liveState()),
    });

    expect(result.exitCode).toBe(0);
    expect(oneJsonLine(result)).toMatchObject({
      data: { status: 'logged_in', replacedExistingLogin: true },
    });
  });

  it('still logs in when --force cannot sign the old session out', async () => {
    const result = await runAuth(['auth', 'login', '--force', '--code', LOGIN_CODE], {
      credentials: createStoreWithCredential(),
      backend: backendWith(liveState(), { failures: { logout: 'function_error' } }),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain(loginForceFailed('production'));
    expect(result.stdout).toEqual([loginSuccess('production', 'Jane Tan', 'user')]);
  });
});

describe('auth login: rejected codes', () => {
  const rows: { name: string; codes: FakeServerState['codes']; line: string }[] = [
    { name: 'invalid code', codes: {}, line: loginInvalidCode() },
    {
      name: 'expired code',
      codes: { [PLAIN_CODE]: { outcome: 'reject' as const, reason: 'code_expired' as const } },
      line: loginExpired(),
    },
    {
      name: 'rate limited',
      codes: {
        [PLAIN_CODE]: {
          outcome: 'reject' as const,
          reason: 'rate_limited' as const,
          retryAfterSeconds: 30,
        },
      },
      line: loginRateLimited(30),
    },
    {
      name: 'unknown account',
      codes: { [PLAIN_CODE]: { outcome: 'reject' as const, reason: 'user_not_found' as const } },
      line: loginUserMissing(),
    },
  ];

  for (const row of rows) {
    it(`rejects a ${row.name} without writing a credential`, async () => {
      const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE], {
        backend: backendWith(freshState({ codes: row.codes })),
      });

      expect(result.exitCode).toBe(3);
      expect(result.stderr.at(-1)).toBe(row.line);
      expect(result.credentialCalls.map((call) => call.method)).toEqual(['read']);
      expectNoSecrets(result, [LOGIN_CODE, sessionIdFrom(result)]);
    });
  }

  it('carries retryAfterSeconds in the JSON details', async () => {
    const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE, '--json'], {
      backend: backendWith(
        freshState({
          codes: {
            [PLAIN_CODE]: { outcome: 'reject', reason: 'rate_limited', retryAfterSeconds: 30 },
          },
        })
      ),
    });

    expect(oneJsonLine(result)).toMatchObject({
      error: {
        code: 'LOGIN_CODE_REJECTED',
        details: { reason: 'rate_limited', retryAfterSeconds: 30 },
      },
    });
  });

  it('reports login as disabled and writes nothing', async () => {
    const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE], {
      backend: backendWith(freshState({ codes: { [PLAIN_CODE]: { outcome: 'disabled' } } })),
    });

    expect(result.exitCode).toBe(5);
    expect(result.stderr.at(-1)).toBe(loginDisabled('production'));
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read']);
  });
});

describe('auth login: backend and save failures', () => {
  it('reports an unreachable verify and writes nothing', async () => {
    const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE], {
      backend: backendWith(freshState(), { failures: { verifyLoginCode: 'unreachable' } }),
    });

    expect(result.exitCode).toBe(5);
    expect(result.stderr.at(-1)).toBe(loginUnreachable('production'));
    expect(result.credentials.files.has('prod')).toBe(false);
  });

  it('keeps the saved login when the identity check is unreachable', async () => {
    const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE], {
      backend: backendWith(freshState(), { failures: { getState: 'unreachable' } }),
    });

    expect(result.exitCode).toBe(5);
    expect(result.stderr.at(-1)).toBe(loginSavedIdentityFailed('production', ''));
    expect(result.credentials.files.has('prod')).toBe(true);
    expect(result.stdout).toEqual([]);
  });

  it('removes the saved login when the identity check says it is gone', async () => {
    const backend = backendWith(freshState());
    const wrapped: JcepBackend = {
      ...backend,
      getState: async () => ({ state: 'unauthenticated', reason: 'session_not_found' }),
    };
    const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE], { backend: wrapped });

    expect(result.exitCode).toBe(3);
    expect(result.credentials.files.has('prod')).toBe(false);
    expect(result.stderr).toContain('Removed the stored login for production on this machine.');
    expect(result.credentialCalls.at(-1)).toMatchObject({ method: 'remove' });
    expect(result.credentialCalls.at(-1)?.onlyIfSessionId).toBe(sessionIdFrom(result));
  });

  it('logs out the server session when the credential cannot be saved', async () => {
    const credentials = createFakeCredentialStore();
    credentials.failWrite = new CredentialStoreError('io');
    const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE], {
      credentials,
      backend: backendWith(freshState()),
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr.at(-1)).toBe(loginSaveFailed('production', true));
    expect(result.backendCalls.map((call) => call.method)).toEqual(['verifyLoginCode', 'logout']);
    expect(result.credentials.files.has('prod')).toBe(false);
  });

  it('only tells the user to ask for revocation when the best-effort logout failed', async () => {
    const credentials = createFakeCredentialStore();
    credentials.failWrite = new CredentialStoreError('io');
    const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE], {
      credentials,
      backend: backendWith(freshState(), { failures: { logout: 'unreachable' } }),
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr.at(-1)).toBe(loginSaveFailed('production', false));
    expect(result.backendCalls.map((call) => call.method)).toEqual(['verifyLoginCode', 'logout']);
  });
});

describe('auth login: identity and target', () => {
  it('warns when the account cannot manage applications', async () => {
    const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE], {
      backend: backendWith(freshState({ codes: grantCode(VIEWER) })),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual([loginSuccess('production', 'Ben Lim', 'user')]);
    expect(result.stderr).toEqual(['Target: production', loginNoPermission()]);
  });

  it('carries canManageApplications false in JSON and stays quiet on stderr', async () => {
    const result = await runAuth(['auth', 'login', '--code', LOGIN_CODE, '--json'], {
      backend: backendWith(freshState({ codes: grantCode(VIEWER) })),
    });

    expect(oneJsonLine(result)).toMatchObject({ data: { canManageApplications: false } });
  });

  it('stores a --dev login under the dev target only', async () => {
    const result = await runAuth(['auth', 'login', '--dev', '--code', LOGIN_CODE], {
      backend: backendWith(freshState()),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr[0]).toBe('Target: dev');
    expect(result.credentials.files.has('prod')).toBe(false);
    const stored = result.credentials.files.get('dev');
    expect(stored?.deploymentUrl).toBe(DEV_URL);
  });
});

describe('auth login: progress', () => {
  it('prints the verify progress only after a second and once', async () => {
    const clock = createFakeClock();
    const backend = backendWith(freshState());
    const verify = backend.verifyLoginCode.bind(backend);
    const started = deferred();
    const release = deferred();
    const gated: JcepBackend = {
      ...backend,
      verifyLoginCode: async (input) => {
        started.resolve();
        await release.promise;
        return verify(input);
      },
    };

    const pending = runAuth(['auth', 'login', '--code', LOGIN_CODE], { backend: gated, clock });
    await started.promise;
    expect(clock.pendingDelays()).toEqual([1000]);
    clock.fireAll();
    release.resolve();
    const result = await pending;

    expect(result.exitCode).toBe(0);
    expect(result.stderr.filter((line) => line === loginProgress('production'))).toHaveLength(1);
    expect(clock.pendingDelays()).toEqual([]);
  });

  it('keeps stderr empty for progress in JSON mode', async () => {
    const clock = createFakeClock();
    const backend = backendWith(freshState());
    const verify = backend.verifyLoginCode.bind(backend);
    const started = deferred();
    const release = deferred();
    const gated: JcepBackend = {
      ...backend,
      verifyLoginCode: async (input) => {
        started.resolve();
        await release.promise;
        return verify(input);
      },
    };

    const pending = runAuth(['auth', 'login', '--code', LOGIN_CODE, '--json'], {
      backend: gated,
      clock,
    });
    await started.promise;
    expect(clock.pendingDelays()).toEqual([]);
    clock.fireAll();
    release.resolve();
    const result = await pending;

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toEqual([]);
    expectNoSecrets(result, [LOGIN_CODE]);
  });
});
