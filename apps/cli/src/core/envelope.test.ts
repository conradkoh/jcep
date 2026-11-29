import { describe, expect, it } from 'vitest';

import { failEnvelope, okEnvelope, writeEnvelope } from './envelope';
import { CliFailure } from './failure';
import { createFakeTerminal } from '../../tests/support/fakeTerminal';
import type { TerminalPort } from '../ports/TerminalPort';

describe('okEnvelope', () => {
  it('builds a success envelope with the fixed key order', () => {
    const envelope = okEnvelope('prod', 'widgets.read', { a: 1 });
    expect(envelope).toEqual({ ok: true, target: 'prod', command: 'widgets.read', data: { a: 1 } });
    expect(JSON.stringify(envelope)).toMatch(
      /^\{"ok":true,"target":"prod","command":"widgets\.read","data":/
    );
  });
});

describe('failEnvelope', () => {
  it('strips the Error prefix and omits details when there are none', () => {
    const envelope = failEnvelope(
      null,
      'unknown',
      new CliFailure('USAGE_UNKNOWN_COMMAND', 'Error: Nope.')
    );
    expect(envelope).toEqual({
      ok: false,
      target: null,
      command: 'unknown',
      error: { code: 'USAGE_UNKNOWN_COMMAND', message: 'Nope.' },
    });
    expect(envelope.ok === false && 'details' in envelope.error).toBe(false);
  });

  it('carries details through unchanged', () => {
    const envelope = failEnvelope(
      'prod',
      'widgets.write',
      new CliFailure('TARGET_NOT_CONFIGURED', 'Error: x.', { details: { missing: 'y' } })
    );
    expect(envelope).toMatchObject({
      ok: false,
      target: 'prod',
      error: { details: { missing: 'y' } },
    });
  });
});

describe('writeEnvelope', () => {
  it('writes exactly one stdout line and nothing to stderr', () => {
    const terminal = createFakeTerminal({ json: true });
    writeEnvelope(terminal as TerminalPort, okEnvelope('dev', 'widgets.read', null));
    expect(terminal.stdout).toHaveLength(1);
    expect(JSON.parse(terminal.stdout[0])).toEqual({
      ok: true,
      target: 'dev',
      command: 'widgets.read',
      data: null,
    });
    expect(terminal.stderr).toEqual([]);
  });
});
