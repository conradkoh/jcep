import { createInterface } from 'node:readline';

import type { TerminalPort } from '../ports/TerminalPort';

export interface RawStdin {
  isTTY?: boolean;
  setRawMode?(mode: boolean): void;
  setEncoding(encoding: BufferEncoding): unknown;
  resume(): unknown;
  pause(): unknown;
  on(event: 'data', listener: (chunk: string) => void): unknown;
  off(event: 'data', listener: (chunk: string) => void): unknown;
}

export interface TerminalWriter {
  write(chunk: string): unknown;
}

export interface NodeTerminalOptions {
  json: boolean;
  /** Test seam: defaults to process.stdin. */
  stdin?: RawStdin;
  /** Test seam: defaults to process.stderr. */
  stderr?: TerminalWriter;
}

const ESCAPE = '\u001b';
const CTRL_C = '\u0003';
const CTRL_D = '\u0004';
const BACKSPACE = '\u007f';

type EscapeState = 'none' | 'escape' | 'csi' | 'ss3';

/** The real terminal. All output goes through stdout/stderr; never console.*. */
export function createNodeTerminal(options: NodeTerminalOptions): TerminalPort {
  const stdin = options.stdin ?? (process.stdin as unknown as RawStdin);
  const stderr = options.stderr ?? process.stderr;
  return {
    isInteractive: stdin.isTTY === true && !options.json,
    out: (line) => {
      process.stdout.write(`${line}\n`);
    },
    err: (line) => {
      stderr.write(`${line}\n`);
    },
    readVisible: (prompt) => readVisible(prompt),
    readHidden: (prompt) => readHidden(prompt, stdin, stderr),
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
function readHidden(prompt: string, stdin: RawStdin, stderr: TerminalWriter): Promise<string> {
  const setRawMode = stdin.setRawMode?.bind(stdin);
  if (stdin.isTTY !== true || typeof setRawMode !== 'function') {
    return readVisible(prompt);
  }
  return new Promise((resolve) => {
    stderr.write(prompt);
    let buffer = '';
    let escape: EscapeState = 'none';
    let settled = false;
    const finish = (value: string) => {
      if (settled) return;
      settled = true;
      stdin.off('data', onData);
      setRawMode(false);
      stdin.pause();
      stderr.write('\n');
      resolve(value);
    };
    // fallow-ignore-next-line complexity
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (escape === 'escape') {
          if (char === '[') {
            escape = 'csi';
            continue;
          }
          if (char === 'O') {
            escape = 'ss3';
            continue;
          }
          // A lone Escape is dropped. Alt+key is dropped whole; control keys fall through.
          escape = 'none';
          if (!isControlCharacter(char)) continue;
        } else if (escape === 'csi' || escape === 'ss3') {
          if (!isControlCharacter(char)) {
            if (isEscapeFinal(char)) escape = 'none';
            continue;
          }
          escape = 'none';
        }
        if (char === ESCAPE) {
          escape = 'escape';
          continue;
        }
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

/** CSI/SS3 final byte range; `[` is the introducer and is consumed before this runs. */
function isEscapeFinal(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return code >= 0x40 && code <= 0x7e;
}
