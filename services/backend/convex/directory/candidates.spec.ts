import type { SessionId } from 'convex-helpers/server/sessions';
import { afterEach, describe, expect, test } from 'vitest';

import { loginAs } from '../../test-utils/auth';
import { t } from '../../test.setup';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';

const page = { numItems: 20, cursor: null };
const LEGACY_TABLES = [
  'programmeCandidates',
  'programmeCandidateMemberships',
  'programmeCandidateBatches',
  'programmeCandidateIdCounter',
] as const;

async function admin(): Promise<{ sessionId: SessionId }> {
  return await loginAs({ roleNames: ['jcep_admin'] });
}

async function legacySnapshot(): Promise<string> {
  return await t.run(async (ctx) => {
    const snapshot: Record<string, unknown> = {};
    for (const table of LEGACY_TABLES) snapshot[table] = await ctx.db.query(table).collect();
    return JSON.stringify(snapshot);
  });
}

async function tagsOf(
  contactId: Id<'contacts'>
): Promise<{ value: string; endedAt: number | null }[]> {
  return await t.run(async (ctx) =>
    (
      await ctx.db
        .query('contactTags')
        .withIndex('by_contact_active', (q) => q.eq('contactId', contactId))
        .collect()
    ).map((row) => ({ value: row.value, endedAt: row.endedAt ?? null }))
  );
}

afterEach(async () => {
  await t.run(async (ctx) => {
    for (const table of [
      'contactTags',
      'contactDuplicateSuggestions',
      'contactAuditEntries',
      'contactRoles',
      'contacts',
      'contactMemberIdCounter',
      ...LEGACY_TABLES,
    ] as const) {
      for (const row of await ctx.db.query(table).collect()) {
        await ctx.db.delete(table, row._id);
      }
    }
  });
});

