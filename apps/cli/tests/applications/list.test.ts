import { describe, expect, it } from 'vitest';

import {
  applicationsState,
  backendWith,
  createCredentialStore,
  credential,
  deferred,
  runApps,
  SESSION_ID,
} from './helpers';
import type { Deferred } from './helpers';
import type { JcepBackend } from '../../src/ports/JcepBackend';
import {
  ACTIVE_2025_ID,
  ACTIVE_2026_ID,
  ARCHIVED_2025_ID,
  LONG_NAME_2026_ID,
  sampleApplications,
} from '../support/applicationFixtures';
import { expectNoSecrets, oneJsonLine } from '../support/assertions';
import { createFakeClock } from '../support/fakeClock';
import { createFakeCredentialStore } from '../support/fakeCredentialStore';

const ACTIVE_LIST = [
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

const ARCHIVED_LIST = [
  'Archived applications: 1',
  '',
  '2025 - 1 application',
  'ID                                MEMBER    SUBMITTED   NAME                      1ST  2ND',
  'n8r4t6y1u3i5o7p9a2s4d6f8g0h2j4k6  M00004    2025-12-30  Siti binte Rahman         DR   AR',
];

describe('applications list: success', () => {
  it('prints the grouped active list with the target banner on stderr', async () => {
    const backend = backendWith(applicationsState(sampleApplications()));
    const result = await runApps(['applications', 'list'], {
      credentials: createCredentialStore(),
      backend,
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toEqual(['Target: production']);
    expect(result.stdout).toEqual(ACTIVE_LIST);
    expect(result.stdout.every((line) => line.length <= 90)).toBe(true);
    expect(result.backendCalls.map((call) => call.method)).toEqual([
      'getState',
      'listApplications',
    ]);
    expect(result.backendCalls[1].args).toEqual([SESSION_ID, false]);
    expectNoSecrets(result, [SESSION_ID]);
    const joined = result.stdout.join('\n');
    for (const hidden of [
      '+65 9123 4567',
      '+65 9876 5432',
      'Wants to serve younger boys',
      'Has been helping at camp',
      'Grew up in Rangers',
    ]) {
      expect(joined).not.toContain(hidden);
    }
  });

  it('prints the list JSON without contact details or reasons', async () => {
    const backend = backendWith(applicationsState(sampleApplications()));
    const result = await runApps(['applications', 'list', '--json'], {
      credentials: createCredentialStore(),
      backend,
    });

    const envelope = oneJsonLine(result);
    expect(envelope).toEqual({
      ok: true,
      target: 'prod',
      command: 'applications.list',
      data: {
        view: 'active',
        year: null,
        totalCount: 3,
        groups: [
          {
            submissionYear: 2026,
            count: 2,
            applications: [
              {
                applicationId: ACTIVE_2026_ID,
                memberId: 'M00001',
                fullName: 'Jane Tan',
                submittedAt: Date.UTC(2026, 10, 29, 14, 5),
                submissionYear: 2026,
                ageGroupChoice1: 'RK',
                ageGroupChoice2: 'DR',
                archivedAt: null,
              },
              {
                applicationId: LONG_NAME_2026_ID,
                memberId: 'M00002',
                fullName: 'Jonathan Alexander Tan Wei Ming',
                submittedAt: Date.UTC(2026, 10, 27, 9, 0),
                submissionYear: 2026,
                ageGroupChoice1: 'RK',
                ageGroupChoice2: null,
                archivedAt: null,
              },
            ],
          },
          {
            submissionYear: 2025,
            count: 1,
            applications: [
              {
                applicationId: ACTIVE_2025_ID,
                memberId: 'M00003',
                fullName: 'Tan Ah Kow',
                submittedAt: Date.UTC(2025, 10, 2, 8, 0),
                submissionYear: 2025,
                ageGroupChoice1: 'ER',
                ageGroupChoice2: null,
                archivedAt: null,
              },
            ],
          },
        ],
      },
    });
    const data = envelope.data as {
      groups: { applications: Record<string, unknown>[] }[];
    };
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
  });

  it('shows archived applications only with --archived', async () => {
    const backend = backendWith(applicationsState(sampleApplications()));
    const result = await runApps(['applications', 'list', '--archived'], {
      credentials: createCredentialStore(),
      backend,
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toEqual(['Target: production']);
    expect(result.stdout).toEqual(ARCHIVED_LIST);
    expect(result.backendCalls[1].args).toEqual([SESSION_ID, true]);
  });

  it('shows one submission year with --year', async () => {
    const backend = backendWith(applicationsState(sampleApplications()));
    const result = await runApps(['applications', 'list', '--year', '2026'], {
      credentials: createCredentialStore(),
      backend,
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout[0]).toBe('Active applications for 2026: 2');
    expect(result.stdout.join('\n')).not.toContain('Tan Ah Kow');
    expect(result.stdout.filter((line) => line === '2026 - 2 applications')).toHaveLength(1);
  });

  it('reports the filtered total in the single-year JSON', async () => {
    const backend = backendWith(applicationsState(sampleApplications()));
    const result = await runApps(['applications', 'list', '--year', '2026', '--json'], {
      credentials: createCredentialStore(),
      backend,
    });

    const envelope = oneJsonLine(result);
    expect(envelope).toMatchObject({
      data: { view: 'active', year: 2026, totalCount: 2 },
    });
  });

  it('combines --archived with --year', async () => {
    const backend = backendWith(applicationsState(sampleApplications()));
    const result = await runApps(['applications', 'list', '--archived', '--year', '2025'], {
      credentials: createCredentialStore(),
      backend,
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout[0]).toBe('Archived applications for 2025: 1');
    expect(result.stdout).toContain(
      'n8r4t6y1u3i5o7p9a2s4d6f8g0h2j4k6  M00004    2025-12-30  Siti binte Rahman         DR   AR'
    );
  });

  it('reports the archived view in the JSON output', async () => {
    const backend = backendWith(applicationsState(sampleApplications()));
    const result = await runApps(['applications', 'list', '--archived', '--json'], {
      credentials: createCredentialStore(),
      backend,
    });

    const envelope = oneJsonLine(result);
    expect(envelope).toMatchObject({
      ok: true,
      target: 'prod',
      command: 'applications.list',
      data: { view: 'archived', year: null, totalCount: 1 },
    });
    const data = envelope.data as {
      groups: { submissionYear: number; applications: { applicationId: string }[] }[];
    };
    expect(data.groups).toHaveLength(1);
    expect(data.groups[0].submissionYear).toBe(2025);
    expect(data.groups[0].applications.map((application) => application.applicationId)).toEqual([
      ARCHIVED_2025_ID,
    ]);
  });
});

describe('applications list: empty results', () => {
  it('prints the empty active line', async () => {
    const result = await runApps(['applications', 'list'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState([])),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual(['No active applications on production.']);
  });

  it('prints the empty archived line', async () => {
    const result = await runApps(['applications', 'list', '--archived'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState([])),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual(['No archived applications on production.']);
  });

  it('prints the empty year line', async () => {
    const result = await runApps(['applications', 'list', '--year', '2024'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications())),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual(['No active applications for 2024 on production.']);
  });
});

describe('applications list: usage refusals', () => {
  it.each(['abcd', '26'])('refuses --year %s without a backend call', async (year) => {
    const result = await runApps(['applications', 'list', '--year', year], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications())),
    });

    expect(result.exitCode).toBe(2);
    expect(result.backendCalls).toEqual([]);
    expect(result.stderr.at(-1)).toBe(
      `Error: Invalid --year "${year}". Use a four-digit year, for example 2026.`
    );
  });

  it('reports the invalid year as a JSON usage error against the target', async () => {
    const result = await runApps(['applications', 'list', '--year', 'abcd', '--json'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications())),
    });

    expect(result.exitCode).toBe(2);
    expect(oneJsonLine(result)).toMatchObject({
      ok: false,
      target: 'prod',
      command: 'applications.list',
      error: {
        code: 'USAGE_INVALID_ARGUMENT',
        message: 'Invalid --year "abcd". Use a four-digit year, for example 2026.',
      },
    });
  });

  it('refuses --yes because list never confirms a write', async () => {
    const result = await runApps(['applications', 'list', '--yes']);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toEqual([
      'Error: --yes does not apply to applications.list. Run: pnpm jcep applications --help',
    ]);
    expect(result.backendCalls).toEqual([]);
  });
});

describe('applications list: failures', () => {
  it('maps a forbidden read to exit 4', async () => {
    const backend = backendWith(applicationsState(sampleApplications()), {
      failures: { listApplications: 'forbidden' },
    });
    const result = await runApps(['applications', 'list'], {
      credentials: createCredentialStore(),
      backend,
    });

    expect(result.exitCode).toBe(4);
    expect(result.stderr.at(-1)).toBe(
      'Error: Forbidden on production: missing permission applications:manage. Run: pnpm jcep auth whoami'
    );
  });

  it('removes a stale login before any list call', async () => {
    const credentials = createCredentialStore(credential('stale-0001'));
    const result = await runApps(['applications', 'list'], {
      credentials,
      backend: backendWith(applicationsState(sampleApplications())),
    });

    expect(result.exitCode).toBe(3);
    expect(result.backendCalls.map((call) => call.method)).toEqual(['getState']);
    expect(credentials.calls.map((call) => call.method)).toEqual(['read', 'remove']);
    expect(credentials.calls[1].onlyIfSessionId).toBe('stale-0001');
  });

  it('refuses with no stored login and makes no backend call', async () => {
    const result = await runApps(['applications', 'list'], {
      credentials: createFakeCredentialStore(),
    });

    expect(result.exitCode).toBe(3);
    expect(result.backendCalls).toEqual([]);
    expect(result.stderr).toEqual([
      'Target: production',
      'Error: Not logged in to production (no stored login). Run: pnpm jcep auth login',
    ]);
  });

  it('maps an unreachable target to exit 5 and keeps the login', async () => {
    const credentials = createCredentialStore();
    const result = await runApps(['applications', 'list'], {
      credentials,
      backend: backendWith(applicationsState(sampleApplications()), {
        failures: { getState: 'unreachable' },
      }),
    });

    expect(result.exitCode).toBe(5);
    expect(result.stderr.at(-1)).toBe(
      'Error: Could not reach production. Your stored login was kept. Try again when the network is available.'
    );
    expect(credentials.files.has('prod')).toBe(true);
  });
});

describe('applications list: progress', () => {
  function gatedBackend(started: Deferred<void>, release: Deferred<void>): JcepBackend {
    const backend = backendWith(applicationsState(sampleApplications()));
    const listApplications = backend.listApplications.bind(backend);
    return {
      ...backend,
      listApplications: async (sessionId, includeArchived) => {
        started.resolve();
        await release.promise;
        return listApplications(sessionId, includeArchived);
      },
    };
  }

  it('prints one progress line after a second', async () => {
    const clock = createFakeClock();
    const started = deferred();
    const release = deferred();
    const pending = runApps(['applications', 'list'], {
      credentials: createCredentialStore(),
      backend: gatedBackend(started, release),
      clock,
    });
    await started.promise;
    expect(clock.pendingDelays()).toEqual([1000]);
    clock.fireAll();
    release.resolve();
    const result = await pending;

    expect(result.exitCode).toBe(0);
    expect(
      result.stderr.filter((line) => line === 'Loading applications from production...')
    ).toHaveLength(1);
    expect(result.stderr[0]).toBe('Target: production');
  });
});
