/**
 * The canonical JCEP batch-year derivation.
 *
 * A candidate born in year N belongs to the JCEP batch N + 19. The legacy candidate queries and
 * the reference-data projections share this one rule; no caller re-derives the offset.
 */
// fallow-ignore-next-line unused-export
export const candidateBatchYearOffset = 19;

export function birthYearToJcepBatchYear(birthYear: number): number {
  return birthYear + candidateBatchYearOffset;
}

export function jcepBatchYearToBirthYear(jcepBatchYear: number): number {
  return jcepBatchYear - candidateBatchYearOffset;
}
