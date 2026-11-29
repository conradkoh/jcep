import { describe, expect, it } from 'vitest';

import { createProgress } from './progress';
import { createFakeClock } from '../../tests/support/fakeClock';
import { createFakeTerminal } from '../../tests/support/fakeTerminal';

describe('createProgress', () => {
  it('writes nothing before the timer fires, then writes the message once', async () => {
    const clock = createFakeClock();
    const terminal = createFakeTerminal();
    const withProgress = createProgress(terminal, clock, false);

    const pending = withProgress('Loading...', () => new Promise<string>(() => undefined));
    void pending;
    expect(terminal.stderr).toEqual([]);
    expect(clock.pendingDelays()).toEqual([1000]);

    clock.fireAll();
    expect(terminal.stderr).toEqual(['Loading...']);
    clock.fireAll();
    expect(terminal.stderr).toEqual(['Loading...']);
  });

  it('clears the timer and writes nothing when the work resolves first', async () => {
    const clock = createFakeClock();
    const terminal = createFakeTerminal();
    const withProgress = createProgress(terminal, clock, false);

    const value = await withProgress('Loading...', async () => 42);
    expect(value).toBe(42);
    expect(clock.pendingDelays()).toEqual([]);
    expect(terminal.stderr).toEqual([]);
  });

  it('schedules nothing in JSON mode while still resolving the work value', async () => {
    const clock = createFakeClock();
    const terminal = createFakeTerminal({ json: true });
    const withProgress = createProgress(terminal, clock, true);

    const value = await withProgress('Loading...', async () => 'done');
    expect(value).toBe('done');
    expect(clock.pendingDelays()).toEqual([]);
    expect(terminal.stderr).toEqual([]);
    expect(terminal.stdout).toEqual([]);
  });
});
