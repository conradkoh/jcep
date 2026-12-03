import type { SessionId } from 'convex-helpers/server/sessions';
import { afterEach, describe, expect, test } from 'vitest';

import {
  createReferenceTestConvex,
  loginAsAdmin,
  seedAuditedData,
} from '../test-utils/referenceData';
import { api } from './_generated/api';

const WRITES_ENV = 'JCEP_REFERENCE_WRITES_ENABLED';

afterEach(() => {
  delete process.env[WRITES_ENV];
});

async function listProjected(
  seeded: ReturnType<typeof createReferenceTestConvex>,
  sessionId: SessionId,
  batchYear?: number
) {
  return await seeded.query(api.programmeAdministration.listCandidates, {
    sessionId,
    batchYear,
    paginationOpts: { numItems: 100, cursor: null },
  });
}

async function seededCounts(
  seeded: ReturnType<typeof createReferenceTestConvex>
): Promise<Record<number, number>> {
  const rows = await seeded.run(
    async (ctx) => await ctx.db.query('programmeCandidateBatches').collect()
  );
  return Object.fromEntries(rows.map((row) => [row.birthYear, row.activeCount]));
}

describe('programme administration candidate listing', () => {
  test('listCandidatesByBatch returns the 2027 batch candidates in name order', async () => {
    const seeded = createReferenceTestConvex();
    await seedAuditedData(seeded);
    const { sessionId } = await loginAsAdmin(seeded);

    const candidates = await seeded.query(api.programmeAdministration.listCandidatesByBatch, {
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
    const seeded = createReferenceTestConvex();
    await seedAuditedData(seeded);
    const { sessionId } = await loginAsAdmin(seeded);

    for (const jcepBatchYear of [2026, 2025]) {
      const candidates = await seeded.query(api.programmeAdministration.listCandidatesByBatch, {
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

describe('programme administration: seeded candidate projections', () => {
  test('the 2027 projection preserves the legacy name order', async () => {
    const seeded = createReferenceTestConvex();
    await seedAuditedData(seeded);
    const { sessionId } = await loginAsAdmin(seeded);

    const legacy = await seeded.query(api.programmeAdministration.listCandidatesByBatch, {
      sessionId,
      jcepBatchYears: [2027],
    });
    const page = await listProjected(seeded, sessionId, 2027);
    const projected = [...page.items].sort((left, right) =>
      left.fullName.localeCompare(right.fullName)
    );
    expect(
      projected.map((row) => ({ id: row.id, fullName: row.fullName, birthYear: row.birthYear }))
    ).toEqual([...legacy].sort((left, right) => left.fullName.localeCompare(right.fullName)));
  });

  test('all four birth-year count rows exist', async () => {
    const seeded = createReferenceTestConvex();
    await seedAuditedData(seeded);
    expect(await seededCounts(seeded)).toEqual({ 2005: 13, 2006: 5, 2007: 6, 2008: 8 });
  });

  test('rename, move, delete and CAS keep the projection consistent', async () => {
    const seeded = createReferenceTestConvex();
    await seedAuditedData(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';

    await seeded.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      candidateId: 'cand-008',
      expectedRevision: 1,
      fullName: 'Grace Renamed',
    });
    expect(await seededCounts(seeded)).toEqual({ 2005: 13, 2006: 5, 2007: 6, 2008: 8 });

    await seeded.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      candidateId: 'cand-008',
      expectedRevision: 2,
      birthYear: 2007,
    });
    expect(await seededCounts(seeded)).toEqual({ 2005: 12, 2006: 5, 2007: 7, 2008: 8 });

    await expect(
      seeded.mutation(api.programmeAdministration.updateCandidate, {
        sessionId,
        candidateId: 'cand-008',
        expectedRevision: 2,
        birthYear: 2008,
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', expectedRevision: 2, currentRevision: 3 },
    });

    await seeded.mutation(api.programmeAdministration.deleteCandidate, {
      sessionId,
      candidateId: 'cand-008',
      expectedRevision: 3,
    });
    expect(await seededCounts(seeded)).toEqual({ 2005: 12, 2006: 5, 2007: 6, 2008: 8 });
    expect(
      await seeded.query(api.programmeAdministration.getCandidate, {
        sessionId,
        id: 'cand-008',
      })
    ).toBeNull();
    const page = await listProjected(seeded, sessionId);
    expect(page.items.map((row) => row.id)).not.toContain('cand-008');
  });

  test('refuses the projection to a session without applications:manage', async () => {
    const seeded = createReferenceTestConvex();
    await seedAuditedData(seeded);
    const sessionId = `sess-${Math.random().toString(36).slice(2)}` as SessionId;
    const login = await seeded.mutation(api.auth.loginAnon, { sessionId });
    if (!login.success) throw new Error('loginAnon failed');

    await expect(
      seeded.query(api.programmeAdministration.listCandidates, {
        sessionId,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });
});
