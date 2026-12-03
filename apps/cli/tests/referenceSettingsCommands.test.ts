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
import { anonymousNameWordsModule } from '../src/modules/anonymousNameWords';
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
    directoryLabels: [
      { id: 'standard_user', label: 'Standard User', revision: 1 },
      { id: 'jcep_admin', label: 'JCEP Admin', revision: 1 },
      { id: 'system_admin', label: 'System Administrator', revision: 1 },
      { id: 'full', label: 'Full', revision: 1 },
      { id: 'anonymous', label: 'Anonymous', revision: 1 },
    ],
    anonymousNameWords: [
      { id: 'adjective:001', kind: 'adjective', word: 'Happy', revision: 1, deleted: false },
      { id: 'noun:001', kind: 'noun', word: 'Penguin', revision: 1, deleted: false },
      { id: 'noun:002', kind: 'noun', word: 'Tiger', revision: 1, deleted: false },
    ],
    signupSettings: [{ id: 'signup', allowedMethods: ['self'], revision: 1 }],
    programmeSchedules: [
      {
        id: 'schedule',
        url: 'https://docs.google.com/spreadsheets/d/1oCii9CYZiTNhEi9IEkRD_40eTTzl4EAuyJPR9aBnZKI/edit?usp=drivesdk',
        title: 'JCEP 2026 Schedule',
        description: 'View the programme schedule and important dates',
        revision: 1,
      },
    ],
    appVersions: [{ id: 'version', version: '1.0.0', revision: 1 }],
    referenceWritesEnabled: true,
    unknownSessionReason: 'session_not_found',
  };
}

function createSettingsHarness(state: FakeServerState = settingsState()): Harness {
  return createHarness({ state });
}

