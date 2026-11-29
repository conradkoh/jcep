import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  credentialFile,
  E2E_DEPLOYMENT_URL,
  E2E_LOGIN_CODE,
  e2eServerState,
  writeCredentialFile,
  writeServerState,
} from './fixtures';

const PACKAGE_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const ENTRY = join(PACKAGE_ROOT, 'tests/e2e/e2eEntry.ts');
const BUN = join(PACKAGE_ROOT, '../../node_modules/.bin/bun');

interface SpawnResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

let workDir: string;
let configHome: string;
let serverStatePath: string;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), 'jcep-cli-e2e-'));
  configHome = join(workDir, 'config');
  serverStatePath = join(workDir, 'server.json');
  writeServerState(serverStatePath, e2eServerState());
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
});

function runJcep(args: readonly string[]): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(BUN, [ENTRY, ...args], {
      cwd: PACKAGE_ROOT,
      env: { ...process.env, XDG_CONFIG_HOME: configHome, JCEP_E2E_SERVER_STATE: serverStatePath },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

function readServerState(): Record<string, unknown> {
  return JSON.parse(readFileSync(serverStatePath, 'utf8')) as Record<string, unknown>;
}

describe('jcep cli e2e: discovery', () => {
  it('lists the auth module on first-time discovery with no credential file', async () => {
    const result = await runJcep([]);

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('Modules:');
    expect(result.stdout).toContain('  auth            Log in, log out, and show who you are.');
    expect(existsSync(credentialFile(configHome, 'prod'))).toBe(false);
  });
});

describe('jcep cli e2e: login', () => {
  it('logs in with --code, writing a 0600 credential and no secrets', async () => {
    const result = await runJcep(['auth', 'login', '--code', E2E_LOGIN_CODE]);

    expect(result.code).toBe(0);
    expect(result.stdout).toBe('Logged in to production as Jane Tan (user).\n');
    expect(result.stderr).toBe('Target: production\n');

    const file = credentialFile(configHome, 'prod');
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const stored = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    expect(stored.deploymentUrl).toBe(E2E_DEPLOYMENT_URL);
    expect(stored.target).toBe('prod');
    expect(typeof stored.sessionId).toBe('string');
    expect(stored.sessionId).not.toBe('');

    const captured = `${result.stdout}${result.stderr}`;
    expect(captured).not.toContain(stored.sessionId as string);
    expect(captured).not.toContain(E2E_LOGIN_CODE);
  });

  it('reports whoami as one JSON line after a login', async () => {
    expect((await runJcep(['auth', 'login', '--code', E2E_LOGIN_CODE])).code).toBe(0);

    const result = await runJcep(['auth', 'whoami', '--json']);

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const lines = result.stdout.trimEnd().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({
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

  it('logs out, removing the file and the server session', async () => {
    expect((await runJcep(['auth', 'login', '--code', E2E_LOGIN_CODE])).code).toBe(0);
    const result = await runJcep(['auth', 'logout']);

    expect(result.code).toBe(0);
    expect(result.stdout).toBe('Logged out of production.\n');
    expect(result.stderr).toBe('Target: production\n');
    expect(existsSync(credentialFile(configHome, 'prod'))).toBe(false);
    expect(readServerState().sessions).toEqual({});
  });
});

describe('jcep cli e2e: failures', () => {
  it('removes a stale credential through whoami JSON', async () => {
    writeCredentialFile({ configHome, target: 'prod', sessionId: 'stale-session' });
    const result = await runJcep(['auth', 'whoami', '--json']);

    expect(result.code).toBe(3);
    expect(result.stderr).toBe('');
    const lines = result.stdout.trimEnd().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({
      ok: false,
      target: 'prod',
      command: 'auth.whoami',
      error: {
        code: 'NOT_LOGGED_IN',
        message: 'Not logged in to production (session not found). Run: pnpm jcep auth login',
        details: { reason: 'session_not_found', localCredentialRemoved: true },
      },
    });
    expect(existsSync(credentialFile(configHome, 'prod'))).toBe(false);
  });

  it('prints the not-logged-in envelope with no login', async () => {
    const result = await runJcep(['auth', 'whoami', '--json']);

    expect(result.code).toBe(3);
    expect(result.stderr).toBe('');
    const lines = result.stdout.trimEnd().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({
      ok: false,
      target: 'prod',
      command: 'auth.whoami',
      error: { code: 'NOT_LOGGED_IN', details: { reason: 'no_stored_login' } },
    });
  });

  it('refuses login without a code in a non-TTY shell', async () => {
    const result = await runJcep(['auth', 'login', '--json']);

    expect(result.code).toBe(2);
    expect(result.stderr).toBe('');
    const lines = result.stdout.trimEnd().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({
      ok: false,
      error: { code: 'USAGE_CODE_REQUIRED' },
    });
    const state = readServerState();
    expect(state.sessions).toEqual({});
    expect(Object.keys(state.codes as Record<string, unknown>)).toEqual(['ABCDEFGH']);
  });
});
