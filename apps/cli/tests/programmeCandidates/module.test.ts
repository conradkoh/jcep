import { describe, expect, it } from 'vitest';

import { MODULES } from '../../src/modules/index';
import type { BackendFailureKind } from '../../src/ports/JcepBackend';
import type {
  FakeBackend,
  FakeBackendMethod,
  FakeBackendOptions,
  FakeContact,
  FakeIdentity,
  FakeServerState,
} from '../support/fakeBackend';
import { createFakeBackend } from '../support/fakeBackend';
import { createFakeCredentialStore } from '../support/fakeCredentialStore';
import { runCli } from '../support/harness';
import type { HarnessResult , HarnessOptions } from '../support/harness';

const SESSION_ID = 'session-candidates-operator';
const DEV_URL = 'https://dev.convex.cloud';
const SAVED_AT = 1_690_000_000_000;

const OPERATOR: FakeIdentity = {
  userId: 'users_candidates_operator',
  name: 'Sam Tan',
  accessLevel: 'user',
  authMethod: 'login_code',
  permissions: ['directory:manage'],
};

function candidate(memberId: string, name: string, birthYear: number, year: number): FakeContact {
  return {
    contactId: `contact-${memberId.toLowerCase()}`,
    memberId,
    displayName: name,
    birthYear,
    status: 'active',
    roles: [{ role: 'candidate', startedAt: 1 }],
    tags: [{ namespace: 'jcep_batch', value: String(year), startedAt: 1 }],
  };
}

function seedState(): FakeServerState {
  return {
    sessions: { [SESSION_ID]: OPERATOR },
    codes: {},
    applications: [],
    contacts: [
      candidate('M00001', 'Grace Chan', 2005, 2024),
      candidate('M00002', 'Joyce Tan', 2008, 2027),
    ],
    rotations: [],
    contracts: [],
    referenceWritesEnabled: true,
    unknownSessionReason: 'session_not_found',
  };
}

interface Harness {
  backend: FakeBackend;
  run(argv: readonly string[]): Promise<HarnessResult>;
}

function createHarness(
  overrides: {
    backend?: FakeBackendOptions['overrides'];
    failures?: Partial<Record<FakeBackendMethod, BackendFailureKind>>;
    inputs?: readonly string[];
    tty?: boolean;
  } = {}
): Harness {
  const backend = createFakeBackend({
    state: seedState(),
    overrides: overrides.backend,
    failures: overrides.failures,
  });
  const credentials = createFakeCredentialStore({
    files: [['dev', { sessionId: SESSION_ID, deploymentUrl: DEV_URL, savedAt: SAVED_AT }]],
  });
  return {
    backend,
    run: (argv) =>
      runCli(argv, {
        modules: MODULES,
        backend,
        credentials,
        stdinIsTTY: overrides.tty === true,
        inputs: overrides.inputs as HarnessOptions['inputs'],
      }),
  };
}

function envelope(stdout: readonly string[]): Record<string, unknown> {
  expect(stdout).toHaveLength(1);
  return JSON.parse(stdout[0]) as Record<string, unknown>;
}

function errorValue(stdout: readonly string[]): { code?: string } {
  return (envelope(stdout).error ?? {}) as { code?: string };
}

function data(result: HarnessResult): Record<string, unknown> {
  const value = envelope(result.stdout).data;
  expect(value).toBeDefined();
  return value as Record<string, unknown>;
}

