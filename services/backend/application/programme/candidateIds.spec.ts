import { describe, expect, test } from 'vitest';

import { formatCandidateId, readCandidateSequence } from './candidateIds';

describe('candidate ids', () => {
  test('formats the canonical zero-padded id', () => {
    expect(formatCandidateId(40)).toBe('cand-040');
    expect(formatCandidateId(1000)).toBe('cand-1000');
  });

  test('reads the sequence of a canonical id', () => {
    expect(readCandidateSequence('cand-040')).toBe(40);
    expect(readCandidateSequence('cand-1000')).toBe(1000);
  });

  test('rejects malformed and non-canonical ids', () => {
    expect(readCandidateSequence('cand-40')).toBeNull();
    expect(readCandidateSequence('cand-0040')).toBeNull();
    expect(readCandidateSequence('cand-abc')).toBeNull();
    expect(readCandidateSequence('')).toBeNull();
  });
});
