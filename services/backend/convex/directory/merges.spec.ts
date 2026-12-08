import type { SessionId } from 'convex-helpers/server/sessions';
import { afterEach, describe, expect, test } from 'vitest';

import { loginAs } from '../../test-utils/auth';
import { t } from '../../test.setup';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';

const admin = () => loginAs({ roleNames: ['jcep_admin'] });
const page = { numItems: 20, cursor: null };

/** The shared `t` instance keeps rows between tests; clear the tables this file uses. */
afterEach(async () => {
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

/** Each application needs its own contact number. */
let applicantCounter = 0;
async function submitApplicant(fullName: string): Promise<Id<'jcepApplications'>> {
  applicantCounter += 1;
  const { applicationId } = await t.mutation(api.jcepApplications.submitApplication, {
    fullName,
    contactNumber: `8400${String(applicantCounter).padStart(4, '0')}`,
    ageGroupChoice1: 'RK',
    reasonForChoice1: 'Test',
    acknowledgedMottoAndPledge: true,
  });
  return applicationId;
}

/** The member ID the submitted application links to. */
async function memberIdForApplication(applicationId: Id<'jcepApplications'>): Promise<string> {
  const application = await t.run((ctx) => ctx.db.get('jcepApplications', applicationId));
  const applicationContactId = application?.contactId;
  if (applicationContactId === undefined) throw new Error('Application has no contact');
  const contact = await t.run((ctx) => ctx.db.get('contacts', applicationContactId));
  if (!contact) throw new Error('Contact not found');
  return contact.memberId;
}

/** A full account, for the account-link move. */
async function createFullUser(name: string, email: string): Promise<Id<'users'>> {
  return await t.run((ctx) => ctx.db.insert('users', { type: 'full', name, email }));
}

async function storedContact(contactId: Id<'contacts'>) {
  return await t.run((ctx) => ctx.db.get('contacts', contactId));
}

const evaluationDate = Date.UTC(2090, 0, 1);

describe('contact merge and unmerge', () => {
  test('merge moves every record to the survivor', async () => {
    const { sessionId } = await admin();
    const sourceRig = await seedSourceWithRecords(sessionId);

    const survivor = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Survivor Person',
    });

    const result = await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: sourceRig.sourceMemberId,
      survivor: survivor.memberId,
    });

    expect(result.retiredMemberId).toBe(sourceRig.sourceMemberId);
    expect(result.survivorMemberId).toBe(survivor.memberId);

    const application = await t.run((ctx) =>
      ctx.db.get('jcepApplications', sourceRig.applicationId)
    );
    expect(application?.contactId).toBe(survivor.contactId);

    const participant = await t.run((ctx) =>
      ctx.db.get('rotationParticipants', sourceRig.participantId)
    );
    expect(participant?.contactId).toBe(survivor.contactId);

    const history = await t.run((ctx) => ctx.db.get('contactRotationHistory', sourceRig.historyId));
    expect(history?.contactId).toBe(survivor.contactId);

    const form = await t.run((ctx) => ctx.db.get('reviewForms', sourceRig.formId));
    expect(form?.juniorCommanderContactId).toBe(survivor.contactId);

    const candidate = await t.run((ctx) =>
      ctx.db.get('programmeCandidates', sourceRig.candidateId)
    );
    expect(candidate?.contactId).toBe(sourceRig.sourceContactId);

    const survivorRoles = await t.run((ctx) =>
      ctx.db
        .query('contactRoles')
        .withIndex('by_contact_role', (q) => q.eq('contactId', survivor.contactId))
        .collect()
    );
    expect(survivorRoles.map((row) => row.role).sort()).toEqual(['applicant', 'junior_commander']);

    const storedSurvivor = await storedContact(survivor.contactId);
    expect(storedSurvivor?.userId).toBe(sourceRig.userId);
    expect(storedSurvivor?.stage).toBe('junior_commander');

    const storedSource = await storedContact(sourceRig.sourceContactId);
    expect(storedSource?.status).toBe('merged');
    expect(storedSource?.mergedIntoContactId).toBe(survivor.contactId);
    expect(storedSource?.userId).toBeUndefined();
  });

  test('merge collapses a role both contacts hold open', async () => {
    const { sessionId } = await admin();
    const firstMemberId = await memberIdForApplication(await submitApplicant('Same Role One'));
    const secondMemberId = await memberIdForApplication(await submitApplicant('Same Role Two'));

    const before = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: secondMemberId,
    });
    expect(
      before?.roles.filter((role) => role.role === 'applicant' && role.endedAt === null)
    ).toHaveLength(1);

    const merged = await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: firstMemberId,
      survivor: secondMemberId,
    });

    const survivor = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: merged.survivorMemberId,
    });
    expect(
      survivor?.roles.filter((role) => role.role === 'applicant' && role.endedAt === null)
    ).toHaveLength(1);

    const lineage = await t.run((ctx) => ctx.db.get('contactMerges', merged.mergeId));
    expect(lineage?.moved.droppedRoleIds).toHaveLength(1);
    expect(lineage?.moved.roleIds).toHaveLength(0);

    await t.mutation(api.directory.merges.unmergeContacts, {
      sessionId,
      mergeId: merged.mergeId,
    });

    const restored = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: merged.retiredMemberId,
    });
    expect(
      restored?.roles.filter((role) => role.role === 'applicant' && role.endedAt === null)
    ).toHaveLength(1);
    const kept = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: merged.survivorMemberId,
    });
    expect(
      kept?.roles.filter((role) => role.role === 'applicant' && role.endedAt === null)
    ).toHaveLength(1);
  });

  test('the retired member ID is never issued again', async () => {
    const { sessionId } = await admin();
    const source = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Retired Person',
    });
    const survivor = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Survivor Person',
    });
    await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: source.memberId,
      survivor: survivor.memberId,
    });

    const next = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Next Person',
    });
    expect(numberOf(next.memberId)).toBeGreaterThan(numberOf(source.memberId));
  });

  test('the person record lists merges in both directions', async () => {
    const { sessionId } = await admin();
    const source = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Source Person',
    });
    const survivor = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Survivor Person',
    });
    await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: source.memberId,
      survivor: survivor.memberId,
    });

    for (const contact of [survivor.memberId, source.memberId]) {
      const record = await t.query(api.directory.contacts.getContactRecord, { sessionId, contact });
      expect(record?.merges).toHaveLength(1);
      const row = record?.merges[0];
      expect(row?.status).toBe('merged');
      expect(row?.sourceMemberId).toBe(source.memberId);
      expect(row?.survivorMemberId).toBe(survivor.memberId);
      expect(typeof row?.mergedAt).toBe('number');
      expect(row?.undoneAt).toBeNull();
    }
  });

  test('refuses two contacts with different accounts and writes nothing', async () => {
    const { sessionId } = await admin();
    const left = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Left Account',
    });
    const right = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Right Account',
    });
    const leftUser = await createFullUser('Left User', 'left@example.com');
    const rightUser = await createFullUser('Right User', 'right@example.com');
    await t.mutation(api.directory.accounts.linkAccount, {
      sessionId,
      contact: left.contactId,
      userId: leftUser,
    });
    await t.mutation(api.directory.accounts.linkAccount, {
      sessionId,
      contact: right.contactId,
      userId: rightUser,
    });

    await expect(
      t.mutation(api.directory.merges.mergeContacts, {
        sessionId,
        source: left.memberId,
        survivor: right.memberId,
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', message: 'Both contacts have different accounts' },
    });

    expect((await storedContact(left.contactId))?.status).toBe('active');
    expect((await storedContact(right.contactId))?.status).toBe('active');
    expect((await storedContact(left.contactId))?.userId).toBe(leftUser);
    expect((await storedContact(right.contactId))?.userId).toBe(rightUser);
    const merges = await t.run((ctx) => ctx.db.query('contactMerges').collect());
    expect(merges).toHaveLength(0);
  });

  test('refuses two contacts on the same rotation', async () => {
    const { sessionId } = await admin();
    const first = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'First Pair',
    });
    const second = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Second Pair',
    });
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: 2090,
      rotationQuarter: 2,
      evaluationDate,
    });
    await t.mutation(api.rotations.addContactToRotation, {
      sessionId,
      rotationId,
      contact: first.memberId,
      ageGroup: 'RK',
    });
    await t.mutation(api.rotations.addContactToRotation, {
      sessionId,
      rotationId,
      contact: second.memberId,
      ageGroup: 'RK',
    });

    await expect(
      t.mutation(api.directory.merges.mergeContacts, {
        sessionId,
        source: first.memberId,
        survivor: second.memberId,
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', message: 'Both contacts are on 2090 Rotation 2' },
    });

    const rosterRows = await t.run((ctx) =>
      ctx.db
        .query('rotationParticipants')
        .withIndex('by_rotation', (q) => q.eq('rotationId', rotationId))
        .collect()
    );
    expect(rosterRows.map((row) => row.contactId).sort()).toEqual(
      [first.contactId, second.contactId].sort()
    );
    expect((await storedContact(first.contactId))?.status).toBe('active');
    expect((await storedContact(second.contactId))?.status).toBe('active');
    const roleRows = await t.run((ctx) => ctx.db.query('contactRoles').collect());
    expect(roleRows.filter((row) => row.contactId === first.contactId)).toHaveLength(1);
    expect(roleRows.filter((row) => row.contactId === second.contactId)).toHaveLength(1);
    expect(await t.run((ctx) => ctx.db.query('contactMerges').collect())).toHaveLength(0);
  });

  test('refuses a form where each contact holds the other role', async () => {
    const { sessionId } = await admin();
    const source = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Opposite Source',
    });
    const buddy = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Opposite Buddy',
      asCommander: true,
    });
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: 2091,
      rotationQuarter: 1,
      evaluationDate,
    });
    const { participantId } = await t.mutation(api.rotations.addContactToRotation, {
      sessionId,
      rotationId,
      contact: source.memberId,
      ageGroup: 'RK',
    });
    await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: 2091,
      rotationNumber: 1,
      buddyUserId: null,
      buddyContactId: buddy.contactId,
      juniorCommanderUserId: null,
      ageGroup: 'RK',
      evaluationDate,
      rotationId,
      rotationParticipantId: participantId,
    });

    await expect(
      t.mutation(api.directory.merges.mergeContacts, {
        sessionId,
        source: source.memberId,
        survivor: buddy.memberId,
      })
    ).rejects.toMatchObject({
      data: {
        code: 'CONFLICT',
        message: 'Both contacts hold opposite roles on the same review form',
      },
    });

    const form = await t.run((ctx) =>
      ctx.db
        .query('reviewForms')
        .withIndex('by_rotation', (q) => q.eq('rotationId', rotationId))
        .first()
    );
    expect(form?.juniorCommanderContactId).toBe(source.contactId);
    expect(form?.buddyContactId).toBe(buddy.contactId);
    expect((await storedContact(source.contactId))?.status).toBe('active');
    expect((await storedContact(buddy.contactId))?.status).toBe('active');
    const roleRows = await t.run((ctx) => ctx.db.query('contactRoles').collect());
    expect(roleRows.filter((row) => row.contactId === source.contactId)).toHaveLength(1);
    expect(roleRows.filter((row) => row.contactId === buddy.contactId)).toHaveLength(1);
    expect(await t.run((ctx) => ctx.db.query('contactMerges').collect())).toHaveLength(0);
  });

  test('refuses more than 500 records', async () => {
    const { sessionId, userId } = await admin();
    const source = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Many Records',
    });
    const survivor = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Small Survivor',
    });
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: 2092,
      rotationQuarter: 1,
      evaluationDate,
    });
    await t.run(async (ctx) => {
      const participantId = await ctx.db.insert('rotationParticipants', {
        rotationId,
        fullName: 'Many Records',
        ageGroup: 'RK',
        addedAt: Date.now(),
        addedBy: userId,
      });
      for (let index = 0; index < 501; index += 1) {
        await ctx.db.insert('contactRotationHistory', {
          contactId: source.contactId,
          rotationId,
          participantId,
          rotationYear: 2092,
          rotationSlot: 1,
          ageGroup: 'RK',
          startedAt: Date.now(),
          startedBy: userId,
        });
      }
    });

    await expect(
      t.mutation(api.directory.merges.mergeContacts, {
        sessionId,
        source: source.memberId,
        survivor: survivor.memberId,
      })
    ).rejects.toMatchObject({
      data: { code: 'INVALID_INPUT', message: 'Contact has too many records to merge' },
    });
  });

  test('unmerge restores the moved records only', async () => {
    const { sessionId } = await admin();
    const sourceRig = await seedSourceWithRecords(sessionId);
    const survivor = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Survivor Person',
    });
    const { mergeId } = await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: sourceRig.sourceMemberId,
      survivor: survivor.memberId,
    });

    const { rotationId: laterRotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: 2093,
      rotationQuarter: 2,
      evaluationDate,
    });
    const { participantId: laterParticipantId } = await t.mutation(
      api.rotations.addContactToRotation,
      {
        sessionId,
        rotationId: laterRotationId,
        contact: survivor.memberId,
        ageGroup: 'RK',
      }
    );

    await t.mutation(api.directory.merges.unmergeContacts, { sessionId, mergeId });

    const application = await t.run((ctx) =>
      ctx.db.get('jcepApplications', sourceRig.applicationId)
    );
    expect(application?.contactId).toBe(sourceRig.sourceContactId);
    const participant = await t.run((ctx) =>
      ctx.db.get('rotationParticipants', sourceRig.participantId)
    );
    expect(participant?.contactId).toBe(sourceRig.sourceContactId);
    const history = await t.run((ctx) => ctx.db.get('contactRotationHistory', sourceRig.historyId));
    expect(history?.contactId).toBe(sourceRig.sourceContactId);
    const form = await t.run((ctx) => ctx.db.get('reviewForms', sourceRig.formId));
    expect(form?.juniorCommanderContactId).toBe(sourceRig.sourceContactId);
    const candidate = await t.run((ctx) =>
      ctx.db.get('programmeCandidates', sourceRig.candidateId)
    );
    expect(candidate?.contactId).toBe(sourceRig.sourceContactId);

    const laterParticipant = await t.run((ctx) =>
      ctx.db.get('rotationParticipants', laterParticipantId)
    );
    expect(laterParticipant?.contactId).toBe(survivor.contactId);

    const source = await storedContact(sourceRig.sourceContactId);
    expect(source?.status).toBe('active');
    expect(source?.mergedIntoContactId).toBeUndefined();
    expect(source?.userId).toBe(sourceRig.userId);
    const storedSurvivor = await storedContact(survivor.contactId);
    expect(storedSurvivor?.userId).toBeUndefined();

    const merge = await t.run((ctx) => ctx.db.get('contactMerges', mergeId));
    expect(merge?.status).toBe('undone');
    expect(typeof merge?.undoneAt).toBe('number');
  });

  test('an archived source returns to archived', async () => {
    const { sessionId } = await admin();
    const source = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Archived Source',
    });
    await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: source.memberId,
    });
    const survivor = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Archived Survivor',
    });
    const { mergeId } = await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: source.memberId,
      survivor: survivor.memberId,
    });

    await t.mutation(api.directory.merges.unmergeContacts, { sessionId, mergeId });

    expect((await storedContact(source.contactId))?.status).toBe('archived');
  });

  test('unmerge is refused while the survivor is merged again', async () => {
    const { sessionId } = await admin();
    const first = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'First Merge',
    });
    const second = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Second Merge',
    });
    const third = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Third Merge',
    });
    const { mergeId } = await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: first.memberId,
      survivor: second.memberId,
    });
    await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: second.memberId,
      survivor: third.memberId,
    });

    await expect(
      t.mutation(api.directory.merges.unmergeContacts, { sessionId, mergeId })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', message: 'Undo the later merge first' },
    });
  });

  test('merge and unmerge audit both contacts', async () => {
    const { sessionId, userId } = await admin();
    const source = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Audit Source',
    });
    const survivor = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Audit Survivor',
    });
    const { mergeId } = await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: source.memberId,
      survivor: survivor.memberId,
    });

    for (const contact of [source.memberId, survivor.memberId]) {
      const audit = await t.query(api.directory.contacts.listContactAudit, {
        sessionId,
        contact,
        paginationOpts: page,
      });
      const merges = audit.page.filter((entry) => entry.action === 'merge');
      expect(merges).toHaveLength(1);
      expect(merges[0].actorUserId).toBe(userId);
    }

    await t.mutation(api.directory.merges.unmergeContacts, { sessionId, mergeId });

    for (const contact of [source.memberId, survivor.memberId]) {
      const audit = await t.query(api.directory.contacts.listContactAudit, {
        sessionId,
        contact,
        paginationOpts: page,
      });
      const unmerges = audit.page.filter((entry) => entry.action === 'unmerge');
      expect(unmerges).toHaveLength(1);
      expect(unmerges[0].actorUserId).toBe(userId);
    }
  });

  test('lists one row per open duplicate pair', async () => {
    const { sessionId } = await admin();
    const first = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Same Person',
      phone: '+65 9123 4567',
    });
    const second = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Same Person Two',
      phone: '+65 9123 4567',
    });

    const queue = await t.query(api.directory.merges.listDuplicateSuggestions, {
      sessionId,
      paginationOpts: page,
    });
    expect(queue.page).toHaveLength(1);
    expect(queue.page[0].reasons).toEqual(['phone']);
    expect([queue.page[0].contact.memberId, queue.page[0].matchedContact.memberId].sort()).toEqual(
      [first.memberId, second.memberId].sort()
    );
  });

  test('dismisses both directions with one audit entry', async () => {
    const { sessionId } = await admin();
    const first = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Dismiss Pair',
      phone: '+65 9123 4567',
    });
    const second = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Dismiss Pair',
      phone: '+65 9123 4567',
    });

    await t.mutation(api.directory.merges.dismissDuplicateSuggestion, {
      sessionId,
      contact: first.memberId,
      matchedContact: second.memberId,
    });

    const directions = await t.run(async (ctx) => [
      await ctx.db
        .query('contactDuplicateSuggestions')
        .withIndex('by_pair', (q) =>
          q.eq('contactId', first.contactId).eq('matchedContactId', second.contactId)
        )
        .first(),
      await ctx.db
        .query('contactDuplicateSuggestions')
        .withIndex('by_pair', (q) =>
          q.eq('contactId', second.contactId).eq('matchedContactId', first.contactId)
        )
        .first(),
    ]);
    expect(directions[0]?.status).toBe('dismissed');
    expect(directions[1]?.status).toBe('dismissed');

    const queue = await t.query(api.directory.merges.listDuplicateSuggestions, {
      sessionId,
      paginationOpts: page,
    });
    expect(queue.page).toHaveLength(0);

    const audits = await t.run((ctx) => ctx.db.query('contactAuditEntries').collect());
    expect(audits.filter((entry) => entry.action === 'duplicate_dismiss')).toHaveLength(1);

    await expect(
      t.mutation(api.directory.merges.dismissDuplicateSuggestion, {
        sessionId,
        contact: first.memberId,
        matchedContact: second.memberId,
      })
    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND' } });
  });

  test('a non-directory role is FORBIDDEN', async () => {
    const adminSession = await admin();
    const source = await t.mutation(api.directory.contacts.createContact, {
      sessionId: adminSession.sessionId,
      displayName: 'Forbidden Source',
    });
    const survivor = await t.mutation(api.directory.contacts.createContact, {
      sessionId: adminSession.sessionId,
      displayName: 'Forbidden Survivor',
    });
    const { mergeId } = await t.mutation(api.directory.merges.mergeContacts, {
      sessionId: adminSession.sessionId,
      source: source.memberId,
      survivor: survivor.memberId,
    });

    const { sessionId } = await loginAs();
    await expect(
      t.mutation(api.directory.merges.mergeContacts, {
        sessionId,
        source: source.memberId,
        survivor: survivor.memberId,
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.mutation(api.directory.merges.unmergeContacts, { sessionId, mergeId })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.query(api.directory.merges.listDuplicateSuggestions, {
        sessionId,
        paginationOpts: page,
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.mutation(api.directory.merges.dismissDuplicateSuggestion, {
        sessionId,
        contact: source.memberId,
        matchedContact: survivor.memberId,
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });

  test('end to end: merge two duplicate contacts, read the history, unmerge', async () => {
    const { sessionId } = await admin();
    const first = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Duplicate Person',
      phone: '+65 9123 4567',
    });
    const { applicationId } = await t.mutation(api.jcepApplications.submitApplication, {
      fullName: 'Duplicate Person',
      contactNumber: '+65 9123 4567',
      ageGroupChoice1: 'RK',
      reasonForChoice1: 'End to end',
      acknowledgedMottoAndPledge: true,
    });
    const application = await t.run((ctx) => ctx.db.get('jcepApplications', applicationId));
    if (!application?.contactId) throw new Error('application has no contact');
    const secondContactId = application.contactId;
    const second = await t.run((ctx) => ctx.db.get('contacts', secondContactId));
    if (!second) throw new Error('second contact missing');

    const { mergeId } = await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: second.memberId,
      survivor: first.memberId,
    });

    const mergedRecord = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: first.memberId,
    });
    expect(mergedRecord?.merges).toHaveLength(1);
    expect(mergedRecord?.merges[0].status).toBe('merged');
    expect(mergedRecord?.applications.map((row) => row.applicationId)).toEqual([applicationId]);

    await t.mutation(api.directory.merges.unmergeContacts, { sessionId, mergeId });

    const firstRecord = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: first.memberId,
    });
    expect(firstRecord?.applications).toHaveLength(0);
    expect(firstRecord?.merges[0].status).toBe('undone');

    const secondRecord = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: second.memberId,
    });
    expect(secondRecord?.applications.map((row) => row.applicationId)).toEqual([applicationId]);
    expect(secondRecord?.status).toBe('active');
  });

  describe('tag movement', () => {
    async function taggedContact(sessionId: SessionId, year: string) {
      const created = await t.mutation(api.directory.contacts.createContact, {
        sessionId,
        displayName: `Tagged ${year}`,
      });
      await t.mutation(api.directory.tags.addContactTag, {
        sessionId,
        contact: created.memberId,
        tag: `jcep_batch:${year}`,
      });
      return created;
    }

    async function tagsOf(memberId: string): Promise<string[]> {
      const record = await t.query(api.directory.contacts.getContactRecord, {
        sessionId: (await admin()).sessionId,
        contact: memberId,
      });
      return record?.tags.map((row) => `${row.namespace}:${row.value}`) ?? [];
    }

    test('moves tagged contacts and returns each original tag on unmerge', async () => {
      const { sessionId } = await admin();
      const source = await taggedContact(sessionId, '2027');
      const survivor = await taggedContact(sessionId, '2028');
      const { mergeId } = await t.mutation(api.directory.merges.mergeContacts, {
        sessionId,
        source: source.memberId,
        survivor: survivor.memberId,
      });
      expect(await tagsOf(survivor.memberId)).toEqual(['jcep_batch:2027', 'jcep_batch:2028']);

      await t.mutation(api.directory.merges.unmergeContacts, { sessionId, mergeId });
      expect(await tagsOf(source.memberId)).toEqual(['jcep_batch:2027']);
      expect(await tagsOf(survivor.memberId)).toEqual(['jcep_batch:2028']);
    });

    test('collapses a duplicate active tag and records the dropped row', async () => {
      const { sessionId } = await admin();
      const source = await taggedContact(sessionId, '2027');
      const survivor = await taggedContact(sessionId, '2027');
      const { mergeId } = await t.mutation(api.directory.merges.mergeContacts, {
        sessionId,
        source: source.memberId,
        survivor: survivor.memberId,
      });
      expect(await tagsOf(survivor.memberId)).toEqual(['jcep_batch:2027']);
      expect(await tagsOf(source.memberId)).toEqual(['jcep_batch:2027']);
      const merge = await t.run((ctx) => ctx.db.get('contactMerges', mergeId));
      expect(merge?.moved.droppedTagIds).toHaveLength(1);
      expect(merge?.moved.tagIds).toHaveLength(0);
    });

    test('allows two contacts with an open candidate role to merge', async () => {
      const { sessionId } = await admin();
      const source = await t.mutation(api.directory.contacts.createContact, {
        sessionId,
        displayName: 'Candidate One',
      });
      const survivor = await t.mutation(api.directory.contacts.createContact, {
        sessionId,
        displayName: 'Candidate Two',
      });
      await t.run(async (ctx) => {
        for (const contactId of [source.contactId, survivor.contactId]) {
          await ctx.db.insert('contactRoles', {
            contactId,
            role: 'candidate',
            startedAt: 1,
            source: 'candidate',
          });
        }
      });
      const { mergeId } = await t.mutation(api.directory.merges.mergeContacts, {
        sessionId,
        source: source.memberId,
        survivor: survivor.memberId,
      });
      const record = await t.query(api.directory.contacts.getContactRecord, {
        sessionId,
        contact: survivor.memberId,
      });
      expect(
        record?.roles.filter((row) => row.role === 'candidate' && row.endedAt === null)
      ).toHaveLength(1);
      await t.mutation(api.directory.merges.unmergeContacts, { sessionId, mergeId });
    });

    test('moves an ended tag row and returns it on unmerge', async () => {
      const { sessionId } = await admin();
      const source = await taggedContact(sessionId, '2027');
      const survivor = await t.mutation(api.directory.contacts.createContact, {
        sessionId,
        displayName: 'Ended Tag Survivor',
      });
      await t.mutation(api.directory.tags.removeContactTag, {
        sessionId,
        contact: source.memberId,
        tag: 'jcep_batch:2027',
      });
      const { mergeId } = await t.mutation(api.directory.merges.mergeContacts, {
        sessionId,
        source: source.memberId,
        survivor: survivor.memberId,
      });
      const afterMerge = await t.run(async (ctx) =>
        ctx.db
          .query('contactTags')
          .withIndex('by_contact_active', (q) => q.eq('contactId', survivor.contactId))
          .collect()
      );
      expect(afterMerge).toHaveLength(1);
      expect(afterMerge[0]?.endedAt).toBeTypeOf('number');
      await t.mutation(api.directory.merges.unmergeContacts, { sessionId, mergeId });
      const afterUnmerge = await t.run(async (ctx) =>
        ctx.db
          .query('contactTags')
          .withIndex('by_contact_active', (q) => q.eq('contactId', source.contactId))
          .collect()
      );
      expect(afterUnmerge).toHaveLength(1);
    });
  });

  describe('pre-cutover candidate lineage', () => {
    /**
     * A merge record the pre-cutover release wrote: the lineage names the legacy candidate row.
     * `candidateOn: 'third'` seeds the row a later action moved off the survivor, so the restore
     * must leave it alone.
     */
    async function seedPreCutoverMerge(options: {
      sessionId: SessionId;
      mergedBy: Id<'users'>;
      candidateOn: 'survivor' | 'third';
    }) {
      const { sessionId, mergedBy, candidateOn } = options;
      const source = await t.mutation(api.directory.contacts.createContact, {
        sessionId,
        displayName: 'Legacy Merge Source',
      });
      const survivor = await t.mutation(api.directory.contacts.createContact, {
        sessionId,
        displayName: 'Legacy Merge Survivor',
      });
      const third = await t.mutation(api.directory.contacts.createContact, {
        sessionId,
        displayName: 'Legacy Merge Third',
      });
      const candidateId = await t.run((ctx) =>
        ctx.db.insert('programmeCandidates', {
          candidateId: 'LEGACY-0001',
          fullName: 'Legacy Merge Source',
          birthYear: 2005,
          revision: 1,
          deleted: false,
          contactId: candidateOn === 'survivor' ? survivor.contactId : third.contactId,
        })
      );
      const mergeId = await t.run((ctx) =>
        ctx.db.insert('contactMerges', {
          sourceContactId: source.contactId,
          survivorContactId: survivor.contactId,
          status: 'merged',
          sourceStatusBefore: 'active',
          moved: {
            applicationIds: [],
            participantIds: [],
            historyIds: [],
            jcFormIds: [],
            buddyFormIds: [],
            candidateRowIds: [candidateId],
            roleIds: [],
          },
          mergedAt: Date.now(),
          mergedBy,
        })
      );
      return { mergeId, source, survivor, third, candidateId };
    }

    test('returns a recorded legacy candidate row to the source contact', async () => {
      const { sessionId, userId } = await admin();
      const rig = await seedPreCutoverMerge({
        sessionId,
        mergedBy: userId,
        candidateOn: 'survivor',
      });

      await t.mutation(api.directory.merges.unmergeContacts, {
        sessionId,
        mergeId: rig.mergeId,
      });

      const candidate = await t.run((ctx) => ctx.db.get('programmeCandidates', rig.candidateId));
      expect(candidate?.contactId).toBe(rig.source.contactId);
      expect(candidate?.deleted).toBe(false);

      const merge = await t.run((ctx) => ctx.db.get('contactMerges', rig.mergeId));
      expect(merge?.status).toBe('undone');

      const source = await storedContact(rig.source.contactId);
      expect(source?.status).toBe('active');
      expect(source?.mergedIntoContactId).toBeUndefined();
    });

    test('leaves a recorded legacy candidate row that sits on another contact', async () => {
      const { sessionId, userId } = await admin();
      const rig = await seedPreCutoverMerge({ sessionId, mergedBy: userId, candidateOn: 'third' });

      await t.mutation(api.directory.merges.unmergeContacts, {
        sessionId,
        mergeId: rig.mergeId,
      });

      const candidate = await t.run((ctx) => ctx.db.get('programmeCandidates', rig.candidateId));
      expect(candidate?.contactId).toBe(rig.third.contactId);
    });
  });
});

