import { describe, expect, it } from 'vitest';

import {
  applicationsState,
  backendWith,
  createCredentialStore,
  credential,
  runApps,
  SESSION_ID,
} from './helpers';
import {
  ACTIVE_2026,
  ARCHIVED_2025,
  ARCHIVED_2025_ID,
  ACTIVE_2026_ID,
} from '../support/applicationFixtures';
import { expectNoSecrets, oneJsonLine } from '../support/assertions';
import { createFakeCredentialStore } from '../support/fakeCredentialStore';

const ACTIVE_DETAIL = [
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

describe('applications show: success', () => {
  it('prints every field for one application', async () => {
    const result = await runApps(['applications', 'show', ACTIVE_2026_ID], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState([ACTIVE_2026])),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toEqual(['Target: production']);
    expect(result.stdout).toEqual(ACTIVE_DETAIL);
    expect(result.backendCalls.map((call) => call.method)).toEqual(['getState', 'getApplication']);
    expect(result.backendCalls[1].args).toEqual([SESSION_ID, ACTIVE_2026_ID]);
    expect(result.credentialCalls.map((call) => call.method)).toEqual(['read']);
    expectNoSecrets(result, [SESSION_ID]);
  });

  it('shows the archive metadata for an archived application', async () => {
    const result = await runApps(['applications', 'show', ARCHIVED_2025_ID], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState([ARCHIVED_2025])),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Status            Archived');
    expect(result.stdout).toContain('Archived at       2026-01-15 11:30');
    expect(result.stdout).toContain('Archived by       users_operator');
  });

  it('prints the application JSON with raw epoch timestamps', async () => {
    const result = await runApps(['applications', 'show', ACTIVE_2026_ID, '--json'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState([ACTIVE_2026])),
    });

    expect(result.exitCode).toBe(0);
    const envelope = oneJsonLine(result);
    expect(envelope).toEqual({
      ok: true,
      target: 'prod',
      command: 'applications.show',
      data: {
        applicationId: ACTIVE_2026_ID,
        memberId: 'M00001',
        fullName: 'Jane Tan',
        contactNumber: '+65 9123 4567',
        submittedAt: Date.UTC(2026, 10, 29, 14, 5),
        submissionYear: 2026,
        ageGroupChoice1: 'RK',
        reasonForChoice1: 'Wants to serve younger boys',
        ageGroupChoice2: 'DR',
        reasonForChoice2: null,
        acknowledgedMottoAndPledge: true,
        archived: false,
        archivedAt: null,
        archivedBy: null,
        userId: null,
      },
    });
    expect(Object.keys((envelope as { data: object }).data)).toEqual([
      'applicationId',
      'memberId',
      'fullName',
      'contactNumber',
      'submittedAt',
      'submissionYear',
      'ageGroupChoice1',
      'reasonForChoice1',
      'ageGroupChoice2',
      'reasonForChoice2',
      'acknowledgedMottoAndPledge',
      'archived',
      'archivedAt',
      'archivedBy',
      'userId',
    ]);
    expect((envelope as { data: object }).data).not.toHaveProperty('target');
  });

  it('sanitises an ANSI name and a carriage-return reason', async () => {
    const result = await runApps(['applications', 'show', ACTIVE_2026_ID], {
      credentials: createCredentialStore(),
      backend: backendWith(
        applicationsState([
          {
            ...ACTIVE_2026,
            fullName: '\u001b[31mJane\u001b[0m Tan',
            reasonForChoice1: 'Line one\rLine two',
          },
        ])
      ),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Full name         Jane Tan');
    expect(result.stdout).toContain('Reason            Line one');
    expect(result.stdout).toContain('                  Line two');
    const joined = result.stdout.join('\n');
    expect(joined).not.toContain('\u001b');
    expect(joined).not.toContain('\r');
  });

  it('keeps the hanging indent for a multi-line reason', async () => {
    const result = await runApps(['applications', 'show', ACTIVE_2026_ID], {
      credentials: createCredentialStore(),
      backend: backendWith(
        applicationsState([{ ...ACTIVE_2026, reasonForChoice1: 'Line one\nLine two' }])
      ),
    });

    const second = result.stdout.find((line) => line === '                  Line two');
    expect(second).toBe('                  Line two');
  });
});

describe('applications show: not found', () => {
  it('exits 6 for an unknown id', async () => {
    const missing = 'a'.repeat(32);
    const result = await runApps(['applications', 'show', missing], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState([ACTIVE_2026])),
    });

    expect(result.exitCode).toBe(6);
    expect(result.stderr).toEqual([
      'Target: production',
      `Error: Application ${missing} not found on production. Check the ID and the target (--prod or --dev).`,
    ]);
    expect(result.backendCalls.map((call) => call.method)).toEqual(['getState', 'getApplication']);
  });

  it('exits 6 when the backend rejects a malformed id and the session is still valid', async () => {
    const result = await runApps(['applications', 'show', 'not-an-id'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState([ACTIVE_2026]), {
        failures: { getApplication: 'function_error' },
      }),
    });

    expect(result.exitCode).toBe(6);
    expect(result.stderr.at(-1)).toBe(
      'Error: Application not-an-id not found on production. Check the ID and the target (--prod or --dev).'
    );
    expect(result.backendCalls.map((call) => call.method)).toEqual([
      'getState',
      'getApplication',
      'getState',
    ]);
  });

  it('refuses a missing id before creating a backend', async () => {
    const result = await runApps(['applications', 'show']);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toEqual([
      'Error: Missing application ID. Run: pnpm jcep applications show <applicationId>',
    ]);
    expect(result.backendCalls).toEqual([]);
    expect(result.createBackendCalls).toEqual([]);
  });

  it('names a null target in the missing-id JSON envelope', async () => {
    const result = await runApps(['applications', 'show', '--json']);

    expect(result.exitCode).toBe(2);
    expect(oneJsonLine(result)).toMatchObject({
      ok: false,
      target: null,
      command: 'unknown',
      error: { code: 'USAGE_INVALID_ARGUMENT' },
    });
  });
});

