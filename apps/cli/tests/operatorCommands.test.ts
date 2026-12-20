import { describe, expect, it } from 'vitest';

import { createFakeBackend } from './support/fakeBackend';
import type {
  FakeBackend,
  FakeIdentity,
  FakeServerState,
  OperatorMethodName,
} from './support/fakeBackend';
import { createFakeCredentialStore } from './support/fakeCredentialStore';
import type { FakeCredentialStore } from './support/fakeCredentialStore';
import { runCli } from './support/harness';
import type { HarnessOptions, HarnessResult } from './support/harness';
import { MODULES } from '../src/modules/index';
import { BackendError } from '../src/ports/JcepBackend';
import type { JcepBackend } from '../src/ports/JcepBackend';

type BackendOverrides = Partial<Pick<JcepBackend, OperatorMethodName>>;

const SESSION_ID = 'session-operator-roster-01';
const SAVED_AT = 1_690_000_000_000;
const DEV_URL = 'https://dev.convex.cloud';
const DEV_EVALUATION_DATE = Date.UTC(2030, 2, 1);

/** Valid 32-character Convex document IDs, used wherever a command validates an ID. */
const ROTATION_ID = 'md76q9hsg6kyzn9szzn8brsdz18b1nqw';
const PARTICIPANT_ID = 'm971d75d9rn6sd1zbf1a9w0prx8b1d08';
const APPLICATION_ID = 'kx728f11b2nyf1n3wc2ewy1wd58b0wz9';
const FORM_ID = 'ks74tkz7qt78xz4dyp2a03tmj17vvthw';
/** A valid 37-character ID, the longest length the CLI accepts. */
const LONG_ID = '0123456789abcdefghjkmnpqrstvwxyz01234';

const OPERATOR: FakeIdentity = {
  userId: 'users_roster_operator',
  name: 'Sam Tan',
  accessLevel: 'user',
  authMethod: 'login_code',
  permissions: ['rotations:manage', 'reviews:manage'],
};

function seedState(): FakeServerState {
  return {
    sessions: { [SESSION_ID]: OPERATOR },
    codes: {},
    applications: [],
    rotations: [],
    contracts: [],
    referenceWritesEnabled: true,
    unknownSessionReason: 'session_not_found',
  };
}

interface HarnessOverrides {
  backend?: BackendOverrides;
  stdinIsTTY?: boolean;
  inputs?: readonly string[];
  resolveDeployment?: HarnessOptions['resolveDeployment'];
}

interface Harness {
  backend: FakeBackend;
  credentials: FakeCredentialStore;
  run(argv: readonly string[]): Promise<HarnessResult>;
}

/** A dispatcher harness with the real registry, a stored dev login, and the fake backend. */
function createHarness(overrides: HarnessOverrides = {}): Harness {
  const backend = createFakeBackend({ state: seedState(), overrides: overrides.backend });
  const credentials = createFakeCredentialStore({
    files: [['dev', { sessionId: SESSION_ID, deploymentUrl: DEV_URL, savedAt: SAVED_AT }]],
  });
  return {
    backend,
    credentials,
    run: (argv) =>
      runCli(argv, {
        modules: MODULES,
        backend,
        credentials,
        stdinIsTTY: overrides.stdinIsTTY,
        inputs: overrides.inputs,
        resolveDeployment: overrides.resolveDeployment,
      }),
  };
}

function envelope(stdout: readonly string[]): {
  ok: boolean;
  target: string | null;
  command: string;
  data?: Record<string, unknown>;
  error?: { code: string; message: string };
} {
  expect(stdout).toHaveLength(1);
  return JSON.parse(stdout[0]) as ReturnType<typeof envelope>;
}

/** Every mutating backend call the run made. */
function writeCalls(result: HarnessResult): string[] {
  return result.backendCalls
    .map((call) => call.method)
    .filter((method) => /^(create|update|delete|add|remove|assign|setRotation|link)/.test(method));
}

