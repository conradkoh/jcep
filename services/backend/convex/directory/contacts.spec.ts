import type { SessionId } from 'convex-helpers/server/sessions';
import { afterEach, describe, expect, test } from 'vitest';

import { loginAs } from '../../test-utils/auth';
import { t } from '../../test.setup';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';

const admin = () => loginAs({ roleNames: ['jcep_admin'] });

const page = { numItems: 20, cursor: null };
const WRITES_ENV = 'JCEP_REFERENCE_WRITES_ENABLED';

/** The shared `t` instance keeps rows between tests; clear the tables this file uses. */
afterEach(async () => {
  delete process.env[WRITES_ENV];
  await t.run(async (ctx) => {
    for (const row of await ctx.db.query('contactMerges').collect()) {
      await ctx.db.delete('contactMerges', row._id);
    }
    for (const row of await ctx.db.query('contactTags').collect()) {
      await ctx.db.delete('contactTags', row._id);
    }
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
    for (const row of await ctx.db.query('programmeCandidates').collect()) {
      await ctx.db.delete('programmeCandidates', row._id);
    }
    for (const row of await ctx.db.query('programmeCandidateBatches').collect()) {
      await ctx.db.delete('programmeCandidateBatches', row._id);
    }
    for (const row of await ctx.db.query('programmeCandidateMemberships').collect()) {
      await ctx.db.delete('programmeCandidateMemberships', row._id);
    }
    for (const row of await ctx.db.query('programmeCandidateIdCounter').collect()) {
      await ctx.db.delete('programmeCandidateIdCounter', row._id);
    }
  });
});

