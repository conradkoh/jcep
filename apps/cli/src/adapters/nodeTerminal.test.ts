import { describe, expect, it } from 'vitest';

import { createNodeTerminal } from './nodeTerminal';

class FakeStdin {
  readonly isTTY = true;
  readonly rawModes: boolean[] = [];
  private readonly listeners = new Set<(chunk: string) => void>();

  setRawMode(mode: boolean): void {
    this.rawModes.push(mode);
  }

  setEncoding(): void {}

  resume(): void {}

  pause(): void {}

  on(_event: 'data', listener: (chunk: string) => void): void {
    this.listeners.add(listener);
  }

  off(_event: 'data', listener: (chunk: string) => void): void {
    this.listeners.delete(listener);
  }

  emit(chunk: string): void {
    for (const listener of [...this.listeners]) listener(chunk);
  }
}

function terminalWith(stdin: FakeStdin) {
  return createNodeTerminal({ json: false, stdin, stderr: { write: () => undefined } });
}

describe('createNodeTerminal: hidden prompt escape sequences', () => {
  it('ignores an arrow-key sequence inside one chunk without changing the code', async () => {
    const stdin = new FakeStdin();
    const pending = terminalWith(stdin).readHidden('code: ');
    stdin.emit('ABCD');
    stdin.emit('\u001b[A');
    stdin.emit('EFGH');
    stdin.emit('\r');

    await expect(pending).resolves.toBe('ABCDEFGH');
    expect(stdin.rawModes).toEqual([true, false]);
  });

  it('ignores a sequence split across chunks', async () => {
    const stdin = new FakeStdin();
    const pending = terminalWith(stdin).readHidden('code: ');
    stdin.emit('ABCD');
    stdin.emit('\u001b');
    stdin.emit('[B');
    stdin.emit('EFGH');
    stdin.emit('\r');

    await expect(pending).resolves.toBe('ABCDEFGH');
  });

  it('still submits when a lone Escape precedes Enter', async () => {
    const stdin = new FakeStdin();
    const pending = terminalWith(stdin).readHidden('code: ');
    stdin.emit('ABCDEFGH');
    stdin.emit('\u001b');
    stdin.emit('\r');

    await expect(pending).resolves.toBe('ABCDEFGH');
  });
});
