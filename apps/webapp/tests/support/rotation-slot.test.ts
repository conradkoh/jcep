import { describe, expect, test } from 'vitest';

import { createRotationInFreeSlot, ROTATION_SLOT_CONFLICT, slotKey } from './rotation-slot';
import type { RotationSlot } from './rotation-slot';

/** The year the search window starts before. Fixed, so the expected slots are literals. */
const CURRENT_YEAR = 2080;

/** A `createRotation` failure shaped like the backend `ConvexError` payload. */
function slotConflict(): Error {
  const error = new Error(ROTATION_SLOT_CONFLICT) as Error & {
    data?: { code: string; message: string };
  };
  error.data = { code: 'CONFLICT', message: ROTATION_SLOT_CONFLICT };
  return error;
}

describe('rotation slot retry', () => {
  test('retries a lost slot once and succeeds in a fresh slot', async () => {
    const attempted: RotationSlot[] = [];
    const result = await createRotationInFreeSlot({
      currentYear: CURRENT_YEAR,
      readTakenSlotKeys: async () => new Set<string>(),
      create: async (slot) => {
        attempted.push(slot);
        if (attempted.length === 1) throw slotConflict();
        return 'rotation-id';
      },
    });

    expect(attempted).toHaveLength(2);
    expect(attempted[0]).toEqual({ year: 2079, quarter: 1 });
    expect(attempted[1]).toEqual({ year: 2079, quarter: 2 });
    expect(slotKey(attempted[1])).not.toBe(slotKey(attempted[0]));
    expect(result.slot).toEqual({ year: 2079, quarter: 2 });
    expect(result.value).toBe('rotation-id');
  });

  test('skips the slots the deployment reports as taken', async () => {
    const attempted: RotationSlot[] = [];
    await createRotationInFreeSlot({
      currentYear: CURRENT_YEAR,
      readTakenSlotKeys: async () => new Set(['2079-1', '2079-2']),
      create: async (slot) => {
        attempted.push(slot);
        return 'rotation-id';
      },
    });

    expect(attempted).toEqual([{ year: 2079, quarter: 3 }]);
  });

  test('reports the last conflict after five lost slots and never repeats a slot', async () => {
    const attempted: RotationSlot[] = [];
    await expect(
      createRotationInFreeSlot({
        currentYear: CURRENT_YEAR,
        readTakenSlotKeys: async () => new Set<string>(),
        create: async (slot) => {
          attempted.push(slot);
          throw slotConflict();
        },
      })
    ).rejects.toThrow(ROTATION_SLOT_CONFLICT);

    expect(attempted).toHaveLength(5);
    expect(new Set(attempted.map(slotKey)).size).toBe(5);
  });

  test('does not retry a create that failed for another reason', async () => {
    const attempted: RotationSlot[] = [];
    const failure = new Error('Network error');
    await expect(
      createRotationInFreeSlot({
        currentYear: CURRENT_YEAR,
        readTakenSlotKeys: async () => new Set<string>(),
        create: async (slot) => {
          attempted.push(slot);
          throw failure;
        },
      })
    ).rejects.toBe(failure);

    expect(attempted).toHaveLength(1);
  });
});
