export const rotationSlots = [1, 2, 3, 4] as const;
export type RotationSlot = (typeof rotationSlots)[number];

export interface RotationOption {
  value: RotationSlot;
  label: string;
}

/** One canonical slot list; every select and every projection reads this. */
export const rotationOptions: readonly RotationOption[] = rotationSlots.map((slot) => ({
  value: slot,
  label: `Rotation ${slot}`,
}));

export const REVIEW_YEAR_DEFAULT_COUNT = 6;

/** `2025 Rotation 1` — the one year/slot label. */
export function formatRotationLabel(year: number, slot: number): string {
  return `${year} Rotation ${slot}`;
}

/**
 * Jan–Mar → 1, Apr–Jun → 1, Jul–Sep → 2, Oct–Dec → 3. Local calendar month, exactly as the
 * shipped helper computes it (design A6); `date` exists so inspection can prove all 12 months.
 */
export function getDefaultRotationNumber(date: Date = new Date()): number {
  const month = date.getMonth() + 1;
  return Math.max(1, Math.ceil(month / 3) - 1);
}

/** Descending window of `count` years ending at `currentYear` (design C12). No rows are seeded. */
export function getReviewYearOptions(
  currentYear: number,
  count: number = REVIEW_YEAR_DEFAULT_COUNT
): number[] {
  return Array.from({ length: count }, (_, index) => currentYear - index);
}
