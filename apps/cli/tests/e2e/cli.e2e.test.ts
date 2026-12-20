import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  ACTIVE_2026_ID,
  credentialFile,
  E2E_DEPLOYMENT_URL,
  E2E_IDENTITY,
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

function readServerState(): ServerStateFile {
  return JSON.parse(readFileSync(serverStatePath, 'utf8')) as ServerStateFile;
}

interface ServerStateFile {
  applications: { _id: string; archivedAt: number | null; archivedBy: string | null }[];
  contacts?: { memberId: string; tags?: { namespace: string; value: string }[] }[];
  questionBanks?: { id: string; state: string }[];
  referenceWritesEnabled?: boolean;
  sessions: Record<string, unknown>;
  codes: Record<string, unknown>;
}

function jsonLine(stdout: string): Record<string, unknown> {
  const lines = stdout.trimEnd().split('\n');
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0]) as Record<string, unknown>;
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

const APPLICATIONS_LIST = [
  'Active applications: 3',
  '',
  '2026 - 2 applications',
  'ID                                MEMBER    SUBMITTED   NAME                      1ST  2ND',
  'jd7fag745s4vf4jhbsxcapk2r58k5a3x  M00001    2026-11-29  Jane Tan                  RK   DR',
  'k3m9p0q2w7x1z5v8b4n6c2d9f1g3h5j7  M00002    2026-11-27  Jonathan Alexander Ta...  RK   -',
  '',
  '2025 - 1 application',
  'ID                                MEMBER    SUBMITTED   NAME                      1ST  2ND',
  'q0w2e4r6t8y0u1i3o5p7a9s1d3f5g7h9  M00003    2025-11-02  Tan Ah Kow                ER   -',
];

const APPLICATION_DETAIL = [
  'Application ID    jd7fag745s4vf4jhbsxcapk2r58k5a3x',
  'Member ID         M00001',
  'Status            Active',
  'Full name         Jane Tan',
  'Contact number    +65 9123 4567',
  'Submitted         2026-11-29 14:05',
  'Submission year   2026',
  'First choice      RK',
  'Reason            Wants to serve younger boys',
  'Second choice     DR',
  'Reason            -',
  'Motto and pledge  Acknowledged',
  'Archived at       -',
  'Archived by       -',
];

const SUMMARY = [
  'Total applications (active and archived): 4',
  '',
  'YEAR    COUNT',
  '2026        2',
  '2025        2',
];

async function login(): Promise<void> {
  expect((await runJcep(['auth', 'login', '--code', E2E_LOGIN_CODE])).code).toBe(0);
}

