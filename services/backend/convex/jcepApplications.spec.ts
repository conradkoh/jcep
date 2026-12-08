import type { SessionId } from 'convex-helpers/server/sessions';
import { afterEach, describe, expect, test } from 'vitest';

import { loginAs } from '../test-utils/auth';
import { t } from '../test.setup';
import { api } from './_generated/api';

const application = {
  fullName: 'Tan Wei Ming',
  contactNumber: '+65 9123 4567',
  ageGroupChoice1: 'RK' as const,
  reasonForChoice1: 'I want to serve the Juniors.',
  acknowledgedMottoAndPledge: true,
};

const page = { numItems: 20, cursor: null };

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
    for (const row of await ctx.db.query('jcepApplications').collect()) {
      await ctx.db.delete('jcepApplications', row._id);
    }
  });
});

async function seedFullUser(sessionId: SessionId) {
  return t.run(async (ctx) => {
    const userId = await ctx.db.insert('users', {
      type: 'full',
      name: 'Full User',
      email: 'full@example.com',
      accessLevel: 'user',
    });
    await ctx.db.insert('sessions', {
      sessionId,
      userId,
      createdAt: Date.now(),
      authMethod: 'username_password',
    });
    return userId;
  });
}

describe('submitApplication creates or reuses a contact', () => {
  test('a signed-out submission creates an applicant contact', async () => {
    const result = await t.mutation(api.jcepApplications.submitApplication, application);
    expect(result.memberId).toBe('M00001');

    const stored = await t.run(async (ctx) => {
      const contact = await ctx.db.query('contacts').first();
      const roles = await ctx.db.query('contactRoles').collect();
      const app = await ctx.db.get('jcepApplications', result.applicationId);
      return { contact, roles, app };
    });
    expect(stored.contact?.displayName).toBe('Tan Wei Ming');
    expect(stored.contact?.phoneDisplay).toBe('+65 9123 4567');
    expect(stored.contact?.status).toBe('active');
    expect(stored.contact?.stage).toBe('applicant');
    expect(stored.contact?.userId).toBeUndefined();
    expect(stored.app?.contactId).toBe(stored.contact?._id);
    expect(stored.roles).toHaveLength(1);
    expect(stored.roles[0].role).toBe('applicant');
  });

  test('two identical signed-out submissions create one open duplicate pair', async () => {
    const first = await t.mutation(api.jcepApplications.submitApplication, application);
    const second = await t.mutation(api.jcepApplications.submitApplication, application);
    expect(first.memberId).toBe('M00001');
    expect(second.memberId).toBe('M00002');

    const suggestions = await t.run(async (ctx) => {
      return ctx.db
        .query('contactDuplicateSuggestions')
        .withIndex('by_status', (q) => q.eq('status', 'open'))
        .take(20);
    });
    expect(suggestions).toHaveLength(2);
    for (const suggestion of suggestions) {
      expect(suggestion.reasons).toContain('name');
      expect(suggestion.reasons).toContain('phone');
    }

    const contacts = await t.run(async (ctx) => ctx.db.query('contacts').collect());
    expect(contacts).toHaveLength(2);
    expect(contacts.every((contact) => contact.status !== 'merged')).toBe(true);
  });

  test('two concurrent submissions get one member ID each and advance the counter by two', async () => {
    // `convex-test` runs one top-level transaction at a time: its `TransactionManager.begin`
    // waits for the running function before the next one starts. These two calls are therefore
    // serialised, not interleaved. The spec proves the second allocation reads the committed
    // counter and that no member ID is reissued. It does not prove an optimistic-concurrency retry.
    const [first, second] = await Promise.all([
      t.mutation(api.jcepApplications.submitApplication, application),
      t.mutation(api.jcepApplications.submitApplication, application),
    ]);

    expect(first.memberId).not.toBe(second.memberId);
    expect([first.memberId, second.memberId].sort()).toEqual(['M00001', 'M00002']);

    const stored = await t.run(async (ctx) => {
      const counter = await ctx.db
        .query('contactMemberIdCounter')
        .withIndex('by_key', (q) => q.eq('key', 'member'))
        .first();
      const contacts = await ctx.db.query('contacts').collect();
      const applications = await ctx.db.query('jcepApplications').collect();
      return { counter, contacts, applications };
    });

    expect(stored.counter?.lastIssued).toBe(2);
    expect(stored.contacts.map((contact) => contact.memberId).sort()).toEqual(['M00001', 'M00002']);
    expect(stored.applications).toHaveLength(2);
    expect(new Set(stored.applications.map((row) => row.contactId)).size).toBe(2);
  });

  test('a signed-in full user without a contact gets one linked contact', async () => {
    const sessionId = 'full-user-session' as SessionId;
    const userId = await seedFullUser(sessionId);

    const first = await t.mutation(api.jcepApplications.submitApplication, {
      ...application,
      sessionId,
    });
    const second = await t.mutation(api.jcepApplications.submitApplication, {
      ...application,
      sessionId,
    });
    expect(first.memberId).toBe('M00001');
    expect(second.memberId).toBe('M00001');

    const stored = await t.run(async (ctx) => {
      const contacts = await ctx.db.query('contacts').collect();
      const roles = await ctx.db.query('contactRoles').collect();
      return { contacts, roles };
    });
    expect(stored.contacts).toHaveLength(1);
    expect(stored.contacts[0].userId).toBe(userId);
    expect(stored.roles).toHaveLength(1);
  });

  test('an anonymous session is treated as signed out', async () => {
    const { sessionId } = await loginAs();
    const result = await t.mutation(api.jcepApplications.submitApplication, {
      ...application,
      sessionId,
    });
    const contact = await t.run(async (ctx) => ctx.db.query('contacts').first());
    expect(contact?.userId).toBeUndefined();
    expect(result.memberId).toBe('M00001');
  });

  test('a contact rename does not change the submitted application', async () => {
    const result = await t.mutation(api.jcepApplications.submitApplication, application);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    await t.mutation(api.directory.contacts.updateContact, {
      sessionId,
      contact: result.memberId,
      displayName: 'Renamed Person',
    });

    const app = await t.run(async (ctx) => ctx.db.get('jcepApplications', result.applicationId));
    expect(app?.fullName).toBe('Tan Wei Ming');
    expect(app?.contactNumber).toBe('+65 9123 4567');
  });

  test('returns exactly success, applicationId, and memberId', async () => {
    const result = await t.mutation(api.jcepApplications.submitApplication, application);
    expect(Object.keys(result).sort()).toEqual(['applicationId', 'memberId', 'success']);
  });

  test('a contact number without digits still submits', async () => {
    const result = await t.mutation(api.jcepApplications.submitApplication, {
      ...application,
      contactNumber: 'n/a',
    });
    const contact = await t.run(async (ctx) => ctx.db.query('contacts').first());
    expect(contact?.phoneDisplay).toBeUndefined();
    expect(result.memberId).toBe('M00001');
  });

  test('a signed-out apply appears in the directory', async () => {
    const result = await t.mutation(api.jcepApplications.submitApplication, application);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });

    const list = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      search: result.memberId,
      paginationOpts: page,
    });
    expect(list.items.map((item) => item.memberId)).toContain('M00001');

    const record = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: result.memberId,
    });
    expect(record?.memberId).toBe('M00001');
    expect(record?.roles.map((role) => role.role)).toContain('applicant');
    expect(record?.applications.map((app) => app.applicationId)).toContain(result.applicationId);

    const audit = await t.query(api.directory.contacts.listContactAudit, {
      sessionId,
      contact: result.memberId,
      paginationOpts: page,
    });
    const actions = audit.page.map((entry) => entry.action);
    expect(actions).toContain('create');
    expect(actions).toContain('link_application');
    const link = audit.page.find((entry) => entry.action === 'link_application');
    expect(link?.actorKind).toBe('public_application');
    const create = audit.page.find((entry) => entry.action === 'create');
    expect(create?.actorKind).toBe('public_application');
  });
});

