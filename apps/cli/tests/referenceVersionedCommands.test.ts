import { describe, expect, it } from 'vitest';

import { createFakeBackend } from './support/fakeBackend';
import type {
  FakeBackend,
  FakeBackendMethod,
  FakeIdentity,
  FakeProgrammeContent,
  FakeQuestionBank,
  FakeServerState,
} from './support/fakeBackend';
import { createFakeCredentialStore } from './support/fakeCredentialStore';
import type { FakeCredentialStore } from './support/fakeCredentialStore';
import { runCli } from './support/harness';
import type { HarnessOptions } from './support/harness';
import { MODULES } from '../src/modules/index';
import type { BackendFailureKind } from '../src/ports/JcepBackend';

const SESSION_ID = 'session-versioned-0001';
const SAVED_AT = 1_690_000_000_000;
const DEV_URL = 'https://dev.convex.cloud';

const OPERATOR: FakeIdentity = {
  userId: 'users_versioned_operator',
  name: 'Sam Tan',
  accessLevel: 'system_admin',
  authMethod: 'login_code',
  permissions: ['reviews:manage', 'settings:read', 'settings:write'],
};

const PROMPTS = {
  buddyEvaluation: {
    tasksParticipated: 'What were some tasks that the Junior Commander participated in?',
    strengths:
      "What are some of the Junior Commander's strengths, and which areas did they perform well in?",
    areasForImprovement: 'What are some areas of improvement for the Junior Commander?',
    wordsOfEncouragement: 'Any words of encouragement for the Junior Commander?',
  },
  jcReflection: {
    activitiesParticipated: 'What were some activities that you participated in?',
    learningsFromJCEP: 'What have you learned in your experience during the JCEP?',
    whatToDoDifferently: 'Is there anything you would have done differently in this rotation?',
    goalsForNextRotation:
      'What are some things you would do differently in your next rotation? Any areas that you need encouragement in / prayer for?',
  },
  jcFeedback: {
    gratitudeToBuddy: 'Any words of encouragement / gratitude to your buddy? :)',
    programFeedback: 'Any feedback for the JCEP programme?',
  },
};

const COPY = {
  heading: 'Royal Rangers Outpost 1 - Junior Commander Exposure Programme 2025',
  motto: {
    title: 'Royal Rangers Motto',
    emphasis: 'Ready',
    body: "Meaning of Motto: Ready for anything! Ready to work, play, serve, worship, live, and obey God's Word.",
  },
  pledge: {
    title: 'Royal Rangers Pledge',
    body: "With God's help, I will do my best to: Serve God, my church, and my fellow man. To live by the Ranger Code. To make the golden rule my daily rule.",
  },
  code: {
    title: 'Royal Rangers Code',
    entries: [
      { label: 'ALERT', body: 'He is mentally, physically, and spiritually alert.' },
      { label: 'CLEAN', body: 'He is clean in body, mind, and speech.' },
      { label: 'HONEST', body: 'He does not lie, cheat, or steal.' },
      { label: 'COURAGEOUS', body: 'He is brave in spite of danger, criticism, or threats.' },
      { label: 'LOYAL', body: 'He is faithful to his church, family, outpost, and friends.' },
      { label: 'COURTEOUS', body: 'He is polite, kind, and thoughtful.' },
      { label: 'OBEDIENT', body: 'He obeys his parents, leaders, and those in authority.' },
      { label: 'SPIRITUAL', body: 'He prays, reads the Bible, and witnesses.' },
    ],
  },
  acknowledgement:
    'By applying for this programme, I agree to commit to coming for weekly programmes, and understand that my mentor(s) may give me feedback with the intention of preparing me to readiness towards becoming a commander.',
};

function bank(id: string, generation: number, state: 'draft' | 'published'): FakeQuestionBank {
  return { id, schemaVersion: 1, generation, state, revision: 1, content: PROMPTS };
}

function content(
  id: string,
  generation: number,
  state: 'draft' | 'published'
): FakeProgrammeContent {
  return { id, generation, state, revision: 1, content: COPY };
}

