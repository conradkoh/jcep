import type { SessionId } from 'convex-helpers/server/sessions';
import { afterEach, describe, expect, test } from 'vitest';

import { loginAs } from '../test-utils/auth';
import { insertLegacyReviewForm } from '../test-utils/reviewForms';
import { t } from '../test.setup';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';

/** Each application needs its own contact number. */
let applicantCounter = 0;
async function submitApplicant(fullName: string): Promise<Id<'jcepApplications'>> {
  applicantCounter += 1;
  const { applicationId } = await t.mutation(api.jcepApplications.submitApplication, {
    fullName,
    contactNumber: `8300${String(applicantCounter).padStart(4, '0')}`,
    ageGroupChoice1: 'RK',
    reasonForChoice1: 'Test',
    acknowledgedMottoAndPledge: true,
  });
  return applicationId;
}

/** Create a rotation and one participant on it. `addParticipant` links the application contact. */
async function seedParticipant(
  sessionId: SessionId,
  input: {
    year: number;
    slot: number;
    name: string;
    ageGroup: 'RK' | 'DR' | 'AR' | 'ER';
    evaluationDate: number;
  }
): Promise<{ rotationId: Id<'rotations'>; participantId: Id<'rotationParticipants'> }> {
  const applicationId = await submitApplicant(input.name);
  const existing = await t.run((ctx) =>
    ctx.db
      .query('rotations')
      .withIndex('by_year_quarter', (q) =>
        q.eq('rotationYear', input.year).eq('rotationQuarter', input.slot)
      )
      .first()
  );
  const rotationId =
    existing?._id ??
    (
      await t.mutation(api.rotations.createRotation, {
        sessionId,
        rotationYear: input.year,
        rotationQuarter: input.slot,
        evaluationDate: input.evaluationDate,
        label: 'Contact link test rotation',
      })
    ).rotationId;
  const { participantId } = await t.mutation(api.rotations.addParticipant, {
    sessionId,
    rotationId,
    applicationId,
    ageGroup: input.ageGroup,
  });
  return { rotationId, participantId };
}

async function createCommander(
  sessionId: SessionId,
  displayName: string
): Promise<{ contactId: Id<'contacts'>; memberId: string }> {
  return await t.mutation(api.directory.contacts.createContact, {
    sessionId,
    displayName,
    asCommander: true,
  });
}

async function storedForm(formId: Id<'reviewForms'>) {
  return await t.run((ctx) => ctx.db.get('reviewForms', formId));
}

async function auditsForContact(contactId: Id<'contacts'>) {
  return await t.run((ctx) =>
    ctx.db
      .query('contactAuditEntries')
      .withIndex('by_contact_at', (q) => q.eq('contactId', contactId))
      .collect()
  );
}

async function contactsCount() {
  return await t.run((ctx) => ctx.db.query('contacts').collect());
}

const RESPONSE = { questionText: 'Question', answer: 'Answer' };

const BUDDY_EVALUATION = {
  tasksParticipated: RESPONSE,
  strengths: RESPONSE,
  areasForImprovement: RESPONSE,
  wordsOfEncouragement: RESPONSE,
};

const JC_REFLECTION = {
  nextRotationPreference: 'RK' as const,
  activitiesParticipated: RESPONSE,
  learningsFromJCEP: RESPONSE,
  whatToDoDifferently: RESPONSE,
  goalsForNextRotation: RESPONSE,
};

const JC_FEEDBACK = {
  gratitudeToBuddy: RESPONSE,
  programFeedback: RESPONSE,
};