describe('application contact projection', () => {
  test('listApplications and getApplication add the contact projection only', async () => {
    const result = await t.mutation(api.jcepApplications.submitApplication, application);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });

    const stored = await t.run(async (ctx) => ctx.db.get('jcepApplications', result.applicationId));
    const contact = await t.run(async (ctx) => ctx.db.query('contacts').first());
    if (!stored || !contact) throw new Error('submission rows missing');

    const list = await t.query(api.jcepApplications.listApplications, { sessionId });
    const item = list.groupedByYear[stored.submissionYear]?.find(
      (row) => row._id === result.applicationId
    );
    expect(item?.contact).toEqual({
      contactId: contact._id,
      memberId: 'M00001',
      hasAccount: false,
      possibleDuplicate: false,
    });

    // Every pre-existing field keeps its stored value.
    expect(item?.submittedAt).toBe(stored.submittedAt);
    expect(item?.submissionYear).toBe(stored.submissionYear);
    expect(item?.fullName).toBe(stored.fullName);
    expect(item?.contactNumber).toBe(stored.contactNumber);
    expect(item?.ageGroupChoice1).toBe(stored.ageGroupChoice1);
    expect(item?.ageGroupChoice2).toBe(stored.ageGroupChoice2);
    expect(item?.reasonForChoice1).toBe(stored.reasonForChoice1);
    expect(item?.reasonForChoice2).toBe(stored.reasonForChoice2);
    expect(item?.acknowledgedMottoAndPledge).toBe(stored.acknowledgedMottoAndPledge);
    expect(item?.archivedAt).toBe(stored.archivedAt);

    const one = await t.query(api.jcepApplications.getApplication, {
      sessionId,
      applicationId: result.applicationId,
    });
    expect(one?.contact).toEqual(item?.contact);
    expect(one?.fullName).toBe(stored.fullName);
  });

  test('an application without a contact projects null', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const applicationId = await t.run(async (ctx) =>
      ctx.db.insert('jcepApplications', {
        submittedAt: Date.now(),
        submissionYear: 2026,
        fullName: 'No Contact',
        contactNumber: '+65 9000 0000',
        ageGroupChoice1: 'RK',
        reasonForChoice1: 'Service.',
        ageGroupChoice2: null,
        reasonForChoice2: null,
        acknowledgedMottoAndPledge: true,
      })
    );

    const list = await t.query(api.jcepApplications.listApplications, { sessionId });
    const item = list.groupedByYear[2026]?.find((row) => row._id === applicationId);
    expect(item?.contact).toBeNull();

    const one = await t.query(api.jcepApplications.getApplication, {
      sessionId,
      applicationId,
    });
    expect(one?.contact).toBeNull();
  });

  test('possibleDuplicate is true for two identical signed-out submissions', async () => {
    const first = await t.mutation(api.jcepApplications.submitApplication, application);
    const second = await t.mutation(api.jcepApplications.submitApplication, application);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });

    const list = await t.query(api.jcepApplications.listApplications, { sessionId });
    const items = list.groupedByYear[new Date().getFullYear()] ?? [];
    const firstItem = items.find((row) => row._id === first.applicationId);
    const secondItem = items.find((row) => row._id === second.applicationId);
    expect(firstItem?.contact?.possibleDuplicate).toBe(true);
    expect(secondItem?.contact?.possibleDuplicate).toBe(true);
  });

  test('hasAccount is true for a signed-in submission', async () => {
    const sessionId = 'projection-full-user' as SessionId;
    await seedFullUser(sessionId);

    const result = await t.mutation(api.jcepApplications.submitApplication, {
      ...application,
      sessionId,
    });
    const admin = await loginAs({ roleNames: ['jcep_admin'] });
    const list = await t.query(api.jcepApplications.listApplications, {
      sessionId: admin.sessionId,
    });
    const item = list.groupedByYear[new Date().getFullYear()]?.find(
      (row) => row._id === result.applicationId
    );
    expect(item?.contact).toMatchObject({ memberId: 'M00001', hasAccount: true });
  });
});