describe('contact-based programme candidates', () => {
  test('creates a contact, a role and a tag without touching legacy tables', async () => {
    const { sessionId } = await admin();
    const before = await legacySnapshot();
    const created = await t.mutation(api.directory.candidates.createCandidate, {
      sessionId,
      fullName: 'Zoe Lim',
      birthYear: 2008,
      batchYears: [2027],
    });
    expect(created.createdContact).toBe(true);
    expect(created.memberId).toBe('M00001');
    expect(created.batchYears).toEqual([2027]);

    const roles = await t.run(async (ctx) =>
      ctx.db
        .query('contactRoles')
        .withIndex('by_contact_role', (q) =>
          q.eq('contactId', created.contactId).eq('role', 'candidate')
        )
        .collect()
    );
    expect(roles.filter((row) => row.endedAt === undefined)).toHaveLength(1);
    expect(await tagsOf(created.contactId)).toEqual([{ value: '2027', endedAt: null }]);
    expect(await legacySnapshot()).toBe(before);
    expect(created.memberId).not.toMatch(/^cand-/);
  });

  test('adds the role and tags to an existing member', async () => {
    const { sessionId } = await admin();
    const existing = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Existing Person',
    });
    const created = await t.mutation(api.directory.candidates.createCandidate, {
      sessionId,
      memberId: existing.memberId,
      batchYears: [2028],
    });
    expect(created.createdContact).toBe(false);
    expect(created.memberId).toBe(existing.memberId);
    expect(created.batchYears).toEqual([2028]);
    expect(await t.run(async (ctx) => (await ctx.db.query('contacts').collect()).length)).toBe(1);
    await expect(
      t.mutation(api.directory.candidates.createCandidate, {
        sessionId,
        memberId: existing.memberId,
        fullName: 'Extra Name',
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('creates a candidate with the role and no batch', async () => {
    const { sessionId } = await admin();
    const created = await t.mutation(api.directory.candidates.createCandidate, {
      sessionId,
      fullName: 'No Batch',
      birthYear: 2010,
      batchYears: [],
    });
    expect(created.batchYears).toEqual([]);
    expect(await tagsOf(created.contactId)).toEqual([]);
  });

  test('lists candidates by batch and orders birth year descending', async () => {
    const { sessionId } = await admin();
    const older = await t.mutation(api.directory.candidates.createCandidate, {
      sessionId,
      fullName: 'Older Person',
      birthYear: 2000,
      batchYears: [2027, 2028],
    });
    const younger = await t.mutation(api.directory.candidates.createCandidate, {
      sessionId,
      fullName: 'Younger Person',
      birthYear: 2010,
      batchYears: [2028],
    });
    const none = await t.mutation(api.directory.candidates.createCandidate, {
      sessionId,
      fullName: 'No Year Person',
      birthYear: 2005,
      batchYears: [],
    });

    const all = await t.query(api.directory.candidates.listCandidates, {
      sessionId,
      paginationOpts: page,
    });
    expect(all.items.map((row) => row.memberId)).toEqual([
      younger.memberId,
      none.memberId,
      older.memberId,
    ]);
    expect(all.items[2]?.batchYears).toEqual([2027, 2028]);

    const byYear = await t.query(api.directory.candidates.listCandidates, {
      sessionId,
      batchYear: 2027,
      paginationOpts: page,
    });
    expect(byYear.items.map((row) => row.memberId)).toEqual([older.memberId]);

    await t.mutation(api.directory.candidates.updateCandidate, {
      sessionId,
      member: older.memberId,
      batchYears: [2028],
    });
    const afterRemove = await t.query(api.directory.candidates.listCandidates, {
      sessionId,
      batchYear: 2027,
      paginationOpts: page,
    });
    expect(afterRemove.items).toEqual([]);
    const union = await t.query(api.directory.candidates.listCandidates, {
      sessionId,
      batchYear: 2028,
      paginationOpts: page,
    });
    expect(union.items).toHaveLength(2);
    expect(none.memberId).not.toBe(older.memberId);
  });

  test('accepts a batch year to 9999 in create and list and refuses 999 or 10000', async () => {
    const { sessionId } = await admin();
    const created = await t.mutation(api.directory.candidates.createCandidate, {
      sessionId,
      fullName: 'Future Batch',
      birthYear: 2005,
      batchYears: [2500],
    });
    expect(created.batchYears).toEqual([2500]);

    const listed = await t.query(api.directory.candidates.listCandidates, {
      sessionId,
      batchYear: 2500,
      paginationOpts: page,
    });
    expect(listed.items.map((row) => row.memberId)).toEqual([created.memberId]);

    for (const year of [999, 10000]) {
      await expect(
        t.query(api.directory.candidates.listCandidates, {
          sessionId,
          batchYear: year,
          paginationOpts: page,
        })
      ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
      await expect(
        t.mutation(api.directory.candidates.createCandidate, {
          sessionId,
          fullName: 'Bad Batch',
          birthYear: 2005,
          batchYears: [year],
        })
      ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    }

    await expect(
      t.mutation(api.directory.candidates.createCandidate, {
        sessionId,
        fullName: 'Birth Year Too Late',
        birthYear: 2500,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('updates identity and replaces tags, keeping removed rows', async () => {
    const { sessionId } = await admin();
    const created = await t.mutation(api.directory.candidates.createCandidate, {
      sessionId,
      fullName: 'Original Name',
      birthYear: 2008,
      batchYears: [2027],
    });
    const beforeAudit = await t.run(async (ctx) =>
      ctx.db
        .query('contactAuditEntries')
        .withIndex('by_contact_at', (q) => q.eq('contactId', created.contactId))
        .collect()
    );
    const updated = await t.mutation(api.directory.candidates.updateCandidate, {
      sessionId,
      member: created.memberId,
      fullName: 'New Name',
      birthYear: 2009,
      batchYears: [2028],
    });
    expect(updated.fullName).toBe('New Name');
    expect(updated.birthYear).toBe(2009);
    expect(updated.batchYears).toEqual([2028]);
    const tags = await tagsOf(created.contactId);
    expect(tags).toEqual([
      { value: '2028', endedAt: null },
      { value: '2027', endedAt: expect.any(Number) },
    ]);
    const afterAudit = await t.run(async (ctx) =>
      ctx.db
        .query('contactAuditEntries')
        .withIndex('by_contact_at', (q) => q.eq('contactId', created.contactId))
        .collect()
    );
    expect(afterAudit.length - beforeAudit.length).toBe(3);
    expect(afterAudit.filter((row) => row.action === 'update')).toHaveLength(1);

    const cleared = await t.mutation(api.directory.candidates.updateCandidate, {
      sessionId,
      member: created.memberId,
      batchYears: [],
    });
    expect(cleared.batchYears).toEqual([]);
    const noop = await t.mutation(api.directory.candidates.updateCandidate, {
      sessionId,
      member: created.memberId,
    });
    expect(noop.batchYears).toEqual([]);
  });

  test('refuses a non-candidate and a legacy candidate id', async () => {
    const { sessionId } = await admin();
    const plain = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Plain Person',
    });
    await expect(
      t.mutation(api.directory.candidates.updateCandidate, {
        sessionId,
        member: plain.memberId,
        fullName: 'Changed',
      })
    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND' } });
    await expect(
      t.mutation(api.directory.candidates.deleteCandidate, { sessionId, member: 'cand-032' })
    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND' } });
  });

  test('ends the candidate role and keeps the tags and the contact', async () => {
    const { sessionId } = await admin();
    const before = await legacySnapshot();
    const created = await t.mutation(api.directory.candidates.createCandidate, {
      sessionId,
      fullName: 'Delete Me',
      birthYear: 2007,
      batchYears: [2027],
    });
    const first = await t.mutation(api.directory.candidates.deleteCandidate, {
      sessionId,
      member: created.memberId,
    });
    const second = await t.mutation(api.directory.candidates.deleteCandidate, {
      sessionId,
      member: created.memberId,
    });
    expect(first.roleEnded).toBe(true);
    expect(second.roleEnded).toBe(false);
    expect(await tagsOf(created.contactId)).toEqual([{ value: '2027', endedAt: null }]);
    expect(await t.run((ctx) => ctx.db.get('contacts', created.contactId))).not.toBeNull();
    expect(
      await t.query(api.directory.candidates.listCandidates, {
        sessionId,
        paginationOpts: page,
      })
    ).toMatchObject({ items: [] });
    expect(await legacySnapshot()).toBe(before);
  });

  test('refuses every function for a user without directory:manage', async () => {
    const { sessionId } = await loginAs({ roleNames: ['user'] });
    await expect(
      t.query(api.directory.candidates.listCandidates, { sessionId, paginationOpts: page })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.mutation(api.directory.candidates.createCandidate, {
        sessionId,
        fullName: 'Denied',
        birthYear: 2000,
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.mutation(api.directory.candidates.updateCandidate, {
        sessionId,
        member: 'M00001',
        fullName: 'Denied',
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.mutation(api.directory.candidates.deleteCandidate, { sessionId, member: 'M00001' })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });
});
