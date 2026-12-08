import type { SessionId } from 'convex-helpers/server/sessions';
import { afterEach, describe, expect, test } from 'vitest';

import { loginAs } from '../../test-utils/auth';
import { t } from '../../test.setup';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';

const admin = () => loginAs({ roleNames: ['jcep_admin'] });

/** The shared `t` instance keeps rows between tests; clear every table this file touches. */
afterEach(async () => {
  await t.run(async (ctx) => {
    for (const row of await ctx.db.query('contactAuditEntries').collect()) {
      await ctx.db.delete('contactAuditEntries', row._id);
    }
    for (const row of await ctx.db.query('contactDuplicateSuggestions').collect()) {
      await ctx.db.delete('contactDuplicateSuggestions', row._id);
    }
    for (const row of await ctx.db.query('contactRoles').collect()) {
      await ctx.db.delete('contactRoles', row._id);
    }
    for (const row of await ctx.db.query('contacts').collect()) {
      await ctx.db.delete('contacts', row._id);
    }
    for (const row of await ctx.db.query('contactMemberIdCounter').collect()) {
      await ctx.db.delete('contactMemberIdCounter', row._id);
    }
    for (const row of await ctx.db.query('contactRotationHistory').collect()) {
      await ctx.db.delete('contactRotationHistory', row._id);
    }
    for (const row of await ctx.db.query('rotationParticipants').collect()) {
      await ctx.db.delete('rotationParticipants', row._id);
    }
    for (const row of await ctx.db.query('rotations').collect()) {
      await ctx.db.delete('rotations', row._id);
    }
    for (const row of await ctx.db.query('reviewForms').collect()) {
      await ctx.db.delete('reviewForms', row._id);
    }
    for (const row of await ctx.db.query('jcepApplications').collect()) {
      await ctx.db.delete('jcepApplications', row._id);
    }
    for (const row of await ctx.db.query('sessions').collect()) {
      await ctx.db.delete('sessions', row._id);
    }
    for (const row of await ctx.db.query('users').collect()) {
      await ctx.db.delete('users', row._id);
    }
  });
});

async function createFullUser(name: string, email: string): Promise<Id<'users'>> {
  return await t.run((ctx) => ctx.db.insert('users', { type: 'full', name, email }));
}

async function createAnonymousUser(name: string): Promise<Id<'users'>> {
  return await t.run((ctx) => ctx.db.insert('users', { type: 'anonymous', name }));
}

/** A signed-in session for an existing user, without creating a new account. */
async function createSessionFor(userId: Id<'users'>): Promise<SessionId> {
  const sessionId = `sess-${Math.random().toString(36).slice(2)}` as SessionId;
  await t.run((ctx) => ctx.db.insert('sessions', { sessionId, userId, createdAt: Date.now() }));
  return sessionId;
}

async function auditRows(contactId: Id<'contacts'>) {
  return await t.run((ctx) =>
    ctx.db
      .query('contactAuditEntries')
      .withIndex('by_contact_at', (q) => q.eq('contactId', contactId))
      .take(50)
  );
}

interface FormSeed {
  createdBy: Id<'users'>;
  rotationYear: number;
  rotationNumber: number;
  status?: 'not_started' | 'in_progress' | 'complete' | 'submitted';
  jcContactId?: Id<'contacts'>;
  buddyContactId?: Id<'contacts'>;
  archivedAt?: number | null;
}

/** A complete valid form row, with the contact links under test. */
async function insertForm(seed: FormSeed): Promise<Id<'reviewForms'>> {
  return await t.run((ctx) =>
    ctx.db.insert('reviewForms', {
      schemaVersion: 1,
      buddyAccessToken: `buddy-${Math.random()}`,
      jcAccessToken: `jc-${Math.random()}`,
      tokenExpiresAt: null,
      buddyResponsesVisibleToJC: false,
      jcResponsesVisibleToBuddy: false,
      visibilityChangedAt: null,
      visibilityChangedBy: null,
      rotationYear: seed.rotationYear,
      rotationNumber: seed.rotationNumber,
      buddyUserId: null,
      buddyName: 'Buddy Name',
      juniorCommanderUserId: null,
      juniorCommanderName: 'JC Name',
      juniorCommanderContactId: seed.jcContactId,
      buddyContactId: seed.buddyContactId,
      ageGroup: 'RK',
      evaluationDate: 1,
      nextRotationPreference: null,
      buddyEvaluation: null,
      jcReflection: null,
      jcFeedback: null,
      status: seed.status ?? 'not_started',
      submittedAt: null,
      submittedBy: null,
      createdBy: seed.createdBy,
      archivedAt: seed.archivedAt ?? null,
    })
  );
}

