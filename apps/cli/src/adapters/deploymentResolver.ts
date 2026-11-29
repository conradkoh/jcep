import { readFileSync } from 'node:fs';

import type { DeploymentResolution, Target } from '../core/types';

/** Human description of the missing production setting, printed by TARGET_NOT_CONFIGURED. */
const PROD_MISSING = 'prod.convexUrl in apps/cli/deployments.json';
/** Human description of the missing dev setting, printed by TARGET_NOT_CONFIGURED. */
const DEV_MISSING =
  'CONVEX_URL or VITE_CONVEX_URL in services/backend/.env.local (created by pnpm dev)';

interface ResolverPaths {
  deploymentsFile: string;
  backendEnvFile: string;
}

/**
 * Builds the target resolver. Each target reads exactly one file and has no fallback to the other
 * target: production from the committed deployments file, dev from the backend's local env file.
 * Environment variables never select a target or override a URL.
 */
export function createDeploymentResolver(
  paths: ResolverPaths
): (target: Target) => DeploymentResolution {
  return (target) =>
    target === 'prod' ? resolveProd(paths.deploymentsFile) : resolveDev(paths.backendEnvFile);
}

// fallow-ignore-next-line complexity
function resolveProd(deploymentsFile: string): DeploymentResolution {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(deploymentsFile, 'utf8'));
  } catch {
    return { configured: false, missing: PROD_MISSING };
  }
  const prod =
    typeof parsed === 'object' && parsed !== null ? (parsed as { prod?: unknown }).prod : undefined;
  const convexUrl =
    typeof prod === 'object' && prod !== null
      ? (prod as { convexUrl?: unknown }).convexUrl
      : undefined;
  const url = normalizeDeploymentUrl(convexUrl, { allowLocalHttp: false });
  return url === null
    ? { configured: false, missing: PROD_MISSING }
    : { configured: true, deployment: { target: 'prod', url } };
}

function resolveDev(backendEnvFile: string): DeploymentResolution {
  let text: string;
  try {
    text = readFileSync(backendEnvFile, 'utf8');
  } catch {
    return { configured: false, missing: DEV_MISSING };
  }
  const env = parseEnvFile(text);
  const url = normalizeDeploymentUrl(env.get('CONVEX_URL') ?? env.get('VITE_CONVEX_URL'), {
    allowLocalHttp: true,
  });
  return url === null
    ? { configured: false, missing: DEV_MISSING }
    : { configured: true, deployment: { target: 'dev', url } };
}

/** Skip blank and `#` lines, split on the first `=`, trim both sides. */
// fallow-ignore-next-line complexity
function parseEnvFile(text: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator === -1) continue;
    entries.set(trimmed.slice(0, separator).trim(), trimmed.slice(separator + 1).trim());
  }
  return entries;
}

/**
 * Accepts only `https://<host>.convex.cloud` (any target) or, for dev,
 * `http://127.0.0.1[:port]` / `http://localhost[:port]`. Rejects userinfo, query,
 * fragment, a path other than `/`, `.convex.site` hosts and https ports.
 * Returns the URL origin, so nothing secret can be smuggled through it.
 */
// fallow-ignore-next-line complexity
function normalizeDeploymentUrl(raw: unknown, options: { allowLocalHttp: boolean }): string | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.username !== '' || url.password !== '') return null;
  if (url.search !== '' || url.hash !== '') return null;
  if (url.pathname !== '/' && url.pathname !== '') return null;
  if (url.protocol === 'https:' && url.hostname.endsWith('.convex.cloud')) {
    return url.port === '' ? url.origin : null;
  }
  if (
    options.allowLocalHttp &&
    url.protocol === 'http:' &&
    (url.hostname === '127.0.0.1' || url.hostname === 'localhost')
  ) {
    return url.origin;
  }
  return null;
}