describe('programme-candidates module', () => {
  it('lists candidates and filters by one batch year', async () => {
    const harness = createHarness();
    const all = await harness.run(['programme-candidates', 'list', '--dev', '--json']);
    expect(all.exitCode).toBe(0);
    expect(envelope(all.stdout)).toMatchObject({ ok: true, command: 'programme-candidates.list' });
    expect((data(all).items as { memberId: string }[]).map((row) => row.memberId)).toEqual([
      'M00002',
      'M00001',
    ]);

    const filtered = await harness.run([
      'programme-candidates',
      'list',
      '--batch',
      '2024',
      '--dev',
      '--json',
    ]);
    expect(filtered.exitCode).toBe(0);
    expect((data(filtered).items as { memberId: string }[]).map((row) => row.memberId)).toEqual([
      'M00001',
    ]);
  });

  it('prints a paging hint when a further page exists', async () => {
    const contacts = Array.from({ length: 55 }, (_, index) =>
      candidate(`M${String(index + 1).padStart(5, '0')}`, `Person ${index}`, 2000, 2027)
    );
    const backend = createFakeBackend({
      state: { ...seedState(), contacts },
    });
    const credentials = createFakeCredentialStore({
      files: [['dev', { sessionId: SESSION_ID, deploymentUrl: DEV_URL, savedAt: SAVED_AT }]],
    });
    const result = await runCli(['programme-candidates', 'list', '--dev'], {
      modules: MODULES,
      backend,
      credentials,
    });
    expect(result.exitCode).toBe(0);
    expect(result.stderr.join('\n')).toContain('More rows:');
  });

  it('shows a candidate through its contact record', async () => {
    const harness = createHarness();
    const result = await harness.run(['programme-candidates', 'show', 'M00001', '--dev', '--json']);
    expect(result.exitCode).toBe(0);
    expect(envelope(result.stdout)).toMatchObject({ command: 'programme-candidates.show' });
    expect((data(result).tags as { value: string }[]).map((row) => row.value)).toContain('2024');
  });

  it('refuses to show a contact with no candidate role', async () => {
    const backend = createFakeBackend({
      state: {
        ...seedState(),
        contacts: [{ ...candidate('M00003', 'Plain', 2000, 2027), roles: [] }],
      },
    });
    const credentials = createFakeCredentialStore({
      files: [['dev', { sessionId: SESSION_ID, deploymentUrl: DEV_URL, savedAt: SAVED_AT }]],
    });
    const result = await runCli(['programme-candidates', 'show', 'M00003', '--dev', '--json'], {
      modules: MODULES,
      backend,
      credentials,
    });
    expect(result.exitCode).toBe(6);
    expect(envelope(result.stdout).error).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('creates a new candidate from an input file', async () => {
    const harness = createHarness();
    const path = 'candidate.json';
    const result = await harness.run([
      'programme-candidates',
      'create',
      '--input',
      path,
      '--dev',
      '--yes',
      '--json',
    ]);
    // The harness has no input file; the command must refuse before writing.
    expect(result.exitCode).toBe(2);
    expect(envelope(result.stdout).error).toMatchObject({ code: 'INVALID_INPUT' });

    const withFile = await runCli(
      ['programme-candidates', 'create', '--input', path, '--dev', '--yes', '--json'],
      {
        modules: MODULES,
        backend: harness.backend,
        credentials: createFakeCredentialStore({
          files: [['dev', { sessionId: SESSION_ID, deploymentUrl: DEV_URL, savedAt: SAVED_AT }]],
        }),
        inputFiles: {
          [path]: JSON.stringify({
            fullName: 'Zoe Lim',
            birthYear: 2008,
            batchYears: [2027, 2028],
          }),
        },
      }
    );
    expect(withFile.exitCode).toBe(0);
    expect(data(withFile)).toMatchObject({
      memberId: 'M00003',
      createdContact: true,
      batchYears: [2027, 2028],
    });
  });

  it('adds the role and tags to an existing member', async () => {
    const { run } = harnessWithFiles({
      'existing.json': JSON.stringify({ memberId: 'M00003', batchYears: [2028] }),
    });
    const created = await run([
      'programme-candidates',
      'create',
      '--input',
      'existing.json',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(created.exitCode).toBe(6);
    const withContact = harnessWithFiles({
      'existing.json': JSON.stringify({ memberId: 'M00001', batchYears: [2028] }),
    });
    const result = await withContact.run([
      'programme-candidates',
      'create',
      '--input',
      'existing.json',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    expect(data(result)).toMatchObject({
      memberId: 'M00001',
      createdContact: false,
      batchYears: [2028],
    });
  });

  it('updates and deletes a candidate', async () => {
    const { run } = harnessWithFiles({ 'update.json': JSON.stringify({ batchYears: [2028] }) });
    const updated = await run([
      'programme-candidates',
      'update',
      'M00001',
      '--input',
      'update.json',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(updated.exitCode).toBe(0);
    expect(data(updated)).toMatchObject({ memberId: 'M00001', batchYears: [2028] });

    const deleted = await run([
      'programme-candidates',
      'delete',
      'M00001',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(deleted.exitCode).toBe(0);
    expect(data(deleted)).toMatchObject({ memberId: 'M00001', roleEnded: true });
    const second = await run([
      'programme-candidates',
      'delete',
      'M00001',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(data(second)).toMatchObject({ roleEnded: false });
  });

  it('refuses a legacy candidate ID and an unknown input key', async () => {
    const { run } = harnessWithFiles({ 'bad.json': JSON.stringify({ nope: 1 }) });
    const legacy = await run(['programme-candidates', 'show', 'cand-032', '--dev', '--json']);
    expect(legacy.exitCode).toBe(2);
    expect(errorValue(legacy.stdout).code).toBe('USAGE_INVALID_ARGUMENT');

    const unknown = await run([
      'programme-candidates',
      'create',
      '--input',
      'bad.json',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(unknown.exitCode).toBe(2);
    expect(errorValue(unknown.stdout).code).toBe('INVALID_INPUT');
  });

  it('maps a forbidden backend failure for every function', async () => {
    const failures: Partial<Record<FakeBackendMethod, BackendFailureKind>> = {
      listCandidates: 'forbidden',
      getContact: 'forbidden',
      createCandidate: 'forbidden',
      updateCandidate: 'forbidden',
      deleteCandidate: 'forbidden',
    };
    const cases: readonly (readonly string[])[] = [
      ['programme-candidates', 'list', '--dev', '--json'],
      ['programme-candidates', 'show', 'M00001', '--dev', '--json'],
      ['programme-candidates', 'create', '--input', 'x.json', '--dev', '--yes', '--json'],
      ['programme-candidates', 'update', 'M00001', '--input', 'x.json', '--dev', '--yes', '--json'],
      ['programme-candidates', 'delete', 'M00001', '--dev', '--yes', '--json'],
    ];
    for (const argv of cases) {
      const result = await harnessWithFiles(
        {
          'x.json': JSON.stringify({ fullName: 'Zoe Lim', birthYear: 2008, batchYears: [2027] }),
        },
        failures
      ).run(argv);
      expect(envelope(result.stdout).error).toMatchObject({ code: 'FORBIDDEN' });
    }
  });

  it('asks for confirmation in a terminal and skips it with --yes', async () => {
    const prompt = await runCli(['programme-candidates', 'delete', 'M00001', '--dev'], {
      modules: MODULES,
      backend: createFakeBackend({ state: seedState() }),
      credentials: createFakeCredentialStore({
        files: [['dev', { sessionId: SESSION_ID, deploymentUrl: DEV_URL, savedAt: SAVED_AT }]],
      }),
      stdinIsTTY: true,
      inputs: ['n'],
    });
    expect(prompt.exitCode).toBe(0);
    expect(prompt.stderr.join('\n')).toContain('Delete candidate');
    expect(prompt.backendCalls.some((call) => call.method === 'deleteCandidate')).toBe(false);

    const yes = await runCli(
      ['programme-candidates', 'delete', 'M00001', '--dev', '--yes', '--json'],
      {
        modules: MODULES,
        backend: createFakeBackend({ state: seedState() }),
        credentials: createFakeCredentialStore({
          files: [['dev', { sessionId: SESSION_ID, deploymentUrl: DEV_URL, savedAt: SAVED_AT }]],
        }),
      }
    );
    expect(yes.exitCode).toBe(0);
    expect(data(yes)).toMatchObject({ roleEnded: true });
  });
});

function harnessWithFiles(
  inputFiles: Record<string, string>,
  failures?: Partial<Record<FakeBackendMethod, BackendFailureKind>>
): { run: (argv: readonly string[]) => Promise<HarnessResult> } {
  const backend = createFakeBackend({ state: seedState(), failures });
  const credentials = createFakeCredentialStore({
    files: [['dev', { sessionId: SESSION_ID, deploymentUrl: DEV_URL, savedAt: SAVED_AT }]],
  });
  return {
    run: (argv) => runCli(argv, { modules: MODULES, backend, credentials, inputFiles }),
  };
}