describe('jcep cli e2e: applications', () => {
  it('lists applications grouped by year', async () => {
    await login();
    const result = await runJcep(['applications', 'list']);

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('Target: production\n');
    expect(result.stdout).toBe(`${APPLICATIONS_LIST.join('\n')}\n`);
  });

  it('lists applications as one JSON line without contact details or reasons', async () => {
    await login();
    const result = await runJcep(['applications', 'list', '--json']);

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const envelope = jsonLine(result.stdout);
    const data = envelope.data as {
      view: string;
      totalCount: number;
      groups: {
        submissionYear: number;
        count: number;
        applications: Record<string, unknown>[];
      }[];
    };
    expect(envelope).toMatchObject({ ok: true, target: 'prod', command: 'applications.list' });
    expect(data.view).toBe('active');
    expect(data.totalCount).toBe(3);
    expect(data.groups.map((group) => [group.submissionYear, group.count])).toEqual([
      [2026, 2],
      [2025, 1],
    ]);
    expect(Object.keys(data.groups[0].applications[0]).sort()).toEqual([
      'ageGroupChoice1',
      'ageGroupChoice2',
      'applicationId',
      'archivedAt',
      'fullName',
      'memberId',
      'submissionYear',
      'submittedAt',
    ]);
    expect(result.stdout).not.toContain('+65 9123 4567');
    expect(result.stdout).not.toContain('Wants to serve younger boys');
  });

  it('shows one application', async () => {
    await login();
    const result = await runJcep(['applications', 'show', ACTIVE_2026_ID]);

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('Target: production\n');
    expect(result.stdout).toBe(`${APPLICATION_DETAIL.join('\n')}\n`);
  });

  it('summarises applications by year', async () => {
    await login();
    const result = await runJcep(['applications', 'summary']);

    expect(result.code).toBe(0);
    expect(result.stdout).toBe(`${SUMMARY.join('\n')}\n`);
  });

  it('archives an application, persists it, and reports the second run as unchanged', async () => {
    await login();
    const first = await runJcep([
      'applications',
      'archive',
      ACTIVE_2026_ID,
      '--prod',
      '--yes',
      '--json',
    ]);

    expect(first.code).toBe(0);
    expect(first.stderr).toBe('');
    expect(jsonLine(first.stdout)).toEqual({
      ok: true,
      target: 'prod',
      command: 'applications.archive',
      data: { applicationId: ACTIVE_2026_ID, archived: true, changed: true },
    });
    const stored = readServerState().applications.find(
      (application) => application._id === ACTIVE_2026_ID
    );
    expect(typeof stored?.archivedAt).toBe('number');
    expect(stored?.archivedBy).toBe(E2E_IDENTITY.userId);
    const archivedAt = stored?.archivedAt;

    const second = await runJcep([
      'applications',
      'archive',
      ACTIVE_2026_ID,
      '--prod',
      '--yes',
      '--json',
    ]);

    expect(second.code).toBe(0);
    expect(second.stderr).toBe('');
    expect(jsonLine(second.stdout)).toMatchObject({
      data: { applicationId: ACTIVE_2026_ID, archived: true, changed: false },
    });
    const unchanged = readServerState().applications.find(
      (application) => application._id === ACTIVE_2026_ID
    );
    expect(unchanged?.archivedAt).toBe(archivedAt);
  });

  it('unarchives an archived application', async () => {
    await login();
    expect(
      (await runJcep(['applications', 'archive', ACTIVE_2026_ID, '--prod', '--yes', '--json'])).code
    ).toBe(0);

    const result = await runJcep([
      'applications',
      'unarchive',
      ACTIVE_2026_ID,
      '--prod',
      '--yes',
      '--json',
    ]);

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(jsonLine(result.stdout)).toEqual({
      ok: true,
      target: 'prod',
      command: 'applications.unarchive',
      data: { applicationId: ACTIVE_2026_ID, archived: false, changed: true },
    });
    const stored = readServerState().applications.find(
      (application) => application._id === ACTIVE_2026_ID
    );
    expect(stored?.archivedAt).toBeNull();
  });

  it('refuses a write without a target and leaves the server state untouched', async () => {
    await login();
    const before = readFileSync(serverStatePath, 'utf8');
    const result = await runJcep(['applications', 'archive', ACTIVE_2026_ID, '--json']);

    expect(result.code).toBe(2);
    expect(result.stderr).toBe('');
    expect(jsonLine(result.stdout)).toMatchObject({
      ok: false,
      target: null,
      command: 'applications.archive',
      error: { code: 'USAGE_TARGET_REQUIRED' },
    });
    expect(readFileSync(serverStatePath, 'utf8')).toBe(before);
  });
});

