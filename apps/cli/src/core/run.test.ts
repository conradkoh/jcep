import { describe, expect, it } from 'vitest';

import { CliFailure } from './failure';
import type { CommandSpec, ModuleSpec } from './registry';
import { fixtureModule, secondFixtureModule } from '../../tests/support/fixtureModule';
import { runCli } from '../../tests/support/harness';
import { programmeCandidatesModule } from '../modules/programmeCandidates';

const modules: ModuleSpec[] = [fixtureModule];

function expectNoDependencyCalls(result: {
  createBackendCalls: unknown[];
  credentialCalls: unknown[];
  backendCalls: unknown[];
  resolveDeploymentCalls: unknown[];
}): void {
  expect(result.createBackendCalls).toEqual([]);
  expect(result.credentialCalls).toEqual([]);
  expect(result.backendCalls).toEqual([]);
  expect(result.resolveDeploymentCalls).toEqual([]);
}

function withCommand(spec: CommandSpec): ModuleSpec {
  return { ...fixtureModule, commands: [...fixtureModule.commands, spec] };
}

describe('run: help and discovery', () => {
  it('root help is identical with and without --help and touches no dependency', async () => {
    const bare = await runCli([], { modules: [] });
    const help = await runCli(['--help'], { modules: [] });
    expect(bare.exitCode).toBe(0);
    expect(help.exitCode).toBe(0);
    expect(bare.stdout).toEqual(help.stdout);
    expect(bare.stderr).toEqual([]);
    expectNoDependencyCalls(bare);
    expectNoDependencyCalls(help);
  });

  it('an unknown module in JSON mode prints exactly one envelope line and no stderr', async () => {
    const result = await runCli(['nosuch', '--json'], { modules });
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toHaveLength(1);
    expect(JSON.parse(result.stdout[0])).toEqual({
      ok: false,
      target: null,
      command: 'unknown',
      error: {
        code: 'USAGE_UNKNOWN_COMMAND',
        message: 'Unknown module. Run: pnpm jcep --help',
      },
    });
    expect(result.stderr).toEqual([]);
    expectNoDependencyCalls(result);
  });
});

describe('run: target and confirmation policy', () => {
  it('--dev with --prod is a usage error before any dependency call', async () => {
    const result = await runCli(['widgets', 'write', 'x', '--dev', '--prod', '--yes'], {
      modules,
      stdinIsTTY: true,
    });
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('Error: Use either --dev or --prod, not both.');
    expectNoDependencyCalls(result);
  });

  it('--dev with --prod in JSON mode names the command with a null target', async () => {
    const result = await runCli(['widgets', 'write', 'x', '--dev', '--prod', '--yes', '--json'], {
      modules,
    });
    expect(result.exitCode).toBe(2);
    expect(JSON.parse(result.stdout[0])).toMatchObject({
      ok: false,
      target: null,
      command: 'widgets.write',
      error: { code: 'USAGE_TARGET_CONFLICT' },
    });
    expectNoDependencyCalls(result);
  });

  it('a write with no explicit target is refused before any dependency call', async () => {
    const result = await runCli(['widgets', 'write', 'x'], { modules, stdinIsTTY: true });
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toEqual([
      'Error: widgets.write changes data. Add --prod or --dev. Writes never default to production.',
    ]);
    expectNoDependencyCalls(result);
  });

  it('a write without --yes and without a terminal is refused before any dependency call', async () => {
    const result = await runCli(['widgets', 'write', 'x', '--dev'], { modules });
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toEqual([
      'Error: widgets.write needs confirmation. Add --yes, or run in a terminal to be asked. Nothing was changed.',
    ]);
    expectNoDependencyCalls(result);
  });

  it('a write with --dev --yes runs against dev and prints the banner on stderr', async () => {
    const result = await runCli(['widgets', 'write', 'x', '--dev', '--yes'], { modules });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual(['Wrote x']);
    expect(result.stderr).toEqual(['Target: dev']);
    expect(result.createBackendCalls).toEqual([{ target: 'dev', url: 'https://dev.convex.cloud' }]);
    expect(result.resolveDeploymentCalls).toEqual(['dev']);
  });

  it('--yes on a read command is a usage error before any dependency call', async () => {
    const result = await runCli(['widgets', 'read', '--yes'], { modules });
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toEqual([
      'Error: --yes does not apply to widgets.read. Run: pnpm jcep widgets --help',
    ]);
    expectNoDependencyCalls(result);
  });
});

describe('run: reference write policy', () => {
  const modules: ModuleSpec[] = [programmeCandidatesModule];

  it('refuses a create with no target before reading the input file', async () => {
    const result = await runCli(
      [
        'programme-candidates',
        'create',
        'cand-040',
        '--input',
        'candidate.json',
        '--yes',
        '--json',
      ],
      { modules }
    );
    expect(result.exitCode).toBe(2);
    expect(JSON.parse(result.stdout[0])).toMatchObject({
      error: { code: 'USAGE_TARGET_REQUIRED' },
    });
    expect(result.inputReadCalls).toEqual([]);
    expectNoDependencyCalls(result);
  });

  it('refuses a create without --yes in a non-interactive run before reading the input file', async () => {
    const result = await runCli(
      [
        'programme-candidates',
        'create',
        'cand-040',
        '--input',
        'candidate.json',
        '--dev',
        '--json',
      ],
      { modules }
    );
    expect(result.exitCode).toBe(2);
    expect(JSON.parse(result.stdout[0])).toMatchObject({
      error: { code: 'USAGE_CONFIRMATION_REQUIRED' },
    });
    expect(result.inputReadCalls).toEqual([]);
    expectNoDependencyCalls(result);
  });
});

