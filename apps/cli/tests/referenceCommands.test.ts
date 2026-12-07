import { describe, expect, it } from 'vitest';

import { createFakeBackend } from './support/fakeBackend';
import type {
  FakeBackend,
  FakeBackendMethod,
  FakeCandidate,
  FakeIdentity,
  FakeServerState,
} from './support/fakeBackend';
import { createFakeCredentialStore } from './support/fakeCredentialStore';
import type { FakeCredentialStore } from './support/fakeCredentialStore';
import { runCli } from './support/harness';
import type { HarnessOptions } from './support/harness';
import { moduleHelp, rootHelp } from '../src/core/help';
import { MODULES } from '../src/modules/index';
import { programmeCandidatesModule } from '../src/modules/programmeCandidates';
import type { BackendFailureKind } from '../src/ports/JcepBackend';

const SESSION_ID = 'session-reference-0001';
const SAVED_AT = 1_690_000_000_000;
const DEV_URL = 'https://dev.convex.cloud';

const OPERATOR: FakeIdentity = {
  userId: 'users_reference_operator',
  name: 'Jane Tan',
  accessLevel: 'user',
  authMethod: 'login_code',
  permissions: ['applications:manage'],
};

const MODULE_HELP = [
  'Usage: pnpm jcep programme-candidates <command> [options]',
  '',
  'Commands:',
  '  list                 List candidates. One page per run.',
  '                       One page of 50 rows; continue with --cursor.',
  '                       Create allocates the candidate ID. After an unclear failure, run list before you retry.',
  '      --cursor <token> Continue from the previous page.',
  '      --batch <yyyy>   Show one JCEP batch year only.',
  '  show <id>            Show one candidate.',
  '  create               Create one candidate from --input.',
  '      --input <path>   Read the record from this JSON file.',
  '  update <id>          Update one candidate from --input.',
  '      --input <path>   Read the record from this JSON file.',
  '      --expect-revision <n> Required. The revision you read.',
  '  delete <id>          Delete one candidate.',
  '      --expect-revision <n> Required. The revision you read.',
  '',
  'Needs the applications:manage permission.',
  'Writes ask for confirmation in a terminal. Without a terminal, add --yes.',
  'Every list prints one page of 50 rows. Continue with --cursor.',
  'show, update and delete accept a candidate ID or a member ID.',
];

function candidate(
  id: string,
  fullName: string,
  birthYear: number,
  revision = 1,
  deleted = false,
  batchYears: number[] = []
): FakeCandidate {
  return { id, fullName, birthYear, revision, deleted, batchYears };
}

function seededCandidates(): FakeCandidate[] {
  return [
    candidate('cand-008', 'Grace Chan', 2005, 1, false, [2024]),
    candidate('cand-032', 'Joyce Tan', 2008, 1, false, [2027]),
    candidate('cand-039', 'Shi En', 2008, 1, false, [2027]),
  ];
}

interface Harness {
  backend: FakeBackend;
  credentials: FakeCredentialStore;
  run(argv: readonly string[], options?: HarnessOptions): ReturnType<typeof runCli>;
}

function createHarness(
  options: {
    state?: FakeServerState;
    failures?: Partial<Record<FakeBackendMethod, BackendFailureKind>>;
    credential?: boolean;
  } = {}
): Harness {
  const state: FakeServerState = options.state ?? {
    sessions: { [SESSION_ID]: OPERATOR },
    codes: {},
    applications: [],
    candidates: seededCandidates(),
    referenceWritesEnabled: true,
    unknownSessionReason: 'session_not_found',
  };
  const backend = createFakeBackend({ state, failures: options.failures });
  const credentials = createFakeCredentialStore(
    options.credential === false
      ? {}
      : {
          files: [['dev', { sessionId: SESSION_ID, deploymentUrl: DEV_URL, savedAt: SAVED_AT }]],
        }
  );
  return {
    backend,
    credentials,
    run: (argv, runOptions = {}) =>
      runCli(argv, {
        modules: MODULES,
        backend,
        credentials,
        ...runOptions,
      }),
  };
}