describe('applications show: failures', () => {
  it('refuses with no stored login and makes no backend call', async () => {
    const result = await runApps(['applications', 'show', ACTIVE_2026_ID], {
      credentials: createFakeCredentialStore(),
    });

    expect(result.exitCode).toBe(3);
    expect(result.backendCalls).toEqual([]);
    expect(result.stderr).toEqual([
      'Target: production',
      'Error: Not logged in to production (no stored login). Run: pnpm jcep auth login',
    ]);
  });

  it('maps a forbidden read to exit 4', async () => {
    const result = await runApps(['applications', 'show', ACTIVE_2026_ID], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState([ACTIVE_2026]), {
        failures: { getApplication: 'forbidden' },
      }),
    });

    expect(result.exitCode).toBe(4);
    expect(result.stderr.at(-1)).toBe(
      'Error: Forbidden on production: missing permission applications:manage. Run: pnpm jcep auth whoami'
    );
  });

  it('removes a stale login before the application read', async () => {
    const credentials = createCredentialStore(credential('stale-0001'));
    const result = await runApps(['applications', 'show', ACTIVE_2026_ID], {
      credentials,
      backend: backendWith(applicationsState([ACTIVE_2026])),
    });

    expect(result.exitCode).toBe(3);
    expect(result.backendCalls.map((call) => call.method)).toEqual(['getState']);
  });

  it('maps an unreachable target to exit 5', async () => {
    const result = await runApps(['applications', 'show', ACTIVE_2026_ID], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState([ACTIVE_2026]), {
        failures: { getState: 'unreachable' },
      }),
    });

    expect(result.exitCode).toBe(5);
  });
});