describe('nested rotation roster commands', () => {
  it('lists participants with the exact roster arguments and a JSON envelope', async () => {
    const harness = createHarness({
      backend: {
        listRotationParticipants: async () => [
          {
            id: 'part-1',
            applicationId: 'app-1',
            contactId: 'contact-1',
            memberId: 'M00001',
            fullName: 'Ada Lim',
            ageGroup: 'RK',
          },
        ],
      },
    });
    const result = await harness.run([
      'rotations',
      'participants',
      'list',
      'rot-1',
      '--dev',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.backendCalls.find((c) => c.method === 'listRotationParticipants')?.args).toEqual([
      SESSION_ID,
      'rot-1',
    ]);
    expect(envelope(result.stdout)).toMatchObject({
      ok: true,
      target: 'dev',
      command: 'rotations.participants.list',
      data: {
        items: [
          {
            id: 'part-1',
            applicationId: 'app-1',
            contactId: 'contact-1',
            memberId: 'M00001',
            fullName: 'Ada Lim',
            ageGroup: 'RK',
          },
        ],
      },
    });
    expect(result.stderr).toEqual([]);
  });

  it('prints a readable roster table in human mode with full IDs on each row', async () => {
    const harness = createHarness({
      backend: {
        listRotationParticipants: async () => [
          {
            id: PARTICIPANT_ID,
            applicationId: APPLICATION_ID,
            contactId: 'contact-1',
            memberId: 'M00001',
            fullName: 'Ada Lim',
            ageGroup: 'RK',
          },
          {
            id: LONG_ID,
            applicationId: ROTATION_ID,
            contactId: 'contact-2',
            memberId: 'M00002',
            fullName: 'Ben Ong',
            ageGroup: 'DR',
          },
        ],
      },
    });
    const result = await harness.run(['rotations', 'participants', 'list', ROTATION_ID, '--dev']);
    expect(result.exitCode).toBe(0);
    expect(result.stdout[0]).toMatch(/MEMBER\s+NAME\s+AGE GROUP\s+PARTICIPANT ID\s+APPLICATION ID/);
    expect(result.stdout[1]).toContain('Ada Lim');
    expect(result.stdout[1]).toContain(PARTICIPANT_ID);
    expect(result.stdout[1]).toContain(APPLICATION_ID);
    expect(result.stdout[2]).toContain(LONG_ID);
  });

  it('adds a participant with the exact arguments and the --yes skip', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'rotations',
      'participants',
      'add',
      ROTATION_ID,
      '--application',
      APPLICATION_ID,
      '--age-group',
      'DR',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.backendCalls.find((c) => c.method === 'addRotationParticipant')?.args).toEqual([
      SESSION_ID,
      { rotationId: ROTATION_ID, applicationId: APPLICATION_ID, ageGroup: 'DR' },
    ]);
    expect(envelope(result.stdout).data).toEqual({ participantId: 'participant-fake-default' });
  });

  it('places a contact with no application on the rotation', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'rotations',
      'participants',
      'add-contact',
      ROTATION_ID,
      '--contact',
      'M00042',
      '--age-group',
      'RK',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.backendCalls.find((c) => c.method === 'addContactToRotation')?.args).toEqual([
      SESSION_ID,
      { rotationId: ROTATION_ID, contact: 'M00042', ageGroup: 'RK' },
    ]);
    expect(envelope(result.stdout).data).toEqual({ participantId: 'participant-fake-default' });
  });

  it('maps the none age group to null before the port call', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'rotations',
      'participants',
      'set-age-group',
      ROTATION_ID,
      '--application',
      APPLICATION_ID,
      '--age-group',
      'none',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    expect(
      result.backendCalls.find((c) => c.method === 'setRotationParticipantAgeGroup')?.args
    ).toEqual([
      SESSION_ID,
      { rotationId: ROTATION_ID, applicationId: APPLICATION_ID, ageGroup: null },
    ]);
  });

  it('assigns with the destination rotation and the age group', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'rotations',
      'participants',
      'assign',
      APPLICATION_ID,
      '--rotation',
      ROTATION_ID,
      '--age-group',
      'AR',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.backendCalls.find((c) => c.method === 'assignRotationParticipant')?.args).toEqual(
      [SESSION_ID, { applicationId: APPLICATION_ID, rotationId: ROTATION_ID, ageGroup: 'AR' }]
    );
  });

  it('removes a participant by participant id', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'rotations',
      'participants',
      'remove',
      PARTICIPANT_ID,
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    expect(envelope(result.stdout).data).toEqual({
      participantId: PARTICIPANT_ID,
      removed: true,
    });
    expect(result.backendCalls.find((c) => c.method === 'removeRotationParticipant')?.args).toEqual(
      [SESSION_ID, PARTICIPANT_ID]
    );
  });
});