describe('account lookup, link, and unlink', () => {
  test('links an account to a contact and writes exactly one audit row', async () => {
    const { sessionId, userId: adminId } = await admin();
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Link Target',
    });
    const user = await createFullUser('Linked Person', 'linked@example.com');

    const result = await t.mutation(api.directory.accounts.linkAccount, {
      sessionId,
      contact: contact.memberId,
      userId: user,
    });
    expect(result).toEqual({ contactId: contact.contactId, userId: user });

    const stored = await t.run((ctx) => ctx.db.get('contacts', contact.contactId));
    expect(stored?.userId).toBe(user);

    const audits = (await auditRows(contact.contactId)).filter(
      (row) => row.action === 'link_account'
    );
    expect(audits).toHaveLength(1);
    expect(audits[0].actorKind).toBe('user');
    expect(audits[0].actorUserId).toBe(adminId);
    expect(audits[0].relatedId).toBe(String(user));
    expect(audits[0].changes).toEqual([{ field: 'userId', before: null, after: user }]);
  });

  test('relinking the same pair is a no-op and writes no new audit row', async () => {
    const { sessionId } = await admin();
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Relink Target',
    });
    const user = await createFullUser('Relink Person', 'relink@example.com');

    const first = await t.mutation(api.directory.accounts.linkAccount, {
      sessionId,
      contact: contact.memberId,
      userId: user,
    });
    const second = await t.mutation(api.directory.accounts.linkAccount, {
      sessionId,
      contact: contact.memberId,
      userId: user,
    });
    expect(second).toEqual(first);

    const audits = (await auditRows(contact.contactId)).filter(
      (row) => row.action === 'link_account'
    );
    expect(audits).toHaveLength(1);
  });

  test('refuses an account already linked to another contact', async () => {
    const { sessionId } = await admin();
    const first = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'First Holder',
    });
    const second = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Second Holder',
    });
    const user = await createFullUser('One Account', 'one@example.com');
    await t.mutation(api.directory.accounts.linkAccount, {
      sessionId,
      contact: first.memberId,
      userId: user,
    });
    const firstAuditsBefore = await auditRows(first.contactId);
    const secondAuditsBefore = await auditRows(second.contactId);

    await expect(
      t.mutation(api.directory.accounts.linkAccount, {
        sessionId,
        contact: second.memberId,
        userId: user,
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT', currentMemberId: first.memberId } });

    const storedSecond = await t.run((ctx) => ctx.db.get('contacts', second.contactId));
    expect(storedSecond?.userId).toBeUndefined();
    expect(await auditRows(first.contactId)).toEqual(firstAuditsBefore);
    expect(await auditRows(second.contactId)).toEqual(secondAuditsBefore);
  });

  test('refuses a contact that already has another account', async () => {
    const { sessionId } = await admin();
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Already Linked Contact',
    });
    const firstUser = await createFullUser('First Account', 'first@example.com');
    const secondUser = await createFullUser('Second Account', 'second@example.com');
    await t.mutation(api.directory.accounts.linkAccount, {
      sessionId,
      contact: contact.memberId,
      userId: firstUser,
    });
    const auditsBefore = await auditRows(contact.contactId);

    await expect(
      t.mutation(api.directory.accounts.linkAccount, {
        sessionId,
        contact: contact.memberId,
        userId: secondUser,
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT', currentUserId: firstUser } });

    const stored = await t.run((ctx) => ctx.db.get('contacts', contact.contactId));
    expect(stored?.userId).toBe(firstUser);
    expect(await auditRows(contact.contactId)).toEqual(auditsBefore);
  });

  test('refuses a merged contact and a non-full account with INVALID_INPUT', async () => {
    const { sessionId } = await admin();
    const merged = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Merged Contact',
    });
    await t.run((ctx) => ctx.db.patch('contacts', merged.contactId, { status: 'merged' }));
    const user = await createFullUser('Merged Target', 'merged@example.com');

    await expect(
      t.mutation(api.directory.accounts.linkAccount, {
        sessionId,
        contact: merged.memberId,
        userId: user,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });

    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Anonymous Target',
    });
    const anonymous = await createAnonymousUser('Anonymous Account');
    await expect(
      t.mutation(api.directory.accounts.linkAccount, {
        sessionId,
        contact: contact.memberId,
        userId: anonymous,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });

    const stored = await t.run((ctx) => ctx.db.get('contacts', contact.contactId));
    expect(stored?.userId).toBeUndefined();
    expect((await auditRows(contact.contactId)).filter((r) => r.action === 'link_account')).toEqual(
      []
    );
  });

  test('unlink clears the link, keeps every record, and writes one audit row', async () => {
    const { sessionId, userId: adminId } = await admin();
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Unlink Target',
      phone: '+65 9123 4567',
      email: 'unlink@example.com',
    });
    const user = await createFullUser('Unlink Person', 'unlink-user@example.com');
    await t.mutation(api.directory.accounts.linkAccount, {
      sessionId,
      contact: contact.memberId,
      userId: user,
    });

    const now = Date.now();
    const { rotationId, participantId } = await t.run(async (ctx) => {
      const rotationId = await ctx.db.insert('rotations', {
        rotationYear: 2026,
        rotationQuarter: 1,
        evaluationDate: now,
        createdAt: now,
        createdBy: adminId,
      });
      const participantId = await ctx.db.insert('rotationParticipants', {
        rotationId,
        fullName: 'Unlink Target',
        ageGroup: 'RK',
        addedAt: now,
        addedBy: adminId,
      });
      await ctx.db.insert('contactRoles', {
        contactId: contact.contactId,
        role: 'junior_commander',
        startedAt: now,
        source: 'promotion',
      });
      await ctx.db.insert('contactRotationHistory', {
        contactId: contact.contactId,
        rotationId,
        participantId,
        rotationYear: 2026,
        rotationSlot: 1,
        ageGroup: 'RK',
        startedAt: now,
        startedBy: adminId,
      });
      return { rotationId, participantId };
    });
    const formId = await insertForm({
      createdBy: adminId,
      rotationYear: 2026,
      rotationNumber: 1,
      jcContactId: contact.contactId,
    });

    const result = await t.mutation(api.directory.accounts.unlinkAccount, {
      sessionId,
      contact: contact.memberId,
    });
    expect(result).toEqual({ contactId: contact.contactId });

    const stored = await t.run((ctx) => ctx.db.get('contacts', contact.contactId));
    expect(stored?.userId).toBeUndefined();
    expect(stored?.phoneDisplay).toBe('+65 9123 4567');
    expect(stored?.email).toBe('unlink@example.com');
    expect(
      await t.run((ctx) =>
        ctx.db
          .query('contactRoles')
          .withIndex('by_contact_role', (q) => q.eq('contactId', contact.contactId))
          .take(10)
      )
    ).toHaveLength(1);
    expect(
      await t.run((ctx) =>
        ctx.db
          .query('contactRotationHistory')
          .withIndex('by_contact_started', (q) => q.eq('contactId', contact.contactId))
          .take(10)
      )
    ).toHaveLength(1);
    expect(await t.run((ctx) => ctx.db.get('reviewForms', formId))).not.toBeNull();
    expect(await t.run((ctx) => ctx.db.get('rotations', rotationId))).not.toBeNull();
    expect(await t.run((ctx) => ctx.db.get('rotationParticipants', participantId))).not.toBeNull();

    const unlinkAudits = (await auditRows(contact.contactId)).filter(
      (row) => row.action === 'unlink_account'
    );
    expect(unlinkAudits).toHaveLength(1);
    expect(unlinkAudits[0].relatedId).toBe(String(user));
    expect(unlinkAudits[0].changes).toEqual([{ field: 'userId', before: user, after: null }]);

    const second = await t.mutation(api.directory.accounts.unlinkAccount, {
      sessionId,
      contact: contact.memberId,
    });
    expect(second).toEqual({ contactId: contact.contactId });
    const afterSecond = (await auditRows(contact.contactId)).filter(
      (row) => row.action === 'unlink_account'
    );
    expect(afterSecond).toHaveLength(1);
  });

  test('lookup returns only the four safe fields and works for a directory admin', async () => {
    const { sessionId } = await admin();
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Lookup Contact',
    });
    const linked = await createFullUser('Lookup Person', 'lookup@example.com');
    const unlinked = await createFullUser('Other Person', 'other@example.com');
    await t.mutation(api.directory.accounts.linkAccount, {
      sessionId,
      contact: contact.memberId,
      userId: linked,
    });

    const byEmail = await t.query(api.directory.accounts.searchAccountsForLinking, {
      sessionId,
      term: 'lookup@example.com',
    });
    expect(byEmail).toHaveLength(1);
    expect(Object.keys(byEmail[0]).sort()).toEqual(
      ['email', 'linkedMemberId', 'name', 'userId'].sort()
    );
    expect(byEmail[0]).toEqual({
      userId: linked,
      name: 'Lookup Person',
      email: 'lookup@example.com',
      linkedMemberId: contact.memberId,
    });

    const byUpperCaseEmail = await t.query(api.directory.accounts.searchAccountsForLinking, {
      sessionId,
      term: 'LOOKUP@EXAMPLE.COM',
    });
    expect(byUpperCaseEmail.map((row) => row.userId)).toEqual([linked]);

    const unlinkedRows = await t.query(api.directory.accounts.searchAccountsForLinking, {
      sessionId,
      term: 'other@example.com',
    });
    expect(unlinkedRows).toHaveLength(1);
    expect(unlinkedRows[0]).toMatchObject({ userId: unlinked, linkedMemberId: null });

    const byName = await t.query(api.directory.accounts.searchAccountsForLinking, {
      sessionId,
      term: 'Lookup',
    });
    expect(byName.map((row) => row.userId)).toContain(linked);
    expect(byName.find((row) => row.userId === linked)?.linkedMemberId).toBe(contact.memberId);

    const blank = await t.query(api.directory.accounts.searchAccountsForLinking, {
      sessionId,
      term: '   ',
    });
    expect(blank).toEqual([]);
  });

  test('rejects a plain user with FORBIDDEN', async () => {
    const { sessionId } = await loginAs({ roleNames: [] });
    const user = await createFullUser('Permission Target', 'permission@example.com');
    for (const call of [
      () =>
        t.query(api.directory.accounts.searchAccountsForLinking, {
          sessionId,
          term: 'anything',
        }),
      () =>
        t.mutation(api.directory.accounts.linkAccount, {
          sessionId,
          contact: 'M00001',
          userId: user,
        }),
      () =>
        t.mutation(api.directory.accounts.unlinkAccount, {
          sessionId,
          contact: 'M00001',
        }),
    ]) {
      await expect(call()).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    }
  });
});

