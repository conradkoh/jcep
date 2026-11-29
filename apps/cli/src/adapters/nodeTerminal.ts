import { createInterface } from 'node:readline';

import type { TerminalPort } from '../ports/TerminalPort';

interface RawStdin {
  isTTY?: boolean;
  setRawMode?(mode: boolean): void;
  setEncoding(encoding: BufferEncoding): unknown;
  resume(): unknown;
  pause(): unknown;
  on(event: 'data', listener: (chunk: string) => void): unknown;
  off(event: 'data', listener: (chunk: string) => void): unknown;
}

const CTRL_C = '\u0003';
const CTRL_D = '\u0004';
const BACKSPACE = '\u007f';

/** The real terminal. All output goes through process.stdout/stderr; never console.*. */
export function createNodeTerminal(options: { json: boolean }): TerminalPort {
  return {
    isInteractive: process.stdin.isTTY === true && !options.json,
    out: (line) => {
      process.stdout.write(`${line}\n`);
    },
    err: (line) => {
      process.stderr.write(`${line}\n`);
    },
    readVisible: (prompt) => readVisible(prompt),
    readHidden: (prompt) => readHidden(prompt),
  };
}

function readVisible(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
    let settled = false;
    const finish = (value: string) => {
      if (settled) return;
      settled = true;
      rl.close();
      resolve(value);
    };
    rl.on('SIGINT', () => finish(''));
    rl.on('close', () => finish(''));
    rl.question(prompt, (answer) => finish(answer));
  });
}

type KeyOutcome =
  { kind: 'edit'; buffer: string } | { kind: 'submit'; buffer: string } | { kind: 'cancel' };

/** Interprets one keypress against the line typed so far. Control characters are dropped. */
// fallow-ignore-next-line complexity
function applyKey(buffer: string, char: string): KeyOutcome {
  if (char === '\r' || char === '\n' || char === CTRL_D) return { kind: 'submit', buffer };
  if (char === CTRL_C) return { kind: 'cancel' };
  if (char === BACKSPACE || char === '\b') return { kind: 'edit', buffer: buffer.slice(0, -1) };
  if (isControlCharacter(char)) return { kind: 'edit', buffer };
  return { kind: 'edit', buffer: buffer + char };
}

function isControlCharacter(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return code < 0x20 || (code >= 0x7f && code <= 0x9f);
}

/** Reads one line with echo off when stdin is a TTY; falls back to the visible reader otherwise. */
function readHidden(prompt: string): Promise<string> {
  const stdin = process.stdin as unknown as RawStdin;
  const setRawMode = stdin.setRawMode?.bind(stdin);
  if (stdin.isTTY !== true || typeof setRawMode !== 'function') {
    return readVisible(prompt);
  }
  return new Promise((resolve) => {
    process.stderr.write(prompt);
    let buffer = '';
    let settled = false;
    const finish = (value: string) => {
      if (settled) return;
      settled = true;
      stdin.off('data', onData);
      setRawMode(false);
      stdin.pause();
      process.stderr.write('\n');
      resolve(value);
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        const key = applyKey(buffer, char);
        if (key.kind === 'edit') {
          buffer = key.buffer;
          continue;
        }
        finish(key.kind === 'submit' ? key.buffer : '');
        return;
      }
    };
    stdin.setEncoding('utf8');
    setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}