describe('run: successful reads and banner', () => {
  it('a read prints the production banner on stderr and the result on stdout', async () => {
    const result = await runCli(['widgets', 'read'], { modules });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toEqual(['Widgets: 0']);
    expect(result.stderr).toEqual(['Target: production']);
  });

  it('a read in JSON mode prints one success envelope and nothing on stderr', async () => {
    const result = await runCli(['widgets', 'read', '--json'], { modules });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toHaveLength(1);
    expect(JSON.parse(result.stdout[0])).toEqual({
      ok: true,
      target: 'prod',
      command: 'widgets.read',
      data: { read: true },
    });
    expect(result.stderr).toEqual([]);
  });

  it('a command with targetBanner false prints no banner', async () => {
    const result = await runCli(['widgets', 'quiet'], { modules });
    expect(result.stderr).toEqual([]);
    expect(result.stdout).toEqual(['Quiet.']);
  });
});

describe('run: target resolution failures', () => {
  it('an unconfigured target prints the resolved target and missing key, and stops before the backend', async () => {
    const missing =
      'CONVEX_URL or VITE_CONVEX_URL in services/backend/.env.local (created by pnpm dev)';
    const result = await runCli(['widgets', 'write', 'x', '--dev', '--yes', '--json'], {
      modules,
      resolveDeployment: () => ({ configured: false, missing }),
    });
    expect(result.exitCode).toBe(5);
    expect(result.stderr).toEqual([]);
    const envelope = JSON.parse(result.stdout[0]);
    expect(envelope).toMatchObject({
      ok: false,
      target: 'dev',
      command: 'widgets.write',
      error: { code: 'TARGET_NOT_CONFIGURED', details: { missing } },
    });
    expect(result.createBackendCalls).toEqual([]);
    expect(result.credentialCalls).toEqual([]);
  });

  it('an unconfigured target in human mode names the target on stderr after the banner', async () => {
    const missing =
      'CONVEX_URL or VITE_CONVEX_URL in services/backend/.env.local (created by pnpm dev)';
    const result = await runCli(['widgets', 'write', 'x', '--dev', '--yes'], {
      modules,
      resolveDeployment: () => ({ configured: false, missing }),
    });
    expect(result.exitCode).toBe(5);
    expect(result.stderr).toEqual([
      'Target: dev',
      `Error: The dev target is not configured on this machine. Missing: ${missing}. Set it, then try again.`,
    ]);
  });
});

describe('run: failures inside a command', () => {
  it('an unexpected throw becomes a fixed INTERNAL line with no stack trace', async () => {
    const crash: CommandSpec = {
      name: 'crash',
      summary: 'Always throws.',
      changesData: false,
      run: async () => {
        throw new Error('boom');
      },
    };
    const result = await runCli(['widgets', 'crash'], { modules: [withCommand(crash)] });
    expect(result.exitCode).toBe(1);
    expect(result.stderr[result.stderr.length - 1]).toBe('Error: Unexpected internal error.');
    expect(result.stderr.some((line) => line.startsWith('   at '))).toBe(false);
    expect(result.stderr.join('\n')).not.toContain('boom');
  });

  it('an INTERNAL failure in JSON mode is a fail envelope', async () => {
    const crash: CommandSpec = {
      name: 'crash',
      summary: 'Always throws.',
      changesData: false,
      run: async () => {
        throw new Error('boom');
      },
    };
    const result = await runCli(['widgets', 'crash', '--json'], { modules: [withCommand(crash)] });
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout[0])).toMatchObject({
      ok: false,
      target: 'prod',
      command: 'widgets.crash',
      error: { code: 'INTERNAL', message: 'Unexpected internal error.' },
    });
  });

  it('a CliFailure prints its line and follow-up lines on stderr in human mode', async () => {
    const gone: CommandSpec = {
      name: 'gone',
      summary: 'Fails with a follow-up.',
      changesData: false,
      run: async () => {
        throw new CliFailure('NOT_FOUND', 'Error: gone.', { followUp: ['extra line'] });
      },
    };
    const result = await runCli(['widgets', 'gone'], { modules: [withCommand(gone)] });
    expect(result.exitCode).toBe(6);
    expect(result.stderr).toEqual(['Target: production', 'Error: gone.', 'extra line']);
  });

  it('registering a second module leaves the fixture module behaviour identical', async () => {
    const alone = await runCli(['widgets', 'read'], { modules: [fixtureModule] });
    const together = await runCli(['widgets', 'read'], {
      modules: [fixtureModule, secondFixtureModule],
    });
    expect(together.stdout).toEqual(alone.stdout);
    expect(together.stderr).toEqual(alone.stderr);
    expect(together.exitCode).toBe(alone.exitCode);
  });
});

describe('run: rejected argv is never echoed', () => {
  const CODE = 'ABCD-EFGH';

  it.each([
    ['module slot', [CODE, '--json']],
    ['command slot', ['widgets', CODE, '--json']],
    ['flag slot', ['widgets', 'read', `--${CODE}`, '--json']],
  ])('does not echo a login code placed in the %s', async (_label, argv) => {
    const result = await runCli(argv, { modules });
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toEqual([]);
    expect(result.stdout).toHaveLength(1);
    expect(result.stdout[0]).not.toContain(CODE);
    expect(JSON.parse(result.stdout[0])).toMatchObject({ ok: false, target: null });
  });

  it('does not echo a rejected word in human mode either', async () => {
    const result = await runCli(['widgets', 'read', `--${CODE}`], { modules });
    expect(result.exitCode).toBe(2);
    expect(result.stderr.join('\n')).not.toContain(CODE);
  });
});
