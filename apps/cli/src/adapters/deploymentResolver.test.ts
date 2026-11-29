import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createDeploymentResolver } from './deploymentResolver';

const PROD_MISSING = 'prod.convexUrl in apps/cli/deployments.json';
const DEV_MISSING =
  'CONVEX_URL or VITE_CONVEX_URL in services/backend/.env.local (created by pnpm dev)';

async function makePaths(): Promise<{ deploymentsFile: string; backendEnvFile: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'jcep-resolver-'));
  return {
    deploymentsFile: join(dir, 'deployments.json'),
    backendEnvFile: join(dir, '.env.local'),
  };
}

async function resolverFor(files: {
  deployments?: string;
  env?: string;
}): Promise<ReturnType<typeof createDeploymentResolver>> {
  const paths = await makePaths();
  if (files.deployments !== undefined) {
    await writeFile(paths.deploymentsFile, files.deployments);
  }
  if (files.env !== undefined) {
    await writeFile(paths.backendEnvFile, files.env);
  }
  return createDeploymentResolver(paths);
}

afterEach(() => {
  delete process.env.CONVEX_URL;
});

describe('createDeploymentResolver: production', () => {
  it('reads the convex URL from deployments.json', async () => {
    const resolve = await resolverFor({
      deployments: JSON.stringify({ prod: { convexUrl: 'https://unit-test-123.convex.cloud' } }),
    });
    expect(resolve('prod')).toEqual({
      configured: true,
      deployment: { target: 'prod', url: 'https://unit-test-123.convex.cloud' },
    });
  });

  it.each([
    ['null convexUrl', JSON.stringify({ prod: { convexUrl: null } })],
    ['invalid JSON', '{not json'],
    ['not a url', JSON.stringify({ prod: { convexUrl: 'not a url' } })],
  ])('reports not configured for %s', async (_name, content) => {
    const resolve = await resolverFor({ deployments: content });
    expect(resolve('prod')).toEqual({ configured: false, missing: PROD_MISSING });
  });

  it('reports not configured when the file is missing', async () => {
    const resolve = await resolverFor({});
    expect(resolve('prod')).toEqual({ configured: false, missing: PROD_MISSING });
  });

  it.each([
    'https://user:pass@unit-test-123.convex.cloud',
    'https://unit-test-123.convex.cloud/?token=1',
    'https://unit-test-123.convex.site',
    'https://unit-test-123.convex.cloud/api',
    'http://unit-test-123.convex.cloud',
  ])('rejects the unsafe or non-https URL %s', async (convexUrl) => {
    const resolve = await resolverFor({ deployments: JSON.stringify({ prod: { convexUrl } }) });
    expect(resolve('prod')).toEqual({ configured: false, missing: PROD_MISSING });
  });
});

describe('createDeploymentResolver: dev', () => {
  it('reads CONVEX_URL from the backend env file', async () => {
    const resolve = await resolverFor({ env: 'CONVEX_URL=https://dev-123.convex.cloud\n' });
    expect(resolve('dev')).toEqual({
      configured: true,
      deployment: { target: 'dev', url: 'https://dev-123.convex.cloud' },
    });
  });

  it('falls back to VITE_CONVEX_URL and ignores comments and blank lines', async () => {
    const resolve = await resolverFor({
      env: '# local dev\n\nVITE_CONVEX_URL=https://dev-123.convex.cloud\n',
    });
    expect(resolve('dev')).toEqual({
      configured: true,
      deployment: { target: 'dev', url: 'https://dev-123.convex.cloud' },
    });
  });

  it('prefers CONVEX_URL when both keys exist', async () => {
    const resolve = await resolverFor({
      env: 'VITE_CONVEX_URL=https://from-vite.convex.cloud\nCONVEX_URL=https://from-convex.convex.cloud\n',
    });
    expect(resolve('dev')).toEqual({
      configured: true,
      deployment: { target: 'dev', url: 'https://from-convex.convex.cloud' },
    });
  });

  it('reports not configured when the key or the file is missing', async () => {
    const withoutKey = await resolverFor({ env: 'CONVEX_DEPLOYMENT=local\n' });
    expect(withoutKey('dev')).toEqual({ configured: false, missing: DEV_MISSING });
    const withoutFile = await resolverFor({});
    expect(withoutFile('dev')).toEqual({ configured: false, missing: DEV_MISSING });
  });

  it.each(['http://127.0.0.1:3210', 'http://localhost:3210'])('accepts %s', async (url) => {
    const resolve = await resolverFor({ env: `CONVEX_URL=${url}\n` });
    expect(resolve('dev')).toEqual({ configured: true, deployment: { target: 'dev', url } });
  });

  it('rejects a local http URL for production', async () => {
    const resolve = await resolverFor({
      deployments: JSON.stringify({ prod: { convexUrl: 'http://127.0.0.1:3210' } }),
    });
    expect(resolve('prod')).toEqual({ configured: false, missing: PROD_MISSING });
  });

  it('never reads a process environment override', async () => {
    process.env.CONVEX_URL = 'https://hijack.convex.cloud';
    try {
      const resolve = await resolverFor({ env: 'CONVEX_DEPLOYMENT=local\n' });
      expect(resolve('dev')).toEqual({ configured: false, missing: DEV_MISSING });
    } finally {
      delete process.env.CONVEX_URL;
    }
  });
});