describe('rotation write commands', () => {
  it('creates a rotation with the UTC date and the slot as a number', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'rotations',
      'create',
      '--year',
      '2030',
      '--slot',
      '2',
      '--evaluation-date',
      '2030-03-01',
      '--label',
      'Synthetic test',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.backendCalls.find((c) => c.method === 'createRotation')?.args).toEqual([
      SESSION_ID,
      { year: 2030, slot: 2, evaluationDate: DEV_EVALUATION_DATE, label: 'Synthetic test' },
    ]);
  });

  it('refuses a date that fails the calendar round trip before any session check', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'rotations',
      'create',
      '--year',
      '2030',
      '--slot',
      '2',
      '--evaluation-date',
      '2030-02-30',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(2);
    expect(envelope(result.stdout).error?.code).toBe('USAGE_INVALID_ARGUMENT');
    expect(result.backendCalls).toEqual([]);
    expect(result.credentialCalls).toEqual([]);
  });

  it('refuses a slot outside one to four and a year that is not four digits', async () => {
    const harness = createHarness();
    const badSlot = await harness.run([
      'rotations',
      'create',
      '--year',
      '2030',
      '--slot',
      '5',
      '--evaluation-date',
      '2030-03-01',
      '--dev',
      '--yes',
    ]);
    const badYear = await harness.run([
      'rotations',
      'create',
      '--year',
      '30',
      '--slot',
      '1',
      '--evaluation-date',
      '2030-03-01',
      '--dev',
      '--yes',
    ]);
    expect(badSlot.exitCode).toBe(2);
    expect(badYear.exitCode).toBe(2);
    expect(writeCalls(badSlot)).toEqual([]);
    expect(writeCalls(badYear)).toEqual([]);
  });

  it('clears a label with --label= and keeps the date when only the label changes', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'rotations',
      'update',
      'rot-1',
      '--label=',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    const args = result.backendCalls.find((c) => c.method === 'updateRotation')?.args;
    expect(args).toEqual([SESSION_ID, { rotationId: 'rot-1', label: null }]);
  });

  it('refuses an update with neither field before any write', async () => {
    const harness = createHarness();
    const result = await harness.run(['rotations', 'update', 'rot-1', '--dev', '--yes']);
    expect(result.exitCode).toBe(2);
    expect(writeCalls(result)).toEqual([]);
  });

  it('deletes a rotation and prints the deleted flag in JSON', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'rotations',
      'delete',
      ROTATION_ID,
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    expect(envelope(result.stdout).data).toEqual({ rotationId: ROTATION_ID, deleted: true });
  });

  it('shows the roster copy when the rotation still has participants or review forms', async () => {
    const harness = createHarness({
      backend: {
        deleteRotation: async () => {
          throw new BackendError('reference_in_use');
        },
      },
    });
    const result = await harness.run([
      'rotations',
      'delete',
      ROTATION_ID,
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(4);
    expect(envelope(result.stdout).error).toMatchObject({
      code: 'REFERENCE_IN_USE',
      message: 'The rotation still has participants or review forms. Remove them first.',
    });
  });
});

