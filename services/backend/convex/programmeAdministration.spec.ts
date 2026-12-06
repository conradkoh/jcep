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

describe('programme administration: candidate contacts', () => {
  test('create links one contact with the candidate role and a repeat writes nothing', async () => {
    const seeded = createReferenceTestConvex();
    await seedAuditedData(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';

    const input = {
      sessionId,
      candidateId: 'cand-050',
      fullName: 'Zoe Lim',
      birthYear: 2008,
    };
    const created = await seeded.mutation(api.programmeAdministration.createCandidate, input);
    expect(created).toEqual({ id: 'cand-050', fullName: 'Zoe Lim', birthYear: 2008, revision: 1 });

    const first = await seeded.run(async (ctx) => ({
      candidate: await ctx.db
        .query('programmeCandidates')
        .withIndex('by_candidate_id', (q) => q.eq('candidateId', 'cand-050'))
        .first(),
      contacts: await ctx.db.query('contacts').collect(),
      roles: await ctx.db.query('contactRoles').collect(),
      audits: await ctx.db.query('contactAuditEntries').collect(),
    }));
    expect(first.contacts).toHaveLength(1);
    const contact = first.contacts[0];
    expect(contact.memberId).toBe('M00001');
    expect(contact.displayName).toBe('Zoe Lim');
    expect(contact.birthYear).toBe(2008);
    expect(contact.stage).toBe('candidate');
    expect(first.candidate?.contactId).toBe(contact._id);
    expect(first.roles).toHaveLength(1);
    expect(first.roles[0].role).toBe('candidate');
    expect(first.roles[0].source).toBe('candidate');
    expect(first.roles[0].sourceRef).toBe('cand-050');
    // One `create` entry carries the initial role; the repeat writes no extra entry.
    expect(first.audits.map((entry) => entry.action)).toEqual(['create']);

    const repeated = await seeded.mutation(api.programmeAdministration.createCandidate, input);
    expect(repeated).toEqual(created);
    const second = await seeded.run(async (ctx) => ({
      contacts: await ctx.db.query('contacts').collect(),
      audits: await ctx.db.query('contactAuditEntries').collect(),
    }));
    expect(second.contacts).toHaveLength(1);
    expect(second.audits).toHaveLength(1);
  });

  test('rename and birth year change sync the contact with one audit entry', async () => {
    const seeded = createReferenceTestConvex();
    await seedAuditedData(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';

    await seeded.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      candidateId: 'cand-051',
      fullName: 'Zoe Lim',
      birthYear: 2008,
    });

    const updated = await seeded.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      candidateId: 'cand-051',
      expectedRevision: 1,
      fullName: 'Zoe Lim Updated',
      birthYear: 2007,
    });
    expect(updated).toEqual({
      id: 'cand-051',
      fullName: 'Zoe Lim Updated',
      birthYear: 2007,
      revision: 2,
    });

    const state = await seeded.run(async (ctx) => {
      const contacts = await ctx.db.query('contacts').collect();
      const audits = await ctx.db.query('contactAuditEntries').collect();
      return { contact: contacts[0], audits };
    });
    expect(state.contact?.displayName).toBe('Zoe Lim Updated');
    expect(state.contact?.nameKey).toBe('zoe lim updated');
    expect(state.contact?.birthYear).toBe(2007);
    const syncs = state.audits.filter((entry) => entry.action === 'candidate_sync');
    expect(syncs).toHaveLength(1);
    expect(syncs[0].changes).toEqual([
      { field: 'displayName', before: 'Zoe Lim', after: 'Zoe Lim Updated' },
      { field: 'birthYear', before: 2008, after: 2007 },
    ]);

    // Identical values at the expected revision return early and write no audit entry.
    const same = await seeded.mutation(api.programmeAdministration.updateCandidate, {
      sessionId,
      candidateId: 'cand-051',
      expectedRevision: 2,
      fullName: 'Zoe Lim Updated',
      birthYear: 2007,
    });
    expect(same).toEqual(updated);
    const auditsAfter = await seeded.run(async (ctx) =>
      ctx.db.query('contactAuditEntries').collect()
    );
    expect(auditsAfter.filter((entry) => entry.action === 'candidate_sync')).toHaveLength(1);
  });

  test('delete ends the candidate role and keeps the contact and its history', async () => {
    const seeded = createReferenceTestConvex();
    await seedAuditedData(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';

    await seeded.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      candidateId: 'cand-052',
      fullName: 'Zoe Lim',
      birthYear: 2008,
    });
    const deleted = await seeded.mutation(api.programmeAdministration.deleteCandidate, {
      sessionId,
      candidateId: 'cand-052',
      expectedRevision: 1,
    });
    expect(deleted).toEqual({ id: 'cand-052', deleted: true, revision: 2 });

    const state = await seeded.run(async (ctx) => ({
      contacts: await ctx.db.query('contacts').collect(),
      roles: await ctx.db.query('contactRoles').collect(),
      audits: await ctx.db.query('contactAuditEntries').collect(),
    }));
    expect(state.contacts).toHaveLength(1);
    expect(state.contacts[0].stage).toBe('candidate');
    expect(state.roles).toHaveLength(1);
    expect(state.roles[0].role).toBe('candidate');
    expect(state.roles[0].endedAt).toBeTypeOf('number');
    expect(state.audits.map((entry) => entry.action)).toEqual(['create', 'role_end']);
  });

  test('list and get rows carry the linked member ID and null for unlinked rows', async () => {
    const seeded = createReferenceTestConvex();
    await seedAuditedData(seeded);
    const { sessionId } = await loginAsAdmin(seeded);
    process.env[WRITES_ENV] = 'true';

    await seeded.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      candidateId: 'cand-053',
      fullName: 'Zoe Lim',
      birthYear: 2008,
    });

    const linked = await seeded.query(api.programmeAdministration.getCandidate, {
      sessionId,
      id: 'cand-053',
    });
    expect(linked).toEqual({
      id: 'cand-053',
      fullName: 'Zoe Lim',
      birthYear: 2008,
      revision: 1,
      memberId: 'M00001',
    });

    const unlinked = await seeded.query(api.programmeAdministration.getCandidate, {
      sessionId,
      id: 'cand-008',
    });
    expect(unlinked?.memberId).toBeNull();

    const page = await listProjected(seeded, sessionId, 2027);
    const linkedRow = page.items.find((row) => row.id === 'cand-053');
    expect(linkedRow?.memberId).toBe('M00001');
    expect(page.items.filter((row) => row.memberId === null).length).toBeGreaterThan(0);
  });
});
