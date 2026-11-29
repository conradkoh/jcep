import { describe, expect, it } from 'vitest';

import {
  applicationsState,
  backendWith,
  createCredentialStore,
  createDevCredentialStore,
  credential,
  runApps,
  SESSION_ID,
} from './helpers';
import {
  ACTIVE_2026,
  ACTIVE_2026_ID,
  ARCHIVED_2025,
  ARCHIVED_2025_ID,
  sampleApplications,
} from '../support/applicationFixtures';
import { expectNoSecrets, oneJsonLine } from '../support/assertions';
import { DEFAULT_FAKE_NOW } from '../support/fakeBackend';

const ARCHIVED_LINE = `Archived application ${ACTIVE_2026_ID} (Jane Tan) on production.`;
const ALREADY_ARCHIVED_LINE = `Already archived: application ${ACTIVE_2026_ID} (Jane Tan) on production. Nothing changed.`;
const UNARCHIVED_LINE = `Unarchived application ${ARCHIVED_2025_ID} (Siti binte Rahman) on dev.`;
const ALREADY_ACTIVE_LINE = `Already active: application ${ACTIVE_2026_ID} (Jane Tan) on dev. Nothing changed.`;

const CONFIRMATION = [
  'Target: production',
  'Archive application on PRODUCTION?',
  `  Application ID  ${ACTIVE_2026_ID}`,
  '  Full name       Jane Tan',
  '  Action          archive',
];

describe('applications archive: success', () => {
  it('archives with --yes and records the operator', async () => {
    const backend = backendWith(applicationsState(sampleApplications()));
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod', '--yes'], {
      credentials: createCredentialStore(),
      backend,
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toEqual(['Target: production']);
    expect(result.stdout).toEqual([ARCHIVED_LINE]);
    expect(result.backendCalls.map((call) => call.method)).toEqual([
      'getState',
      'getApplication',
      'archiveApplication',
    ]);
    expect(result.backendCalls[2].args).toEqual([SESSION_ID, ACTIVE_2026_ID]);
    const application = backend.state.applications.find(
      (candidate) => candidate._id === ACTIVE_2026_ID
    );
    expect(application?.archivedAt).toBe(DEFAULT_FAKE_NOW);
    expect(application?.archivedBy).toBe('users_operator');
    expectNoSecrets(result, [SESSION_ID]);
  });

  it('prints one JSON line with the archive outcome and no target inside data', async () => {
    const backend = backendWith(applicationsState(sampleApplications()));
    const result = await runApps(
      ['applications', 'archive', ACTIVE_2026_ID, '--prod', '--yes', '--json'],
      { credentials: createCredentialStore(), backend }
    );

    const envelope = oneJsonLine(result);
    expect(envelope).toEqual({
      ok: true,
      target: 'prod',
      command: 'applications.archive',
      data: { applicationId: ACTIVE_2026_ID, archived: true, changed: true },
    });
    expect((envelope as { data: object }).data).not.toHaveProperty('target');
  });

  it('reports already archived without a mutation on the second run', async () => {
    const backend = backendWith(applicationsState(sampleApplications()));
    const credentials = createCredentialStore();
    expect(
      (
        await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod', '--yes'], {
          credentials,
          backend,
        })
      ).exitCode
    ).toBe(0);

    const second = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod', '--yes'], {
      credentials,
      backend,
    });

    expect(second.exitCode).toBe(0);
    expect(second.stdout).toEqual([ALREADY_ARCHIVED_LINE]);
    expect(second.backendCalls.map((call) => call.method)).toEqual(['getState', 'getApplication']);
    const application = backend.state.applications.find(
      (candidate) => candidate._id === ACTIVE_2026_ID
    );
    expect(application?.archivedAt).toBe(DEFAULT_FAKE_NOW);
  });
});

describe('applications archive: confirmation', () => {
  it.each(['y', 'yes', 'Y', 'YES'])('writes when the answer is %j', async (answer) => {
    const backend = backendWith(applicationsState(sampleApplications()));
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod'], {
      credentials: createCredentialStore(),
      backend,
      stdinIsTTY: true,
      inputs: [answer],
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual([ARCHIVED_LINE]);
    expect(result.reads).toEqual([
      { kind: 'visible', prompt: 'Type y or yes to continue. Anything else cancels: ' },
    ]);
    expect(result.stderr).toEqual(CONFIRMATION);
    expect(result.backendCalls.map((call) => call.method)).toContain('archiveApplication');
  });

  it.each(['n', '', 'no'])('cancels when the answer is %j', async (answer) => {
    const backend = backendWith(applicationsState(sampleApplications()));
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod'], {
      credentials: createCredentialStore(),
      backend,
      stdinIsTTY: true,
      inputs: [answer],
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual([]);
    expect(result.stderr.at(-1)).toBe('Cancelled. Nothing was changed.');
    expect(result.backendCalls.map((call) => call.method)).not.toContain('archiveApplication');
  });

  it('cancels on EOF without a mutation', async () => {
    const backend = backendWith(applicationsState(sampleApplications()));
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod'], {
      credentials: createCredentialStore(),
      backend,
      stdinIsTTY: true,
      inputs: [],
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual([]);
    expect(result.stderr.at(-1)).toBe('Cancelled. Nothing was changed.');
    expect(result.backendCalls.map((call) => call.method)).not.toContain('archiveApplication');
  });

  it('does not prompt when the application is already archived', async () => {
    const result = await runApps(['applications', 'archive', ARCHIVED_2025_ID, '--prod'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState([{ ...ARCHIVED_2025 }])),
      stdinIsTTY: true,
    });

    expect(result.exitCode).toBe(0);
    expect(result.reads).toEqual([]);
    expect(result.stdout).toEqual([
      `Already archived: application ${ARCHIVED_2025_ID} (Siti binte Rahman) on production. Nothing changed.`,
    ]);
    expect(result.backendCalls.map((call) => call.method)).toEqual(['getState', 'getApplication']);
  });
});

