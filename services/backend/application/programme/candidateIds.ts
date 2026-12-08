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
export function formatCandidateId(sequence: number): string {
  return `cand-${String(sequence).padStart(3, '0')}`;
}

/** The sequence of a canonical id, or null when malformed or non-canonical. */
export function readCandidateSequence(candidateId: string): number | null {
  const match = CANDIDATE_ID_PATTERN.exec(candidateId);
  if (match === null) return null;
  const sequence = Number(match[1]);
  if (!Number.isSafeInteger(sequence)) return null;
  return formatCandidateId(sequence) === candidateId ? sequence : null;
}