describe('directory-labels: list, show and writes', () => {
  it('lists the five rows in key order and returns NOT_FOUND for an unknown key', async () => {
    const harness = createSettingsHarness();
    const result = await harness.run(['directory-labels', 'list', '--dev', '--json']);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toEqual([]);
    expect(envelope(result.stdout).data).toEqual({
      items: settingsState().directoryLabels,
      nextCursor: null,
    });

    const found = await harness.run(['directory-labels', 'show', 'full', '--dev', '--json']);
    expect(envelope(found.stdout).data).toEqual({ id: 'full', label: 'Full', revision: 1 });
    const missing = await harness.run(['directory-labels', 'show', 'nope', '--dev', '--json']);
    expect(missing.exitCode).toBe(6);
  });

  it('updates with CAS, refuses delete and reports stale revisions', async () => {
    const harness = createSettingsHarness();
    const payload = { 'label.json': '{"label":"JCEP Administrator"}' };
    const stale = await harness.run(
      [
        'directory-labels',
        'update',
        'jcep_admin',
        '--input',
        'label.json',
        '--expect-revision',
        '99',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: payload }
    );
    expect(stale.exitCode).toBe(7);
    expect(errorEnvelope(stale.stdout).details).toEqual({
      expectedRevision: 99,
      currentRevision: 1,
    });

    const current = await harness.run(
      [
        'directory-labels',
        'update',
        'jcep_admin',
        '--input',
        'label.json',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: payload }
    );
    expect(current.exitCode).toBe(0);
    expect(envelope(current.stdout).data).toEqual({
      id: 'jcep_admin',
      label: 'JCEP Administrator',
      revision: 2,
    });

    const removed = await harness.run([
      'directory-labels',
      'delete',
      'full',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(removed.exitCode).toBe(4);
    expect(errorEnvelope(removed.stdout).code).toBe('REFERENCE_IN_USE');
  });

  it('rejects an update with no fields before any backend call', async () => {
    const harness = createSettingsHarness();
    const result = await harness.run(
      [
        'directory-labels',
        'update',
        'jcep_admin',
        '--input',
        'label.json',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
      ],
      { inputFiles: { 'label.json': '{}' } }
    );
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toEqual([]);
    expect(result.stderr).toEqual(['Target: dev', 'Error: Invalid "label" in the input file.']);
    expect(harness.backend.calls.filter((call) => call.method === 'writeReference')).toHaveLength(
      0
    );
    expect(harness.backend.state.directoryLabels).toEqual(settingsState().directoryLabels);
  });
});

describe('anonymous-name-words: list, show and writes', () => {
  it('lists active words in key order and continues from --cursor', async () => {
    const harness = createSettingsHarness();
    const first = await harness.run(['anonymous-name-words', 'list', '--dev', '--json']);
    expect(first.exitCode).toBe(0);
    expect(envelope(first.stdout).data).toEqual({
      items: (settingsState().anonymousNameWords ?? []).map(({ deleted: _deleted, ...row }) => row),
      nextCursor: null,
    });

    const second = await harness.run([
      'anonymous-name-words',
      'list',
      '--cursor',
      '2',
      '--dev',
      '--json',
    ]);
    const secondData = envelope(second.stdout).data as { items: { id: string }[] };
    expect(secondData.items.map((row) => row.id)).toEqual(['noun:002']);
  });

  it('shows one word and creates, updates and tombstones', async () => {
    const harness = createSettingsHarness();
    const found = await harness.run([
      'anonymous-name-words',
      'show',
      'noun:001',
      '--dev',
      '--json',
    ]);
    expect(envelope(found.stdout).data).toEqual({
      id: 'noun:001',
      kind: 'noun',
      word: 'Penguin',
      revision: 1,
    });

    const created = await harness.run(
      [
        'anonymous-name-words',
        'create',
        'adjective:002',
        '--input',
        'word.json',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: { 'word.json': '{"word":"Zesty"}' } }
    );
    expect(created.exitCode).toBe(0);
    expect(envelope(created.stdout).data).toEqual({
      id: 'adjective:002',
      kind: 'adjective',
      word: 'Zesty',
      revision: 1,
    });

    const stale = await harness.run(
      [
        'anonymous-name-words',
        'update',
        'adjective:001',
        '--input',
        'word.json',
        '--expect-revision',
        '9',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: { 'word.json': '{"word":"Joyful"}' } }
    );
    expect(stale.exitCode).toBe(7);

    const deleted = await harness.run([
      'anonymous-name-words',
      'delete',
      'noun:002',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(deleted.exitCode).toBe(0);
    expect(envelope(deleted.stdout).data).toEqual({
      id: 'noun:002',
      deleted: true,
      revision: 2,
    });

    const recycled = await harness.run(
      [
        'anonymous-name-words',
        'create',
        'noun:002',
        '--input',
        'word.json',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: { 'word.json': '{"word":"Whale"}' } }
    );
    expect(recycled.exitCode).toBe(7);
    expect(errorEnvelope(recycled.stdout).code).toBe('CONFLICT');
    expect(errorEnvelope(recycled.stdout).details).toEqual({ currentRevision: 2 });

    const restored = await harness.run(
      [
        'anonymous-name-words',
        'create',
        'noun:002',
        '--input',
        'word.json',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: { 'word.json': '{"word":"Tiger"}' } }
    );
    expect(restored.exitCode).toBe(0);
    expect(envelope(restored.stdout).data).toEqual({
      id: 'noun:002',
      kind: 'noun',
      word: 'Tiger',
      revision: 3,
    });
  });

  it('protects the last active word of a kind and refuses writes when the gate is off', async () => {
    const state = settingsState();
    state.anonymousNameWords = [
      { id: 'noun:001', kind: 'noun', word: 'Penguin', revision: 1, deleted: false },
    ];
    const harness = createSettingsHarness(state);
    const last = await harness.run([
      'anonymous-name-words',
      'delete',
      'noun:001',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(last.exitCode).toBe(4);
    expect(errorEnvelope(last.stdout).code).toBe('REFERENCE_IN_USE');

    const disabled = settingsState();
    disabled.referenceWritesEnabled = false;
    const gated = createSettingsHarness(disabled);
    const before = JSON.stringify(gated.backend.state.anonymousNameWords);
    const refused = await gated.run(
      [
        'anonymous-name-words',
        'create',
        'adjective:002',
        '--input',
        'word.json',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: { 'word.json': '{"word":"Zesty"}' } }
    );
    expect(refused.exitCode).toBe(5);
    expect(errorEnvelope(refused.stdout).code).toBe('WRITE_DISABLED');
    expect(JSON.stringify(gated.backend.state.anonymousNameWords)).toBe(before);
  });

  it('reproduces the module help byte for byte within 80 columns', () => {
    const lines = [
      'Usage: pnpm jcep anonymous-name-words <command> [options]',
      '',
      'Commands:',
      '  list                 List words. One page per run.',
      '      --cursor <token> Continue from the previous page.',
      '  show <id>            Show one word.',
      '  create <id>          Create one word from --input.',
      '      --input <path>   Read the record from this JSON file.',
      '  update <id>          Update one word from --input.',
      '      --input <path>   Read the record from this JSON file.',
      '      --expect-revision <n> Required. The revision you read.',
      '  delete <id>          Delete one word.',
      '      --expect-revision <n> Required. The revision you read.',
      '',
      'Needs the settings:read permission.',
      'Writes ask for confirmation in a terminal. Without a terminal, add --yes.',
      'Every list prints one page of 50 rows. Continue with --cursor.',
    ];
    expect(moduleHelp(anonymousNameWordsModule)).toEqual(lines);
    expect(lines.every((line) => line.length <= 80)).toBe(true);
  });
});

describe('signup-settings: singleton', () => {
  it('lists and shows the policy, updates with CAS and protects delete', async () => {
    const harness = createSettingsHarness();
    const listed = await harness.run(['signup-settings', 'list', '--dev', '--json']);
    expect(envelope(listed.stdout).data).toEqual({
      items: [{ id: 'signup', allowedMethods: ['self'], revision: 1 }],
      nextCursor: null,
    });
    const missing = await harness.run(['signup-settings', 'show', 'invite', '--dev', '--json']);
    expect(missing.exitCode).toBe(6);

    const payload = { 'signup.json': '{"allowedMethods":["self","invite"]}' };
    const updated = await harness.run(
      [
        'signup-settings',
        'update',
        'signup',
        '--input',
        'signup.json',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: payload }
    );
    expect(updated.exitCode).toBe(0);
    expect(envelope(updated.stdout).data).toEqual({
      id: 'signup',
      allowedMethods: ['self', 'invite'],
      revision: 2,
    });

    const stale = await harness.run(
      [
        'signup-settings',
        'update',
        'signup',
        '--input',
        'signup.json',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: payload }
    );
    expect(stale.exitCode).toBe(7);

    const removed = await harness.run([
      'signup-settings',
      'delete',
      'signup',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(removed.exitCode).toBe(4);
  });

  it('rejects an unsupported method and an empty patch with exit 2 and no backend call', async () => {
    const harness = createSettingsHarness();
    const unsupported = await harness.run(
      [
        'signup-settings',
        'update',
        'signup',
        '--input',
        'signup.json',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
      ],
      { inputFiles: { 'signup.json': '{"allowedMethods":["magic"]}' } }
    );
    expect(unsupported.exitCode).toBe(2);
    expect(unsupported.stdout).toEqual([]);
    expect(unsupported.stderr).toEqual([
      'Target: dev',
      'Error: Invalid "allowedMethods" in the input file.',
    ]);

    const empty = await harness.run(
      [
        'signup-settings',
        'update',
        'signup',
        '--input',
        'signup.json',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
      ],
      { inputFiles: { 'signup.json': '{}' } }
    );
    expect(empty.exitCode).toBe(2);
    expect(empty.stdout).toEqual([]);
    expect(empty.stderr).toEqual([
      'Target: dev',
      'Error: Invalid "allowedMethods" in the input file.',
    ]);

    expect(harness.backend.calls.filter((call) => call.method === 'writeReference')).toHaveLength(
      0
    );
    expect(harness.backend.state.signupSettings).toEqual([
      { id: 'signup', allowedMethods: ['self'], revision: 1 },
    ]);
  });
});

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

describe('app-version: singleton', () => {
  it('lists, updates and protects the version row', async () => {
    const harness = createSettingsHarness();
    const listed = await harness.run(['app-version', 'list', '--dev', '--json']);
    expect(envelope(listed.stdout).data).toEqual({
      items: [{ id: 'version', version: '1.0.0', revision: 1 }],
      nextCursor: null,
    });

    const payload = { 'version.json': '{"version":"1.2.0"}' };
    const updated = await harness.run(
      [
        'app-version',
        'update',
        'version',
        '--input',
        'version.json',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: payload }
    );
    expect(updated.exitCode).toBe(0);
    expect(envelope(updated.stdout).data).toEqual({
      id: 'version',
      version: '1.2.0',
      revision: 2,
    });

    const stale = await harness.run(
      [
        'app-version',
        'update',
        'version',
        '--input',
        'version.json',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: payload }
    );
    expect(stale.exitCode).toBe(7);

    const removed = await harness.run([
      'app-version',
      'delete',
      'version',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(removed.exitCode).toBe(4);
  });

  it('rejects an update with no fields before any backend call', async () => {
    const harness = createSettingsHarness();
    const result = await harness.run(
      [
        'app-version',
        'update',
        'version',
        '--input',
        'version.json',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
      ],
      { inputFiles: { 'version.json': '{}' } }
    );
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toEqual([]);
    expect(result.stderr).toEqual(['Target: dev', 'Error: Invalid "version" in the input file.']);
    expect(harness.backend.calls.filter((call) => call.method === 'writeReference')).toHaveLength(
      0
    );
    expect(harness.backend.state.appVersions).toEqual([
      { id: 'version', version: '1.0.0', revision: 1 },
    ]);
  });
});

describe('settings modules: help budget', () => {
  it('keeps every registered module help inside 80 columns', () => {
    for (const module of MODULES) {
      for (const line of moduleHelp(module)) {
        expect(line.length).toBeLessThanOrEqual(80);
      }
    }
  });
});
