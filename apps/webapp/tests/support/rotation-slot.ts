/**
 * Rotation slot negotiation for parallel e2e workers.
 *
 * Playwright runs spec files in parallel processes against one deployment. Two workers can pick
 * the same free slot, and `rotations.createRotation` refuses the second call with `CONFLICT`.
 * These helpers pick the first free slot in the picker window and retry only on that conflict.
 */

/** A rotation slot inside the picker window. */
export interface RotationSlot {
  year: number;
  quarter: number;
}

/** The conflict `rotations.createRotation` raises when another writer took the slot first. */
export const ROTATION_SLOT_CONFLICT = 'Rotation already exists for this year and rotation number';

/** Cap on slot retries: four parallel spec workers plus one spare. */
export const SLOT_ATTEMPTS = 5;

/** Prior years the rotation picker offers, so every candidate slot is visible in the UI. */
const SLOT_SEARCH_YEARS = 5;

/** Quarters in one rotation year. */
const QUARTERS_PER_YEAR = 4;

/** Stable key for one slot, so a set can hold taken and lost slots. */
export function slotKey(slot: RotationSlot): string {
  return `${slot.year}-${slot.quarter}`;
}

/** True when `createRotation` lost the slot to another writer. Any other error must not retry. */
function isRotationSlotConflict(error: unknown): boolean {
  const data = (error as { data?: { code?: string; message?: string } }).data;
  return data?.code === 'CONFLICT' && data.message === ROTATION_SLOT_CONFLICT;
}

/** First free slot, searching each prior year from quarter 1 to 4. */
function findUnusedPriorRotationSlot(search: {
  taken: ReadonlySet<string>;
  excluded: ReadonlySet<string>;
  currentYear: number;
}): RotationSlot {
  for (let offset = 1; offset <= SLOT_SEARCH_YEARS; offset += 1) {
    for (let quarter = 1; quarter <= QUARTERS_PER_YEAR; quarter += 1) {
      const slot = { year: search.currentYear - offset, quarter };
      const key = slotKey(slot);
      if (!search.taken.has(key) && !search.excluded.has(key)) return slot;
    }
  }
  throw new Error(`No unused rotation slot in the ${SLOT_SEARCH_YEARS} prior picker years`);
}

/** The deployment calls a slot retry needs, injected so a unit spec can fault-inject the create. */
export interface CreateInFreeSlotRequest<T> {
  /** The year the search window starts before. */
  currentYear: number;
  /** Reads the slots the deployment reports as taken. Called before every attempt. */
  readTakenSlotKeys: () => Promise<ReadonlySet<string>>;
  /** Creates the rotation in the given slot. The only write this module triggers. */
  create: (slot: RotationSlot) => Promise<T>;
  /** Attempt cap. Defaults to `SLOT_ATTEMPTS`. */
  attempts?: number;
}

/**
 * Creates a rotation in a slot no other writer has taken. A slot `CONFLICT` retries a fresh
 * slot, and the lost slot joins the excluded set so a stale read cannot return it again. A
 * failed call reports the last conflict. Any other error stops the retry at once.
 */
export async function createRotationInFreeSlot<T>(
  request: CreateInFreeSlotRequest<T>
): Promise<{ slot: RotationSlot; value: T }> {
  const attempts = Math.max(1, request.attempts ?? SLOT_ATTEMPTS);
  const lost = new Set<string>();
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const taken = await request.readTakenSlotKeys();
    const slot = findUnusedPriorRotationSlot({
      taken,
      excluded: lost,
      currentYear: request.currentYear,
    });
    try {
      const value = await request.create(slot);
      return { slot, value };
    } catch (error) {
      if (!isRotationSlotConflict(error)) throw error;
      lost.add(slotKey(slot));
      lastError = error;
    }
  }
  throw lastError;
}