describe('self record', () => {
  test('returns only the signed-in person data and drops archived forms', async () => {
    const { sessionId: adminSession, userId: adminId } = await admin();
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId: adminSession,
      displayName: 'Self Record Owner',
      phone: '+65 9123 4567',
      email: 'self@example.com',
    });
    await t.mutation(api.directory.contacts.promoteContact, {
      sessionId: adminSession,
      contact: contact.memberId,
    });
    const user = await createFullUser('Self Record Owner', 'self-login@example.com');
    await t.mutation(api.directory.accounts.linkAccount, {
      sessionId: adminSession,
      contact: contact.memberId,
      userId: user,
    });

    const otherContact = await t.mutation(api.directory.contacts.createContact, {
      sessionId: adminSession,
      displayName: 'Other Person',
    });

    const now = Date.now();
    await t.run(async (ctx) => {
      const rotationId = await ctx.db.insert('rotations', {
        rotationYear: 2025,
        rotationQuarter: 2,
        evaluationDate: now,
        createdAt: now,
        createdBy: adminId,
      });
      const participantId = await ctx.db.insert('rotationParticipants', {
        rotationId,
        fullName: 'Self Record Owner',
        ageGroup: 'DR',
        addedAt: now,
        addedBy: adminId,
      });
      await ctx.db.insert('contactRotationHistory', {
        contactId: contact.contactId,
        rotationId,
        participantId,
        rotationYear: 2025,
        rotationSlot: 2,
        ageGroup: 'DR',
        startedAt: now,
        startedBy: adminId,
      });
    });

    const jcForm = await insertForm({
      createdBy: adminId,
      rotationYear: 2025,
      rotationNumber: 2,
      status: 'submitted',
      jcContactId: contact.contactId,
    });
    const buddyForm = await insertForm({
      createdBy: adminId,
      rotationYear: 2026,
      rotationNumber: 1,
      status: 'in_progress',
      buddyContactId: contact.contactId,
    });
    await insertForm({
      createdBy: adminId,
      rotationYear: 2024,
      rotationNumber: 1,
      jcContactId: contact.contactId,
      archivedAt: now,
    });
    await insertForm({
      createdBy: adminId,
      rotationYear: 2026,
      rotationNumber: 2,
      jcContactId: otherContact.contactId,
    });

    const userSession = await createSessionFor(user);
    const record = await t.query(api.directory.accounts.getMyContactRecord, {
      sessionId: userSession,
    });

    expect(record).not.toBeNull();
    expect(record?.memberId).toBe(contact.memberId);
    expect(record?.displayName).toBe('Self Record Owner');
    expect(record?.stage).toBe('commander');
    expect(record?.roles).toEqual([expect.objectContaining({ role: 'commander', endedAt: null })]);
    expect(record?.rotations).toEqual([
      expect.objectContaining({
        rotationYear: 2025,
        rotationSlot: 2,
        ageGroup: 'DR',
        endedAt: null,
      }),
    ]);
    expect(record?.reviewForms).toHaveLength(2);
    expect(record?.reviewForms).toEqual(
      expect.arrayContaining([
        { formId: jcForm, rotationYear: 2025, rotationNumber: 2, status: 'submitted', role: 'jc' },
        {
          formId: buddyForm,
          rotationYear: 2026,
          rotationNumber: 1,
          status: 'in_progress',
          role: 'buddy',
        },
      ])
    );

    expect(Object.keys(record ?? {}).sort()).toEqual(
      ['displayName', 'memberId', 'reviewForms', 'roles', 'rotations', 'stage'].sort()
    );
    const serialized = JSON.stringify(record);
    expect(serialized).not.toContain('+65 9123 4567');
    expect(serialized).not.toContain('self@example.com');
  });

  test('returns null for a signed-in user with no linked contact', async () => {
    const { sessionId } = await loginAs({ roleNames: [] });
    const record = await t.query(api.directory.accounts.getMyContactRecord, { sessionId });
    expect(record).toBeNull();
  });

  test('e2e: create, link, self record, admin record agree', async () => {
    const { sessionId: adminSession } = await admin();
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId: adminSession,
      displayName: 'End To End Person',
      phone: '+65 9000 1111',
      email: 'e2e-contact@example.com',
    });
    const user = await createFullUser('End To End Person', 'e2e-account@example.com');
    await t.mutation(api.directory.accounts.linkAccount, {
      sessionId: adminSession,
      contact: contact.memberId,
      userId: user,
    });
    const formId = await insertForm({
      createdBy: user,
      rotationYear: 2026,
      rotationNumber: 3,
      status: 'complete',
      jcContactId: contact.contactId,
    });

    const userSession = await createSessionFor(user);
    const self = await t.query(api.directory.accounts.getMyContactRecord, {
      sessionId: userSession,
    });
    const adminRecord = await t.query(api.directory.contacts.getContactRecord, {
      sessionId: adminSession,
      contact: contact.memberId,
    });

    expect(adminRecord?.account).toEqual({
      userId: user,
      name: 'End To End Person',
      email: 'e2e-account@example.com',
    });
    expect(self?.reviewForms).toHaveLength(1);
    expect(adminRecord?.reviewForms).toHaveLength(1);
    const selfForm = self?.reviewForms[0];
    const adminForm = adminRecord?.reviewForms[0];
    expect(selfForm?.formId).toBe(formId);
    expect(adminForm?.formId).toBe(formId);
    expect(selfForm?.role).toBe(adminForm?.role);
    expect(selfForm?.status).toBe(adminForm?.status);
  });
});
