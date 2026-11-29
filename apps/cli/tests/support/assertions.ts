import { expect } from 'vitest';

import type { HarnessResult } from './harness';

/** Returns one parsed envelope line, asserting JSON mode wrote exactly one line and nothing to stderr. */
export function oneJsonLine(
  result: Pick<HarnessResult, 'stdout' | 'stderr'>
): Record<string, unknown> {
  expect(result.stderr).toEqual([]);
  expect(result.stdout).toHaveLength(1);
  return JSON.parse(result.stdout[0]) as Record<string, unknown>;
}

/** Asserts no captured stdout/stderr line contains any secret (sessionId, login code). */
export function expectNoSecrets(
  result: Pick<HarnessResult, 'stdout' | 'stderr'>,
  secrets: readonly string[]
): void {
  const captured = [...result.stdout, ...result.stderr].join('\n');
  for (const secret of secrets) {
    expect(secret).not.toBe('');
    expect(captured).not.toContain(secret);
  }
}