/** The shared `t` instance keeps rows between tests; clear the tables this file uses. */
afterEach(async () => {
  await t.run(async (ctx) => {
    for (const row of await ctx.db.query('reviewForms').collect()) {
      await ctx.db.delete('reviewForms', row._id);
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
    for (const row of await ctx.db.query('jcepApplications').collect()) {
      await ctx.db.delete('jcepApplications', row._id);
    }
  });
});

describe('review form contact links', () => {
  test('rotation form stores both contact links and snapshots the buddy name', async () => {
    const evaluationDate = Date.UTC(2080, 0, 1);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { rotationId, participantId } = await seedParticipant(sessionId, {
      year: 2080,
      slot: 1,
      name: 'Rotation Junior',
      ageGroup: 'RK',
      evaluationDate,
    });
    const participant = await t.run((ctx) => ctx.db.get('rotationParticipants', participantId));
    const commander = await createCommander(sessionId, 'Commander Snapshot');

    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: 2080,
      rotationNumber: 1,
      buddyUserId: null,
      buddyContactId: commander.contactId,
      juniorCommanderUserId: null,
      ageGroup: 'RK',
      evaluationDate,
      rotationId,
      rotationParticipantId: participantId,
    });

    const form = await storedForm(formId);
    expect(form?.juniorCommanderContactId).toBe(participant?.contactId);
    expect(form?.buddyContactId).toBe(commander.contactId);
    expect(form?.buddyName).toBe('Commander Snapshot');
  });

  test('participant form without a buddy contact is INVALID_INPUT', async () => {
    const evaluationDate = Date.UTC(2081, 0, 1);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { rotationId, participantId } = await seedParticipant(sessionId, {
      year: 2081,
      slot: 1,
      name: 'Free Text Junior',
      ageGroup: 'RK',
      evaluationDate,
    });
    const nonCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Free Text Buddy',
    });

    await expect(
      t.mutation(api.reviewForms.createReviewForm, {
        sessionId,
        rotationYear: 2081,
        rotationNumber: 1,
        buddyUserId: null,
        buddyContactId: nonCommander.contactId,
        juniorCommanderUserId: null,
        ageGroup: 'RK',
        evaluationDate,
        rotationId,
        rotationParticipantId: participantId,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('buddy contact that is not a commander is INVALID_INPUT', async () => {
    const evaluationDate = Date.UTC(2082, 0, 1);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { rotationId, participantId } = await seedParticipant(sessionId, {
      year: 2082,
      slot: 1,
      name: 'Not Commander Junior',
      ageGroup: 'RK',
      evaluationDate,
    });
    const nonCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Plain Contact',
    });

    await expect(
      t.mutation(api.reviewForms.createReviewForm, {
        sessionId,
        rotationYear: 2082,
        rotationNumber: 1,
        buddyUserId: null,
        buddyContactId: nonCommander.contactId,
        juniorCommanderUserId: null,
        ageGroup: 'RK',
        evaluationDate,
        rotationId,
        rotationParticipantId: participantId,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });

    await expect(
      t.mutation(api.reviewForms.createForOperator, {
        sessionId,
        participantId,
        buddyContact: nonCommander.memberId,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('linked Junior Commander account reads, edits and submits a form with null user IDs', async () => {
    const evaluationDate = Date.UTC(2083, 0, 1);
    const { sessionId: adminSession } = await loginAs({ roleNames: ['jcep_admin'] });
    const { rotationId, participantId } = await seedParticipant(adminSession, {
      year: 2083,
      slot: 1,
      name: 'Linked Junior',
      ageGroup: 'RK',
      evaluationDate,
    });
    const participant = await t.run((ctx) => ctx.db.get('rotationParticipants', participantId));
    if (!participant?.contactId) throw new Error('Participant contact missing');
    const jcContactId = participant.contactId;
    const commander = await createCommander(adminSession, 'Linked JC Buddy');
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId: adminSession,
      rotationYear: 2083,
      rotationNumber: 1,
      buddyUserId: null,
      buddyContactId: commander.contactId,
      juniorCommanderUserId: null,
      ageGroup: 'RK',
      evaluationDate,
      rotationId,
      rotationParticipantId: participantId,
    });
    const { sessionId: jcSession, userId: jcUserId } = await loginAs({});
    await t.run((ctx) => ctx.db.patch('contacts', jcContactId, { userId: jcUserId }));

    const read = await t.query(api.reviewForms.getReviewForm, { sessionId: jcSession, formId });
    expect(read?.viewerAccess).toEqual({ isAdmin: false, isBuddy: false, isJC: true });

    await t.mutation(api.reviewForms.updateJCReflection, {
      sessionId: jcSession,
      formId,
      ...JC_REFLECTION,
    });
    await t.mutation(api.reviewForms.updateJCFeedback, {
      sessionId: jcSession,
      formId,
      ...JC_FEEDBACK,
    });
    await expect(
      t.mutation(api.reviewForms.updateBuddyEvaluation, {
        sessionId: jcSession,
        formId,
        ...BUDDY_EVALUATION,
      })
    ).rejects.toThrow('Not authorized to update buddy evaluation');

    // The buddy section still needs an author with rights. The admin fills it.
    await t.mutation(api.reviewForms.updateBuddyEvaluation, {
      sessionId: adminSession,
      formId,
      ...BUDDY_EVALUATION,
    });
    await t.mutation(api.reviewForms.submitReviewForm, { sessionId: jcSession, formId });

    const byYear = await t.query(api.reviewForms.getReviewFormsByYear, {
      sessionId: jcSession,
      year: 2083,
    });
    expect(byYear.map((form) => form._id)).toContain(formId);
  });

  test('linked buddy account sees the form in getReviewFormsByBuddy and can edit buddy section', async () => {
    const { sessionId: adminSession } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await createCommander(adminSession, 'Linked Buddy');
    const juniorCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId: adminSession,
      displayName: 'Junior List Junior',
    });
    const { sessionId: buddySession, userId: buddyUserId } = await loginAs({});
    await t.run((ctx) => ctx.db.patch('contacts', commander.contactId, { userId: buddyUserId }));

    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId: adminSession,
      rotationYear: 2084,
      rotationNumber: 2,
      buddyUserId: null,
      buddyContactId: commander.contactId,
      juniorCommanderUserId: null,
      juniorCommanderContactId: juniorCommander.contactId,
      ageGroup: 'DR',
      evaluationDate: Date.UTC(2084, 0, 1),
    });

    const listed = await t.query(api.reviewForms.getReviewFormsByBuddy, {
      sessionId: buddySession,
    });
    expect(listed.map((form) => form._id)).toContain(formId);

    await t.mutation(api.reviewForms.updateBuddyEvaluation, {
      sessionId: buddySession,
      formId,
      ...BUDDY_EVALUATION,
    });
    const edited = await storedForm(formId);
    expect(edited?.buddyEvaluation).not.toBeNull();
  });

  test('signed-in user with no contact link and no user-ID match is refused', async () => {
    const { userId: adminUserId } = await loginAs({ roleNames: ['jcep_admin'] });
    const formId = await insertLegacyReviewForm({
      createdBy: adminUserId,
      rotationYear: 2085,
      rotationNumber: 1,
      buddyName: 'Unlinked Buddy',
      juniorCommanderName: 'Unlinked Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2085, 0, 1),
    });
    const { sessionId } = await loginAs({});

    await expect(t.query(api.reviewForms.getReviewForm, { sessionId, formId })).rejects.toThrow(
      'Not authorized to view this form'
    );

    const byYear = await t.query(api.reviewForms.getReviewFormsByYear, {
      sessionId,
      year: 2085,
    });
    expect(byYear.map((form) => form._id)).not.toContain(formId);
    const byBuddy = await t.query(api.reviewForms.getReviewFormsByBuddy, { sessionId });
    expect(byBuddy.map((form) => form._id)).not.toContain(formId);
    const byUser = await t.query(api.reviewForms.getReviewFormsByUser, { sessionId });
    expect(byUser.map((form) => form._id)).not.toContain(formId);
  });

  test('token read keeps its shape', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const buddy = await createCommander(sessionId, 'Token Buddy');
    const juniorCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Token Junior',
    });
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: 2086,
      rotationNumber: 3,
      buddyUserId: null,
      buddyContactId: buddy.contactId,
      juniorCommanderUserId: null,
      juniorCommanderContactId: juniorCommander.contactId,
      ageGroup: 'AR',
      evaluationDate: Date.UTC(2086, 0, 1),
    });
    const stored = await storedForm(formId);
    if (!stored) throw new Error('Form missing after create');

    const result = await t.query(api.reviewForms.getReviewFormByToken, {
      accessToken: stored.buddyAccessToken,
    });
    const expectedForm = { ...stored, jcReflection: null, jcFeedback: null };
    delete expectedForm.buddyContactId;
    delete expectedForm.juniorCommanderContactId;
    expect(result).toEqual({
      form: expectedForm,
      accessLevel: 'buddy',
    });
    expect(Object.keys(result ?? {}).sort()).toEqual(['accessLevel', 'form']);
    expect(result !== null && 'viewerAccess' in result.form).toBe(false);
  });

  test('token read drops both contact links and keeps the pre-directory keys', async () => {
    const evaluationDate = Date.UTC(2093, 0, 1);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { participantId } = await seedParticipant(sessionId, {
      year: 2093,
      slot: 1,
      name: 'Token Shape Junior',
      ageGroup: 'RK',
      evaluationDate,
    });
    const buddy = await createCommander(sessionId, 'Token Shape Buddy');
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: 2093,
      rotationNumber: 1,
      buddyUserId: null,
      buddyContactId: buddy.contactId,
      juniorCommanderUserId: null,
      ageGroup: 'RK',
      evaluationDate,
      rotationParticipantId: participantId,
    });

    const stored = await storedForm(formId);
    expect(stored?.juniorCommanderContactId).toBeDefined();
    expect(stored?.buddyContactId).toBeDefined();

    const result = await t.query(api.reviewForms.getReviewFormByToken, {
      accessToken: stored?.buddyAccessToken ?? '',
    });
    expect(result?.accessLevel).toBe('buddy');
    expect(Object.keys(result?.form ?? {}).sort()).toEqual([
      '_creationTime',
      '_id',
      'ageGroup',
      'buddyAccessToken',
      'buddyEvaluation',
      'buddyName',
      'buddyResponsesVisibleToJC',
      'buddyUserId',
      'createdBy',
      'evaluationDate',
      'jcAccessToken',
      'jcFeedback',
      'jcReflection',
      'jcResponsesVisibleToBuddy',
      'juniorCommanderName',
      'juniorCommanderUserId',
      'nextRotationPreference',
      'questionBankGeneration',
      'rotationId',
      'rotationNumber',
      'rotationParticipantId',
      'rotationYear',
      'schemaVersion',
      'status',
      'submittedAt',
      'submittedBy',
      'tokenExpiresAt',
      'visibilityChangedAt',
      'visibilityChangedBy',
    ]);
    expect(result?.form).not.toHaveProperty('juniorCommanderContactId');
    expect(result?.form).not.toHaveProperty('buddyContactId');
  });

  test('queue lists unlinked forms with exact-name suggestions and writes nothing', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2087,
      rotationNumber: 1,
      buddyName: 'Queue Buddy',
      juniorCommanderName: 'Queue Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2087, 0, 1),
    });
    const commander = await createCommander(sessionId, 'Queue Buddy');

    const before = await t.run(async (ctx) => ({
      forms: (await ctx.db.query('reviewForms').collect()).length,
      audits: (await ctx.db.query('contactAuditEntries').collect()).length,
    }));

    const queue = await t.query(api.directory.reviewLinks.listReviewFormContactQueue, {
      sessionId,
      year: 2087,
    });
    expect(queue.truncated).toBe(false);
    const item = queue.items.find((row) => row.formId === formId);
    expect(item).toBeDefined();
    expect(item?.buddyContactId).toBeNull();
    expect(item?.buddySuggestions).toEqual([
      {
        contactId: commander.contactId,
        memberId: commander.memberId,
        displayName: 'Queue Buddy',
        stage: 'commander',
        source: 'name',
        onRotation: false,
      },
    ]);

    const after = await t.run(async (ctx) => ({
      forms: (await ctx.db.query('reviewForms').collect()).length,
      audits: (await ctx.db.query('contactAuditEntries').collect()).length,
      form: await ctx.db.get('reviewForms', formId),
    }));
    expect(after.forms).toBe(before.forms);
    expect(after.audits).toBe(before.audits);
    expect(after.form?.buddyContactId).toBeUndefined();
    expect(after.form?.juniorCommanderContactId).toBeUndefined();
  });

  test('queue items carry the member IDs of both linked roles', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const juniorCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Member Queue JC',
    });
    const buddy = await createCommander(sessionId, 'Member Queue Buddy');

    // The queue holds forms missing at least one link, so each projection gets its own item.
    const jcFormId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2091,
      rotationNumber: 1,
      juniorCommanderName: 'Recorded Member JC',
      buddyName: 'Recorded Member Buddy',
      juniorCommanderContactId: juniorCommander.contactId,
      evaluationDate: Date.UTC(2091, 0, 1),
    });
    const buddyFormId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2091,
      rotationNumber: 2,
      juniorCommanderName: 'Another Member JC',
      buddyName: 'Member Queue Buddy',
      buddyContactId: buddy.contactId,
      evaluationDate: Date.UTC(2091, 0, 2),
    });

    const queue = await t.query(api.directory.reviewLinks.listReviewFormContactQueue, {
      sessionId,
      year: 2091,
    });
    const jcItem = queue.items.find((row) => row.formId === jcFormId);
    const buddyItem = queue.items.find((row) => row.formId === buddyFormId);
    expect(jcItem).toBeDefined();
    expect(buddyItem).toBeDefined();
    expect(jcItem?.juniorCommanderMemberId).toBe(juniorCommander.memberId);
    expect(jcItem?.buddyMemberId).toBeNull();
    expect(buddyItem?.buddyMemberId).toBe(buddy.memberId);
    expect(buddyItem?.juniorCommanderMemberId).toBeNull();
    expect(jcItem?.juniorCommanderContactId).not.toBe(jcItem?.juniorCommanderMemberId);

    await t.run((ctx) => ctx.db.delete('contacts', juniorCommander.contactId));
    const afterDelete = await t.query(api.directory.reviewLinks.listReviewFormContactQueue, {
      sessionId,
      year: 2091,
    });
    expect(
      afterDelete.items.find((row) => row.formId === jcFormId)?.juniorCommanderMemberId
    ).toBeNull();
  });

  test('rotation form list carries both member IDs', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const juniorCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Rotation List JC',
    });
    const buddy = await createCommander(sessionId, 'Rotation List Buddy');
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: 2092,
      rotationQuarter: 1,
      evaluationDate: Date.UTC(2092, 0, 1),
    });
    await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: 2092,
      rotationNumber: 1,
      buddyUserId: null,
      buddyContactId: buddy.contactId,
      juniorCommanderUserId: null,
      juniorCommanderContactId: juniorCommander.contactId,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2092, 0, 1),
      rotationId,
    });

    const forms = await t.query(api.reviewForms.getReviewFormsByRotation, {
      sessionId,
      rotationId,
    });
    expect(forms).toEqual([
      expect.objectContaining({
        juniorCommanderMemberId: juniorCommander.memberId,
        buddyMemberId: buddy.memberId,
      }),
    ]);
  });

  test('linkReviewFormContact links, audits, and refuses a stale expectedContactId with CONFLICT', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2088,
      rotationNumber: 2,
      buddyName: 'Link Buddy',
      juniorCommanderName: 'Link Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2088, 0, 1),
    });
    const commander = await createCommander(sessionId, 'Link Commander');

    await t.mutation(api.directory.reviewLinks.linkReviewFormContact, {
      sessionId,
      formId,
      role: 'buddy',
      contact: commander.memberId,
      expectedContactId: null,
    });

    const form = await storedForm(formId);
    expect(form?.buddyContactId).toBe(commander.contactId);

    const audits = await t.run(async (ctx) => {
      return await ctx.db
        .query('contactAuditEntries')
        .withIndex('by_contact_at', (q) => q.eq('contactId', commander.contactId))
        .collect();
    });
    expect(
      audits.filter((row) => row.action === 'link_review_form' && row.relatedId === String(formId))
    ).toHaveLength(1);

    await expect(
      t.mutation(api.directory.reviewLinks.linkReviewFormContact, {
        sessionId,
        formId,
        role: 'buddy',
        contact: commander.memberId,
        expectedContactId: null,
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });
  });

  test('buddy link refuses a non-commander', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2089,
      rotationNumber: 3,
      buddyName: 'Role Buddy',
      juniorCommanderName: 'Role Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2089, 0, 1),
    });
    const plain = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Not Commander Link',
    });

    await expect(
      t.mutation(api.directory.reviewLinks.linkReviewFormContact, {
        sessionId,
        formId,
        role: 'buddy',
        contact: plain.memberId,
        expectedContactId: null,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('non-directory manager is FORBIDDEN on the queue and link', async () => {
    const { userId: adminUserId } = await loginAs({ roleNames: ['jcep_admin'] });
    const formId = await insertLegacyReviewForm({
      createdBy: adminUserId,
      rotationYear: 2090,
      rotationNumber: 1,
      buddyName: 'Denied Queue Buddy',
      juniorCommanderName: 'Denied Queue Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2090, 0, 1),
    });
    const { sessionId } = await loginAs({});

    await expect(
      t.query(api.directory.reviewLinks.listReviewFormContactQueue, { sessionId, year: 2090 })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.mutation(api.directory.reviewLinks.linkReviewFormContact, {
        sessionId,
        formId,
        role: 'jc',
        contact: 'M00001',
        expectedContactId: null,
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });

  test('list rows carry junior and buddy member IDs', async () => {
    const evaluationDate = Date.UTC(2091, 0, 1);
    const { sessionId: adminSession, userId: adminUserId } = await loginAs({
      roleNames: ['jcep_admin'],
    });
    const { rotationId, participantId } = await seedParticipant(adminSession, {
      year: 2091,
      slot: 1,
      name: 'Member ID Junior',
      ageGroup: 'RK',
      evaluationDate,
    });
    const participant = await t.run((ctx) => ctx.db.get('rotationParticipants', participantId));
    if (!participant?.contactId) throw new Error('Participant contact missing');
    const jcContactId = participant.contactId;
    const jcContact = await t.run((ctx) => ctx.db.get('contacts', jcContactId));
    if (!jcContact) throw new Error('JC contact missing');
    const commander = await createCommander(adminSession, 'Member ID Buddy');
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId: adminSession,
      rotationYear: 2091,
      rotationNumber: 1,
      buddyUserId: null,
      buddyContactId: commander.contactId,
      juniorCommanderUserId: null,
      ageGroup: 'RK',
      evaluationDate,
      rotationId,
      rotationParticipantId: participantId,
    });

    const { sessionId: jcSession, userId: jcUserId } = await loginAs({});
    const { sessionId: buddySession, userId: buddyUserId } = await loginAs({});
    await t.run(async (ctx) => {
      await ctx.db.patch('contacts', jcContactId, { userId: jcUserId });
      await ctx.db.patch('contacts', commander.contactId, { userId: buddyUserId });
    });

    const byYear = await t.query(api.reviewForms.getReviewFormsByYear, {
      sessionId: jcSession,
      year: 2091,
    });
    const yearRow = byYear.find((form) => form._id === formId);
    expect(yearRow?.juniorCommanderMemberId).toBe(jcContact.memberId);
    expect(yearRow?.buddyMemberId).toBe(commander.memberId);

    const byBuddy = await t.query(api.reviewForms.getReviewFormsByBuddy, {
      sessionId: buddySession,
    });
    const buddyRow = byBuddy.find((form) => form._id === formId);
    expect(buddyRow?.juniorCommanderMemberId).toBe(jcContact.memberId);
    expect(buddyRow?.buddyMemberId).toBe(commander.memberId);

    const byUser = await t.query(api.reviewForms.getReviewFormsByUser, {
      sessionId: adminSession,
      userId: jcUserId,
    });
    const userRow = byUser.find((form) => form._id === formId);
    expect(userRow?.juniorCommanderMemberId).toBe(jcContact.memberId);
    expect(userRow?.buddyMemberId).toBe(commander.memberId);

    const { sessionId: legacySession, userId: legacyUserId } = await loginAs({});
    const legacyFormId = await insertLegacyReviewForm({
      createdBy: adminUserId,
      rotationYear: 2091,
      rotationNumber: 2,
      buddyName: 'Typed Legacy Buddy',
      juniorCommanderUserId: legacyUserId,
      juniorCommanderName: 'Typed Legacy Junior',
      evaluationDate,
    });
    const legacy = await t.query(api.reviewForms.getReviewFormsByUser, {
      sessionId: legacySession,
      userId: legacyUserId,
    });
    const legacyRow = legacy.find((form) => form._id === legacyFormId);
    expect(legacyRow).toBeDefined();
    expect(legacyRow?.juniorCommanderMemberId).toBeNull();
    expect(legacyRow?.buddyMemberId).toBeNull();
  });

  test('self-service form without a buddy contact is INVALID_INPUT', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const juniorCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'No Buddy Junior',
    });

    await expect(
      t.mutation(api.reviewForms.createReviewForm, {
        sessionId,
        rotationYear: 2088,
        rotationNumber: 1,
        buddyUserId: null,
        buddyContactId: juniorCommander.contactId,
        juniorCommanderUserId: null,
        juniorCommanderContactId: juniorCommander.contactId,
        ageGroup: 'RK',
        evaluationDate: Date.UTC(2088, 0, 1),
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('self-service form stores both contact links and snapshots the directory names', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const buddy = await createCommander(sessionId, 'Snapshot Buddy');
    const juniorCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Snapshot Junior',
    });

    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: 2088,
      rotationNumber: 2,
      buddyUserId: null,
      buddyContactId: buddy.contactId,
      juniorCommanderUserId: null,
      juniorCommanderContactId: juniorCommander.contactId,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2088, 0, 2),
    });

    const form = await storedForm(formId);
    expect(form?.buddyContactId).toBe(buddy.contactId);
    expect(form?.juniorCommanderContactId).toBe(juniorCommander.contactId);
    expect(form?.buddyName).toBe('Snapshot Buddy');
    expect(form?.juniorCommanderName).toBe('Snapshot Junior');
  });

  test('updateParticularsContact creates a commander contact and links the Buddy field in one save', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2094,
      rotationNumber: 1,
      buddyName: 'Legacy Buddy',
      juniorCommanderName: 'Legacy Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2094, 0, 1),
    });

    const result = await t.mutation(api.reviewForms.updateParticularsContact, {
      sessionId,
      formId,
      role: 'buddy',
      expectedContactId: null,
      save: { create: { displayName: '  New Buddy  ' } },
    });

    const form = await storedForm(formId);
    expect(form?.buddyContactId).toBe(result.contactId);
    expect(form?.buddyName).toBe('New Buddy');
    expect(form?.juniorCommanderName).toBe('Legacy Junior');
    expect(result.possibleDuplicates).toEqual([]);

    const contact = await t.run((ctx) => ctx.db.get('contacts', result.contactId));
    expect(contact).toMatchObject({
      status: 'active',
      stage: 'commander',
      displayName: 'New Buddy',
      memberId: result.memberId,
    });

    const roles = await t.run((ctx) =>
      ctx.db
        .query('contactRoles')
        .withIndex('by_contact_role', (q) => q.eq('contactId', result.contactId))
        .collect()
    );
    expect(roles).toHaveLength(1);
    expect(roles[0]).toMatchObject({ role: 'commander', source: 'promotion' });
    expect(roles[0]?.endedAt).toBeUndefined();

    const audits = await auditsForContact(result.contactId);
    expect(audits.map((row) => row.action).sort()).toEqual(['create', 'link_review_form']);
    expect(audits.find((row) => row.action === 'link_review_form')).toMatchObject({
      relatedId: String(formId),
      actorKind: 'user',
      actorUserId: userId,
      changes: [{ field: 'buddyFormLink', before: null, after: String(result.contactId) }],
    });
  });

  test('updateParticularsContact creates a contact_only Junior Commander with no role rows', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2095,
      rotationNumber: 1,
      buddyName: 'Legacy Buddy',
      juniorCommanderName: 'Legacy Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2095, 0, 1),
    });

    const result = await t.mutation(api.reviewForms.updateParticularsContact, {
      sessionId,
      formId,
      role: 'juniorCommander',
      expectedContactId: null,
      save: {
        create: {
          displayName: 'New Junior',
          phone: '9123 4567',
          email: 'new.junior@example.com',
          birthYear: 2001,
        },
      },
    });

    const form = await storedForm(formId);
    expect(form?.juniorCommanderContactId).toBe(result.contactId);
    expect(form?.juniorCommanderName).toBe('New Junior');
    expect(form?.buddyName).toBe('Legacy Buddy');

    const contact = await t.run((ctx) => ctx.db.get('contacts', result.contactId));
    expect(contact).toMatchObject({
      status: 'active',
      stage: 'contact_only',
      displayName: 'New Junior',
      phoneDisplay: '9123 4567',
      email: 'new.junior@example.com',
      birthYear: 2001,
      memberId: result.memberId,
    });
    const roles = await t.run((ctx) =>
      ctx.db
        .query('contactRoles')
        .withIndex('by_contact_role', (q) => q.eq('contactId', result.contactId))
        .collect()
    );
    expect(roles).toEqual([]);

    const audits = await auditsForContact(result.contactId);
    expect(audits.map((row) => row.action).sort()).toEqual(['create', 'link_review_form']);
    expect(audits.find((row) => row.action === 'link_review_form')?.changes).toEqual([
      { field: 'juniorCommanderFormLink', before: null, after: String(result.contactId) },
    ]);
  });

  test('updateParticularsContact links an existing contact, refreshes the name and audits both', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const contactA = await createCommander(sessionId, 'Old Commander');
    const contactB = await createCommander(sessionId, 'New Commander');
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2096,
      rotationNumber: 1,
      buddyName: 'Stale Buddy Name',
      juniorCommanderName: 'Some Junior',
      buddyContactId: contactA.contactId,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2096, 0, 1),
    });

    const result = await t.mutation(api.reviewForms.updateParticularsContact, {
      sessionId,
      formId,
      role: 'buddy',
      expectedContactId: contactA.contactId,
      save: { contactId: contactB.contactId },
    });
    expect(result).toEqual({
      contactId: contactB.contactId,
      memberId: contactB.memberId,
      possibleDuplicates: [],
    });

    const form = await storedForm(formId);
    expect(form?.buddyContactId).toBe(contactB.contactId);
    expect(form?.buddyName).toBe('New Commander');
    expect(form?.juniorCommanderName).toBe('Some Junior');

    // Linking never renames either contact.
    const storedA = await t.run((ctx) => ctx.db.get('contacts', contactA.contactId));
    const storedB = await t.run((ctx) => ctx.db.get('contacts', contactB.contactId));
    expect(storedA?.displayName).toBe('Old Commander');
    expect(storedB?.displayName).toBe('New Commander');

    const auditsA = (await auditsForContact(contactA.contactId)).filter(
      (row) => row.action === 'link_review_form'
    );
    const auditsB = (await auditsForContact(contactB.contactId)).filter(
      (row) => row.action === 'link_review_form'
    );
    expect(auditsA).toHaveLength(1);
    expect(auditsB).toHaveLength(1);
    for (const row of [auditsA[0], auditsB[0]]) {
      expect(row).toMatchObject({
        relatedId: String(formId),
        actorKind: 'user',
        actorUserId: userId,
        changes: [
          {
            field: 'buddyFormLink',
            before: String(contactA.contactId),
            after: String(contactB.contactId),
          },
        ],
      });
    }
    const updatesA = (await auditsForContact(contactA.contactId)).filter(
      (row) => row.action === 'update'
    );
    const updatesB = (await auditsForContact(contactB.contactId)).filter(
      (row) => row.action === 'update'
    );
    expect(updatesA).toEqual([]);
    expect(updatesB).toEqual([]);
  });

  test('updateParticularsContact refreshes a stale name on a same-contact save without an audit', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await createCommander(sessionId, 'Current Name');
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2097,
      rotationNumber: 1,
      buddyName: 'Stale Name',
      juniorCommanderName: 'Some Junior',
      buddyContactId: commander.contactId,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2097, 0, 1),
    });
    const auditsBefore = (await auditsForContact(commander.contactId)).length;

    await t.mutation(api.reviewForms.updateParticularsContact, {
      sessionId,
      formId,
      role: 'buddy',
      expectedContactId: commander.contactId,
      save: { contactId: commander.contactId },
    });

    const form = await storedForm(formId);
    expect(form?.buddyContactId).toBe(commander.contactId);
    expect(form?.buddyName).toBe('Current Name');
    expect((await auditsForContact(commander.contactId)).length).toBe(auditsBefore);
  });

  test('updateParticularsContact refuses a stale expectedContactId and keeps the newer link', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const contactA = await createCommander(sessionId, 'Stale Commander A');
    const contactB = await createCommander(sessionId, 'Newer Commander B');
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2098,
      rotationNumber: 1,
      buddyName: 'Newer Commander B',
      juniorCommanderName: 'Some Junior',
      buddyContactId: contactB.contactId,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2098, 0, 1),
    });

    await expect(
      t.mutation(api.reviewForms.updateParticularsContact, {
        sessionId,
        formId,
        role: 'buddy',
        expectedContactId: contactA.contactId,
        save: { contactId: contactA.contactId },
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT', message: 'Form link changed' } });

    const form = await storedForm(formId);
    expect(form?.buddyContactId).toBe(contactB.contactId);
    expect(form?.buddyName).toBe('Newer Commander B');
  });

  test('updateParticularsContact refuses a create with a stale link and writes no contact', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await createCommander(sessionId, 'Linked Commander');
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2099,
      rotationNumber: 1,
      buddyName: 'Linked Commander',
      juniorCommanderName: 'Some Junior',
      buddyContactId: commander.contactId,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2099, 0, 1),
    });
    const snapshot = () =>
      t.run(async (ctx) => ({
        contacts: (await ctx.db.query('contacts').collect()).length,
        roles: (await ctx.db.query('contactRoles').collect()).length,
        counter: (await ctx.db.query('contactMemberIdCounter').collect()).map((row) => ({
          key: row.key,
          lastIssued: row.lastIssued,
        })),
        audits: (await ctx.db.query('contactAuditEntries').collect()).length,
        duplicates: (await ctx.db.query('contactDuplicateSuggestions').collect()).length,
      }));
    const before = await snapshot();

    await expect(
      t.mutation(api.reviewForms.updateParticularsContact, {
        sessionId,
        formId,
        role: 'buddy',
        expectedContactId: null,
        save: { create: { displayName: 'Should Not Exist' } },
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT', message: 'Form link changed' } });

    expect(await snapshot()).toEqual(before);
    expect(
      (await contactsCount()).some((contact) => contact.displayName === 'Should Not Exist')
    ).toBe(false);
    const form = await storedForm(formId);
    expect(form?.buddyContactId).toBe(commander.contactId);
    expect(form?.buddyName).toBe('Linked Commander');
  });

  test('updateParticularsContact refuses a submitted form with no write', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await createCommander(sessionId, 'Submitted Target');
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2100,
      rotationNumber: 1,
      buddyName: 'Submitted Buddy',
      juniorCommanderName: 'Submitted Junior',
      buddyContactId: commander.contactId,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2100, 0, 1),
    });
    await t.run((ctx) => ctx.db.patch('reviewForms', formId, { status: 'submitted' }));
    const contactsBefore = await contactsCount();
    const auditsBefore = (await auditsForContact(commander.contactId)).length;

    await expect(
      t.mutation(api.reviewForms.updateParticularsContact, {
        sessionId,
        formId,
        role: 'buddy',
        expectedContactId: commander.contactId,
        save: { create: { displayName: 'Blocked Create' } },
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT', message: 'Form was submitted' } });

    expect(await contactsCount()).toEqual(contactsBefore);
    expect((await auditsForContact(commander.contactId)).length).toBe(auditsBefore);
    const form = await storedForm(formId);
    expect(form?.buddyContactId).toBe(commander.contactId);
    expect(form?.buddyName).toBe('Submitted Buddy');
  });

  test('updateParticularsContact refuses archived, merged and non-commander contacts', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2101,
      rotationNumber: 1,
      buddyName: 'Original Buddy',
      juniorCommanderName: 'Original Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2101, 0, 1),
    });
    const archived = await createCommander(sessionId, 'Archived Commander');
    await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: archived.memberId,
    });
    const mergedSource = await createCommander(sessionId, 'Merged Commander');
    const survivor = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Merge Survivor',
    });
    await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: mergedSource.memberId,
      survivor: survivor.memberId,
    });
    const nonCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Plain Contact',
    });
    const before = await storedForm(formId);
    const auditsBefore = await t.run(async (ctx) => ({
      contactAudit: (await ctx.db.query('contactAuditEntries').collect()).length,
      forms: (await ctx.db.query('reviewForms').collect()).length,
    }));

    await expect(
      t.mutation(api.reviewForms.updateParticularsContact, {
        sessionId,
        formId,
        role: 'buddy',
        expectedContactId: null,
        save: { contactId: archived.contactId },
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT', message: 'Contact is archived' } });
    await expect(
      t.mutation(api.reviewForms.updateParticularsContact, {
        sessionId,
        formId,
        role: 'juniorCommander',
        expectedContactId: null,
        save: { contactId: mergedSource.contactId },
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT', message: 'Contact was merged' } });
    await expect(
      t.mutation(api.reviewForms.updateParticularsContact, {
        sessionId,
        formId,
        role: 'buddy',
        expectedContactId: null,
        save: { contactId: nonCommander.contactId },
      })
    ).rejects.toMatchObject({
      data: { code: 'INVALID_INPUT', message: 'Buddy must be a commander contact' },
    });

    expect(await storedForm(formId)).toEqual(before);
    const after = await t.run(async (ctx) => ({
      contactAudit: (await ctx.db.query('contactAuditEntries').collect()).length,
      forms: (await ctx.db.query('reviewForms').collect()).length,
    }));
    expect(after).toEqual(auditsBefore);
  });

  test('updateParticularsContact refuses an exact active same-scope name and allows other scopes', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await createCommander(sessionId, 'Alex Tan');
    await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Alex Tan',
    });
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2102,
      rotationNumber: 1,
      buddyName: 'Legacy Buddy',
      juniorCommanderName: 'Legacy Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2102, 0, 1),
    });

    const contactsBefore = await contactsCount();
    await expect(
      t.mutation(api.reviewForms.updateParticularsContact, {
        sessionId,
        formId,
        role: 'buddy',
        expectedContactId: null,
        save: { create: { displayName: '  alex   tan ' } },
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', message: 'Contact with this name already exists' },
    });
    await expect(
      t.mutation(api.reviewForms.updateParticularsContact, {
        sessionId,
        formId,
        role: 'juniorCommander',
        expectedContactId: null,
        save: { create: { displayName: 'ALEX TAN' } },
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', message: 'Contact with this name already exists' },
    });
    expect(await contactsCount()).toEqual(contactsBefore);
    const untouched = await storedForm(formId);
    expect(untouched?.buddyContactId).toBeUndefined();
    expect(untouched?.juniorCommanderContactId).toBeUndefined();

    // A same name in another stage (active contact_only) still allows a Buddy create with a hint.
    const plainCasey = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Casey Lim',
    });
    const createdCasey = await t.mutation(api.reviewForms.updateParticularsContact, {
      sessionId,
      formId,
      role: 'buddy',
      expectedContactId: null,
      save: { create: { displayName: '  CASEY   LIM ' } },
    });
    expect(createdCasey.possibleDuplicates).toEqual([
      { contactId: plainCasey.contactId, memberId: plainCasey.memberId, reasons: ['name'] },
    ]);

    // A same name in an archived contact still allows a Buddy create with a hint.
    const archivedDana = await createCommander(sessionId, 'Dana Ong');
    await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: archivedDana.memberId,
    });
    const createdDana = await t.mutation(api.reviewForms.updateParticularsContact, {
      sessionId,
      formId,
      role: 'buddy',
      expectedContactId: createdCasey.contactId,
      save: { create: { displayName: 'Dana Ong' } },
    });
    expect(createdDana.possibleDuplicates).toContainEqual({
      contactId: archivedDana.contactId,
      memberId: archivedDana.memberId,
      reasons: ['name'],
    });
    expect(archivedDana).toBeDefined();
    expect(commander.memberId).toMatch(/^M\d{5}$/);
  });

  test('updateParticularsContact records duplicate hints in both directions and never blocks', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const existing = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Existing Contact',
      phone: '9123 4567',
    });
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2103,
      rotationNumber: 1,
      buddyName: 'Legacy Buddy',
      juniorCommanderName: 'Legacy Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2103, 0, 1),
    });

    const created = await t.mutation(api.reviewForms.updateParticularsContact, {
      sessionId,
      formId,
      role: 'juniorCommander',
      expectedContactId: null,
      save: { create: { displayName: 'Different Person', phone: '9123 4567' } },
    });
    expect(created.possibleDuplicates).toEqual([
      { contactId: existing.contactId, memberId: existing.memberId, reasons: ['phone'] },
    ]);

    const suggestions = await t.run((ctx) => ctx.db.query('contactDuplicateSuggestions').collect());
    expect(suggestions).toHaveLength(2);
    expect(suggestions.find((row) => row.contactId === created.contactId)).toMatchObject({
      matchedContactId: existing.contactId,
      reasons: ['phone'],
      status: 'open',
    });
    expect(suggestions.find((row) => row.contactId === existing.contactId)).toMatchObject({
      matchedContactId: created.contactId,
      reasons: ['phone'],
      status: 'open',
    });

    const form = await storedForm(formId);
    expect(form?.juniorCommanderContactId).toBe(created.contactId);
    expect(form?.juniorCommanderName).toBe('Different Person');
  });

  test('updateParticularsContact refuses a caller without directory:manage', async () => {
    const { sessionId: adminSession, userId: adminUserId } = await loginAs({
      roleNames: ['jcep_admin'],
    });
    const commander = await createCommander(adminSession, 'Denied Contact');
    const formId = await insertLegacyReviewForm({
      createdBy: adminUserId,
      rotationYear: 2104,
      rotationNumber: 1,
      buddyName: 'Denied Buddy',
      juniorCommanderName: 'Denied Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2104, 0, 1),
    });
    const { sessionId } = await loginAs({});
    const before = await storedForm(formId);
    const contactsBefore = await contactsCount();

    await expect(
      t.mutation(api.reviewForms.updateParticularsContact, {
        sessionId,
        formId,
        role: 'buddy',
        expectedContactId: null,
        save: { contactId: commander.contactId },
      })
    ).rejects.toMatchObject({
      data: { code: 'FORBIDDEN', message: 'Forbidden: missing permission directory:manage' },
    });
    await expect(
      t.mutation(api.reviewForms.updateParticularsContact, {
        sessionId,
        formId,
        role: 'juniorCommander',
        expectedContactId: null,
        save: { create: { displayName: 'Forbidden Create' } },
      })
    ).rejects.toMatchObject({
      data: { code: 'FORBIDDEN', message: 'Forbidden: missing permission directory:manage' },
    });

    expect(await storedForm(formId)).toEqual(before);
    expect(await contactsCount()).toEqual(contactsBefore);
  });

  test('updateParticularsContact refuses an unauthenticated caller with UNAUTHORIZED', async () => {
    const { sessionId: adminSession, userId: adminUserId } = await loginAs({
      roleNames: ['jcep_admin'],
    });
    const commander = await createCommander(adminSession, 'Anon Contact');
    const formId = await insertLegacyReviewForm({
      createdBy: adminUserId,
      rotationYear: 2105,
      rotationNumber: 1,
      buddyName: 'Anon Buddy',
      juniorCommanderName: 'Anon Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2105, 0, 1),
    });

    await expect(
      t.mutation(api.reviewForms.updateParticularsContact, {
        sessionId: 'sess-unknown-unauth' as SessionId,
        formId,
        role: 'buddy',
        expectedContactId: null,
        save: { contactId: commander.contactId },
      })
    ).rejects.toMatchObject({
      data: { code: 'UNAUTHORIZED', message: 'You must be logged in' },
    });
  });

  test('getReviewForm returns both member IDs on every signed-in branch', async () => {
    const { sessionId: adminSession, userId: adminUserId } = await loginAs({
      roleNames: ['jcep_admin'],
    });
    const buddy = await createCommander(adminSession, 'Projection Buddy');
    const junior = await t.mutation(api.directory.contacts.createContact, {
      sessionId: adminSession,
      displayName: 'Projection Junior',
    });
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId: adminSession,
      rotationYear: 2106,
      rotationNumber: 1,
      buddyUserId: null,
      buddyContactId: buddy.contactId,
      juniorCommanderUserId: null,
      juniorCommanderContactId: junior.contactId,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2106, 0, 1),
    });

    // Admin branch.
    const adminRead = await t.query(api.reviewForms.getReviewForm, {
      sessionId: adminSession,
      formId,
    });
    expect(adminRead?.buddyMemberId).toBe(buddy.memberId);
    expect(adminRead?.juniorCommanderMemberId).toBe(junior.memberId);
    expect(adminRead?.viewerAccess).toEqual({ isAdmin: true, isBuddy: false, isJC: false });

    // JC branch with hidden buddy responses.
    const { sessionId: jcSession, userId: jcUserId } = await loginAs({});
    await t.run((ctx) => ctx.db.patch('contacts', junior.contactId, { userId: jcUserId }));
    const jcRead = await t.query(api.reviewForms.getReviewForm, {
      sessionId: jcSession,
      formId,
    });
    expect(jcRead?.buddyMemberId).toBe(buddy.memberId);
    expect(jcRead?.juniorCommanderMemberId).toBe(junior.memberId);
    expect(jcRead?.viewerAccess).toEqual({ isAdmin: false, isBuddy: false, isJC: true });
    expect(jcRead?.buddyEvaluation).toBeNull();

    // Buddy branch with hidden JC responses.
    const { sessionId: buddySession, userId: buddyUserId } = await loginAs({});
    await t.run((ctx) => ctx.db.patch('contacts', buddy.contactId, { userId: buddyUserId }));
    const buddyRead = await t.query(api.reviewForms.getReviewForm, {
      sessionId: buddySession,
      formId,
    });
    expect(buddyRead?.buddyMemberId).toBe(buddy.memberId);
    expect(buddyRead?.juniorCommanderMemberId).toBe(junior.memberId);
    expect(buddyRead?.viewerAccess).toEqual({ isAdmin: false, isBuddy: true, isJC: false });
    expect(buddyRead?.jcReflection).toBeNull();
    expect(buddyRead?.jcFeedback).toBeNull();

    // Default branch once both sections are visible.
    await t.run((ctx) =>
      ctx.db.patch('reviewForms', formId, {
        jcResponsesVisibleToBuddy: true,
        buddyResponsesVisibleToJC: true,
      })
    );
    const defaultRead = await t.query(api.reviewForms.getReviewForm, {
      sessionId: buddySession,
      formId,
    });
    expect(defaultRead?.buddyMemberId).toBe(buddy.memberId);
    expect(defaultRead?.juniorCommanderMemberId).toBe(junior.memberId);

    // Unlinked legacy form projects null for both member IDs.
    const legacyFormId = await insertLegacyReviewForm({
      createdBy: adminUserId,
      rotationYear: 2106,
      rotationNumber: 2,
      buddyName: 'Legacy Buddy',
      juniorCommanderName: 'Legacy Junior',
      evaluationDate: Date.UTC(2106, 0, 2),
    });
    const legacyRead = await t.query(api.reviewForms.getReviewForm, {
      sessionId: adminSession,
      formId: legacyFormId,
    });
    expect(legacyRead?.buddyMemberId).toBeNull();
    expect(legacyRead?.juniorCommanderMemberId).toBeNull();
  });

  test('updateParticulars refuses buddyName and juniorCommanderName and keeps other fields working', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2107,
      rotationNumber: 1,
      buddyName: 'Fixed Buddy',
      juniorCommanderName: 'Fixed Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2107, 0, 1),
    });

    await expect(
      t.mutation(api.reviewForms.updateParticulars, {
        sessionId,
        formId,
        buddyName: 'Typed Buddy',
      })
    ).rejects.toMatchObject({
      data: { code: 'INVALID_INPUT', message: 'Buddy name must change through a contact link' },
    });
    await expect(
      t.mutation(api.reviewForms.updateParticulars, {
        sessionId,
        formId,
        juniorCommanderName: 'Typed Junior',
      })
    ).rejects.toMatchObject({
      data: {
        code: 'INVALID_INPUT',
        message: 'Junior Commander name must change through a contact link',
      },
    });
    // A mixed call is refused whole and writes nothing.
    await expect(
      t.mutation(api.reviewForms.updateParticulars, {
        sessionId,
        formId,
        buddyName: 'Typed Buddy',
        ageGroup: 'DR',
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });

    const unchanged = await storedForm(formId);
    expect(unchanged?.buddyName).toBe('Fixed Buddy');
    expect(unchanged?.juniorCommanderName).toBe('Fixed Junior');
    expect(unchanged?.ageGroup).toBe('RK');

    // Rotation and age group edits without names still succeed.
    await t.mutation(api.reviewForms.updateParticulars, {
      sessionId,
      formId,
      ageGroup: 'DR',
      rotationNumber: 2,
    });
    const updated = await storedForm(formId);
    expect(updated?.ageGroup).toBe('DR');
    expect(updated?.rotationNumber).toBe(2);
    expect(updated?.rotationYear).toBe(2107);
  });

  test('updateParticularsByToken refuses name arguments and keeps token edits working', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const buddy = await createCommander(sessionId, 'Token Fixed Buddy');
    const junior = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Token Fixed Junior',
    });
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: 2108,
      rotationNumber: 1,
      buddyUserId: null,
      buddyContactId: buddy.contactId,
      juniorCommanderUserId: null,
      juniorCommanderContactId: junior.contactId,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2108, 0, 1),
    });
    const stored = await storedForm(formId);
    const accessToken = stored?.buddyAccessToken ?? '';

    await expect(
      t.mutation(api.reviewForms.updateParticularsByToken, {
        accessToken,
        formId,
        buddyName: 'Typed Buddy',
      })
    ).rejects.toMatchObject({
      data: { code: 'INVALID_INPUT', message: 'Buddy name must change through a contact link' },
    });
    await expect(
      t.mutation(api.reviewForms.updateParticularsByToken, {
        accessToken,
        formId,
        juniorCommanderName: 'Typed Junior',
      })
    ).rejects.toMatchObject({
      data: {
        code: 'INVALID_INPUT',
        message: 'Junior Commander name must change through a contact link',
      },
    });
    await expect(
      t.mutation(api.reviewForms.updateParticularsByToken, {
        accessToken,
        formId,
        buddyName: 'Typed Buddy',
        ageGroup: 'DR',
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });

    const unchanged = await storedForm(formId);
    expect(unchanged?.buddyName).toBe('Token Fixed Buddy');
    expect(unchanged?.juniorCommanderName).toBe('Token Fixed Junior');
    expect(unchanged?.ageGroup).toBe('RK');

    // Rotation and age group edits with the token still succeed.
    await t.mutation(api.reviewForms.updateParticularsByToken, {
      accessToken,
      formId,
      ageGroup: 'AR',
      rotationNumber: 3,
    });
    const updated = await storedForm(formId);
    expect(updated?.ageGroup).toBe('AR');
    expect(updated?.rotationNumber).toBe(3);
    expect(updated?.rotationYear).toBe(2108);
  });
});