describe('applications archive: policy refusals', () => {
  it('refuses a write with no target flag before creating a backend', async () => {
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--yes']);

    expect(result.exitCode).toBe(2);
    expect(result.createBackendCalls).toEqual([]);
    expect(result.backendCalls).toEqual([]);
    expect(result.stderr).toEqual([
      'Error: applications.archive changes data. Add --prod or --dev. Writes never default to production.',
    ]);
  });

  it('refuses both targets at once', async () => {
    const result = await runApps([
      'applications',
      'archive',
      ACTIVE_2026_ID,
      '--dev',
      '--prod',
      '--yes',
    ]);

    expect(result.exitCode).toBe(2);
    expect(result.backendCalls).toEqual([]);
    expect(result.stderr).toEqual(['Error: Use either --dev or --prod, not both.']);
  });

  it('refuses a non-interactive write without --yes', async () => {
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod']);

    expect(result.exitCode).toBe(2);
    expect(result.backendCalls).toEqual([]);
    expect(result.stderr).toEqual([
      'Error: applications.archive needs confirmation. Add --yes, or run in a terminal to be asked. Nothing was changed.',
    ]);
  });

  it('refuses even on a TTY under --json', async () => {
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod', '--json'], {
      stdinIsTTY: true,
    });

    expect(result.exitCode).toBe(2);
    expect(result.backendCalls).toEqual([]);
    expect(oneJsonLine(result)).toMatchObject({
      ok: false,
      target: null,
      command: 'applications.archive',
      error: { code: 'USAGE_CONFIRMATION_REQUIRED' },
    });
  });
});

describe('applications archive: failures', () => {
  it('exits 6 for an unknown id and records no mutation', async () => {
    const result = await runApps(['applications', 'archive', 'a'.repeat(32), '--prod', '--yes'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications())),
    });

    expect(result.exitCode).toBe(6);
    expect(result.backendCalls.map((call) => call.method)).not.toContain('archiveApplication');
  });

  it('exits 6 for a malformed id and records no mutation', async () => {
    const result = await runApps(['applications', 'archive', 'not-an-id', '--prod', '--yes'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications()), {
        failures: { getApplication: 'function_error' },
      }),
    });

    expect(result.exitCode).toBe(6);
    expect(result.backendCalls.map((call) => call.method)).not.toContain('archiveApplication');
  });

  it('maps a forbidden pre-check to exit 4 and records no mutation', async () => {
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod', '--yes'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications()), {
        failures: { getApplication: 'forbidden' },
      }),
    });

    expect(result.exitCode).toBe(4);
    expect(result.backendCalls.map((call) => call.method)).not.toContain('archiveApplication');
  });

  it('removes a stale login before the pre-check', async () => {
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod', '--yes'], {
      credentials: createCredentialStore(credential('stale-0001')),
      backend: backendWith(applicationsState(sampleApplications())),
    });

    expect(result.exitCode).toBe(3);
    expect(result.backendCalls.map((call) => call.method)).toEqual(['getState']);
  });

  it('maps an unreachable target to exit 5', async () => {
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod', '--yes'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications()), {
        failures: { getState: 'unreachable' },
      }),
    });

    expect(result.exitCode).toBe(5);
    expect(result.backendCalls.map((call) => call.method)).toEqual(['getState']);
  });

  it('maps a forbidden mutation to exit 4', async () => {
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod', '--yes'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications()), {
        failures: { archiveApplication: 'forbidden' },
      }),
    });

    expect(result.exitCode).toBe(4);
    expect(result.stderr.at(-1)).toBe(
      'Error: Forbidden on production: missing permission applications:manage. Run: pnpm jcep auth whoami'
    );
  });

  it('maps a still-authenticated mutation failure to an internal error', async () => {
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod', '--yes'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications()), {
        failures: { archiveApplication: 'function_error' },
      }),
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr.at(-1)).toBe('Error: Unexpected internal error.');
  });

  const UNCERTAIN_ARCHIVE =
    'Error: Could not confirm the change on production. It may or may not have been applied. Check with: pnpm jcep applications show jd7fag745s4vf4jhbsxcapk2r58k5a3x';

  it('does not claim nothing changed when the archive response is lost', async () => {
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod', '--yes'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications()), {
        failures: { archiveApplication: 'unreachable' },
      }),
    });
    expect(result.exitCode).toBe(5);
    expect(result.stderr.at(-1)).toBe(UNCERTAIN_ARCHIVE);
    expect(result.stderr.at(-1)).not.toContain('Try again');
    expect(result.stderr.at(-1)).not.toContain('Nothing changed');
    expectNoSecrets(result, [SESSION_ID]);
  });

  it('puts the uncertain outcome in the JSON envelope for unarchive on dev', async () => {
    const message =
      'Could not confirm the change on dev. It may or may not have been applied. Check with: pnpm jcep applications show n8r4t6y1u3i5o7p9a2s4d6f8g0h2j4k6 --dev';
    const result = await runApps(
      ['applications', 'unarchive', ARCHIVED_2025_ID, '--dev', '--yes', '--json'],
      {
        credentials: createDevCredentialStore(),
        backend: backendWith(applicationsState([{ ...ARCHIVED_2025 }]), {
          failures: { unarchiveApplication: 'unreachable' },
        }),
      }
    );
    expect(result.exitCode).toBe(5);
    expect(oneJsonLine(result)).toMatchObject({
      ok: false,
      target: 'dev',
      command: 'applications.unarchive',
      error: { code: 'TARGET_UNAVAILABLE', message },
    });
    expectNoSecrets(result, [SESSION_ID]);
  });

  it('keeps the read copy when the pre-check cannot reach the target', async () => {
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--prod', '--yes'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications()), {
        failures: { getApplication: 'unreachable' },
      }),
    });
    expect(result.exitCode).toBe(5);
    expect(result.stderr.at(-1)).toBe(
      'Error: Could not reach production. Try again when the network is available.'
    );
  });
});