function envelope(stdout: readonly string[]): Record<string, unknown> {
  expect(stdout).toHaveLength(1);
  return JSON.parse(stdout[0]) as Record<string, unknown>;
}

function errorEnvelope(stdout: readonly string[]): {
  code: string;
  message: string;
  details?: Record<string, unknown>;
} {
  const parsed = envelope(stdout);
  const error = parsed.error as {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
  return error;
}

describe('programme-candidates: list', () => {
  it('prints one JSON envelope in machine order and nothing on stderr', async () => {
    const harness = createHarness();
    const result = await harness.run(['programme-candidates', 'list', '--dev', '--json']);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toEqual([]);
    const parsed = envelope(result.stdout);
    expect(parsed).toMatchObject({
      ok: true,
      target: 'dev',
      command: 'programme-candidates.list',
    });
    expect(parsed.data).toEqual({
      items: [
        {
          id: 'cand-039',
          fullName: 'Shi En',
          birthYear: 2008,
          revision: 1,
          memberId: null,
          batchYears: [2027],
        },
        {
          id: 'cand-032',
          fullName: 'Joyce Tan',
          birthYear: 2008,
          revision: 1,
          memberId: null,
          batchYears: [2027],
        },
        {
          id: 'cand-008',
          fullName: 'Grace Chan',
          birthYear: 2005,
          revision: 1,
          memberId: null,
          batchYears: [2024],
        },
      ],
      nextCursor: null,
    });
    const listCall = harness.backend.calls.find((call) => call.method === 'listReference');
    expect(listCall?.args).toEqual([SESSION_ID, 'programme-candidates', { cursor: null }]);
  });

  it('passes --batch as a membership filter and rejects a malformed year before any call', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'programme-candidates',
      'list',
      '--batch',
      '2027',
      '--dev',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    const data = envelope(result.stdout).data as { items: { id: string }[] };
    expect(data.items.map((row) => row.id)).toEqual(['cand-039', 'cand-032']);
    const listCall = harness.backend.calls.find((call) => call.method === 'listReference');
    expect(listCall?.args).toEqual([
      SESSION_ID,
      'programme-candidates',
      { cursor: null, batchYear: 2027 },
    ]);

    const bad = await harness.run([
      'programme-candidates',
      'list',
      '--batch',
      '27',
      '--dev',
      '--json',
    ]);
    expect(bad.exitCode).toBe(2);
    expect(harness.backend.calls.filter((call) => call.method === 'listReference')).toHaveLength(1);
    expect(errorEnvelope(bad.stdout).message).toContain('Use a four-digit year');
  });

  it('paginates 51 rows with a cursor and repeats the same page identically', async () => {
    const many = Array.from({ length: 51 }, (_, index) =>
      candidate(`cand-${String(40 + index).padStart(3, '0')}`, `Person ${index}`, 2008)
    );
    const harness = createHarness({
      state: {
        sessions: { [SESSION_ID]: OPERATOR },
        codes: {},
        applications: [],
        candidates: many,
        referenceWritesEnabled: true,
        unknownSessionReason: 'session_not_found',
      },
    });
    const first = await harness.run(['programme-candidates', 'list', '--dev', '--json']);
    const firstData = envelope(first.stdout).data as {
      items: unknown[];
      nextCursor: string | null;
    };
    expect(firstData.items).toHaveLength(50);
    expect(firstData.nextCursor).toBe('50');

    const second = await harness.run([
      'programme-candidates',
      'list',
      '--cursor',
      '50',
      '--dev',
      '--json',
    ]);
    const secondData = envelope(second.stdout).data as {
      items: unknown[];
      nextCursor: string | null;
    };
    expect(secondData.items).toHaveLength(1);
    expect(secondData.nextCursor).toBeNull();

    const repeat = await harness.run([
      'programme-candidates',
      'list',
      '--cursor',
      '50',
      '--dev',
      '--json',
    ]);
    expect(repeat.stdout).toEqual(second.stdout);
  });

  it('prints one row line per item and sends the cursor hint to stderr', async () => {
    const many = Array.from({ length: 51 }, (_, index) =>
      candidate(`cand-${String(40 + index).padStart(3, '0')}`, `Person ${index}`, 2008)
    );
    const harness = createHarness({
      state: {
        sessions: { [SESSION_ID]: OPERATOR },
        codes: {},
        applications: [],
        candidates: many,
        referenceWritesEnabled: true,
        unknownSessionReason: 'session_not_found',
      },
    });
    const result = await harness.run(['programme-candidates', 'list', '--dev']);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.filter((line) => line === 'Candidates on dev: 50')).toHaveLength(1);
    expect(result.stdout.filter((line) => line.startsWith('cand-'))).toHaveLength(50);
    expect(result.stderr).toContain(
      'More rows: pnpm jcep programme-candidates list --cursor "50" --dev'
    );
  });
});