function seedState(): FakeServerState {
  return {
    sessions: { [SESSION_ID]: OPERATOR },
    codes: {},
    applications: [],
    candidates: [],
    questionBanks: [bank('1:1', 1, 'published')],
    programmeContent: [content('1', 1, 'published')],
    referenceWritesEnabled: true,
    unknownSessionReason: 'session_not_found',
  };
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
  } = {}
): Harness {
  const state = options.state ?? seedState();
  const backend = createFakeBackend({ state, failures: options.failures });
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
  return envelope(stdout).error as {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

describe('review-questions: reads', () => {
  it('lists published banks by default and drafts with --drafts', async () => {
    const state = seedState();
    state.questionBanks?.push(bank('1:2', 2, 'draft'));
    const harness = createHarness({ state });

    const published = await harness.run(['review-questions', 'list', '--dev', '--json']);
    expect(published.exitCode).toBe(0);
    expect(envelope(published.stdout).data).toEqual({
      items: [bank('1:1', 1, 'published')],
      nextCursor: null,
    });
    expect(harness.backend.calls.find((call) => call.method === 'listReference')?.args).toEqual([
      SESSION_ID,
      'review-questions',
      { cursor: null },
    ]);

    const drafts = await harness.run(['review-questions', 'list', '--drafts', '--dev', '--json']);
    expect(drafts.exitCode).toBe(0);
    expect((envelope(drafts.stdout).data as { items: FakeQuestionBank[] }).items).toEqual([
      bank('1:2', 2, 'draft'),
    ]);
  });

  it('shows one bank exactly and reports an unknown id', async () => {
    const harness = createHarness();
    const found = await harness.run(['review-questions', 'show', '1:1', '--dev', '--json']);
    expect(found.exitCode).toBe(0);
    expect(envelope(found.stdout).data).toEqual(bank('1:1', 1, 'published'));

    const missing = await harness.run(['review-questions', 'show', '1:9', '--dev']);
    expect(missing.exitCode).toBe(6);
    expect(missing.stdout).toEqual([]);
    expect(missing.stderr).toEqual([
      'Target: dev',
      'Error: No review question bank 1:9 on dev. Check the ID and the target (--prod or --dev).',
    ]);
  });
});

describe('review-questions: writes', () => {
  it('creates a draft from --input and rejects a collision', async () => {
    const harness = createHarness();
    const inputFiles = { 'bank.json': JSON.stringify(PROMPTS) };
    const created = await harness.run(
      ['review-questions', 'create', '1:2', '--input', 'bank.json', '--dev', '--yes', '--json'],
      { inputFiles }
    );
    expect(created.exitCode).toBe(0);
    expect(envelope(created.stdout).data).toEqual(bank('1:2', 2, 'draft'));

    const collision = await harness.run(
      ['review-questions', 'create', '1:2', '--input', 'bank.json', '--dev', '--yes', '--json'],
      {
        inputFiles: {
          'bank.json': JSON.stringify({
            ...PROMPTS,
            jcFeedback: { gratitudeToBuddy: 'Different', programFeedback: 'Different' },
          }),
        },
      }
    );
    expect(collision.exitCode).toBe(7);
    expect(errorEnvelope(collision.stdout)).toMatchObject({
      code: 'CONFLICT',
      details: { currentRevision: 1 },
    });
  });

  it('publishes a draft without reading an input file', async () => {
    const state = seedState();
    state.questionBanks?.push(bank('1:2', 2, 'draft'));
    const harness = createHarness({ state });

    const published = await harness.run([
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
    expect(published.exitCode).toBe(0);
    expect(envelope(published.stdout).data).toMatchObject({ id: '1:2', state: 'published' });
    expect(published.inputReadCalls).toEqual([]);
  });

  it('rejects --publish with --input and --publish without a revision', async () => {
    const harness = createHarness();
    const withInput = await harness.run(
      [
        'review-questions',
        'update',
        '1:1',
        '--publish',
        '--input',
        'bank.json',
        '--expect-revision',
        '1',
        '--dev',
        '--yes',
        '--json',
      ],
      { inputFiles: { 'bank.json': JSON.stringify(PROMPTS) } }
    );
    expect(withInput.exitCode).toBe(2);
    expect(errorEnvelope(withInput.stdout).code).toBe('USAGE_INVALID_ARGUMENT');

    const withoutRevision = await harness.run([
      'review-questions',
      'update',
      '1:1',
      '--publish',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(withoutRevision.exitCode).toBe(2);
    expect(errorEnvelope(withoutRevision.stdout).code).toBe('USAGE_INVALID_ARGUMENT');
  });

  it('refuses a published row, a stale revision, the closed gate, and an uncertain write', async () => {
    const published = createHarness();
    const refused = await published.run([
      'review-questions',
      'update',
      '1:1',
      '--publish',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(refused.exitCode).toBe(4);
    expect(errorEnvelope(refused.stdout).code).toBe('REFERENCE_IN_USE');

    const draftState = seedState();
    draftState.questionBanks?.push(bank('1:2', 2, 'draft'));
    const stale = await createHarness({ state: draftState }).run([
      'review-questions',
      'update',
      '1:2',
      '--publish',
      '--expect-revision',
      '99',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(stale.exitCode).toBe(7);
    expect(errorEnvelope(stale.stdout)).toMatchObject({
      code: 'CONFLICT',
      details: { expectedRevision: 99, currentRevision: 1 },
    });

    const closedState = seedState();
    closedState.referenceWritesEnabled = false;
    const closed = await createHarness({ state: closedState }).run([
      'review-questions',
      'update',
      '1:1',
      '--publish',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(closed.exitCode).toBe(5);
    expect(errorEnvelope(closed.stdout).code).toBe('WRITE_DISABLED');

    const unreachable = await createHarness({
      state: seedState(),
      failures: { writeReference: 'unreachable' },
    }).run([
      'review-questions',
      'update',
      '1:1',
      '--publish',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(unreachable.exitCode).toBe(5);
    expect(errorEnvelope(unreachable.stdout)).toMatchObject({
      code: 'TARGET_UNAVAILABLE',
      details: { writeOutcomeUnknown: true },
    });
  });
});

describe('programme-content: reads and writes', () => {
  it('lists, shows and creates content revisions', async () => {
    const harness = createHarness();
    const listed = await harness.run(['programme-content', 'list', '--dev', '--json']);
    expect(listed.exitCode).toBe(0);
    expect(envelope(listed.stdout).data).toEqual({
      items: [content('1', 1, 'published')],
      nextCursor: null,
    });

    const shown = await harness.run(['programme-content', 'show', '1', '--dev', '--json']);
    expect(shown.exitCode).toBe(0);
    expect(envelope(shown.stdout).data).toEqual(content('1', 1, 'published'));

    const created = await harness.run(
      ['programme-content', 'create', '2', '--input', 'content.json', '--dev', '--yes', '--json'],
      { inputFiles: { 'content.json': JSON.stringify({ ...COPY, heading: 'Programme 2026' }) } }
    );
    expect(created.exitCode).toBe(0);
    expect(envelope(created.stdout).data).toMatchObject({
      id: '2',
      generation: 2,
      state: 'draft',
      content: { heading: 'Programme 2026' },
    });
  });

  it('publishes a content draft and refuses an already-published one', async () => {
    const state = seedState();
    state.programmeContent?.push(content('2', 2, 'draft'));
    const harness = createHarness({ state });

    const published = await harness.run([
      'programme-content',
      'update',
      '2',
      '--publish',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(published.exitCode).toBe(0);
    expect(envelope(published.stdout).data).toMatchObject({ id: '2', state: 'published' });

    const refused = await harness.run([
      'programme-content',
      'update',
      '1',
      '--publish',
      '--expect-revision',
      '1',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(refused.exitCode).toBe(4);
    expect(errorEnvelope(refused.stdout).code).toBe('REFERENCE_IN_USE');
  });
});
