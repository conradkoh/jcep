import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { CliDeps } from './run';
import { start } from './start';
import { createFakeClock } from '../../tests/support/fakeClock';
import { createFakeCredentialStore } from '../../tests/support/fakeCredentialStore';
import { createFakeTerminal } from '../../tests/support/fakeTerminal';
import type { FakeTerminal } from '../../tests/support/fakeTerminal';
import { createDeploymentResolver } from '../adapters/deploymentResolver';
import { applicationsModule } from '../modules/applications';

const PROD_MISSING = 'prod.convexUrl in apps/cli/deployments.json';
const DEV_MISSING =
  'CONVEX_URL or VITE_CONVEX_URL in services/backend/.env.local (created by pnpm dev)';
const PROD_DEPLOYMENT = { target: 'prod' as const, url: 'https://unit-test-123.convex.cloud' };

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function makePaths(): Promise<{ deploymentsFile: string; backendEnvFile: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'jcep-start-'));
  dirs.push(dir);
  return {
    deploymentsFile: join(dir, 'deployments.json'),
    backendEnvFile: join(dir, '.env.local'),
  };
}

function depsFor(options: {
  resolveDeployment: CliDeps['resolveDeployment'];
  createBackend?: CliDeps['createBackend'];
  terminal: FakeTerminal;
}): CliDeps {
  return {
    modules: [applicationsModule],
    resolveDeployment: options.resolveDeployment,
    createBackend:
      options.createBackend ??
      (() => {
        throw new Error('createBackend must not be called');
      }),
    credentials: createFakeCredentialStore(),
    createTerminal: () => options.terminal,
    clock: createFakeClock(),
    readInput: async () => {
      throw new Error('readInput must not be called');
    },
  };
}

describe('start: real target resolution', () => {
  it('reports production as not configured when prod.convexUrl is null', async () => {
    const paths = await makePaths();
    await writeFile(paths.deploymentsFile, JSON.stringify({ prod: { convexUrl: null } }));
    const terminal = createFakeTerminal();
    let created = false;

    const code = await start(
      ['applications', 'list', '--json'],
      depsFor({
        resolveDeployment: createDeploymentResolver(paths),
        createBackend: () => {
          created = true;
          throw new Error('network');
        },
        terminal,
      })
    );

    expect(code).toBe(5);
    expect(created).toBe(false);
    expect(terminal.stderr).toEqual([]);
    expect(JSON.parse(terminal.stdout[0])).toMatchObject({
      ok: false,
      target: 'prod',
      command: 'applications.list',
      error: { code: 'TARGET_NOT_CONFIGURED', details: { missing: PROD_MISSING } },
    });
  });

  it('reports dev as not configured when the env key is missing', async () => {
    const paths = await makePaths();
    await writeFile(paths.backendEnvFile, 'CONVEX_DEPLOYMENT=local\n');
    const terminal = createFakeTerminal();

    const code = await start(
      ['applications', 'list', '--dev', '--json'],
      depsFor({ resolveDeployment: createDeploymentResolver(paths), terminal })
    );

    expect(code).toBe(5);
    expect(terminal.stderr).toEqual([]);
    expect(JSON.parse(terminal.stdout[0])).toMatchObject({
      ok: false,
      target: 'dev',
      command: 'applications.list',
      error: { code: 'TARGET_NOT_CONFIGURED', details: { missing: DEV_MISSING } },
    });
  });
});

describe('start: last-resort guard', () => {
  it('prints one INTERNAL envelope when setup throws in JSON mode', async () => {
    const terminal = createFakeTerminal();
    const code = await start(
      ['applications', 'list', '--json'],
      depsFor({
        resolveDeployment: () => ({ configured: true, deployment: PROD_DEPLOYMENT }),
        createBackend: () => {
          throw new Error('boom');
        },
        terminal,
      })
    );

    expect(code).toBe(1);
    expect(terminal.stderr).toEqual([]);
    expect(terminal.stdout).toHaveLength(1);
    expect(JSON.parse(terminal.stdout[0])).toEqual({
      ok: false,
      target: 'prod',
      command: 'applications.list',
      error: { code: 'INTERNAL', message: 'Unexpected internal error.' },
    });
    expect(terminal.stdout.join('\n')).not.toContain('boom');
  });

  it('prints the INTERNAL line and no stack trace in human mode', async () => {
    const terminal = createFakeTerminal();
    const code = await start(
      ['applications', 'list'],
      depsFor({
        resolveDeployment: () => ({ configured: true, deployment: PROD_DEPLOYMENT }),
        createBackend: () => {
          throw new Error('boom');
        },
        terminal,
      })
    );

    expect(code).toBe(1);
    expect(terminal.stderr).toEqual(['Target: production', 'Error: Unexpected internal error.']);
    expect(terminal.stderr.join('\n')).not.toContain('boom');
    expect(terminal.stdout).toEqual([]);
  });
});