/** Numeric part of a member ID, for ordering checks. */
function numberOf(memberId: string): number {
  return Number(memberId.slice(1));
}

/**
 * One contact with every mergeable record: an application, a rotation placement and its
 * history row, a review form as Junior Commander, a candidate row, a role set and an account.
 */
async function seedSourceWithRecords(sessionId: SessionId) {
  const applicationId = await submitApplicant('Source Person');
  const application = await t.run((ctx) => ctx.db.get('jcepApplications', applicationId));
  if (!application?.contactId) throw new Error('application has no contact');
  const sourceContactId = application.contactId;
  const source = await t.run((ctx) => ctx.db.get('contacts', sourceContactId));
  if (!source) throw new Error('source contact missing');

  const { rotationId } = await t.mutation(api.rotations.createRotation, {
    sessionId,
    rotationYear: 2080,
    rotationQuarter: 1,
    evaluationDate,
  });
  const { participantId } = await t.mutation(api.rotations.addParticipant, {
    sessionId,
    rotationId,
    applicationId,
    ageGroup: 'RK',
  });
  const buddy = await t.mutation(api.directory.contacts.createContact, {
    sessionId,
    displayName: 'Buddy Commander',
    asCommander: true,
  });
  const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
    sessionId,
    rotationYear: 2080,
    rotationNumber: 1,
    buddyUserId: null,
    buddyContactId: buddy.contactId,
    juniorCommanderUserId: null,
    ageGroup: 'RK',
    evaluationDate,
    rotationId,
    rotationParticipantId: participantId,
  });
  const candidateId = await t.run((ctx) =>
    ctx.db.insert('programmeCandidates', {
      candidateId: 'MERGE-CANDIDATE',
      fullName: 'Source Person',
      birthYear: 2005,
      revision: 1,
      deleted: false,
      contactId: sourceContactId,
    })
  );
  const history = await t.run((ctx) =>
    ctx.db
      .query('contactRotationHistory')
      .withIndex('by_participant', (q) => q.eq('participantId', participantId))
      .first()
  );
  if (!history) throw new Error('history row missing');

  const userId = await createFullUser('Source Account', 'source@example.com');
  await t.mutation(api.directory.accounts.linkAccount, {
    sessionId,
    contact: sourceContactId,
    userId,
  });

  return {
    applicationId,
    sourceContactId,
    sourceMemberId: source.memberId,
    rotationId,
    participantId,
    historyId: history._id,
    formId,
    candidateId,
    userId,
  };
}