describe('contact directory functions', () => {
  test('issues consecutive member IDs and never patches them', async () => {
    const { sessionId } = await admin();

    const first = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Tan Wei Ming',
    });
    const second = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Lim Mei Ling',
    });
    expect(first.memberId).toBe('M00001');
    expect(second.memberId).toBe('M00002');
    expect(first.memberId).toMatch(/^M\d{5,}$/);

    const updated = await t.mutation(api.directory.contacts.updateContact, {
      sessionId,
      contact: first.memberId,
      displayName: 'Tan Wei Ming Updated',
      phone: '+65 9123 4567',
    });
    expect(updated.memberId).toBe('M00001');

    const promoted = await t.mutation(api.directory.contacts.promoteContact, {
      sessionId,
      contact: first.memberId,
    });
    expect(promoted.contactId).toBe(first.contactId);

    const archived = await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: first.memberId,
    });
    expect(archived.status).toBe('archived');

    const record = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: first.memberId,
    });
    expect(record?.memberId).toBe('M00001');

    // Simulate the merge lineage write that P6 will own.
    await t.run(async (ctx) => {
      await ctx.db.patch('contacts', first.contactId, {
        status: 'merged',
        mergedIntoContactId: second.contactId,
      });
    });

    const third = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'New Person',
    });
    expect(third.memberId).toBe('M00003');

    const mergedRecord = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: first.memberId,
    });
    expect(mergedRecord?.memberId).toBe('M00001');
    expect(mergedRecord?.mergedIntoMemberId).toBe('M00002');
  });

  test('suggests a duplicate by phone but still saves the contact', async () => {
    const { sessionId } = await admin();
    await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Tan Wei Ming',
      phone: '+65 9123 4567',
    });

    const second = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Tan Wei Ming',
      phone: '+65 9123 4567',
    });
    expect(second.possibleDuplicates).toHaveLength(1);
    expect(second.possibleDuplicates[0].reasons).toContain('phone');
    expect(second.memberId).toBe('M00002');

    const suggestions = await t.run(async (ctx) => {
      return ctx.db
        .query('contactDuplicateSuggestions')
        .withIndex('by_status', (q) => q.eq('status', 'open'))
        .take(20);
    });
    expect(suggestions).toHaveLength(2);
  });

  test('finds contacts by member ID, name word, full phone, and last four', async () => {
    const { sessionId } = await admin();
    const created = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Tan Wei Ming',
      phone: '+65 9123 4567',
    });

    for (const search of ['M00001', 'tan', '+65 9123 4567', '4567']) {
      const result = await t.query(api.directory.contacts.listContacts, {
        sessionId,
        search,
        paginationOpts: page,
      });
      expect(result.items.map((item) => item.contactId)).toContain(created.contactId);
    }
  });

  test('list rows expose only the safe field set', async () => {
    const { sessionId } = await admin();
    await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Tan Wei Ming',
      phone: '+65 9123 4567',
      email: 'tan@example.com',
    });

    const result = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      paginationOpts: page,
    });
    expect(result.items).toHaveLength(1);
    const row = result.items[0];
    expect(row.phoneLast4).toBe('4567');
    expect(Object.keys(row).sort()).toEqual(
      [
        'birthYear',
        'contactId',
        'displayName',
        'hasAccount',
        'memberId',
        'phoneLast4',
        'possibleDuplicate',
        'stage',
        'status',
        'tags',
      ].sort()
    );
  });

  test('hides archived contacts by default and restores them', async () => {
    const { sessionId } = await admin();
    const created = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Tan Wei Ming',
    });

    await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: created.memberId,
    });

    const def = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      paginationOpts: page,
    });
    expect(def.items).toHaveLength(0);

    const archived = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      filters: { status: 'archived' },
      paginationOpts: page,
    });
    expect(archived.items.map((item) => item.memberId)).toEqual(['M00001']);

    await t.mutation(api.directory.contacts.unarchiveContact, {
      sessionId,
      contact: created.memberId,
    });
    const restored = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      paginationOpts: page,
    });
    expect(restored.items.map((item) => item.memberId)).toEqual(['M00001']);
  });

  test('follows the stage order and never lowers on an ended role', async () => {
    const { sessionId } = await admin();
    const created = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Tan Wei Ming',
    });
    expect(
      (
        await t.query(api.directory.contacts.getContactRecord, {
          sessionId,
          contact: created.memberId,
        })
      )?.stage
    ).toBe('contact_only');

    const promoted = await t.mutation(api.directory.contacts.promoteContact, {
      sessionId,
      contact: created.memberId,
    });
    expect(promoted.stage).toBe('commander');

    // A second promotion finds the open commander role and writes nothing.
    await t.mutation(api.directory.contacts.promoteContact, {
      sessionId,
      contact: created.memberId,
    });
    const roleAdds = await t.run(async (ctx) => {
      return ctx.db
        .query('contactAuditEntries')
        .withIndex('by_contact_at', (q) => q.eq('contactId', created.contactId))
        .take(50);
    });
    expect(roleAdds.filter((entry) => entry.action === 'role_add')).toHaveLength(1);

    // Ending the role does not lower the stage.
    await t.run(async (ctx) => {
      const roles = await ctx.db
        .query('contactRoles')
        .withIndex('by_contact_role', (q) => q.eq('contactId', created.contactId))
        .take(10);
      for (const role of roles) {
        await ctx.db.patch('contactRoles', role._id, { endedAt: 1 });
      }
    });

    const record = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: created.memberId,
    });
    expect(record?.stage).toBe('commander');
  });

  test('writes exactly one audit entry per action, newest first', async () => {
    const { sessionId, userId } = await admin();
    const created = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Old Name',
    });
    await t.mutation(api.directory.contacts.updateContact, {
      sessionId,
      contact: created.memberId,
      displayName: 'New Name',
    });
    await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: created.memberId,
    });
    await t.mutation(api.directory.contacts.unarchiveContact, {
      sessionId,
      contact: created.memberId,
    });
    await t.mutation(api.directory.contacts.promoteContact, {
      sessionId,
      contact: created.memberId,
    });

    const audit = await t.query(api.directory.contacts.listContactAudit, {
      sessionId,
      contact: created.memberId,
      paginationOpts: page,
    });
    expect(audit.page.map((entry) => entry.action)).toEqual([
      'role_add',
      'unarchive',
      'archive',
      'update',
      'create',
    ]);
    for (const entry of audit.page) {
      expect(entry.actorKind).toBe('user');
      expect(entry.actorUserId).toBe(userId);
      expect(entry.at).toBeGreaterThan(0);
      expect(entry.changes.length).toBeGreaterThan(0);
    }
    const update = audit.page.find((entry) => entry.action === 'update');
    expect(update?.changes).toContainEqual({
      field: 'displayName',
      before: 'Old Name',
      after: 'New Name',
    });
  });

  test('exports no Convex function that writes audit rows', async () => {
    const contactsModule = await import('./contacts');
    expect(Object.keys(contactsModule).filter((key) => /audit/i.test(key))).toEqual([
      'listContactAudit',
    ]);

    const documented = new Set([
      'createContact',
      'updateContact',
      'archiveContact',
      'unarchiveContact',
      'promoteContact',
      'getContactRecord',
      'listContacts',
      'searchContactsForRotation',
      'listContactAudit',
    ]);
    for (const [key, value] of Object.entries(contactsModule)) {
      if (documented.has(key)) continue;
      const isConvexFunction =
        typeof value === 'function' && ('isQuery' in value || 'isMutation' in value);
      expect(isConvexFunction).toBe(false);
    }

    const storeModule = await import('./store');
    for (const value of Object.values(storeModule)) {
      if (typeof value !== 'function') continue;
      expect('isQuery' in value || 'isMutation' in value).toBe(false);
    }
  });

  test('enforces directory:manage on every function', async () => {
    const { sessionId } = await loginAs();
    const common = { sessionId };
    const calls = [
      () =>
        t.mutation(api.directory.contacts.createContact, {
          ...common,
          displayName: 'Blocked',
        }),
      () =>
        t.mutation(api.directory.contacts.updateContact, {
          ...common,
          contact: 'M00001',
          displayName: 'Blocked',
        }),
      () => t.mutation(api.directory.contacts.archiveContact, { ...common, contact: 'M00001' }),
      () => t.mutation(api.directory.contacts.unarchiveContact, { ...common, contact: 'M00001' }),
      () => t.mutation(api.directory.contacts.promoteContact, { ...common, contact: 'M00001' }),
      () => t.query(api.directory.contacts.getContactRecord, { ...common, contact: 'M00001' }),
      () => t.query(api.directory.contacts.listContacts, { ...common, paginationOpts: page }),
      () =>
        t.query(api.directory.contacts.listContactAudit, {
          ...common,
          contact: 'M00001',
          paginationOpts: page,
        }),
    ];
    for (const call of calls) {
      await expect(call()).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    }

    const roleAdmin = await loginAs({ roleNames: ['jcep_admin'] });
    const systemAdmin = await loginAs({ accessLevel: 'system_admin' });
    for (const leader of [roleAdmin, systemAdmin]) {
      await expect(
        t.query(api.directory.contacts.listContacts, {
          sessionId: leader.sessionId,
          paginationOpts: page,
        })
      ).resolves.toBeDefined();
      await expect(
        t.mutation(api.directory.contacts.createContact, {
          sessionId: leader.sessionId,
          displayName: 'Allowed Person',
        })
      ).resolves.toBeDefined();
    }
  });

  test('rejects invalid contact input', async () => {
    const { sessionId } = await admin();
    const invalidCreates = [
      { displayName: '   ' },
      { displayName: 'a'.repeat(161) },
      { displayName: 'Valid Name', phone: 'abc' },
      { displayName: 'Valid Name', email: 'nope' },
      { displayName: 'Valid Name', birthYear: 1800 },
    ];
    for (const input of invalidCreates) {
      await expect(
        t.mutation(api.directory.contacts.createContact, { sessionId, ...input })
      ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    }

    const created = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Valid Name',
    });
    await expect(
      t.mutation(api.directory.contacts.updateContact, {
        sessionId,
        contact: created.memberId,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('bounds page size and search results', async () => {
    const { sessionId } = await admin();
    await expect(
      t.query(api.directory.contacts.listContacts, {
        sessionId,
        paginationOpts: { numItems: 101, cursor: null },
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });

    await t.run(async (ctx) => {
      const now = Date.now();
      for (let i = 1; i <= 51; i += 1) {
        await ctx.db.insert('contacts', {
          memberId: `M${String(i).padStart(5, '0')}`,
          displayName: 'Shared Name',
          nameKey: 'shared name',
          status: 'active',
          stage: 'contact_only',
          createdAt: now,
          updatedAt: now,
        });
      }
    });

    const result = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      search: 'Shared',
      paginationOpts: { numItems: 50, cursor: null },
    });
    expect(result.items).toHaveLength(50);
    expect(result.truncated).toBe(true);
  });

  test('the person record fills the candidate and application sections', async () => {
    const { sessionId } = await admin();
    process.env[WRITES_ENV] = 'true';

    const candidate = await t.mutation(api.programmeAdministration.createCandidate, {
      sessionId,
      fullName: 'Zoe Lim',
      birthYear: 2010,
      batchYears: [2029],
    });
    const submission = await t.mutation(api.jcepApplications.submitApplication, {
      fullName: 'Tan Wei Ming',
      contactNumber: '+65 9123 4567',
      ageGroupChoice1: 'RK',
      reasonForChoice1: 'I want to serve.',
      acknowledgedMottoAndPledge: true,
    });

    const candidateContact = await t.run(async (ctx) =>
      ctx.db
        .query('contacts')
        .withIndex('by_name_key', (q) => q.eq('nameKey', 'zoe lim'))
        .first()
    );
    if (!candidateContact) throw new Error('candidate contact missing');

    const candidateRecord = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: candidateContact.memberId,
    });
    expect(candidateRecord?.candidate).toEqual({
      candidateId: candidate.id,
      fullName: 'Zoe Lim',
      birthYear: 2010,
      deleted: false,
    });
    expect(candidateRecord?.applications).toEqual([]);

    const applicationRecord = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: submission.memberId,
    });
    expect(applicationRecord?.candidate).toBeNull();
    expect(applicationRecord?.applications.map((row) => row.applicationId)).toEqual([
      submission.applicationId,
    ]);

    await t.mutation(api.programmeAdministration.deleteCandidate, {
      sessionId,
      id: candidate.id,
      expectedRevision: 1,
    });
    const deletedRecord = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: candidateContact.memberId,
    });
    expect(deletedRecord?.candidate).toEqual({
      candidateId: candidate.id,
      fullName: 'Zoe Lim',
      birthYear: 2010,
      deleted: true,
    });
  });

  test('listContacts filters by rotation history including an ended placement', async () => {
    const { sessionId } = await admin();
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: 2070,
      rotationQuarter: 1,
      evaluationDate: Date.now(),
    });
    const included = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Rotation Included',
    });
    const excluded = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Rotation Excluded',
    });
    const { participantId } = await t.mutation(api.rotations.addContactToRotation, {
      sessionId,
      rotationId,
      contact: included.memberId,
      ageGroup: 'RK',
    });
    await t.mutation(api.rotations.removeParticipant, { sessionId, participantId });

    const filtered = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      filters: { rotationId },
      paginationOpts: page,
    });
    expect(filtered.items.map((item) => item.contactId)).toEqual([included.contactId]);
    expect(filtered.items.map((item) => item.contactId)).not.toContain(excluded.contactId);
  });

  test('rotationId and role filters intersect', async () => {
    const { sessionId } = await admin();
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: 2071,
      rotationQuarter: 1,
      evaluationDate: Date.now(),
    });
    const placed = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Rotation Role Placed',
    });
    await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Rotation Role Commander',
      asCommander: true,
    });
    await t.mutation(api.rotations.addContactToRotation, {
      sessionId,
      rotationId,
      contact: placed.memberId,
      ageGroup: 'RK',
    });

    const junior = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      filters: { rotationId, role: 'junior_commander' },
      paginationOpts: page,
    });
    expect(junior.items.map((item) => item.contactId)).toEqual([placed.contactId]);

    const commanders = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      filters: { rotationId, role: 'commander' },
      paginationOpts: page,
    });
    expect(commanders.items).toEqual([]);
  });

  test('the person record shows rotation history entries', async () => {
    const { sessionId } = await admin();
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: 2072,
      rotationQuarter: 3,
      evaluationDate: Date.now(),
    });
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Rotation Record Person',
    });
    const { participantId } = await t.mutation(api.rotations.addContactToRotation, {
      sessionId,
      rotationId,
      contact: contact.memberId,
      ageGroup: 'DR',
    });

    const placed = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: contact.memberId,
    });
    expect(placed?.rotations).toHaveLength(1);
    expect(placed?.rotations[0]).toMatchObject({
      rotationId,
      rotationYear: 2072,
      rotationSlot: 3,
      ageGroup: 'DR',
      applicationId: null,
      endedAt: null,
      endReason: null,
      rotationExists: true,
    });

    await t.mutation(api.rotations.removeParticipant, { sessionId, participantId });

    const ended = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: contact.memberId,
    });
    expect(ended?.rotations[0].endedAt).not.toBeNull();
    expect(ended?.rotations[0].endReason).toBe('removed');
    expect(ended?.rotations[0].rotationExists).toBe(true);
  });
  test('filters by review status', async () => {
    const { sessionId } = await admin();
    const first = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Not Started Owner',
    });
    const second = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Submitted Owner',
    });
    const commander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Review Filter Buddy',
      asCommander: true,
    });
    const evaluationDate = Date.UTC(2027, 0, 1);

    const createForm = async (contactId: Id<'contacts'>): Promise<Id<'reviewForms'>> => {
      const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
        sessionId,
        rotationYear: 2027,
        rotationNumber: 1,
        buddyUserId: null,
        buddyContactId: commander.contactId,
        juniorCommanderUserId: null,
        juniorCommanderContactId: contactId,
        ageGroup: 'RK',
        evaluationDate,
      });
      return formId;
    };

    await createForm(first.contactId);
    const submittedFormId = await createForm(second.contactId);
    await t.run((ctx) => ctx.db.patch('reviewForms', submittedFormId, { status: 'submitted' }));

    const submitted = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      filters: { reviewStatus: 'submitted' },
      paginationOpts: page,
    });
    // Each form now links a buddy contact, so the status scope contains both roles.
    expect(submitted.items.map((row) => row.memberId)).toEqual([
      commander.memberId,
      second.memberId,
    ]);

    const notStarted = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      filters: { reviewStatus: 'not_started' },
      paginationOpts: page,
    });
    expect(notStarted.items.map((row) => row.memberId)).toEqual([
      first.memberId,
      commander.memberId,
    ]);

    await t.run((ctx) =>
      ctx.db.patch('reviewForms', submittedFormId, {
        buddyContactId: commander.contactId,
        buddyName: commander.memberId,
      })
    );
    const withBuddy = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      filters: { reviewStatus: 'submitted' },
      paginationOpts: page,
    });
    expect(withBuddy.items.map((row) => row.memberId)).toContain(commander.memberId);

    const intersected = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      filters: { stage: 'contact_only', reviewStatus: 'submitted' },
      paginationOpts: page,
    });
    expect(intersected.items.map((row) => row.memberId)).toEqual([second.memberId]);
  });
});