describe('applications unarchive', () => {
  it('unarchives an archived application on dev', async () => {
    const backend = backendWith(applicationsState([{ ...ARCHIVED_2025 }]));
    const result = await runApps(
      ['applications', 'unarchive', ARCHIVED_2025_ID, '--dev', '--yes'],
      { credentials: createDevCredentialStore(), backend }
    );

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toEqual(['Target: dev']);
    expect(result.stdout).toEqual([UNARCHIVED_LINE]);
    const application = backend.state.applications[0];
    expect(application.archivedAt).toBeNull();
    expect(application.archivedBy).toBeNull();
  });

  it('reports unarchive JSON with changed true', async () => {
    const result = await runApps(
      ['applications', 'unarchive', ARCHIVED_2025_ID, '--dev', '--yes', '--json'],
      {
        credentials: createDevCredentialStore(),
        backend: backendWith(applicationsState([{ ...ARCHIVED_2025 }])),
      }
    );

    expect(oneJsonLine(result)).toEqual({
      ok: true,
      target: 'dev',
      command: 'applications.unarchive',
      data: { applicationId: ARCHIVED_2025_ID, archived: false, changed: true },
    });
  });

  it('reports an already active application without a mutation', async () => {
    const result = await runApps(['applications', 'unarchive', ACTIVE_2026_ID, '--dev', '--yes'], {
      credentials: createDevCredentialStore(),
      backend: backendWith(applicationsState([{ ...ACTIVE_2026 }])),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual([ALREADY_ACTIVE_LINE]);
    expect(result.backendCalls.map((call) => call.method)).toEqual(['getState', 'getApplication']);
  });

  it('names DEV and the unarchive action in the confirmation block', async () => {
    const result = await runApps(['applications', 'unarchive', ARCHIVED_2025_ID, '--dev'], {
      credentials: createDevCredentialStore(),
      backend: backendWith(applicationsState([{ ...ARCHIVED_2025 }])),
      stdinIsTTY: true,
      inputs: ['n'],
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr.slice(0, 3)).toEqual([
      'Target: dev',
      'Unarchive application on DEV?',
      `  Application ID  ${ARCHIVED_2025_ID}`,
    ]);
    expect(result.stderr).toContain('  Action          unarchive');
    expect(result.stdout).toEqual([]);
  });

  it('refuses a missing id before creating a backend', async () => {
    const result = await runApps(['applications', 'archive', '--json']);

    expect(result.exitCode).toBe(2);
    expect(oneJsonLine(result)).toMatchObject({
      ok: false,
      target: null,
      command: 'unknown',
      error: {
        code: 'USAGE_INVALID_ARGUMENT',
        message: 'Missing application ID. Run: pnpm jcep applications archive <applicationId>',
      },
    });
    expect(result.createBackendCalls).toEqual([]);
  });
});
