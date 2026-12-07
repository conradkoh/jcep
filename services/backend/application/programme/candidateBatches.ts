/**
 * Pure batch-year rules. Membership is explicit, so no rule here reads a birth year.
 * The one legacy `birthYear + 19` conversion lives in `convex/candidates/backfill.ts`.
 */
// fallow-ignore-next-line unused-export
export const MIN_BATCH_YEAR = 1000;
// fallow-ignore-next-line unused-export
export const MAX_BATCH_YEAR = 9999;

// fallow-ignore-next-line unused-export
export function isBatchYear(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_BATCH_YEAR && value <= MAX_BATCH_YEAR;
}

/**
 * Validate, dedupe and sort ascending. Throws `RangeError` on any invalid year or an empty
 * result; the caller turns it into `INVALID_INPUT`. A batch year need not relate to a birth year.
 */
// fallow-ignore-next-line unused-export
export function normalizeBatchYears(values: readonly number[]): number[] {
  if (values.length === 0) throw new RangeError('At least one batch year is required');
  for (const value of values) {
    if (!isBatchYear(value)) throw new RangeError('Invalid batch year');
  }
  return [...new Set(values)].sort((left, right) => left - right);
}

/** Split the active set into the years to end and the years to start. */
// fallow-ignore-next-line unused-export
export function diffBatchYears(
  active: readonly number[],
  next: readonly number[]
): { toEnd: number[]; toAdd: number[] } {
  const current = new Set(active);
  const wanted = new Set(next);
  return {
    toEnd: [...current].filter((year) => !wanted.has(year)).sort((left, right) => left - right),
    toAdd: [...wanted].filter((year) => !current.has(year)).sort((left, right) => left - right),
  };
}

/**
 * @deprecated Birth years no longer derive batches. Kept only until the last caller migrates.
 */
export const candidateBatchYearOffset = 19;

/** @deprecated Birth years no longer derive batches. Kept only until the last caller migrates. */
export function birthYearToJcepBatchYear(birthYear: number): number {
  return birthYear + candidateBatchYearOffset;
}

/** @deprecated Birth years no longer derive batches. Kept only until the last caller migrates. */
export function jcepBatchYearToBirthYear(jcepBatchYear: number): number {
  return jcepBatchYear - candidateBatchYearOffset;
}
