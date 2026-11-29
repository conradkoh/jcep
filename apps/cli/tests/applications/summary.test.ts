import { describe, expect, it } from 'vitest';

import {
  applicationsState,
  backendWith,
  createCredentialStore,
  credential,
  runApps,
  SESSION_ID,
} from './helpers';
import { ACTIVE_2025, ACTIVE_2026, sampleApplications } from '../support/applicationFixtures';
import { expectNoSecrets, oneJsonLine } from '../support/assertions';
import { createFakeCredentialStore } from '../support/fakeCredentialStore';

const SUMMARY = [
  'Total applications (active and archived): 4',
  '',
  'YEAR    COUNT',
  '2026        2',
  '2025        2',
];

describe('applications summary', () => {
  it('refuses with no stored login and makes no backend call', async () => {
    const result = await runApps(['applications', 'summary'], {
      credentials: createFakeCredentialStore(),
    });

    expect(result.exitCode).toBe(3);
    expect(result.backendCalls).toEqual([]);
    expect(result.stderr).toEqual([
      'Target: production',
      'Error: Not logged in to production (no stored login). Run: pnpm jcep auth login',
    ]);
  });

  it('prints the total and per-year counts', async () => {
    const result = await runApps(['applications', 'summary'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications())),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toEqual(['Target: production']);
    expect(result.stdout).toEqual(SUMMARY);
    expect(result.backendCalls.map((call) => call.method)).toEqual([
      'getState',
      'getApplicationsCountByYear',
    ]);
    expect(result.backendCalls[1].args).toEqual([SESSION_ID]);
    expectNoSecrets(result, [SESSION_ID]);
  });

  it('prints the summary JSON with a fixed scope', async () => {
    const result = await runApps(['applications', 'summary', '--json'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications())),
    });

    expect(result.exitCode).toBe(0);
    expect(oneJsonLine(result)).toEqual({
      ok: true,
      target: 'prod',
      command: 'applications.summary',
      data: {
        scope: 'active_and_archived',
        totalCount: 4,
        years: [
          { submissionYear: 2026, count: 2 },
          { submissionYear: 2025, count: 2 },
        ],
      },
    });
  });

  it('prints the empty line and no table for zero applications', async () => {
    const result = await runApps(['applications', 'summary'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState([])),
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual([
      'Total applications (active and archived): 0',
      'No applications on production.',
    ]);
    expect(result.stdout.join('\n')).not.toContain('YEAR');
  });

  it('orders years newest first', async () => {
    const older = { ...ACTIVE_2025, _id: 'z'.repeat(32), submissionYear: 2024 };
    const middle = { ...ACTIVE_2026, _id: 'y'.repeat(32), submissionYear: 2025 };
    const result = await runApps(['applications', 'summary'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState([older, middle, ACTIVE_2026])),
    });

    const yearRows = result.stdout.filter((line) => /^\d{4} /.test(line));
    expect(yearRows).toEqual(['2026        1', '2025        1', '2024        1']);
  });

  it('maps a forbidden read to exit 4', async () => {
    const result = await runApps(['applications', 'summary'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications()), {
        failures: { getApplicationsCountByYear: 'forbidden' },
      }),
    });

    expect(result.exitCode).toBe(4);
    expect(result.stderr.at(-1)).toBe(
      'Error: Forbidden on production: missing permission applications:manage. Run: pnpm jcep auth whoami'
    );
  });

  it('removes a stale login before the count read', async () => {
    const credentials = createCredentialStore(credential('stale-0001'));
    const result = await runApps(['applications', 'summary'], {
      credentials,
      backend: backendWith(applicationsState(sampleApplications())),
    });

    expect(result.exitCode).toBe(3);
    expect(result.backendCalls.map((call) => call.method)).toEqual(['getState']);
  });

  it('maps an unreachable target to exit 5', async () => {
    const result = await runApps(['applications', 'summary'], {
      credentials: createCredentialStore(),
      backend: backendWith(applicationsState(sampleApplications()), {
        failures: { getState: 'unreachable' },
      }),
    });

    expect(result.exitCode).toBe(5);
  });
});
