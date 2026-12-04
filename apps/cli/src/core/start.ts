import { parseInvocation } from './argv';
import { internal } from './copy';
import { failEnvelope, writeEnvelope } from './envelope';
import { CliFailure } from './failure';
import { run } from './run';
import type { CliDeps } from './run';
import type { CommandId, ExitCode, Target } from './types';

interface InvocationSummary {
  target: Target | null;
  command: CommandId | 'unknown';
}

function unknownInvocation(): InvocationSummary {
  return { target: null, command: 'unknown' };
}

/** Best effort: parsing normally succeeds before the crash, so this names the command. */
function summariseInvocation(argv: readonly string[], deps: CliDeps): InvocationSummary {
  try {
    return summariseParsed(parseInvocation(argv, deps.modules));
  } catch {
    return unknownInvocation();
  }
}

function summariseParsed(parsed: ReturnType<typeof parseInvocation>): InvocationSummary {
  if (parsed instanceof CliFailure || parsed.kind !== 'command') return unknownInvocation();
  return { target: targetOf(parsed), command: parsed.commandId };
}

/** An offline command never resolves a target, so its summary carries none. */
function targetOf(
  parsed: Extract<ReturnType<typeof parseInvocation>, { kind: 'command' }>
): Target | null {
  if (parsed.spec.offline === true) return null;
  return parsed.global.dev ? 'dev' : 'prod';
}

/**
 * Last-resort guard around the dispatcher. A failure in `run`'s own setup (creating the backend,
 * for example) escapes its per-command try; it is rendered here as the documented INTERNAL failure,
 * never as a stack trace.
 */
export async function start(argv: readonly string[], deps: CliDeps): Promise<ExitCode> {
  try {
    return await run(argv, deps);
  } catch {
    const json = argv.includes('--json');
    const terminal = deps.createTerminal({ json });
    const failure = new CliFailure('INTERNAL', internal());
    if (json) {
      const { target, command } = summariseInvocation(argv, deps);
      writeEnvelope(terminal, failEnvelope(target, command, failure));
    } else {
      terminal.err(failure.line);
    }
    return 1;
  }
}