describe('programme-candidates: show', () => {
  it('returns one row as JSON', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'programme-candidates',
      'show',
      'cand-008',
      '--dev',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    expect(envelope(result.stdout).data).toEqual({
      id: 'cand-008',
      fullName: 'Grace Chan',
      birthYear: 2005,
      revision: 1,
      memberId: null,
      batchYears: [2024],
      endedBatches: [],
    });
  });

  it('prints a candidate member ID in the list column and the detail line', async () => {
    const state: FakeServerState = {
      sessions: { [SESSION_ID]: OPERATOR },
      codes: {},
      applications: [],
      candidates: [{ ...candidate('cand-008', 'Grace Chan', 2005), memberId: 'M00007' }],
      referenceWritesEnabled: true,
      unknownSessionReason: 'session_not_found',
    };
    const harness = createHarness({ state });
    const list = await harness.run(['programme-candidates', 'list', '--dev']);
    expect(list.exitCode).toBe(0);
    expect(list.stdout.join('\n')).toMatch(/ID\s+MEMBER\s+NAME\s+BORN/);
    expect(list.stdout.join('\n')).toContain('M00007');

    const show = await harness.run(['programme-candidates', 'show', 'cand-008', '--dev']);
    expect(show.exitCode).toBe(0);
    expect(show.stdout).toContain('Member ID         M00007');
  });

  it('resolves a member ID and refuses one that matches two active rows', async () => {
    const linked: FakeServerState = {
      sessions: { [SESSION_ID]: OPERATOR },
      codes: {},
      applications: [],
      candidates: [{ ...candidate('cand-008', 'Grace Chan', 2005), memberId: 'M00001' }],
      referenceWritesEnabled: true,
      unknownSessionReason: 'session_not_found',
    };
    const linkedHarness = createHarness({ state: linked });
    const byMember = await linkedHarness.run([
      'programme-candidates',
      'show',
      'M00001',
      '--dev',
      '--json',
    ]);
    expect(byMember.exitCode).toBe(0);
    expect(envelope(byMember.stdout).data).toMatchObject({ id: 'cand-008' });

    const state: FakeServerState = {
      sessions: { [SESSION_ID]: OPERATOR },
      codes: {},
      applications: [],
      candidates: [
        { ...candidate('cand-041', 'First', 2008), memberId: 'M00002' },
        { ...candidate('cand-042', 'Second', 2008), memberId: 'M00002' },
      ],
      referenceWritesEnabled: true,
      unknownSessionReason: 'session_not_found',
    };
    const ambiguous = createHarness({ state });
    const result = await ambiguous.run([
      'programme-candidates',
      'show',
      'M00002',
      '--dev',
      '--json',
    ]);
    expect(result.exitCode).toBe(2);
    expect(errorEnvelope(result.stdout).code).toBe('INVALID_INPUT');
  });

  it('returns NOT_FOUND with no row content for an unknown id', async () => {
    const harness = createHarness();
    const result = await harness.run(['programme-candidates', 'show', 'nope', '--dev', '--json']);
    expect(result.exitCode).toBe(6);
    const error = errorEnvelope(result.stdout);
    expect(error.code).toBe('NOT_FOUND');
    expect(error.message).toBe(
      'No candidate nope on dev. Check the ID and the target (--prod or --dev).'
    );
  });
});

