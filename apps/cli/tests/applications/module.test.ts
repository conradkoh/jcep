import { describe, expect, it } from 'vitest';

import { runApps } from './helpers';
import { moduleHelp, rootHelp } from '../../src/core/help';
import { applicationsModule } from '../../src/modules/applications';
import { MODULES } from '../../src/modules/index';
import { ACTIVE_2026_ID } from '../support/applicationFixtures';

const MODULE_HELP = [
  'Usage: pnpm jcep applications <command> [options]',
  '',
  'Commands:',
  '  list                 List applications, grouped by submission year.',
  '      --archived       Show archived applications only. Default is active.',
  '      --year <yyyy>    Show one submission year only.',
  '  show <applicationId> Show every field of one application.',
  '                       Shows applicant personal data. Do not paste it',
  '                       into shared logs.',
  '  summary              Show total applications and counts per year.',
  '  archive <id>         Archive an application. Needs --prod or --dev.',
  '  unarchive <id>       Restore an archived application. Needs --prod or --dev.',
  '',
  'Needs the applications:manage permission.',
  'Writes ask for confirmation in a terminal. Without a terminal, add --yes.',
];

describe('applications module registration', () => {
  it('registers applications after auth', () => {
    expect(MODULES.map((module) => module.name)).toEqual([
      'auth',
      'applications',
      'programme-candidates',
      'age-groups',
      'review-questions',
      'directory-labels',
      'anonymous-name-words',
      'signup-settings',
      'programme-schedule',
      'programme-content',
      'app-version',
      'rotations',
      'invites',
      'reference-contracts',
    ]);
  });

  it('reproduces the module help screen', () => {
    expect(moduleHelp(applicationsModule)).toEqual(MODULE_HELP);
    expect(MODULE_HELP.every((line) => line.length <= 80)).toBe(true);
  });

  it('adds applications to root help directly after auth', () => {
    const lines = rootHelp(MODULES);
    const authIndex = lines.indexOf('  auth            Log in, log out, and show who you are.');
    expect(lines).toContain('Modules:');
    expect(lines[authIndex + 1]).toBe(
      '  applications    List, show, count, archive, and unarchive applications.'
    );
  });

  it('prints the module help to stdout only', async () => {
    const result = await runApps(['applications', '--help']);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toEqual([]);
    expect(result.stdout).toEqual(MODULE_HELP);
    expect(result.createBackendCalls).toEqual([]);
  });

  it('wires the module through MODULES for the target policy', async () => {
    const result = await runApps(['applications', 'archive', ACTIVE_2026_ID, '--json'], {
      modules: MODULES,
    });

    expect(result.exitCode).toBe(2);
    expect(result.createBackendCalls).toEqual([]);
    expect(JSON.parse(result.stdout[0])).toMatchObject({
      ok: false,
      target: null,
      command: 'applications.archive',
      error: { code: 'USAGE_TARGET_REQUIRED' },
    });
  });
});
