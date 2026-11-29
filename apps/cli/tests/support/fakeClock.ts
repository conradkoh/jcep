import type { Clock } from '../../src/ports/Clock';

export interface FakeClock extends Clock {
  fireAll(): void;
  pendingDelays(): number[];
}

export function createFakeClock(options: { now?: number } = {}): FakeClock {
  const now = options.now ?? 1_700_000_000_000;
  const pending = new Map<number, { fn: () => void; ms: number }>();
  let sequence = 0;
  return {
    now: () => now,
    setTimeout: (fn, ms) => {
      sequence += 1;
      pending.set(sequence, { fn, ms });
      return sequence;
    },
    clearTimeout: (handle) => {
      if (typeof handle === 'number') pending.delete(handle);
    },
    fireAll: () => {
      const entries = [...pending.values()];
      pending.clear();
      for (const entry of entries) entry.fn();
    },
    pendingDelays: () => [...pending.values()].map((entry) => entry.ms),
  };
}