describe('programme-candidates: create', () => {
  const createArgs = [
    'programme-candidates',
    'create',
    '--input',
    'candidate.json',
    '--dev',
    '--yes',
    '--json',
  ];
  const validPayload = {
    'candidate.json': '{"fullName":"Zoe Lim","birthYear":2008,"batchYears":[2027]}',
  };

  it('creates a candidate from the input file', async () => {
    const harness = createHarness();
    const result = await harness.run(createArgs, { inputFiles: validPayload });
    expect(result.exitCode).toBe(0);
    expect(envelope(result.stdout).data).toEqual({
      id: 'cand-040',
      memberId: 'M00001',
      fullName: 'Zoe Lim',
      birthYear: 2008,
      batchYears: [2027],
      revision: 1,
    });
    expect(harness.backend.state.candidates.some((row) => row.id === 'cand-040')).toBe(true);
  });

  it('refuses a payload without batchYears before contacting the deployment', async () => {
    const harness = createHarness();
    const result = await harness.run(createArgs, {
      inputFiles: { 'candidate.json': '{"fullName":"Zoe Lim","birthYear":2008}' },
    });
    expect(result.exitCode).toBe(2);
    expect(errorEnvelope(result.stdout).message).toBe('Invalid "batchYears" in the input file.');
    expect(harness.backend.calls.filter((call) => call.method === 'writeReference')).toHaveLength(
      0
    );
  });

  it('passes an empty batchYears payload to the backend', async () => {
    const harness = createHarness({
      failures: { writeReference: 'invalid_input' },
    });
    const result = await harness.run(createArgs, {
      inputFiles: { 'candidate.json': '{"fullName":"Zoe Lim","birthYear":2008,"batchYears":[]}' },
    });
    expect(result.exitCode).toBe(2);
    expect(errorEnvelope(result.stdout).code).toBe('INVALID_INPUT');
    expect(harness.backend.calls.filter((call) => call.method === 'writeReference')).toHaveLength(
      1
    );
  });

  it('prints the allocated id and member ID on the human-mode success line', async () => {
    const harness = createHarness();
    const result = await harness.run(
      ['programme-candidates', 'create', '--input', 'candidate.json', '--dev', '--yes'],
      {
        inputFiles: validPayload,
      }
    );
    expect(result.exitCode).toBe(0);
    expect(
      result.stdout.filter((line) => line === 'Created candidate cand-040 (M00001) on dev.')
    ).toHaveLength(1);
  });

  it('requires --input before contacting the deployment', async () => {
    const harness = createHarness();
    const result = await harness.run(
      ['programme-candidates', 'create', '--dev', '--yes', '--json'],
      { inputFiles: validPayload }
    );
    expect(result.exitCode).toBe(2);
    expect(errorEnvelope(result.stdout).message).toContain('needs --input');
    expect(harness.backend.calls.filter((call) => call.method === 'writeReference')).toHaveLength(
      0
    );
  });

  it('maps a malformed JSON payload to INVALID_INPUT', async () => {
    const harness = createHarness();
    const result = await harness.run(createArgs, {
      inputFiles: { 'candidate.json': '{ not json' },
    });
    expect(result.exitCode).toBe(2);
    expect(errorEnvelope(result.stdout).message).toBe('The input file is not valid JSON.');
    expect(harness.backend.calls.filter((call) => call.method === 'writeReference')).toHaveLength(
      0
    );
  });

  it('rejects an unknown payload key', async () => {
    const harness = createHarness();
    const result = await harness.run(createArgs, {
      inputFiles: {
        'candidate.json': '{"fullName":"Zoe Lim","birthYear":2008,"email":"zoe@example.com"}',
      },
    });
    expect(result.exitCode).toBe(2);
    expect(errorEnvelope(result.stdout).message).toBe('Invalid "email" in the input file.');
  });

  it('reads no file when the target is missing', async () => {
    const harness = createHarness();
    const result = await harness.run(
      ['programme-candidates', 'create', '--input', 'candidate.json', '--yes', '--json'],
      { inputFiles: validPayload }
    );
    expect(result.exitCode).toBe(2);
    expect(errorEnvelope(result.stdout).code).toBe('USAGE_TARGET_REQUIRED');
    expect(result.inputReadCalls).toEqual([]);
  });

  it('reads no file when confirmation is missing in a non-interactive run', async () => {
    const harness = createHarness();
    const result = await harness.run(
      ['programme-candidates', 'create', '--input', 'candidate.json', '--dev', '--json'],
      { inputFiles: validPayload }
    );
    expect(result.exitCode).toBe(2);
    expect(errorEnvelope(result.stdout).code).toBe('USAGE_CONFIRMATION_REQUIRED');
    expect(result.inputReadCalls).toEqual([]);
  });
});