describe('review-form section of the person record', () => {
  type ReviewStatus = 'not_started' | 'in_progress' | 'complete' | 'submitted';

  interface FormSeed {
    createdBy: Id<'users'>;
    rotationYear: number;
    rotationNumber: number;
    status?: ReviewStatus;
    evaluationDate?: number;
    nextRotationPreference?: 'RK' | 'DR' | 'AR' | 'ER' | null;
    juniorCommanderName?: string;
    buddyName?: string;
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
        buddyName: seed.buddyName ?? 'Buddy Name',
        juniorCommanderUserId: null,
        juniorCommanderName: seed.juniorCommanderName ?? 'JC Name',
        juniorCommanderContactId: seed.jcContactId,
        buddyContactId: seed.buddyContactId,
        ageGroup: 'RK',
        evaluationDate: seed.evaluationDate ?? 0,
        nextRotationPreference: seed.nextRotationPreference ?? null,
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

  test('lists every form where the contact is JC or buddy with the role and recorded names', async () => {
    const { sessionId, userId } = await admin();
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Record Owner',
    });

    const jcOne = await insertForm({
      createdBy: userId,
      rotationYear: 2026,
      rotationNumber: 2,
      status: 'in_progress',
      jcContactId: contact.contactId,
      juniorCommanderName: 'Record Owner',
      buddyName: 'First Buddy',
    });
    const jcTwo = await insertForm({
      createdBy: userId,
      rotationYear: 2025,
      rotationNumber: 1,
      status: 'complete',
      jcContactId: contact.contactId,
      juniorCommanderName: 'Record Owner',
      buddyName: 'Second Buddy',
    });
    const buddyOne = await insertForm({
      createdBy: userId,
      rotationYear: 2026,
      rotationNumber: 1,
      status: 'submitted',
      buddyContactId: contact.contactId,
      juniorCommanderName: 'Some JC',
      buddyName: 'Record Owner',
    });

    const record = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: contact.memberId,
    });

    expect(record?.reviewForms).toHaveLength(3);
    const byForm = new Map(record?.reviewForms.map((row) => [row.formId, row]));
    expect(byForm.get(jcOne)).toMatchObject({
      role: 'jc',
      rotationYear: 2026,
      rotationNumber: 2,
      status: 'in_progress',
      juniorCommanderName: 'Record Owner',
      buddyName: 'First Buddy',
      archived: false,
    });
    expect(byForm.get(jcTwo)).toMatchObject({
      role: 'jc',
      rotationYear: 2025,
      rotationNumber: 1,
      status: 'complete',
      juniorCommanderName: 'Record Owner',
      buddyName: 'Second Buddy',
    });
    expect(byForm.get(buddyOne)).toMatchObject({
      role: 'buddy',
      rotationYear: 2026,
      rotationNumber: 1,
      status: 'submitted',
      juniorCommanderName: 'Some JC',
      buddyName: 'Record Owner',
    });
  });

  test('sorts review forms newest first by year then rotation number', async () => {
    const { sessionId, userId } = await admin();
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Order Owner',
    });
    for (const [rotationYear, rotationNumber] of [
      [2024, 4],
      [2026, 1],
      [2025, 3],
      [2026, 3],
    ] as const) {
      await insertForm({
        createdBy: userId,
        rotationYear,
        rotationNumber,
        jcContactId: contact.contactId,
      });
    }

    const record = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: contact.memberId,
    });

    expect(record?.reviewForms.map((row) => [row.rotationYear, row.rotationNumber])).toEqual([
      [2026, 3],
      [2026, 1],
      [2025, 3],
      [2024, 4],
    ]);
  });

  test('picks the newest JC preference and ignores buddy forms and null values', async () => {
    const { sessionId, userId } = await admin();
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Preference Owner',
    });
    await insertForm({
      createdBy: userId,
      rotationYear: 2024,
      rotationNumber: 1,
      evaluationDate: 100,
      nextRotationPreference: 'RK',
      jcContactId: contact.contactId,
    });
    await insertForm({
      createdBy: userId,
      rotationYear: 2025,
      rotationNumber: 1,
      evaluationDate: 300,
      nextRotationPreference: 'DR',
      jcContactId: contact.contactId,
    });
    await insertForm({
      createdBy: userId,
      rotationYear: 2026,
      rotationNumber: 1,
      evaluationDate: 500,
      nextRotationPreference: null,
      jcContactId: contact.contactId,
    });
    await insertForm({
      createdBy: userId,
      rotationYear: 2027,
      rotationNumber: 1,
      evaluationDate: 900,
      nextRotationPreference: 'ER',
      buddyContactId: contact.contactId,
    });

    const record = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: contact.memberId,
    });
    expect(record?.latestNextRotationPreference).toBe('DR');
  });

  test('returns a null latest preference when no JC form holds one', async () => {
    const { sessionId, userId } = await admin();
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'No Preference Owner',
    });
    await insertForm({
      createdBy: userId,
      rotationYear: 2026,
      rotationNumber: 1,
      evaluationDate: 500,
      nextRotationPreference: 'AR',
      buddyContactId: contact.contactId,
    });

    const record = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: contact.memberId,
    });
    expect(record?.latestNextRotationPreference).toBeNull();
  });

  test('shows a form created after the first read on the next read', async () => {
    const { sessionId, userId } = await admin();
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Late Form Owner',
    });

    const first = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: contact.memberId,
    });
    expect(first?.reviewForms).toEqual([]);

    const late = await insertForm({
      createdBy: userId,
      rotationYear: 2026,
      rotationNumber: 4,
      buddyContactId: contact.contactId,
    });

    const second = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: contact.memberId,
    });
    expect(second?.reviewForms).toHaveLength(1);
    expect(second?.reviewForms[0]).toMatchObject({ formId: late, role: 'buddy' });
  });

  test('review rows carry only the documented fields and the admin record keeps phone and email', async () => {
    const { sessionId, userId } = await admin();
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Private Fields Owner',
      phone: '+65 9123 4567',
      email: 'private@example.com',
    });
    await insertForm({
      createdBy: userId,
      rotationYear: 2026,
      rotationNumber: 1,
      jcContactId: contact.contactId,
    });

    const record = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: contact.memberId,
    });
    expect(record?.phoneDisplay).toBe('+65 9123 4567');
    expect(record?.email).toBe('private@example.com');
    expect(Object.keys(record?.reviewForms[0] ?? {}).sort()).toEqual(
      [
        'archived',
        'buddyName',
        'formId',
        'juniorCommanderName',
        'role',
        'rotationNumber',
        'rotationYear',
        'status',
      ].sort()
    );
  });

  describe('contact tag filter and projection', () => {
    async function seedTaggedContacts(sessionId: SessionId) {
      const names = ['Alpha One', 'Bravo Two', 'Charlie Three'];
      const members: string[] = [];
      for (const displayName of names) {
        const created = await t.mutation(api.directory.contacts.createContact, {
          sessionId,
          displayName,
        });
        members.push(created.memberId);
      }
      for (const [index, year] of [2027, 2027, 2028].entries()) {
        const member = members[index];
        if (member === undefined) throw new Error('Seed contact missing');
        await t.mutation(api.directory.tags.addContactTag, {
          sessionId,
          contact: member,
          tag: `jcep_batch:${year}`,
        });
      }
      return members;
    }

    test('filters by one tag, unions two tags and combines with other filters', async () => {
      const { sessionId } = await admin();
      const [alpha, bravo, charlie] = await seedTaggedContacts(sessionId);

      const one = await t.query(api.directory.contacts.listContacts, {
        sessionId,
        filters: { tags: ['jcep_batch:2027'] },
        paginationOpts: page,
      });
      expect(one.items.map((row) => row.memberId).sort()).toEqual([alpha, bravo].sort());

      const two = await t.query(api.directory.contacts.listContacts, {
        sessionId,
        filters: { tags: ['jcep_batch:2027', 'jcep_batch:2028'] },
        paginationOpts: page,
      });
      expect(two.items).toHaveLength(3);

      await t.mutation(api.directory.contacts.promoteContact, {
        sessionId,
        contact: alpha,
      });
      const combined = await t.query(api.directory.contacts.listContacts, {
        sessionId,
        search: 'Alpha',
        filters: {
          tags: ['jcep_batch:2027'],
          stage: 'commander',
          role: 'commander',
          hasAccount: false,
        },
        paginationOpts: page,
      });
      expect(combined.items.map((row) => row.memberId)).toEqual([alpha]);
      expect(charlie).not.toBe(alpha);
    });

    test('refuses malformed and unknown tag filters', async () => {
      const { sessionId } = await admin();
      for (const tags of [['jcep_batch:27'], ['role:commander']]) {
        await expect(
          t.query(api.directory.contacts.listContacts, {
            sessionId,
            filters: { tags },
            paginationOpts: page,
          })
        ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
      }
    });

    test('a list row carries its active tags ascending', async () => {
      const { sessionId } = await admin();
      const [alpha] = await seedTaggedContacts(sessionId);
      await t.mutation(api.directory.tags.addContactTag, {
        sessionId,
        contact: alpha,
        tag: 'jcep_batch:2028',
      });
      const result = await t.query(api.directory.contacts.listContacts, {
        sessionId,
        search: 'Alpha',
        paginationOpts: page,
      });
      expect(result.items[0]?.tags).toEqual(['jcep_batch:2027', 'jcep_batch:2028']);
    });

    test('the record shows tag history and the frozen legacy candidate id', async () => {
      const { sessionId } = await admin();
      const [alpha] = await seedTaggedContacts(sessionId);
      await t.mutation(api.directory.tags.removeContactTag, {
        sessionId,
        contact: alpha,
        tag: 'jcep_batch:2027',
      });
      const contact = await t.run(async (ctx) =>
        ctx.db
          .query('contacts')
          .withIndex('by_member_id', (q) => q.eq('memberId', alpha))
          .first()
      );
      if (contact === null) throw new Error('Seed contact missing');
      await t.run(async (ctx) => {
        await ctx.db.insert('programmeCandidates', {
          candidateId: 'cand-032',
          fullName: 'Alpha One',
          birthYear: 2010,
          revision: 1,
          deleted: false,
          contactId: contact._id,
        });
      });

      const record = await t.query(api.directory.contacts.getContactRecord, {
        sessionId,
        contact: alpha,
      });
      expect(record?.legacyCandidateId).toBe('cand-032');
      expect(record?.tags).toHaveLength(1);
      expect(record?.tags[0]).toMatchObject({
        namespace: 'jcep_batch',
        value: '2027',
        endedAt: expect.any(Number),
      });
      expect(record?.tags[0]?.startedAt).toBeTypeOf('number');
    });
  });
});