describe('jcep cli e2e: programme candidates', () => {
  async function loginDev(): Promise<void> {
    const result = await runJcep(['auth', 'login', '--dev', '--code', E2E_LOGIN_CODE]);
    expect(result.code).toBe(0);
  }

  it('creates a dual-batch candidate and reads the contact back', async () => {
    await loginDev();
    const inputPath = join(workDir, 'candidate.json');
    writeFileSync(
      inputPath,
      JSON.stringify({ fullName: 'Zoe Lim', birthYear: 2008, batchYears: [2027, 2028] })
    );

    const created = await runJcep([
      'programme-candidates',
      'create',
      '--input',
      inputPath,
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(created.code).toBe(0);
    expect(jsonLine(created.stdout)).toMatchObject({
      ok: true,
      target: 'dev',
      command: 'programme-candidates.create',
      data: {
        memberId: 'M00040',
        fullName: 'Zoe Lim',
        birthYear: 2008,
        batchYears: [2027, 2028],
        createdContact: true,
      },
    });

    for (const year of [2027, 2028]) {
      const listed = await runJcep([
        'programme-candidates',
        'list',
        '--batch',
        String(year),
        '--dev',
        '--json',
      ]);
      expect(listed.code).toBe(0);
      const data = jsonLine(listed.stdout).data as { items: { memberId: string }[] };
      expect(data.items.map((row) => row.memberId)).toContain('M00040');
    }

    const shown = await runJcep(['contacts', 'show', 'M00040', '--dev', '--json']);
    expect(shown.code).toBe(0);
    const contact = jsonLine(shown.stdout).data as {
      tags: { namespace: string; value: string; endedAt: number | null }[];
      legacyCandidateId: string | null;
    };
    expect(contact.tags.filter((tag) => tag.endedAt === null).map((tag) => tag.value)).toEqual([
      '2027',
      '2028',
    ]);
    expect(contact.legacyCandidateId).toBeNull();

    const updatePath = join(workDir, 'candidate-update.json');
    writeFileSync(updatePath, JSON.stringify({ batchYears: [2028] }));
    const updated = await runJcep([
      'programme-candidates',
      'update',
      'M00040',
      '--input',
      updatePath,
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(updated.code).toBe(0);
    expect(jsonLine(updated.stdout)).toMatchObject({
      data: { memberId: 'M00040', batchYears: [2028] },
    });

    const deleted = await runJcep([
      'programme-candidates',
      'delete',
      'M00040',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(deleted.code).toBe(0);
    expect(jsonLine(deleted.stdout)).toMatchObject({
      data: { memberId: 'M00040', roleEnded: true },
    });

    const afterDelete = await runJcep(['contacts', 'show', 'M00040', '--dev', '--json']);
    expect(afterDelete.code).toBe(0);
    const survivor = jsonLine(afterDelete.stdout).data as {
      tags: { namespace: string; value: string; endedAt: number | null }[];
    };
    expect(survivor.tags.filter((tag) => tag.endedAt === null).map((tag) => tag.value)).toEqual([
      '2028',
    ]);

    const filtered = await runJcep([
      'contacts',
      'list',
      '--tag',
      'jcep_batch:2028',
      '--dev',
      '--json',
    ]);
    expect(filtered.code).toBe(0);
    const members = (jsonLine(filtered.stdout).data as { items: { memberId: string }[] }).items;
    expect(members.map((row) => row.memberId)).toContain('M00040');
  });

  it('refuses a missing input path without echoing the path', async () => {
    await loginDev();
    const missingPath = join(workDir, 'does-not-exist.json');
    const result = await runJcep([
      'programme-candidates',
      'create',
      '--input',
      missingPath,
      '--dev',
      '--yes',
      '--json',
    ]);

    expect(result.code).toBe(2);
    expect(result.stderr).toBe('');
    const envelope = jsonLine(result.stdout);
    expect(envelope).toMatchObject({
      ok: false,
      command: 'programme-candidates.create',
      error: {
        code: 'INVALID_INPUT',
        message: 'Could not read the input file. Use a readable UTF-8 file under 64 KiB.',
      },
    });
    expect(result.stdout).not.toContain(missingPath);
  });

  it('lists candidates as one JSON line with nothing on stderr', async () => {
    await loginDev();
    const result = await runJcep(['programme-candidates', 'list', '--dev', '--json']);

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const envelope = jsonLine(result.stdout);
    expect(envelope).toMatchObject({
      ok: true,
      target: 'dev',
      command: 'programme-candidates.list',
    });
    const data = envelope.data as { items: { memberId: string }[]; nextCursor: string | null };
    expect(data.nextCursor).toBeNull();
    expect(data.items.map((row) => row.memberId)).toContain('M00008');
    expect(data.items.map((row) => row.memberId)).toContain('M00039');
  });
});

describe('jcep cli e2e: versioned content and contracts', () => {
  async function loginDev(): Promise<void> {
    const result = await runJcep(['auth', 'login', '--dev', '--code', E2E_LOGIN_CODE]);
    expect(result.code).toBe(0);
  }

  it('reads the rotation calendar contract and publishes a review bank across the process boundary', async () => {
    await loginDev();

    const contract = await runJcep([
      'reference-contracts',
      'show',
      'rotation-calendar',
      '--dev',
      '--json',
    ]);
    expect(contract.code).toBe(0);
    expect(contract.stderr).toBe('');
    const contractEnvelope = jsonLine(contract.stdout);
    const contractData = contractEnvelope.data as { value: { monthDefaults: number[] } };
    expect(contractData.value.monthDefaults[0]).toBe(1);

    const publish = await runJcep([
      'review-questions',
      'update',
      '1:2',
      '--publish',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(publish.code).toBe(0);
    expect(publish.stderr).toBe('');
    const publishEnvelope = jsonLine(publish.stdout);
    expect((publishEnvelope.data as { state: string }).state).toBe('published');
    expect(readServerState().questionBanks?.find((bank) => bank.id === '1:2')?.state).toBe(
      'published'
    );
  });
});

describe('jcep cli e2e: operator skill', () => {
  it('prints the operator guide with no stored login and nothing on stderr', async () => {
    const result = await runJcep(['skill', 'activate']);

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('JCEP operator guide');
    expect(result.stdout).toContain('review-forms');
    expect(existsSync(credentialFile(configHome, 'prod'))).toBe(false);
  });

  it('prints one JSON envelope with a null target for the guide', async () => {
    const result = await runJcep(['skill', 'activate', '--json']);

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(jsonLine(result.stdout)).toMatchObject({
      ok: true,
      target: null,
      command: 'skill.activate',
    });
  });
});

describe('jcep cli e2e: document ID validation', () => {
  it('refuses a malformed rotation ID with exit 2 and one JSON error, with no stored login', async () => {
    const result = await runJcep(['rotations', 'delete', 'invalid-id', '--dev', '--yes', '--json']);

    expect(result.code).toBe(2);
    expect(result.stderr).toBe('');
    expect(jsonLine(result.stdout)).toEqual({
      ok: false,
      target: 'dev',
      command: 'rotations.delete',
      error: {
        code: 'USAGE_INVALID_ARGUMENT',
        message:
          'Invalid rotation ID. Use the full Convex document ID. Run: pnpm jcep rotations --help',
      },
    });
    expect(existsSync(credentialFile(configHome, 'dev'))).toBe(false);
  });
});
