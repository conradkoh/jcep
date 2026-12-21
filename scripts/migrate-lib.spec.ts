import { describe, expect, it } from 'bun:test';

import { describeMigrationError, parseRunAllStatus } from './migrate-lib';

describe('describeMigrationError', () => {
  it('prefers the trimmed stderr of a failed convex run', () => {
    expect(describeMigrationError({ stderr: Buffer.from('migrations:x failed: boom\n') })).toBe(
      'migrations:x failed: boom'
    );
  });

  it('falls back to the error message, then to the string form', () => {
    expect(describeMigrationError(new Error('plain'))).toBe('plain');
    expect(describeMigrationError('text')).toBe('text');
  });

  it('treats an undefined stderr as absent and keeps the error message', () => {
    expect(
      describeMigrationError(
        Object.assign(new Error('connect ECONNREFUSED'), { stderr: undefined })
      )
    ).toBe('connect ECONNREFUSED');
  });
});

describe('parseRunAllStatus', () => {
  it('parses the status that follows a CLI notice line', () => {
    const raw = 'Loading deployment...\n{"state":"done","pending":[],"failed":[]}\n';

    expect(parseRunAllStatus(raw)).toEqual({ state: 'done', pending: [], failed: [] });
  });

  it('keeps pending names and failed steps with a null error', () => {
    const raw = JSON.stringify({
      state: 'failed',
      pending: ['migrations:seedCandidates'],
      failed: [
        { name: 'migrations:stripManagerRoleNames', error: 'boom' },
        { name: 'migrations:seedCandidates', error: null },
      ],
    });

    expect(parseRunAllStatus(raw)).toEqual({
      state: 'failed',
      pending: ['migrations:seedCandidates'],
      failed: [
        { name: 'migrations:stripManagerRoleNames', error: 'boom' },
        { name: 'migrations:seedCandidates', error: null },
      ],
    });
  });

  it('parses the running and idle states', () => {
    const running = '{"state":"running","pending":["migrations:runAll"],"failed":[]}';
    const idle = '{"state":"idle","pending":["migrations:runAll"],"failed":[]}';

    expect(parseRunAllStatus(running).state).toBe('running');
    expect(parseRunAllStatus(idle).state).toBe('idle');
  });

  it.each([
    ['an unknown state', '{"state":"paused","pending":[],"failed":[]}'],
    ['a non-string pending item', '{"state":"running","pending":[1],"failed":[]}'],
    [
      'a failed step without an error field',
      '{"state":"failed","pending":[],"failed":[{"name":"x"}]}',
    ],
    [
      'a failed step with a non-string name',
      '{"state":"failed","pending":[],"failed":[{"name":7,"error":null}]}',
    ],
    ['no JSON object', 'convex run printed nothing'],
    ['truncated JSON', '{"state":"done"'],
    ['malformed JSON', '{"state":}'],
  ])('rejects %s with one message', (_label: string, raw: string) => {
    expect(() => parseRunAllStatus(raw)).toThrow(`Unexpected migration status output: ${raw}`);
  });
});
