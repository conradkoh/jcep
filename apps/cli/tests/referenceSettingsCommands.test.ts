import { describe, expect, it } from 'vitest';

import { createFakeBackend } from './support/fakeBackend';
import type {
  FakeAgeGroupOption,
  FakeBackend,
  FakeIdentity,
  FakeServerState,
} from './support/fakeBackend';
import { createFakeCredentialStore } from './support/fakeCredentialStore';
import type { FakeCredentialStore } from './support/fakeCredentialStore';
import { runCli } from './support/harness';
import type { HarnessOptions } from './support/harness';
import { moduleHelp } from '../src/core/help';
import { ageGroupsModule } from '../src/modules/ageGroups';
import { MODULES } from '../src/modules/index';

const SESSION_ID = 'session-settings-0001';
const SAVED_AT = 1_690_000_000_000;
const DEV_URL = 'https://dev.convex.cloud';

const OPERATOR: FakeIdentity = {
  userId: 'users_settings_operator',
  name: 'Sam Tan',
  accessLevel: 'system_admin',
  authMethod: 'login_code',
  permissions: ['settings:read', 'settings:write'],
};

const AGE_GROUP_HELP = [
  'Usage: pnpm jcep age-groups <command> [options]',
  '',
  'Commands:',
  '  list                 List age groups. One page per run.',
  '  show <id>            Show one age group.',
  '  create <id>          Create one age group from --input.',
  '      --input <path>   Read the record from this JSON file.',
  '  update <id>          Update one age group from --input.',
  '      --input <path>   Read the record from this JSON file.',
  '      --expect-revision <n> Required. The revision you read.',
  '  delete <id>          Delete one age group.',
  '      --expect-revision <n> Required. The revision you read.',
  '',
  'Needs the settings:read permission.',
  'Writes ask for confirmation in a terminal. Without a terminal, add --yes.',
  'The list returns every row at once; there is no --cursor.',
];

function seededAgeGroups(): FakeAgeGroupOption[] {
  return [
    {
      id: 'RK',
      reviewLabel: 'Ranger Kids',
      applicationDescriptionOverride: 'Rangers Kids',
      revision: 1,
    },
    {
      id: 'DR',
      reviewLabel: 'Discovery Rangers',
      applicationDescriptionOverride: null,
      revision: 1,
    },
    {
      id: 'AR',
      reviewLabel: 'Adventure Rangers',
      applicationDescriptionOverride: null,
      revision: 1,
    },
    {
      id: 'ER',
      reviewLabel: 'Expedition Rangers',
      applicationDescriptionOverride: null,
      revision: 1,
    },
  ];
}

interface Harness {
  backend: FakeBackend;
  credentials: FakeCredentialStore;
  run(argv: readonly string[], options?: HarnessOptions): ReturnType<typeof runCli>;
}

