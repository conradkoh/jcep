import { describe, expect, test } from 'vitest';

import { loginAs } from '../test-utils/auth';
import { t } from '../test.setup';
import { api } from './_generated/api';

describe('programme administration candidate listing', () => {
  test('listCandidatesByBatch returns the 2027 batch candidates in name order', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });

    const candidates = await t.query(api.programmeAdministration.listCandidatesByBatch, {
      sessionId,
      jcepBatchYears: [2027],
    });

    // Literal expectation: batch 2027 maps to birth year 2008 (JCEP_BATCH_YEAR_OFFSET = 19),
    // sorted by birth year (all equal here) then full name via localeCompare.
    expect(candidates).toEqual([
      { id: 'cand-038', fullName: 'Anne Tay', birthYear: 2008 },
      { id: 'cand-034', fullName: "Ch'i Hui Tan", birthYear: 2008 },
      { id: 'cand-033', fullName: 'Evangelynn Lim', birthYear: 2008 },
      { id: 'cand-037', fullName: 'Jonathan Ho', birthYear: 2008 },
      { id: 'cand-032', fullName: 'Joyce Tan', birthYear: 2008 },
      { id: 'cand-035', fullName: 'Lavie Tan', birthYear: 2008 },
      { id: 'cand-036', fullName: 'Sean Quek', birthYear: 2008 },
      { id: 'cand-039', fullName: 'Shi En', birthYear: 2008 },
    ]);

    const fullNames = candidates.map((candidate) => candidate.fullName);
    expect(fullNames.filter((name) => name === 'Anne Tay')).toHaveLength(1);
    expect(fullNames.filter((name) => name === 'Shi En')).toHaveLength(1);
    expect(candidates.map((candidate) => candidate.id)).toContain('cand-038');
    expect(candidates.map((candidate) => candidate.id)).toContain('cand-039');
  });

  test('listCandidatesByBatch omits the new candidates for other batches', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });

    for (const jcepBatchYear of [2026, 2025]) {
      const candidates = await t.query(api.programmeAdministration.listCandidatesByBatch, {
        sessionId,
        jcepBatchYears: [jcepBatchYear],
      });
      const fullNames = candidates.map((candidate) => candidate.fullName);
      expect(fullNames).not.toContain('Anne Tay');
      expect(fullNames).not.toContain('Shi En');
      expect(candidates.map((candidate) => candidate.id)).not.toContain('cand-038');
      expect(candidates.map((candidate) => candidate.id)).not.toContain('cand-039');
    }
  });
});
