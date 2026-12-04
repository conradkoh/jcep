import type { CliFailure } from './failure';
import type { CommandId, Envelope, Target } from './types';
import type { TerminalPort } from '../ports/TerminalPort';

const ERROR_PREFIX = 'Error: ';

/** `target` is null only for an offline command, which never resolves a deployment. */
export function okEnvelope(target: Target | null, command: CommandId, data: unknown): Envelope {
  return { ok: true, target, command, data };
}

/** The message is the stderr line without its `Error: ` prefix; details are carried only when set. */
export function failEnvelope(
  target: Target | null,
  command: CommandId | 'unknown',
  failure: CliFailure
): Envelope {
  const message = failure.line.startsWith(ERROR_PREFIX)
    ? failure.line.slice(ERROR_PREFIX.length)
    : failure.line;
  const details = failure.options.details;
  return {
    ok: false,
    target,
    command,
    error:
      details === undefined
        ? { code: failure.code, message }
        : { code: failure.code, message, details },
  };
}

/** Exactly one stdout line; never stderr. */
export function writeEnvelope(terminal: TerminalPort, envelope: Envelope): void {
  terminal.out(JSON.stringify(envelope));
}