describe('review form commands', () => {
  it('lists forms with every filter and prints the continuation hint with the same filters', async () => {
    const harness = createHarness({
      backend: {
        listReviewForms: async () => ({ items: [], nextCursor: 'tok-2' }),
      },
    });
    const result = await harness.run([
      'review-forms',
      'list',
      '--year',
      '2030',
      '--rotation',
      '1',
      '--status',
      'not_started',
      '--dev',
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.backendCalls.find((c) => c.method === 'listReviewForms')?.args).toEqual([
      SESSION_ID,
      { year: 2030, rotationNumber: 1, status: 'not_started', cursor: null },
    ]);
    expect(result.stderr.join('\n')).toContain(
      'pnpm jcep review-forms list --year 2030 --rotation 1 --status not_started --cursor "tok-2" --dev'
    );
  });

  it('refuses an unknown status and an out-of-range rotation before any session check', async () => {
    const harness = createHarness();
    const badStatus = await harness.run([
      'review-forms',
      'list',
      '--year',
      '2030',
      '--status',
      'done',
      '--dev',
      '--json',
    ]);
    const badRotation = await harness.run([
      'review-forms',
      'list',
      '--year',
      '2030',
      '--rotation',
      '5',
      '--dev',
      '--json',
    ]);
    expect(badStatus.exitCode).toBe(2);
    expect(badRotation.exitCode).toBe(2);
    expect(badStatus.backendCalls).toEqual([]);
    expect(badRotation.backendCalls).toEqual([]);
  });

  it('prints the full form ID on each row of the review form list', async () => {
    const projected = (id: string) => ({
      id,
      year: 2025,
      rotationNumber: 1,
      rotationId: ROTATION_ID,
      participantId: PARTICIPANT_ID,
      buddyName: 'Buddy',
      juniorCommanderName: 'Ada Lim',
      juniorCommanderMemberId: null,
      buddyMemberId: null,
      ageGroup: 'RK' as const,
      evaluationDate: DEV_EVALUATION_DATE,
      status: 'not_started' as const,
    });
    const harness = createHarness({
      backend: {
        listReviewForms: async () => ({
          items: [projected(FORM_ID), projected(LONG_ID)],
          nextCursor: null,
        }),
      },
    });
    const result = await harness.run(['review-forms', 'list', '--year', '2025', '--dev']);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.find((line) => line.startsWith(FORM_ID))).toContain('Ada Lim');
    expect(result.stdout.find((line) => line.startsWith(LONG_ID))).toBeDefined();
  });

  it('prints both member IDs on the list row and on the detail', async () => {
    const row = {
      id: FORM_ID,
      year: 2025,
      rotationNumber: 1,
      rotationId: ROTATION_ID,
      participantId: PARTICIPANT_ID,
      buddyName: 'Buddy',
      juniorCommanderName: 'Ada Lim',
      juniorCommanderMemberId: 'M00001',
      buddyMemberId: 'M00002',
      ageGroup: 'RK' as const,
      evaluationDate: DEV_EVALUATION_DATE,
      status: 'not_started' as const,
    };
    const harness = createHarness({
      backend: {
        listReviewForms: async () => ({ items: [row], nextCursor: null }),
        getReviewForm: async () => row,
      },
    });
    const list = await harness.run(['review-forms', 'list', '--year', '2025', '--dev']);
    expect(list.exitCode).toBe(0);
    expect(list.stdout[0]).toMatch(/JC MEMBER\s+BUDDY\s+BUDDY MEMBER/);
    expect(list.stdout[1]).toContain('M00001');
    expect(list.stdout[1]).toContain('M00002');

    const show = await harness.run(['review-forms', 'show', FORM_ID, '--dev']);
    expect(show.exitCode).toBe(0);
    expect(show.stdout).toContain('JC member ID      M00001');
    expect(show.stdout).toContain('Buddy member ID   M00002');
  });

  it('maps a missing form to NOT_FOUND with fixed copy', async () => {
    const harness = createHarness();
    const result = await harness.run(['review-forms', 'show', FORM_ID, '--dev', '--json']);
    expect(result.exitCode).toBe(6);
    expect(envelope(result.stdout).error?.code).toBe('NOT_FOUND');
  });

  it('shows a form as the projected row in JSON', async () => {
    const row = {
      id: FORM_ID,
      year: 2030,
      rotationNumber: 1,
      rotationId: 'rot-1',
      participantId: 'part-1',
      buddyName: 'Buddy',
      juniorCommanderName: 'Ada Lim',
      juniorCommanderMemberId: null,
      buddyMemberId: null,
      ageGroup: 'RK' as const,
      evaluationDate: DEV_EVALUATION_DATE,
      status: 'not_started' as const,
    };
    const harness = createHarness({ backend: { getReviewForm: async () => row } });
    const result = await harness.run(['review-forms', 'show', FORM_ID, '--dev', '--json']);
    expect(result.exitCode).toBe(0);
    expect(envelope(result.stdout).data).toEqual(row);
  });

  it('refuses an update with no fields before any write', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'review-forms',
      'update',
      FORM_ID,
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(2);
    expect(writeCalls(result)).toEqual([]);
  });

  it('refuses a blank contact value and maps --buddy-contact and --jc-contact', async () => {
    const harness = createHarness();
    const blank = await harness.run([
      'review-forms',
      'update',
      FORM_ID,
      '--jc-contact',
      '   ',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(blank.exitCode).toBe(2);
    expect(envelope(blank.stdout).error?.code).toBe('USAGE_INVALID_ARGUMENT');
    expect(blank.backendCalls).toEqual([]);

    const buddy = await harness.run([
      'review-forms',
      'update',
      FORM_ID,
      '--buddy-contact',
      'M00002',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(buddy.exitCode).toBe(0);
    expect(buddy.backendCalls.find((c) => c.method === 'updateReviewForm')?.args).toEqual([
      SESSION_ID,
      { formId: FORM_ID, buddyContact: 'M00002' },
    ]);

    const juniorCommander = await harness.run([
      'review-forms',
      'update',
      FORM_ID,
      '--jc-contact',
      'M00003',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(juniorCommander.exitCode).toBe(0);
    expect(juniorCommander.backendCalls.find((c) => c.method === 'updateReviewForm')?.args).toEqual(
      [SESSION_ID, { formId: FORM_ID, juniorCommanderContact: 'M00003' }]
    );
  });

  it('rejects the removed --buddy-name and --jc-name flags before any backend call', async () => {
    for (const flag of ['--buddy-name', '--jc-name']) {
      const harness = createHarness();
      const result = await harness.run([
        'review-forms',
        'update',
        FORM_ID,
        flag,
        'Ada Lim',
        '--dev',
        '--yes',
        '--json',
      ]);
      expect(result.exitCode).toBe(2);
      expect(envelope(result.stdout).error?.code).toBe('USAGE_FLAG_NOT_FOR_COMMAND');
      expect(result.backendCalls).toEqual([]);
      expect(result.credentialCalls).toEqual([]);
    }
  });

  it('shows the form-or-contact not-found copy on a missing contact', async () => {
    const harness = createHarness({
      backend: {
        updateReviewForm: async () => {
          throw new BackendError('not_found');
        },
      },
    });
    const result = await harness.run([
      'review-forms',
      'update',
      FORM_ID,
      '--buddy-contact',
      'M99999',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(6);
    expect(envelope(result.stdout).error?.message).toBe(
      'The review form or contact was not found on the target. Check the IDs and the target.'
    );
  });

  it('maps a contact refusal to INVALID_INPUT with exit 2', async () => {
    const harness = createHarness({
      backend: {
        updateReviewForm: async () => {
          throw new BackendError('invalid_input');
        },
      },
    });
    const result = await harness.run([
      'review-forms',
      'update',
      FORM_ID,
      '--buddy-contact',
      'M00002',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(2);
    expect(envelope(result.stdout).error?.code).toBe('INVALID_INPUT');
  });

  it('creates a form from a participant and returns only the form id', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'review-forms',
      'create',
      '--participant',
      'part-1',
      '--buddy-contact',
      'M00002',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.backendCalls.find((c) => c.method === 'createReviewForm')?.args).toEqual([
      SESSION_ID,
      { participantId: 'part-1', buddyContact: 'M00002' },
    ]);
    expect(Object.keys(envelope(result.stdout).data ?? {})).toEqual(['formId']);
  });

  it('shows the live link copy when the form already points at another live participant', async () => {
    const harness = createHarness({
      backend: {
        linkReviewForm: async () => {
          throw new BackendError('conflict');
        },
      },
    });
    const result = await harness.run([
      'review-forms',
      'link',
      FORM_ID,
      '--participant',
      PARTICIPANT_ID,
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(7);
    expect(envelope(result.stdout).error).toMatchObject({
      code: 'CONFLICT',
      message:
        'The form is linked to another live participant. Remove that participant from its rotation first, then link again.',
    });
  });

  it('shows the destination copy when the participant already has an active form', async () => {
    const harness = createHarness({
      backend: {
        createReviewForm: async () => {
          throw new BackendError('reference_in_use');
        },
      },
    });
    const result = await harness.run([
      'review-forms',
      'create',
      '--participant',
      'part-1',
      '--buddy-contact',
      'M00002',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(4);
    expect(envelope(result.stdout).error?.message).toBe(
      'The participant already has an active review form.'
    );
  });

  it('tells the operator to read the state after a transport failure during a write', async () => {
    const harness = createHarness({
      backend: {
        updateReviewForm: async () => {
          throw new BackendError('unreachable');
        },
      },
    });
    const result = await harness.run([
      'review-forms',
      'update',
      FORM_ID,
      '--buddy-contact',
      'M00002',
      '--dev',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(5);
    const error = envelope(result.stdout).error as {
      message: string;
      details?: Record<string, unknown>;
    };
    expect(error.message).toContain('Read the current state before you retry.');
    expect(error.details).toEqual({ writeOutcomeUnknown: true });
  });
});

describe('target, confirmation and cancellation', () => {
  it('refuses a roster write with no target before any credential read', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'rotations',
      'participants',
      'remove',
      PARTICIPANT_ID,
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(2);
    expect(envelope(result.stdout).error?.code).toBe('USAGE_TARGET_REQUIRED');
    expect(result.credentialCalls).toEqual([]);
  });

  it('refuses a write without --yes when there is no terminal', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'review-forms',
      'create',
      '--participant',
      'p',
      '--buddy-contact',
      'M1',
      '--dev',
    ]);
    expect(result.exitCode).toBe(2);
    expect(writeCalls(result)).toEqual([]);
  });

  it('cancels at the prompt in a terminal, changes nothing, and says so', async () => {
    const harness = createHarness({ stdinIsTTY: true, inputs: ['n'] });
    const result = await harness.run([
      'rotations',
      'participants',
      'remove',
      PARTICIPANT_ID,
      '--dev',
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stderr.join('\n')).toContain('Cancelled. Nothing was changed.');
    expect(writeCalls(result)).toEqual([]);
  });

  it('refuses a JSON write without --yes even in a terminal, because JSON never prompts', async () => {
    const harness = createHarness({ stdinIsTTY: true, inputs: ['y'] });
    const result = await harness.run([
      'rotations',
      'participants',
      'remove',
      PARTICIPANT_ID,
      '--dev',
      '--json',
    ]);
    expect(result.exitCode).toBe(2);
    expect(envelope(result.stdout).error?.code).toBe('USAGE_CONFIRMATION_REQUIRED');
    expect(writeCalls(result)).toEqual([]);
  });

  it('confirms at the prompt with y and performs the write', async () => {
    const harness = createHarness({ stdinIsTTY: true, inputs: ['y'] });
    const result = await harness.run([
      'rotations',
      'participants',
      'remove',
      PARTICIPANT_ID,
      '--dev',
    ]);
    expect(result.exitCode).toBe(0);
    expect(writeCalls(result)).toEqual(['removeRotationParticipant']);
    expect(result.reads.length).toBeGreaterThan(0);
  });

  it('routes a production write to the production target', async () => {
    const harness = createHarness();
    const result = await harness.run([
      'rotations',
      'participants',
      'remove',
      PARTICIPANT_ID,
      '--prod',
      '--yes',
      '--json',
    ]);
    expect(result.exitCode).toBe(3);
    expect(result.resolveDeploymentCalls).toEqual(['prod']);
    expect(result.credentialCalls.map((call) => call.target)).toEqual(['prod']);
    expect(writeCalls(result)).toEqual([]);
  });
});

/** Each validated command, the ID fields it reads, and the flags a valid run needs. */
interface IdValidationCase {
  title: string;
  /** Fixed label the failure message names, e.g. `rotation ID`. */
  label: string;
  argv: (badId: string) => string[];
}

const READ_SUFFIX = ['--dev', '--json'];
const WRITE_SUFFIX = ['--dev', '--yes', '--json'];

const ID_VALIDATION_CASES: readonly IdValidationCase[] = [
  {
    title: 'rotations delete',
    label: 'rotation ID',
    argv: (id) => ['rotations', 'delete', id, ...WRITE_SUFFIX],
  },
  {
    title: 'rotations participants remove',
    label: 'participant ID',
    argv: (id) => ['rotations', 'participants', 'remove', id, ...WRITE_SUFFIX],
  },
  {
    title: 'rotations participants add (rotation ID)',
    label: 'rotation ID',
    argv: (id) => [
      'rotations',
      'participants',
      'add',
      id,
      '--application',
      APPLICATION_ID,
      '--age-group',
      'RK',
      ...WRITE_SUFFIX,
    ],
  },
  {
    title: 'rotations participants add (application ID)',
    label: 'application ID',
    argv: (id) => [
      'rotations',
      'participants',
      'add',
      ROTATION_ID,
      '--application',
      id,
      '--age-group',
      'RK',
      ...WRITE_SUFFIX,
    ],
  },
  {
    title: 'rotations participants assign (application ID)',
    label: 'application ID',
    argv: (id) => [
      'rotations',
      'participants',
      'assign',
      id,
      '--rotation',
      ROTATION_ID,
      '--age-group',
      'RK',
      ...WRITE_SUFFIX,
    ],
  },
  {
    title: 'rotations participants assign (rotation ID)',
    label: 'rotation ID',
    argv: (id) => [
      'rotations',
      'participants',
      'assign',
      APPLICATION_ID,
      '--rotation',
      id,
      '--age-group',
      'RK',
      ...WRITE_SUFFIX,
    ],
  },
  {
    title: 'rotations participants set-age-group (rotation ID)',
    label: 'rotation ID',
    argv: (id) => [
      'rotations',
      'participants',
      'set-age-group',
      id,
      '--application',
      APPLICATION_ID,
      '--age-group',
      'RK',
      ...WRITE_SUFFIX,
    ],
  },
  {
    title: 'rotations participants set-age-group (application ID)',
    label: 'application ID',
    argv: (id) => [
      'rotations',
      'participants',
      'set-age-group',
      ROTATION_ID,
      '--application',
      id,
      '--age-group',
      'RK',
      ...WRITE_SUFFIX,
    ],
  },
  {
    title: 'review-forms show',
    label: 'form ID',
    argv: (id) => ['review-forms', 'show', id, ...READ_SUFFIX],
  },
  {
    title: 'review-forms update',
    label: 'form ID',
    argv: (id) => ['review-forms', 'update', id, '--buddy-contact', 'M00002', ...WRITE_SUFFIX],
  },
  {
    title: 'review-forms link (form ID)',
    label: 'form ID',
    argv: (id) => ['review-forms', 'link', id, '--participant', PARTICIPANT_ID, ...WRITE_SUFFIX],
  },
  {
    title: 'review-forms link (participant ID)',
    label: 'participant ID',
    argv: (id) => ['review-forms', 'link', FORM_ID, '--participant', id, ...WRITE_SUFFIX],
  },
];

/** A 32-character value with one character outside the Crockford alphabet (`l`). */
const OFF_ALPHABET_ID = 'md76q9hsg6kyzn9szzn8brsdz18b1nql';

describe('document ID input validation', () => {
  it.each(ID_VALIDATION_CASES.map((c) => ({ ...c, badId: 'invalid-id' })))(
    'refuses a malformed $label before any backend, credential or prompt use: $title',
    async ({ argv, label, badId }) => {
      const harness = createHarness();
      const result = await harness.run(argv(badId));
      expect(result.exitCode).toBe(2);
      expect(result.stderr).toEqual([]);
      expect(envelope(result.stdout)).toMatchObject({
        ok: false,
        error: { code: 'USAGE_INVALID_ARGUMENT' },
      });
      expect(envelope(result.stdout).error?.message).toContain(`Invalid ${label}.`);
      expect(result.backendCalls).toEqual([]);
      expect(result.credentialCalls).toEqual([]);
      expect(result.reads).toEqual([]);
    }
  );

  it.each(ID_VALIDATION_CASES.map((c) => ({ ...c, badId: OFF_ALPHABET_ID })))(
    'refuses a 32-character ID with a character outside the alphabet: $title',
    async ({ argv, label, badId }) => {
      const harness = createHarness();
      const result = await harness.run(argv(badId));
      expect(result.exitCode).toBe(2);
      expect(envelope(result.stdout).error?.message).toContain(`Invalid ${label}.`);
      expect(result.backendCalls).toEqual([]);
      expect(result.credentialCalls).toEqual([]);
    }
  );

  it('refuses a malformed ID before the prompt in a terminal, so no answer is read', async () => {
    const harness = createHarness({ stdinIsTTY: true, inputs: ['y'] });
    const result = await harness.run(['rotations', 'delete', 'invalid-id', '--dev']);
    expect(result.exitCode).toBe(2);
    expect(result.stderr.join('\n')).toContain('Invalid rotation ID.');
    expect(result.reads).toEqual([]);
    expect(result.backendCalls).toEqual([]);
  });

  it('accepts a valid 37-character ID and passes it to the backend unchanged', async () => {
    const harness = createHarness();
    const result = await harness.run(['rotations', 'delete', LONG_ID, '--dev', '--yes', '--json']);
    expect(result.exitCode).toBe(0);
    expect(result.backendCalls.find((c) => c.method === 'deleteRotation')?.args).toEqual([
      SESSION_ID,
      LONG_ID,
    ]);
  });
});

describe('skill activate', () => {
  it('prints the guide with no deployment, backend or credential use', async () => {
    const harness = createHarness({
      resolveDeployment: () => ({
        configured: false,
        missing: 'prod.convexUrl in apps/cli/deployments.json',
      }),
    });
    const result = await harness.run(['skill', 'activate']);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.join('\n')).toContain('JCEP operator guide');
    expect(result.stdout.join('\n')).toContain('review-forms');
    expect(result.resolveDeploymentCalls).toEqual([]);
    expect(result.createBackendCalls).toEqual([]);
    expect(result.credentialCalls).toEqual([]);
    expect(result.backendCalls).toEqual([]);
  });

  it('prints one JSON envelope with a null target and no stderr', async () => {
    const harness = createHarness();
    const result = await harness.run(['skill', 'activate', '--json']);
    expect(result.exitCode).toBe(0);
    const parsed = envelope(result.stdout);
    expect(parsed).toMatchObject({ ok: true, target: null, command: 'skill.activate' });
    const lines = (parsed.data as { lines: string[] }).lines;
    expect(lines).toContain('Modules');
    expect(result.stderr).toEqual([]);
    expect(result.credentialCalls).toEqual([]);
  });

  it('names each reference module and its permission on one line', async () => {
    const harness = createHarness();
    const result = await harness.run(['skill', 'activate']);
    const hasLineWith = (...parts: string[]) =>
      result.stdout.some((line) => parts.every((part) => line.includes(part)));
    expect(hasLineWith('programme-candidates', 'directory:manage')).toBe(true);
    expect(hasLineWith('age-groups', 'settings:read')).toBe(true);
    expect(hasLineWith('review-questions', 'reviews:manage')).toBe(true);
    expect(hasLineWith('programme-schedule', 'settings:read')).toBe(true);
    expect(hasLineWith('programme-content', 'settings:read')).toBe(true);
    expect(hasLineWith('reference-contracts', 'settings:read')).toBe(true);
  });

  it('shows a dev roster write example with placeholders and the replacement note', async () => {
    const harness = createHarness();
    const result = await harness.run(['skill', 'activate']);
    expect(result.stdout).toContain(
      '  Dev roster write:    pnpm -s jcep rotations participants add ROTATION_ID --application APPLICATION_ID --age-group RK --dev --yes --json'
    );
    expect(result.stdout).toContain('  Replace ROTATION_ID and APPLICATION_ID with IDs from dev.');
  });

  it('states that the guide reads production by default', async () => {
    const harness = createHarness();
    const result = await harness.run(['skill', 'activate']);
    expect(result.stdout).toContain('Reads target production by default.');
  });
});

describe('rotations help', () => {
  it('lists the nested roster commands under the rotations module', async () => {
    const harness = createHarness();
    const result = await harness.run(['rotations', '--help']);
    const text = result.stdout.join('\n');
    expect(text).toContain('participants list');
    expect(text).toContain('participants set-age-group');
  });

  it('asks for full document IDs on delete and roster writes', async () => {
    const harness = createHarness();
    const result = await harness.run(['rotations', '--help']);
    expect(result.stdout.join('\n')).toContain(
      'Use full Convex document IDs for delete and roster writes.'
    );
  });

  it('asks for full document IDs on show, update and link in review forms help', async () => {
    const harness = createHarness();
    const result = await harness.run(['review-forms', '--help']);
    expect(result.stdout.join('\n')).toContain(
      'Use full Convex document IDs for show, update and link.'
    );
  });
});

describe('fake backend seam', () => {
  it('lets a focused test override one method and keeps the defaults for the rest', async () => {
    const backend = createFakeBackend({
      state: seedState(),
      overrides: { getReviewForm: async () => null },
    });
    expect(await backend.getReviewForm(SESSION_ID, 'form-x')).toBeNull();
    expect(await backend.listRotationParticipants(SESSION_ID, 'rot-x')).toEqual([]);
    expect(backend.calls.map((call) => call.method)).toEqual(['listRotationParticipants']);
  });
});
