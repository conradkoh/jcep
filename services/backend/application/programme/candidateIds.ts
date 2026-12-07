/**
 * Pure candidate-id rules.
 *
 * An id is `cand-` plus 3 to 12 digits in the canonical zero-padded form of the number.
 * `cand-040` and `cand-1000` are canonical; `cand-40` and `cand-0040` are aliases.
 * The sequence is server-issued from `programmeCandidateIdCounter`; ids never recycle,
 * so a soft-deleted candidate keeps its id.
 */
const CANDIDATE_ID_PATTERN = /^cand-(\d{3,12})$/;

/** The canonical id for a sequence number: `formatCandidateId(40)` is `cand-040`. */
// fallow-ignore-next-line unused-export
export function formatCandidateId(sequence: number): string {
  return `cand-${String(sequence).padStart(3, '0')}`;
}

/** The sequence of a canonical id, or null when malformed or non-canonical. */
// fallow-ignore-next-line unused-export
export function readCandidateSequence(candidateId: string): number | null {
  const match = CANDIDATE_ID_PATTERN.exec(candidateId);
  if (match === null) return null;
  const sequence = Number(match[1]);
  if (!Number.isSafeInteger(sequence)) return null;
  return formatCandidateId(sequence) === candidateId ? sequence : null;
}

/**
 * @deprecated Client-supplied ids are removed. Kept only until the last caller migrates.
 */
const FIRST_NEW_CANDIDATE_SEQUENCE = 40;

/** @deprecated Client-supplied ids are removed. Kept only until the last caller migrates. */
export function isNewCandidateId(candidateId: string): boolean {
  const sequence = readCandidateSequence(candidateId);
  return sequence !== null && sequence >= FIRST_NEW_CANDIDATE_SEQUENCE;
}
