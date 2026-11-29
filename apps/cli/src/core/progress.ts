import type { Clock } from '../ports/Clock';
import type { TerminalPort } from '../ports/TerminalPort';

/** Progress appears only when a call is still running after one second. */
const PROGRESS_DELAY_MS = 1000;

export function createProgress(
  terminal: TerminalPort,
  clock: Clock,
  json: boolean
): <T>(message: string, work: () => Promise<T>) => Promise<T> {
  return async function withProgress<T>(message: string, work: () => Promise<T>): Promise<T> {
    if (json) return work();
    const timer = clock.setTimeout(() => {
      terminal.err(message);
    }, PROGRESS_DELAY_MS);
    try {
      return await work();
    } finally {
      clock.clearTimeout(timer);
    }
  };
}
