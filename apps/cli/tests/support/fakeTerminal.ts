import type { TerminalPort } from '../../src/ports/TerminalPort';

export interface FakeTerminalRead {
  kind: 'hidden' | 'visible';
  prompt: string;
}

export interface FakeTerminal extends TerminalPort {
  readonly stdout: string[];
  readonly stderr: string[];
  readonly reads: FakeTerminalRead[];
}

export function createFakeTerminal(
  options: { stdinIsTTY?: boolean; json?: boolean; inputs?: readonly string[] } = {}
): FakeTerminal {
  const stdinIsTTY = options.stdinIsTTY ?? false;
  const json = options.json ?? false;
  const inputs = [...(options.inputs ?? [])];
  const stdout: string[] = [];
  const stderr: string[] = [];
  const reads: FakeTerminalRead[] = [];
  return {
    isInteractive: stdinIsTTY && !json,
    out: (line) => {
      stdout.push(line);
    },
    err: (line) => {
      stderr.push(line);
    },
    readVisible: async (prompt) => {
      reads.push({ kind: 'visible', prompt });
      return inputs.shift() ?? '';
    },
    readHidden: async (prompt) => {
      reads.push({ kind: 'hidden', prompt });
      return inputs.shift() ?? '';
    },
    stdout,
    stderr,
    reads,
  };
}