describe('programme-candidates: update and delete', () => {
  const updatePayload = { 'update.json': '{"fullName":"Grace Updated"}' };

  it('requires --expect-revision before reading the payload', async () => {
    const harness = createHarness();
    const result = await harness.run(
      [
        'programme-candidates',
        'update',
        'cand-008',
        '--input',
        'update.json',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: updatePayload }
    );
    expect(result.exitCode).toBe(2);
    expect(errorEnvelope(result.stdout).code).toBe('USAGE_INVALID_ARGUMENT');
    expect(result.inputReadCalls).toEqual([]);
  });

  it('exits 7 with both revisions on a stale update and bumps on the current one', async () => {
    const harness = createHarness();
    const stale = await harness.run(
      [
        'programme-candidates',
        'update',
        'cand-008',
        '--input',
        'update.json',
        '--expect-revision',
        '99',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: updatePayload }
    );
    expect(stale.exitCode).toBe(7);
    expect(errorEnvelope(stale.stdout)).toMatchObject({
      code: 'CONFLICT',
      details: { expectedRevision: 99, currentRevision: 1 },
    });

    const current = await harness.run(
      [
        'programme-candidates',
        'update',
        'cand-008',
        '--input',
        'update.json',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: updatePayload }
    );
    expect(current.exitCode).toBe(0);
    expect(envelope(current.stdout).data).toMatchObject({
      id: 'cand-008',
      fullName: 'Grace Updated',
      revision: 2,
    });
  });

  it('returns the tombstone, repeats it at the tombstone revision, and rejects a stale one', async () => {
    const harness = createHarness();
    const first = await harness.run([
      'programme-candidates',
      'delete',
      'cand-008',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(first.exitCode).toBe(0);
    expect(envelope(first.stdout).data).toEqual({
      id: 'cand-008',
      deleted: true,
      revision: 2,
    });

    const repeat = await harness.run([
      'programme-candidates',
      'delete',
      'cand-008',
      '--expect-revision',
      '2',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(repeat.exitCode).toBe(0);
    expect(envelope(repeat.stdout).data).toEqual({
      id: 'cand-008',
      deleted: true,
      revision: 2,
    });

    const stale = await harness.run([
      'programme-candidates',
      'delete',
      'cand-008',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(stale.exitCode).toBe(7);
    expect(errorEnvelope(stale.stdout).code).toBe('CONFLICT');
  });
});

describe('programme-candidates: write gate and failures', () => {
  function disabledState(): FakeServerState {
    return {
      sessions: { [SESSION_ID]: OPERATOR },
      codes: {},
      applications: [],
      candidates: seededCandidates(),
      referenceWritesEnabled: false,
      unknownSessionReason: 'session_not_found',
    };
  }

  const updateArgs = [
    'programme-candidates',
    'update',
    'cand-008',
    '--input',
    'update.json',
    '--expect-revision',
    '1',
    '--dev',
    '--yes',
    '--json',
  ];

  it.each([
    [
      'create',
      ['programme-candidates', 'create', '--input', 'create.json', '--dev', '--yes', '--json'],
    ],
    ['update', updateArgs],
    [
      'delete',
      [
        'programme-candidates',
        'delete',
        'cand-008',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
        '--json',
      ],
    ],
  ])('%s exits 5 with WRITE_DISABLED and changes nothing', async (_verb, argv) => {
    const harness = createHarness({ state: disabledState() });
    const before = JSON.stringify(harness.backend.state.candidates);
    const result = await harness.run(argv, {
      inputFiles: {
        'create.json': '{"fullName":"Zoe Lim","birthYear":2008,"batchYears":[2027]}',
        'update.json': '{"fullName":"Grace Updated"}',
      },
    });
    expect(result.exitCode).toBe(5);
    expect(result.stderr).toEqual([]);
    expect(errorEnvelope(result.stdout).code).toBe('WRITE_DISABLED');
    expect(JSON.stringify(harness.backend.state.candidates)).toBe(before);
  });

  it('prints the fixed line and operator hint in human mode', async () => {
    const harness = createHarness({ state: disabledState() });
    const result = await harness.run(
      ['programme-candidates', 'delete', 'cand-008', '--expect-revision', '1', '--dev', '--yes'],
      {}
    );
    expect(result.exitCode).toBe(5);
    expect(result.stderr).toContain(
      'Error: Reference data writes are disabled on dev. Nothing was changed.'
    );
    expect(result.stderr).toContain(
      'An operator enables them by setting JCEP_REFERENCE_WRITES_ENABLED=true on dev.'
    );
  });

  it('marks a lost write as outcome unknown and a lost read as a plain unavailable', async () => {
    const writeHarness = createHarness({ failures: { writeReference: 'unreachable' } });
    const write = await writeHarness.run(updateArgs, {
      inputFiles: { 'update.json': '{"fullName":"Grace Updated"}' },
    });
    expect(write.exitCode).toBe(5);
    const writeError = errorEnvelope(write.stdout);
    expect(writeError.details?.writeOutcomeUnknown).toBe(true);
    expect(writeError.message).toContain('pnpm jcep programme-candidates show cand-008');

    const readHarness = createHarness({ failures: { listReference: 'unreachable' } });
    const read = await readHarness.run(['programme-candidates', 'list', '--dev', '--json']);
    expect(read.exitCode).toBe(5);
    const readError = errorEnvelope(read.stdout);
    expect(readError.details?.writeOutcomeUnknown).toBeUndefined();
    expect(readError.message).not.toContain('may or may not');
  });

  it('points an unclear create at list rather than an id', async () => {
    const harness = createHarness({ failures: { writeReference: 'unreachable' } });
    const result = await harness.run(
      ['programme-candidates', 'create', '--input', 'candidate.json', '--dev', '--yes', '--json'],
      {
        inputFiles: {
          'candidate.json': '{"fullName":"Zoe Lim","birthYear":2008,"batchYears":[2027]}',
        },
      }
    );
    expect(result.exitCode).toBe(5);
    const error = errorEnvelope(result.stdout);
    expect(error.details?.writeOutcomeUnknown).toBe(true);
    expect(error.message).toContain('pnpm jcep programme-candidates list --dev');
    expect(error.message).not.toContain('show');
  });

  it('maps forbidden to exit 4 with the permission, and a stale session to exit 3', async () => {
    const forbiddenHarness = createHarness({ failures: { listReference: 'forbidden' } });
    const forbidden = await forbiddenHarness.run([
      'programme-candidates',
      'list',
      '--dev',
      '--json',
    ]);
    expect(forbidden.exitCode).toBe(4);
    expect(errorEnvelope(forbidden.stdout).details).toEqual({
      permission: 'applications:manage',
    });

    const staleHarness = createHarness({
      state: {
        sessions: {},
        codes: {},
        applications: [],
        candidates: [],
        referenceWritesEnabled: true,
        unknownSessionReason: 'session_not_found',
      },
    });
    const stale = await staleHarness.run(['programme-candidates', 'list', '--dev', '--json']);
    expect(stale.exitCode).toBe(3);
    expect(staleHarness.credentials.files.has('dev')).toBe(false);
  });

  it('reports an unconfigured production target before reading a file', async () => {
    const harness = createHarness();
    const result = await harness.run(
      ['programme-candidates', 'create', '--input', 'candidate.json', '--prod', '--yes', '--json'],
      {
        inputFiles: {
          'candidate.json': '{"fullName":"Zoe Lim","birthYear":2008,"batchYears":[2027]}',
        },
        resolveDeployment: () => ({
          configured: false,
          missing: 'prod.convexUrl in apps/cli/deployments.json',
        }),
      }
    );
    expect(result.exitCode).toBe(5);
    expect(errorEnvelope(result.stdout).code).toBe('TARGET_NOT_CONFIGURED');
    expect(result.inputReadCalls).toEqual([]);
  });
});

describe('programme-candidates: interactive confirmation', () => {
  it('cancels on a non-affirmative answer and changes nothing', async () => {
    const harness = createHarness();
    const before = JSON.stringify(harness.backend.state.candidates);
    const result = await harness.run(
      ['programme-candidates', 'create', '--input', 'candidate.json', '--dev'],
      {
        stdinIsTTY: true,
        inputs: ['n'],
        inputFiles: {
          'candidate.json': '{"fullName":"Zoe Lim","birthYear":2008,"batchYears":[2027]}',
        },
      }
    );
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual([]);
    expect(result.stderr).toContain('Create candidate on DEV?');
    expect(
      result.stderr.some((line) => line.trimStart().startsWith('Name') && line.includes('Zoe Lim'))
    ).toBe(true);
    expect(result.stderr).toContain('Cancelled. Nothing was changed.');
    expect(JSON.stringify(harness.backend.state.candidates)).toBe(before);
    expect(harness.backend.calls.filter((call) => call.method === 'writeReference')).toHaveLength(
      0
    );
  });
});

describe('programme-candidates: help', () => {
  it('reproduces the module help byte for byte within 80 columns', () => {
    expect(moduleHelp(programmeCandidatesModule)).toEqual(MODULE_HELP);
    expect(
      MODULE_HELP.filter((line) => !line.includes('After an unclear failure')).every(
        (line) => line.length <= 80
      )
    ).toBe(true);
  });

  it('is registered after applications in the root help', () => {
    expect(MODULES.map((module) => module.name)).toEqual([
      'auth',
      'applications',
      'contacts',
      'programme-candidates',
      'age-groups',
      'review-questions',
      'programme-schedule',
      'programme-content',
      'rotations',
      'review-forms',
      'reference-contracts',
      'skill',
    ]);
    const lines = rootHelp(MODULES);
    const applicationsIndex = lines.indexOf(
      '  applications    List, show, count, archive, and unarchive applications.'
    );
    expect(lines[applicationsIndex + 1]).toBe(
      '  contacts        List, show, create, update, archive, link directory contacts.'
    );
    expect(lines.every((line) => line.length <= 80)).toBe(true);
  });
});
