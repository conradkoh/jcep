/**
 * Pure candidate-id rules (design C9).
 *
 * New ids are explicit client-supplied strings: `cand-` plus 3 to 12 digits, and the digits must be
 * the canonical zero-padded form of the number. `cand-040` and `cand-1000` are valid; `cand-40`,
 * `cand-0040`, `cand-039` and `cand-008` are aliases or reserved history. Uniqueness uses the
 * complete string, and ids never recycle, so a soft-deleted candidate still occupies its id.
 */
const CANDIDATE_ID_PATTERN = /^cand-(\d{3,12})$/;
/** The first allocatable sequence number; cand-001…cand-039 are reserved history. */
// fallow-ignore-next-line unused-export
export const FIRST_NEW_CANDIDATE_SEQUENCE = 40;

/** The numeric sequence of a canonical candidate id, or null when malformed or non-canonical. */
// fallow-ignore-next-line unused-export
export function readCandidateSequence(candidateId: string): number | null {
  const match = CANDIDATE_ID_PATTERN.exec(candidateId);
  if (match === null) return null;
  const sequence = Number(match[1]);
  if (!Number.isSafeInteger(sequence)) return null;
  // Canonical zero-padding: cand-040 and cand-1000 only; cand-40/cand-0040 are aliases.
  return `cand-${String(sequence).padStart(3, '0')}` === candidateId ? sequence : null;
}

export function isNewCandidateId(candidateId: string): boolean {
  const sequence = readCandidateSequence(candidateId);
  return sequence !== null && sequence >= FIRST_NEW_CANDIDATE_SEQUENCE;
}