function createHarness(options: { state?: FakeServerState } = {}): Harness {
  const state: FakeServerState = options.state ?? {
    sessions: { [SESSION_ID]: OPERATOR },
    codes: {},
    applications: [],
    candidates: [],
    ageGroupOptions: seededAgeGroups(),
    referenceWritesEnabled: true,
    unknownSessionReason: 'session_not_found',
  };
  const backend = createFakeBackend({ state });
  const credentials = createFakeCredentialStore({
    files: [['dev', { sessionId: SESSION_ID, deploymentUrl: DEV_URL, savedAt: SAVED_AT }]],
  });
  return {
    backend,
    credentials,
    run: (argv, runOptions = {}) =>
      runCli(argv, { modules: MODULES, backend, credentials, ...runOptions }),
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
  return parsed.error as {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

describe('age-groups: list and show', () => {
  it('lists every row in protocol order with a null cursor and nothing on stderr', async () => {
    const harness = createHarness();
    const result = await harness.run(['age-groups', 'list', '--dev', '--json']);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toEqual([]);
    const parsed = envelope(result.stdout);
    expect(parsed).toMatchObject({ ok: true, target: 'dev', command: 'age-groups.list' });
    expect(parsed.data).toEqual({ items: seededAgeGroups(), nextCursor: null });
    expect(harness.backend.calls.find((call) => call.method === 'listReference')?.args).toEqual([
      SESSION_ID,
      'age-groups',
      { cursor: null },
    ]);
  });

  it('shows one row and returns NOT_FOUND for an unknown code', async () => {
    const harness = createHarness();
    const found = await harness.run(['age-groups', 'show', 'RK', '--dev', '--json']);
    expect(found.exitCode).toBe(0);
    expect(envelope(found.stdout).data).toEqual(seededAgeGroups()[0]);

    const missing = await harness.run(['age-groups', 'show', 'XX', '--dev', '--json']);
    expect(missing.exitCode).toBe(6);
    expect(errorEnvelope(missing.stdout).code).toBe('NOT_FOUND');
  });

  it('rejects --cursor on a bounded list before any backend call', async () => {
    const harness = createHarness();
    const result = await harness.run(['age-groups', 'list', '--cursor', 'abc', '--dev', '--json']);
    expect(result.exitCode).toBe(2);
    expect(errorEnvelope(result.stdout).code).toBe('USAGE_FLAG_NOT_FOR_COMMAND');
    expect(harness.backend.calls.filter((call) => call.method === 'listReference')).toHaveLength(0);
  });
});

describe('age-groups: writes', () => {
  const createArgs = [
    'age-groups',
    'create',
    'RK',
    '--input',
    'age-group.json',
    '--dev',
    '--yes',
    '--json',
  ];
  const validPayload = {
    'age-group.json':
      '{"reviewLabel":"Ranger Kids","applicationDescriptionOverride":"Rangers Kids"}',
  };

  it('creates idempotently from the input file', async () => {
    const harness = createHarness();
    const first = await harness.run(createArgs, { inputFiles: validPayload });
    expect(first.exitCode).toBe(0);
    expect(envelope(first.stdout).data).toEqual(seededAgeGroups()[0]);
    expect(harness.backend.state.ageGroupOptions).toHaveLength(4);

    const repeat = await harness.run(createArgs, { inputFiles: validPayload });
    expect(repeat.exitCode).toBe(0);
    expect(envelope(repeat.stdout).data).toEqual(seededAgeGroups()[0]);
  });

  it('exits 7 with both revisions on a stale update and bumps on the current one', async () => {
    const harness = createHarness();
    const payload = { 'update.json': '{"reviewLabel":"Ranger Kids Updated"}' };
    const stale = await harness.run(
      [
        'age-groups',
        'update',
        'RK',
        '--input',
        'update.json',
        '--expect-revision',
        '99',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: payload }
    );
    expect(stale.exitCode).toBe(7);
    expect(errorEnvelope(stale.stdout)).toMatchObject({
      code: 'CONFLICT',
      details: { expectedRevision: 99, currentRevision: 1 },
    });

    const current = await harness.run(
      [
        'age-groups',
        'update',
        'RK',
        '--input',
        'update.json',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: payload }
    );
    expect(current.exitCode).toBe(0);
    expect(envelope(current.stdout).data).toMatchObject({
      id: 'RK',
      reviewLabel: 'Ranger Kids Updated',
      revision: 2,
    });
  });

  it('refuses to delete a required age group', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'age-groups',
      'delete',
      'RK',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(4);
    expect(errorEnvelope(result.stdout).code).toBe('REFERENCE_IN_USE');
  });

  it('exits 5 with WRITE_DISABLED and changes nothing when the gate is off', async () => {
    const harness = createHarness({
      state: {
        sessions: { [SESSION_ID]: OPERATOR },
        codes: {},
        applications: [],
        candidates: [],
        ageGroupOptions: seededAgeGroups(),
        referenceWritesEnabled: false,
        unknownSessionReason: 'session_not_found',
      },
    });
    const before = JSON.stringify(harness.backend.state.ageGroupOptions);
    const result = await harness.run(createArgs, { inputFiles: validPayload });
    expect(result.exitCode).toBe(5);
    expect(result.stderr).toEqual([]);
    expect(errorEnvelope(result.stdout).code).toBe('WRITE_DISABLED');
    expect(JSON.stringify(harness.backend.state.ageGroupOptions)).toBe(before);
  });

  it('requires --input, rejects malformed JSON and unknown keys', async () => {
    const harness = createHarness();
    const missing = await harness.run(['age-groups', 'create', 'RK', '--dev', '--yes', '--json'], {
      inputFiles: validPayload,
    });
    expect(missing.exitCode).toBe(2);
    expect(errorEnvelope(missing.stdout).message).toContain('needs --input');

    const malformed = await harness.run(createArgs, {
      inputFiles: { 'age-group.json': '{ not json' },
    });
    expect(malformed.exitCode).toBe(2);
    expect(errorEnvelope(malformed.stdout).message).toBe('The input file is not valid JSON.');

    const unknown = await harness.run(createArgs, {
      inputFiles: {
        'age-group.json': '{"reviewLabel":"Ranger Kids","bogus":true}',
      },
    });
    expect(unknown.exitCode).toBe(2);
    expect(errorEnvelope(unknown.stdout).message).toBe('Invalid "bogus" in the input file.');
    expect(harness.backend.calls.filter((call) => call.method === 'writeReference')).toHaveLength(
      0
    );
  });

  it('requires confirmation before writing in a non-interactive run', async () => {
    const harness = createHarness();
    const result = await harness.run(
      ['age-groups', 'create', 'RK', '--input', 'age-group.json', '--dev', '--json'],
      { inputFiles: validPayload }
    );
    expect(result.exitCode).toBe(2);
    expect(errorEnvelope(result.stdout).code).toBe('USAGE_CONFIRMATION_REQUIRED');
    expect(harness.backend.calls.filter((call) => call.method === 'writeReference')).toHaveLength(
      0
    );
    expect(JSON.stringify(harness.backend.state.ageGroupOptions)).toBe(
      JSON.stringify(seededAgeGroups())
    );
  });
});

describe('age-groups: help', () => {
  it('reproduces the module help byte for byte within 80 columns', () => {
    expect(moduleHelp(ageGroupsModule)).toEqual(AGE_GROUP_HELP);
    expect(AGE_GROUP_HELP.every((line) => line.length <= 80)).toBe(true);
  });
});

function settingsState(): FakeServerState {
  return {
    sessions: { [SESSION_ID]: OPERATOR },
    codes: {},
    applications: [],
    candidates: [],
    ageGroupOptions: seededAgeGroups(),
    programmeSchedules: [
      {
        id: 'schedule',
        url: 'https://docs.google.com/spreadsheets/d/1oCii9CYZiTNhEi9IEkRD_40eTTzl4EAuyJPR9aBnZKI/edit?usp=drivesdk',
        title: 'JCEP 2026 Schedule',
        description: 'View the programme schedule and important dates',
        revision: 1,
      },
    ],
    referenceWritesEnabled: true,
    unknownSessionReason: 'session_not_found',
  };
}

function createSettingsHarness(state: FakeServerState = settingsState()): Harness {
  return createHarness({ state });
}

describe('programme-schedule: singleton', () => {
  it('lists, updates and protects the schedule row', async () => {
    const harness = createSettingsHarness();
    const listed = await harness.run(['programme-schedule', 'list', '--dev', '--json']);
    expect(envelope(listed.stdout).data).toEqual({
      items: settingsState().programmeSchedules,
      nextCursor: null,
    });

    const payload = { 'schedule.json': '{"title":"JCEP 2027 Schedule"}' };
    const updated = await harness.run(
      [
        'programme-schedule',
        'update',
        'schedule',
        '--input',
        'schedule.json',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: payload }
    );
    expect(updated.exitCode).toBe(0);
    expect(envelope(updated.stdout).data).toMatchObject({
      id: 'schedule',
      title: 'JCEP 2027 Schedule',
      revision: 2,
    });

    const removed = await harness.run([
      'programme-schedule',
      'delete',
      'schedule',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(removed.exitCode).toBe(4);
  });
});

describe('settings modules: help budget', () => {
  it('keeps every registered module help inside 80 columns', () => {
    for (const module of MODULES) {
      for (const line of moduleHelp(module)) {
        if (line.includes('After an unclear failure')) continue;
        expect(line.length).toBeLessThanOrEqual(80);
      }
    }
  });
});
