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

/** Create a form through the admin path and return its two access tokens. */
async function createFormWithTokens(
  sessionId: SessionId,
  input: {
    year: number;
    rotationNumber?: number;
    buddyContactId: Id<'contacts'>;
    juniorCommanderContactId: Id<'contacts'>;
  }
): Promise<{ formId: Id<'reviewForms'>; buddyAccessToken: string; jcAccessToken: string }> {
  const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
    sessionId,
    rotationYear: input.year,
    rotationNumber: input.rotationNumber ?? 1,
    buddyUserId: null,
    buddyContactId: input.buddyContactId,
    juniorCommanderUserId: null,
    juniorCommanderContactId: input.juniorCommanderContactId,
    ageGroup: 'RK',
    evaluationDate: Date.UTC(input.year, 0, 1),
  });
  const stored = await storedForm(formId);
  if (!stored) throw new Error('Form missing after create');
  return {
    formId,
    buddyAccessToken: stored.buddyAccessToken,
    jcAccessToken: stored.jcAccessToken,
  };
}

/** The six fields a token option row may carry, sorted. */
const CONTACT_OPTION_ROW_KEYS = [
  'birthYear',
  'contactId',
  'displayName',
  'memberId',
  'phoneLast4',
  'stage',
];

/** Snapshot every table a refused save must leave unchanged. */
async function refusalSnapshot(formId: Id<'reviewForms'>) {
  return await t.run(async (ctx) => ({
    form: await ctx.db.get('reviewForms', formId),
    auditCount: (await ctx.db.query('contactAuditEntries').collect()).length,
    contacts: await ctx.db.query('contacts').collect(),
    roleCount: (await ctx.db.query('contactRoles').collect()).length,
    duplicateHintCount: (await ctx.db.query('contactDuplicateSuggestions').collect()).length,
  }));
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

  test('token read returns both contact links and member IDs for a linked form', async () => {
    const evaluationDate = Date.UTC(2130, 0, 1);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { rotationId, participantId } = await seedParticipant(sessionId, {
      year: 2130,
      slot: 1,
      name: 'Token Link Junior',
      ageGroup: 'AR',
      evaluationDate,
    });
    const participant = await t.run((ctx) => ctx.db.get('rotationParticipants', participantId));
    const participantContactId = participant?.contactId;
    if (!participantContactId) throw new Error('Participant contact missing');
    const juniorCommander = await t.run((ctx) => ctx.db.get('contacts', participantContactId));
    if (!juniorCommander) throw new Error('Junior Commander contact missing');
    const buddy = await createCommander(sessionId, 'Token Link Buddy');
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: 2130,
      rotationNumber: 1,
      buddyUserId: null,
      buddyContactId: buddy.contactId,
      juniorCommanderUserId: null,
      ageGroup: 'AR',
      evaluationDate,
      rotationId,
      rotationParticipantId: participantId,
    });
    const stored = await storedForm(formId);
    if (!stored) throw new Error('Form missing after create');

    const buddyRead = await t.query(api.reviewForms.getReviewFormByToken, {
      accessToken: stored.buddyAccessToken,
    });
    expect(buddyRead).toEqual({
      form: {
        ...stored,
        jcReflection: null,
        jcFeedback: null,
        buddyMemberId: buddy.memberId,
        juniorCommanderMemberId: juniorCommander.memberId,
      },
      accessLevel: 'buddy',
    });
    expect(buddyRead?.form.buddyContactId).toBe(buddy.contactId);
    expect(buddyRead?.form.juniorCommanderContactId).toBe(juniorCommander._id);
    expect(Object.keys(buddyRead ?? {}).sort()).toEqual(['accessLevel', 'form']);
    expect(Object.keys(buddyRead?.form ?? {}).sort()).toEqual([
      '_creationTime',
      '_id',
      'ageGroup',
      'buddyAccessToken',
      'buddyContactId',
      'buddyEvaluation',
      'buddyMemberId',
      'buddyName',
      'buddyResponsesVisibleToJC',
      'buddyUserId',
      'createdBy',
      'evaluationDate',
      'jcAccessToken',
      'jcFeedback',
      'jcReflection',
      'jcResponsesVisibleToBuddy',
      'juniorCommanderContactId',
      'juniorCommanderMemberId',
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
    expect(buddyRead !== null && 'viewerAccess' in buddyRead.form).toBe(false);

    const jcRead = await t.query(api.reviewForms.getReviewFormByToken, {
      accessToken: stored.jcAccessToken,
    });
    expect(jcRead).toEqual({
      form: {
        ...stored,
        buddyEvaluation: null,
        buddyMemberId: buddy.memberId,
        juniorCommanderMemberId: juniorCommander.memberId,
      },
      accessLevel: 'jc',
    });
    expect(jcRead?.form.buddyMemberId).toBe(buddy.memberId);
    expect(jcRead?.form.juniorCommanderMemberId).toBe(juniorCommander.memberId);
  });

  test('token read returns four null contact fields for a legacy unlinked form', async () => {
    const { userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2110,
      rotationNumber: 1,
      buddyName: 'Legacy Unlinked Buddy',
      juniorCommanderName: 'Legacy Unlinked Junior',
    });
    const stored = await storedForm(formId);
    if (!stored) throw new Error('Form missing');

    for (const accessToken of [stored.buddyAccessToken, stored.jcAccessToken]) {
      const result = await t.query(api.reviewForms.getReviewFormByToken, { accessToken });
      expect(result?.form.buddyContactId).toBeNull();
      expect(result?.form.juniorCommanderContactId).toBeNull();
      expect(result?.form.buddyMemberId).toBeNull();
      expect(result?.form.juniorCommanderMemberId).toBeNull();
    }
  });

  test('token read throws on an expired token', async () => {
    const { userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2110,
      rotationNumber: 2,
    });
    const stored = await storedForm(formId);
    if (!stored) throw new Error('Form missing');
    await t.run((ctx) =>
      ctx.db.patch('reviewForms', formId, { tokenExpiresAt: Date.now() - 1000 })
    );

    await expect(
      t.query(api.reviewForms.getReviewFormByToken, { accessToken: stored.buddyAccessToken })
    ).rejects.toThrow('Access token has expired');
    await expect(
      t.query(api.reviewForms.getReviewFormByToken, { accessToken: stored.jcAccessToken })
    ).rejects.toThrow('Access token has expired');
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
      data: {
        code: 'FORBIDDEN',
        message: 'You do not have permission to perform this action',
        details: { permission: 'directory:manage' },
      },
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
      data: {
        code: 'FORBIDDEN',
        message: 'You do not have permission to perform this action',
        details: { permission: 'directory:manage' },
      },
    });

    expect(await storedForm(formId)).toEqual(before);
    expect(await contactsCount()).toEqual(contactsBefore);
  });

  test('updateParticularsContact refuses an unauthenticated caller with NOT_AUTHENTICATED', async () => {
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
      data: { code: 'NOT_AUTHENTICATED', message: 'You must be logged in' },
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

  test('listContactOptionsByToken returns only active contacts in the requested role scope for either token', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Optscope Commander',
      phone: '9123 4567',
      birthYear: 2001,
      asCommander: true,
    });
    const contactOnly = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Optscope Recruit',
    });
    const archived = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Optscope Archived',
      asCommander: true,
    });
    await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: archived.memberId,
    });
    const merged = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Optscope Merged',
      asCommander: true,
    });
    const survivor = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Partner Survivor',
    });
    await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: merged.memberId,
      survivor: survivor.memberId,
    });
    const partner = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Form Partner',
    });
    const { buddyAccessToken, jcAccessToken } = await createFormWithTokens(sessionId, {
      year: 2111,
      buddyContactId: commander.contactId,
      juniorCommanderContactId: partner.contactId,
    });

    const commanderRow = {
      contactId: commander.contactId,
      memberId: commander.memberId,
      displayName: 'Optscope Commander',
      stage: 'commander' as const,
      phoneLast4: '4567',
      birthYear: 2001,
    };
    const contactOnlyRow = {
      contactId: contactOnly.contactId,
      memberId: contactOnly.memberId,
      displayName: 'Optscope Recruit',
      stage: 'contact_only' as const,
      phoneLast4: null,
      birthYear: null,
    };

    for (const accessToken of [buddyAccessToken, jcAccessToken]) {
      const buddyResult = await t.query(api.reviewForms.listContactOptionsByToken, {
        accessToken,
        role: 'buddy',
        search: 'Optscope',
      });
      expect(buddyResult).toEqual({ rows: [commanderRow], refusal: null });
      expect(Object.keys(buddyResult).sort()).toEqual(['refusal', 'rows']);
      expect(Object.keys(buddyResult.rows[0] ?? {}).sort()).toEqual(CONTACT_OPTION_ROW_KEYS);

      const jcResult = await t.query(api.reviewForms.listContactOptionsByToken, {
        accessToken,
        role: 'juniorCommander',
        search: 'Optscope',
      });
      expect(jcResult).toEqual({ rows: [commanderRow, contactOnlyRow], refusal: null });
      expect(Object.keys(jcResult.rows[1] ?? {}).sort()).toEqual(CONTACT_OPTION_ROW_KEYS);
    }
  });

  test('listContactOptionsByToken caps rows at 20 in name order with no total count', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const buddy = await createCommander(sessionId, 'Cap Form Commander');
    const partner = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Cap Form Partner',
    });
    for (let index = 1; index <= 25; index += 1) {
      await createCommander(sessionId, `Optcap ${String(index).padStart(2, '0')}`);
    }
    const { buddyAccessToken } = await createFormWithTokens(sessionId, {
      year: 2112,
      buddyContactId: buddy.contactId,
      juniorCommanderContactId: partner.contactId,
    });

    const result = await t.query(api.reviewForms.listContactOptionsByToken, {
      accessToken: buddyAccessToken,
      role: 'buddy',
      search: 'Optcap',
    });
    expect(result.refusal).toBeNull();
    expect(result.rows).toHaveLength(20);
    expect(result.rows.map((row) => row.displayName)).toEqual(
      Array.from({ length: 20 }, (_, index) => `Optcap ${String(index + 1).padStart(2, '0')}`)
    );
    expect(Object.keys(result).sort()).toEqual(['refusal', 'rows']);
  });

  test('listContactOptionsByToken refuses an unknown token and returns role-scoped rows for another form token', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Otherform Commander',
      asCommander: true,
    });
    const partner = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Otherform Partner',
    });
    const formA = await createFormWithTokens(sessionId, {
      year: 2113,
      rotationNumber: 1,
      buddyContactId: commander.contactId,
      juniorCommanderContactId: partner.contactId,
    });
    const formB = await createFormWithTokens(sessionId, {
      year: 2113,
      rotationNumber: 2,
      buddyContactId: commander.contactId,
      juniorCommanderContactId: partner.contactId,
    });

    const unknown = await t.query(api.reviewForms.listContactOptionsByToken, {
      accessToken: 'not-a-form-token',
      role: 'buddy',
      search: 'Otherform',
    });
    expect(unknown).toEqual({ rows: [], refusal: 'invalid_token' });

    // A valid token for another form gets the same role-scoped directory rows and no form data.
    const fromFormA = await t.query(api.reviewForms.listContactOptionsByToken, {
      accessToken: formA.buddyAccessToken,
      role: 'buddy',
      search: 'Otherform',
    });
    const fromFormB = await t.query(api.reviewForms.listContactOptionsByToken, {
      accessToken: formB.buddyAccessToken,
      role: 'buddy',
      search: 'Otherform',
    });
    expect(fromFormA.refusal).toBeNull();
    expect(fromFormA).toEqual(fromFormB);
    const serialized = JSON.stringify(fromFormB);
    expect(serialized).not.toContain(String(formA.formId));
    expect(serialized).not.toContain(String(formB.formId));
  });

  test('listContactOptionsByToken returns invalid_token for an expired token on either role', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await createCommander(sessionId, 'Expiredopt Commander');
    const partner = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Expiredopt Partner',
    });
    const { formId, buddyAccessToken, jcAccessToken } = await createFormWithTokens(sessionId, {
      year: 2114,
      buddyContactId: commander.contactId,
      juniorCommanderContactId: partner.contactId,
    });
    await t.run((ctx) =>
      ctx.db.patch('reviewForms', formId, { tokenExpiresAt: Date.now() - 1000 })
    );

    for (const accessToken of [buddyAccessToken, jcAccessToken]) {
      const result = await t.query(api.reviewForms.listContactOptionsByToken, {
        accessToken,
        role: 'buddy',
        search: 'Expiredopt',
      });
      expect(result).toEqual({ rows: [], refusal: 'invalid_token' });
      const shortTerm = await t.query(api.reviewForms.listContactOptionsByToken, {
        accessToken,
        role: 'juniorCommander',
        search: 'a',
      });
      expect(shortTerm).toEqual({ rows: [], refusal: 'invalid_token' });
    }
  });

  test('listContactOptionsByToken returns form_submitted for a submitted form before the term check', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await createCommander(sessionId, 'Submittedopt Commander');
    const partner = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Submittedopt Partner',
    });
    const { formId, buddyAccessToken, jcAccessToken } = await createFormWithTokens(sessionId, {
      year: 2115,
      buddyContactId: commander.contactId,
      juniorCommanderContactId: partner.contactId,
    });
    await t.run((ctx) => ctx.db.patch('reviewForms', formId, { status: 'submitted' }));

    for (const accessToken of [buddyAccessToken, jcAccessToken]) {
      const result = await t.query(api.reviewForms.listContactOptionsByToken, {
        accessToken,
        role: 'buddy',
        search: 'Submittedopt',
      });
      expect(result).toEqual({ rows: [], refusal: 'form_submitted' });
      const shortTerm = await t.query(api.reviewForms.listContactOptionsByToken, {
        accessToken,
        role: 'juniorCommander',
        search: 'a',
      });
      expect(shortTerm).toEqual({ rows: [], refusal: 'form_submitted' });
    }
  });

  test('listContactOptionsByToken returns no rows for short and blank terms and refuses before the term check', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await createCommander(sessionId, 'Shortterm Commander');
    const partner = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Shortterm Partner',
    });
    const { buddyAccessToken } = await createFormWithTokens(sessionId, {
      year: 2116,
      buddyContactId: commander.contactId,
      juniorCommanderContactId: partner.contactId,
    });

    for (const search of ['a', '', '   ']) {
      const result = await t.query(api.reviewForms.listContactOptionsByToken, {
        accessToken: buddyAccessToken,
        role: 'juniorCommander',
        search,
      });
      expect(result).toEqual({ rows: [], refusal: null });
    }
    await expect(
      t.query(api.reviewForms.listContactOptionsByToken, {
        accessToken: 'not-a-form-token',
        role: 'juniorCommander',
        search: 'a',
      })
    ).resolves.toEqual({ rows: [], refusal: 'invalid_token' });
  });

  test('listContactOptionsByToken requires accessToken, role and search arguments', async () => {
    await expect(
      t.query(api.reviewForms.listContactOptionsByToken, {
        role: 'buddy',
        search: 'ab',
      } as never)
    ).rejects.toThrow('Missing required field `accessToken`');
    await expect(
      t.query(api.reviewForms.listContactOptionsByToken, {
        accessToken: 'x',
        search: 'ab',
      } as never)
    ).rejects.toThrow('Missing required field `role`');
    await expect(
      t.query(api.reviewForms.listContactOptionsByToken, {
        accessToken: 'x',
        role: 'buddy',
      } as never)
    ).rejects.toThrow('Missing required field `search`');
    await expect(
      t.query(api.reviewForms.listContactOptionsByToken, {
        accessToken: 'x',
        role: 'nephew',
        search: 'ab',
      } as never)
    ).rejects.toThrow('Validator error');
  });

  test('listContactOptionsByToken returns only the six picker fields', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const tagged = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Privatepick Commander',
      phone: '9876 5432',
      email: 'private.pick@example.com',
      birthYear: 2002,
      asCommander: true,
    });
    await t.mutation(api.directory.tags.addContactTag, {
      sessionId,
      contact: tagged.memberId,
      tag: 'jcep_batch:2099',
    });
    await t.run((ctx) => ctx.db.patch('contacts', tagged.contactId, { userId }));
    const partner = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Privatepick Partner',
    });
    const { formId } = await createFormWithTokens(sessionId, {
      year: 2117,
      buddyContactId: tagged.contactId,
      juniorCommanderContactId: partner.contactId,
    });
    const stored = await storedForm(formId);
    if (!stored) throw new Error('Form missing after create');

    const result = await t.query(api.reviewForms.listContactOptionsByToken, {
      accessToken: stored.buddyAccessToken,
      role: 'buddy',
      search: 'Privatepick',
    });
    expect(result).toEqual({
      rows: [
        {
          contactId: tagged.contactId,
          memberId: tagged.memberId,
          displayName: 'Privatepick Commander',
          stage: 'commander',
          phoneLast4: '5432',
          birthYear: 2002,
        },
      ],
      refusal: null,
    });
    expect(Object.keys(result.rows[0] ?? {}).sort()).toEqual(CONTACT_OPTION_ROW_KEYS);

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('private.pick@example.com');
    expect(serialized).not.toContain('98765432');
    expect(serialized).not.toContain('9876 5432');
    expect(serialized).not.toContain(String(userId));
    expect(serialized).not.toContain('userId');
    expect(serialized).not.toContain('jcep_batch');
    expect(serialized).not.toContain(String(formId));
  });

  test('listContactOptionsByToken finds active contacts by member ID, phone and email without exposing them', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Searchkind Commander',
      phone: '9111 2222',
      email: 'searchkind@example.com',
      asCommander: true,
    });
    const contactOnly = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Searchkind Recruit',
      phone: '9111 2222',
      email: 'searchkind@example.com',
    });
    const archived = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Searchkind Archived',
      phone: '9111 2222',
      email: 'searchkind@example.com',
      asCommander: true,
    });
    await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: archived.memberId,
    });
    const partner = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Searchkind Partner',
    });
    const { buddyAccessToken } = await createFormWithTokens(sessionId, {
      year: 2118,
      buddyContactId: commander.contactId,
      juniorCommanderContactId: partner.contactId,
    });

    const byMemberId = await t.query(api.reviewForms.listContactOptionsByToken, {
      accessToken: buddyAccessToken,
      role: 'juniorCommander',
      search: commander.memberId,
    });
    expect(byMemberId.refusal).toBeNull();
    expect(byMemberId.rows.map((row) => row.memberId)).toEqual([commander.memberId]);

    for (const search of ['2222', '91112222', 'searchkind@example.com']) {
      const buddyResult = await t.query(api.reviewForms.listContactOptionsByToken, {
        accessToken: buddyAccessToken,
        role: 'buddy',
        search,
      });
      expect(buddyResult.refusal).toBeNull();
      expect(buddyResult.rows.map((row) => row.memberId)).toEqual([commander.memberId]);

      const jcResult = await t.query(api.reviewForms.listContactOptionsByToken, {
        accessToken: buddyAccessToken,
        role: 'juniorCommander',
        search,
      });
      expect(jcResult.refusal).toBeNull();
      expect(jcResult.rows.map((row) => row.memberId)).toEqual([
        commander.memberId,
        contactOnly.memberId,
      ]);
      const serialized = JSON.stringify(jcResult);
      expect(serialized).not.toContain('searchkind@example.com');
      expect(serialized).not.toContain('91112222');
      expect(serialized).not.toContain('9111 2222');
    }
  });

  test('updateParticularsContactByToken links a contact with an access_link audit and no user id', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const contactA = await createCommander(sessionId, 'Token Link Old Commander');
    const contactB = await createCommander(sessionId, 'Token Link New Commander');
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2119,
      rotationNumber: 1,
      buddyName: 'Stale Buddy Name',
      juniorCommanderName: 'Some Junior',
      buddyContactId: contactA.contactId,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2119, 0, 1),
    });
    const stored = await storedForm(formId);
    if (!stored) throw new Error('Form missing');

    const result = await t.mutation(api.reviewForms.updateParticularsContactByToken, {
      accessToken: stored.buddyAccessToken,
      formId,
      role: 'buddy',
      expectedContactId: contactA.contactId,
      contactId: contactB.contactId,
    });
    expect(result).toEqual({ contactId: contactB.contactId, memberId: contactB.memberId });

    const form = await storedForm(formId);
    expect(form?.buddyContactId).toBe(contactB.contactId);
    expect(form?.buddyName).toBe('Token Link New Commander');
    expect(form?.juniorCommanderName).toBe('Some Junior');

    // Linking never renames either contact.
    const storedA = await t.run((ctx) => ctx.db.get('contacts', contactA.contactId));
    const storedB = await t.run((ctx) => ctx.db.get('contacts', contactB.contactId));
    expect(storedA?.displayName).toBe('Token Link Old Commander');
    expect(storedB?.displayName).toBe('Token Link New Commander');

    const linkAuditsA = (await auditsForContact(contactA.contactId)).filter(
      (row) => row.action === 'link_review_form'
    );
    const linkAuditsB = (await auditsForContact(contactB.contactId)).filter(
      (row) => row.action === 'link_review_form'
    );
    expect(linkAuditsA).toHaveLength(1);
    expect(linkAuditsB).toHaveLength(1);
    for (const row of [linkAuditsA[0], linkAuditsB[0]]) {
      expect(row).toMatchObject({
        relatedId: String(formId),
        actorKind: 'access_link',
        changes: [
          {
            field: 'buddyFormLink',
            before: String(contactA.contactId),
            after: String(contactB.contactId),
          },
        ],
      });
      expect(row?.actorUserId).toBeUndefined();
    }
    const updates = await t.run(async (ctx) =>
      (await ctx.db.query('contactAuditEntries').collect()).filter((row) => row.action === 'update')
    );
    expect(updates).toEqual([]);
  });

  test('updateParticularsContactByToken lets either token link either field', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const oldBuddy = await createCommander(sessionId, 'Either Token Old Buddy');
    const newBuddy = await createCommander(sessionId, 'Either Token New Buddy');
    const initialJunior = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Either Token Initial Junior',
    });
    const newJunior = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Either Token New Junior',
    });
    const { formId, buddyAccessToken, jcAccessToken } = await createFormWithTokens(sessionId, {
      year: 2120,
      buddyContactId: oldBuddy.contactId,
      juniorCommanderContactId: initialJunior.contactId,
    });

    // The Junior Commander token links the Buddy field.
    await t.mutation(api.reviewForms.updateParticularsContactByToken, {
      accessToken: jcAccessToken,
      formId,
      role: 'buddy',
      expectedContactId: oldBuddy.contactId,
      contactId: newBuddy.contactId,
    });
    // The Buddy token links the Junior Commander field to a contact_only contact.
    await t.mutation(api.reviewForms.updateParticularsContactByToken, {
      accessToken: buddyAccessToken,
      formId,
      role: 'juniorCommander',
      expectedContactId: initialJunior.contactId,
      contactId: newJunior.contactId,
    });

    const form = await storedForm(formId);
    expect(form?.buddyContactId).toBe(newBuddy.contactId);
    expect(form?.buddyName).toBe('Either Token New Buddy');
    expect(form?.juniorCommanderContactId).toBe(newJunior.contactId);
    expect(form?.juniorCommanderName).toBe('Either Token New Junior');
  });

  test('updateParticularsContactByToken refreshes a stale name on a same-contact save without an audit', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await createCommander(sessionId, 'Current Token Name');
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2121,
      rotationNumber: 1,
      buddyName: 'Stale Token Name',
      juniorCommanderName: 'Some Junior',
      buddyContactId: commander.contactId,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2121, 0, 1),
    });
    const stored = await storedForm(formId);
    if (!stored) throw new Error('Form missing');
    const auditsBefore = (await auditsForContact(commander.contactId)).length;

    await t.mutation(api.reviewForms.updateParticularsContactByToken, {
      accessToken: stored.buddyAccessToken,
      formId,
      role: 'buddy',
      expectedContactId: commander.contactId,
      contactId: commander.contactId,
    });

    const form = await storedForm(formId);
    expect(form?.buddyContactId).toBe(commander.contactId);
    expect(form?.buddyName).toBe('Current Token Name');
    expect((await auditsForContact(commander.contactId)).length).toBe(auditsBefore);
  });

  test('updateParticularsContactByToken refuses a stale expectedContactId and keeps the newer link', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const contactA = await createCommander(sessionId, 'Token Stale Commander A');
    const contactB = await createCommander(sessionId, 'Token Newer Commander B');
    const archived = await createCommander(sessionId, 'Token Stale Archived');
    await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: archived.memberId,
    });
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2122,
      rotationNumber: 1,
      buddyName: 'Token Newer Commander B',
      juniorCommanderName: 'Some Junior',
      buddyContactId: contactB.contactId,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2122, 0, 1),
    });
    const stored = await storedForm(formId);
    if (!stored) throw new Error('Form missing');
    const before = await refusalSnapshot(formId);

    // The stale-link check runs before the contact checks, so a bad contactId is not reported.
    for (const contactId of [contactA.contactId, archived.contactId]) {
      await expect(
        t.mutation(api.reviewForms.updateParticularsContactByToken, {
          accessToken: stored.buddyAccessToken,
          formId,
          role: 'buddy',
          expectedContactId: contactA.contactId,
          contactId,
        })
      ).rejects.toMatchObject({ data: { code: 'CONFLICT', message: 'Form link changed' } });
    }

    expect(await refusalSnapshot(formId)).toEqual(before);
    expect((await storedForm(formId))?.buddyContactId).toBe(contactB.contactId);
  });

  test('updateParticularsContactByToken refuses a submitted form before the link check', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await createCommander(sessionId, 'Token Submitted Commander');
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2123,
      rotationNumber: 1,
      buddyName: 'Token Submitted Buddy',
      juniorCommanderName: 'Some Junior',
      buddyContactId: commander.contactId,
      status: 'submitted',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2123, 0, 1),
    });
    const stored = await storedForm(formId);
    if (!stored) throw new Error('Form missing');
    const before = await refusalSnapshot(formId);

    for (const expectedContactId of [commander.contactId, null]) {
      await expect(
        t.mutation(api.reviewForms.updateParticularsContactByToken, {
          accessToken: stored.buddyAccessToken,
          formId,
          role: 'buddy',
          expectedContactId,
          contactId: commander.contactId,
        })
      ).rejects.toMatchObject({ data: { code: 'CONFLICT', message: 'Form was submitted' } });
    }

    expect(await refusalSnapshot(formId)).toEqual(before);
  });

  test('updateParticularsContactByToken refuses an invalid, mismatched or expired token before other checks', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await createCommander(sessionId, 'Token Guard Commander');
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2124,
      rotationNumber: 1,
      buddyName: 'Token Guard Buddy',
      juniorCommanderName: 'Token Guard Junior',
      buddyContactId: commander.contactId,
      status: 'submitted',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2124, 0, 1),
    });
    const otherFormId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2125,
      rotationNumber: 1,
      buddyName: 'Other Token Buddy',
      juniorCommanderName: 'Other Token Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2125, 0, 1),
    });
    const stored = await storedForm(formId);
    const otherStored = await storedForm(otherFormId);
    if (!stored || !otherStored) throw new Error('Form missing');
    const before = await refusalSnapshot(formId);
    const unauthorized = {
      data: { code: 'UNAUTHORIZED', message: 'Access link is invalid or has expired' },
    };

    await expect(
      t.mutation(api.reviewForms.updateParticularsContactByToken, {
        accessToken: 'not-a-form-token',
        formId,
        role: 'buddy',
        expectedContactId: commander.contactId,
        contactId: commander.contactId,
      })
    ).rejects.toMatchObject(unauthorized);
    await expect(
      t.mutation(api.reviewForms.updateParticularsContactByToken, {
        accessToken: otherStored.buddyAccessToken,
        formId,
        role: 'buddy',
        expectedContactId: commander.contactId,
        contactId: commander.contactId,
      })
    ).rejects.toMatchObject(unauthorized);

    await t.run((ctx) =>
      ctx.db.patch('reviewForms', formId, { tokenExpiresAt: Date.now() - 1000 })
    );
    await expect(
      t.mutation(api.reviewForms.updateParticularsContactByToken, {
        accessToken: stored.jcAccessToken,
        formId,
        role: 'buddy',
        expectedContactId: commander.contactId,
        contactId: commander.contactId,
      })
    ).rejects.toMatchObject(unauthorized);

    const after = await refusalSnapshot(formId);
    expect(after.auditCount).toBe(before.auditCount);
    expect(after.form?.buddyContactId).toBe(commander.contactId);
    expect(after.form?.buddyName).toBe('Token Guard Buddy');
    expect(after.form?.status).toBe('submitted');
  });

  test('updateParticularsContactByToken refuses archived, merged and non-commander contacts', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2126,
      rotationNumber: 1,
      buddyName: 'Token Refusal Buddy',
      juniorCommanderName: 'Token Refusal Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2126, 0, 1),
    });
    const stored = await storedForm(formId);
    if (!stored) throw new Error('Form missing');
    const archived = await createCommander(sessionId, 'Token Refusal Archived');
    await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: archived.memberId,
    });
    const mergedSource = await createCommander(sessionId, 'Token Refusal Merged');
    const survivor = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Token Refusal Survivor',
    });
    await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: mergedSource.memberId,
      survivor: survivor.memberId,
    });
    const nonCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Token Refusal Plain',
    });
    const removed = await createCommander(sessionId, 'Token Refusal Removed');
    await t.run((ctx) => ctx.db.delete('contacts', removed.contactId));
    const before = await refusalSnapshot(formId);

    await expect(
      t.mutation(api.reviewForms.updateParticularsContactByToken, {
        accessToken: stored.buddyAccessToken,
        formId,
        role: 'buddy',
        expectedContactId: null,
        contactId: archived.contactId,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT', message: 'Contact is archived' } });
    await expect(
      t.mutation(api.reviewForms.updateParticularsContactByToken, {
        accessToken: stored.buddyAccessToken,
        formId,
        role: 'juniorCommander',
        expectedContactId: null,
        contactId: mergedSource.contactId,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT', message: 'Contact was merged' } });
    await expect(
      t.mutation(api.reviewForms.updateParticularsContactByToken, {
        accessToken: stored.buddyAccessToken,
        formId,
        role: 'buddy',
        expectedContactId: null,
        contactId: nonCommander.contactId,
      })
    ).rejects.toMatchObject({
      data: { code: 'INVALID_INPUT', message: 'Buddy must be a commander contact' },
    });
    await expect(
      t.mutation(api.reviewForms.updateParticularsContactByToken, {
        accessToken: stored.buddyAccessToken,
        formId,
        role: 'buddy',
        expectedContactId: null,
        contactId: removed.contactId,
      })
    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND', message: 'Contact not found' } });

    expect(await refusalSnapshot(formId)).toEqual(before);
  });

  test('updateParticularsContactByToken refuses a missing form with NOT_FOUND', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await createCommander(sessionId, 'Token Missing Commander');
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2127,
      rotationNumber: 1,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2127, 0, 1),
    });
    const stored = await storedForm(formId);
    if (!stored) throw new Error('Form missing');
    await t.run((ctx) => ctx.db.delete('reviewForms', formId));

    await expect(
      t.mutation(api.reviewForms.updateParticularsContactByToken, {
        accessToken: stored.buddyAccessToken,
        formId,
        role: 'buddy',
        expectedContactId: null,
        contactId: commander.contactId,
      })
    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND', message: 'Review form not found' } });
  });

  test('updateParticularsContactByToken refuses plain name arguments at argument validation', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const commander = await createCommander(sessionId, 'Token Name Arg Commander');
    const formId = await insertLegacyReviewForm({
      createdBy: userId,
      rotationYear: 2128,
      rotationNumber: 1,
      buddyName: 'Token Name Arg Buddy',
      juniorCommanderName: 'Token Name Arg Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2128, 0, 1),
    });
    const stored = await storedForm(formId);
    if (!stored) throw new Error('Form missing');
    const before = await refusalSnapshot(formId);
    const base = {
      accessToken: stored.buddyAccessToken,
      formId,
      role: 'buddy' as const,
      expectedContactId: null,
      contactId: commander.contactId,
    };

    await expect(
      t.mutation(api.reviewForms.updateParticularsContactByToken, {
        ...base,
        buddyName: 'Typed Buddy',
      } as never)
    ).rejects.toThrow('Unexpected field `buddyName`');
    await expect(
      t.mutation(api.reviewForms.updateParticularsContactByToken, {
        ...base,
        juniorCommanderName: 'Typed Junior',
      } as never)
    ).rejects.toThrow('Unexpected field `juniorCommanderName`');

    expect(await refusalSnapshot(formId)).toEqual(before);
  });
});
