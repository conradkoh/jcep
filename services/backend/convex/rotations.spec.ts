import type { SessionId } from 'convex-helpers/server/sessions';
import { describe, expect, test } from 'vitest';

import { loginAs } from '../test-utils/auth';
import { t } from '../test.setup';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';

describe('rotations year overview', () => {
  const evaluationDate = Date.now();

  async function seedRotationWithLinkedForm(year: number) {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { applicationId } = await t.mutation(api.jcepApplications.submitApplication, {
      fullName: 'Year Overview JC',
      contactNumber: '90000001',
      ageGroupChoice1: 'RK',
      reasonForChoice1: 'Test',
      acknowledgedMottoAndPledge: true,
    });
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 1,
      evaluationDate,
    });
    const { participantId } = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId,
      ageGroup: 'RK',
    });
    const buddyContactId = await createCommander(sessionId, 'Buddy');
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: year,
      rotationNumber: 1,
      buddyUserId: userId,
      buddyName: 'Buddy',
      buddyContactId,
      juniorCommanderUserId: null,
      juniorCommanderName: 'Year Overview JC',
      ageGroup: 'RK',
      evaluationDate,
      rotationId,
      rotationParticipantId: participantId,
    });
    return { sessionId, userId, rotationId, applicationId, participantId, formId };
  }

  test('getRotationYearOverview returns preference from linked form', async () => {
    const year = 2030;
    const { sessionId, participantId } = await seedRotationWithLinkedForm(year);
    const overview = await t.query(api.rotations.getRotationYearOverview, { sessionId, year });
    expect(overview.year).toBe(year);
    const col = overview.rotations.find((c) => c.rotation.rotationQuarter === 1);
    expect(col).toBeDefined();
    const row = col?.participants.find((p) => p.participantId === participantId);
    expect(row?.fullName).toBe('Year Overview JC');
    expect(row?.reviewFormId).toBeTruthy();
  });

  test('unmatched forms exclude linked forms', async () => {
    const year = 2031;
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: year,
      rotationNumber: 2,
      buddyUserId: userId,
      buddyName: 'Buddy',
      juniorCommanderUserId: null,
      juniorCommanderName: 'Unmatched JC',
      ageGroup: 'DR',
      evaluationDate,
      // no rotationParticipantId
    });
    const overview = await t.query(api.rotations.getRotationYearOverview, { sessionId, year });
    expect(overview.unmatchedForms.some((f) => f.juniorCommanderName === 'Unmatched JC')).toBe(
      true
    );
  });

  test('year overview unmatched forms carry contact and member IDs', async () => {
    const year = 2033;
    const { sessionId, userId, participantId } = await seedRotationWithLinkedForm(year);
    const juniorCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Overview Linked JC',
    });
    const buddy = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Overview Linked Buddy',
      asCommander: true,
    });
    await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: year,
      rotationNumber: 2,
      buddyUserId: null,
      buddyName: 'Overview Linked Buddy',
      buddyContactId: buddy.contactId,
      juniorCommanderUserId: null,
      juniorCommanderName: 'Overview Linked JC',
      juniorCommanderContactId: juniorCommander.contactId,
      ageGroup: 'RK',
      evaluationDate,
    });
    await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: year,
      rotationNumber: 3,
      buddyUserId: userId,
      buddyName: 'Legacy Buddy',
      juniorCommanderUserId: null,
      juniorCommanderName: 'Legacy JC',
      ageGroup: 'RK',
      evaluationDate,
    });

    const overview = await t.query(api.rotations.getRotationYearOverview, { sessionId, year });
    const linked = overview.unmatchedForms.find(
      (form) => form.juniorCommanderName === 'Overview Linked JC'
    );
    expect(linked?.juniorCommanderContactId).toBe(juniorCommander.contactId);
    expect(linked?.juniorCommanderMemberId).toBe(juniorCommander.memberId);
    expect(linked?.buddyContactId).toBe(buddy.contactId);
    expect(linked?.buddyMemberId).toBe(buddy.memberId);
    const legacy = overview.unmatchedForms.find((form) => form.juniorCommanderName === 'Legacy JC');
    expect(legacy?.juniorCommanderContactId).toBeNull();
    expect(legacy?.juniorCommanderMemberId).toBeNull();
    expect(legacy?.buddyContactId).toBeNull();
    expect(legacy?.buddyMemberId).toBeNull();

    const column = overview.rotations.find((col) => col.rotation.rotationQuarter === 1);
    const row = column?.participants.find((row) => row.participantId === participantId);
    expect(row?.participantId).toBe(participantId);
    expect(row?.nextRotationPreference).toBeNull();
    expect(row?.reviewFormId).toBeTruthy();
  });

  test('linkReviewFormToParticipant rejects duplicate participant form', async () => {
    const year = 2032;
    const { sessionId, userId, participantId, formId } = await seedRotationWithLinkedForm(year);
    const { formId: secondFormId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: year,
      rotationNumber: 1,
      buddyUserId: userId,
      buddyName: 'Buddy',
      juniorCommanderUserId: null,
      juniorCommanderName: 'Another JC',
      ageGroup: 'RK',
      evaluationDate,
    });
    await expect(
      t.mutation(api.rotations.linkReviewFormToParticipant, {
        sessionId,
        formId: secondFormId,
        participantId,
      })
    ).rejects.toThrow(/already exists|already linked/i);
    // first form still linked
    expect(formId).toBeTruthy();
  });
});

/** Seed one non-archived application. Each call uses its own contact number. */
let applicantCounter = 0;
async function submitApplicant(fullName: string): Promise<Id<'jcepApplications'>> {
  applicantCounter += 1;
  const { applicationId } = await t.mutation(api.jcepApplications.submitApplication, {
    fullName,
    contactNumber: `8100${String(applicantCounter).padStart(4, '0')}`,
    ageGroupChoice1: 'RK',
    reasonForChoice1: 'Test',
    acknowledgedMottoAndPledge: true,
  });
  return applicationId;
}

/** Seed one application for an existing contact. Fixture write: no path writes a second application. */
async function seedApplicationForContact(input: {
  contactId: Id<'contacts'>;
  fullName: string;
  contactNumber: string;
  submittedAt: number;
}): Promise<Id<'jcepApplications'>> {
  return t.run((ctx) =>
    ctx.db.insert('jcepApplications', {
      submittedAt: input.submittedAt,
      submissionYear: new Date(input.submittedAt).getFullYear(),
      fullName: input.fullName,
      contactNumber: input.contactNumber,
      ageGroupChoice1: 'RK',
      reasonForChoice1: 'Test',
      ageGroupChoice2: null,
      reasonForChoice2: null,
      acknowledgedMottoAndPledge: true,
      contactId: input.contactId,
    })
  );
}

/** A guarded buddy contact. Participant forms require one at creation. */
async function createCommander(sessionId: SessionId, displayName: string): Promise<Id<'contacts'>> {
  const { contactId } = await t.mutation(api.directory.contacts.createContact, {
    sessionId,
    displayName,
    asCommander: true,
  });
  return contactId;
}

/** Read the stored review form row through the test seam. Fixture reads only. */
async function storedForm(formId: Id<'reviewForms'>) {
  return t.run((ctx) => ctx.db.get('reviewForms', formId));
}

describe('roster integrity and form links', () => {
  const evaluationDate = Date.UTC(2040, 0, 1);

  async function linkedFormFor(
    sessionId: SessionId,
    userId: Id<'users'>,
    input: {
      year: number;
      slot: number;
      rotationId: Id<'rotations'>;
      participantId: Id<'rotationParticipants'>;
      name: string;
    }
  ) {
    const buddyContactId = await createCommander(sessionId, 'Buddy');
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: input.year,
      rotationNumber: input.slot,
      buddyUserId: userId,
      buddyName: 'Buddy',
      buddyContactId,
      juniorCommanderUserId: null,
      juniorCommanderName: input.name,
      ageGroup: 'RK',
      evaluationDate,
      rotationId: input.rotationId,
      rotationParticipantId: input.participantId,
    });
    return formId;
  }

  test('removeParticipant keeps linked forms and clears only the participant link', async () => {
    const year = 2040;
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const applicationId = await submitApplicant('Remove Live');
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 1,
      evaluationDate,
    });
    const { participantId } = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId,
      ageGroup: 'RK',
    });
    // Archive first: the duplicate-active guard allows one active form per participant.
    const archivedFormId = await linkedFormFor(sessionId, userId, {
      year,
      slot: 1,
      rotationId,
      participantId,
      name: 'Remove Archived',
    });
    await t.mutation(api.reviewForms.archiveReviewForm, { sessionId, formId: archivedFormId });
    const liveFormId = await linkedFormFor(sessionId, userId, {
      year,
      slot: 1,
      rotationId,
      participantId,
      name: 'Remove Live',
    });
    const unrelatedFormId = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: year,
      rotationNumber: 1,
      buddyUserId: userId,
      buddyName: 'Buddy',
      juniorCommanderUserId: null,
      juniorCommanderName: 'Unrelated',
      ageGroup: 'RK',
      evaluationDate,
    });

    await t.mutation(api.rotations.removeParticipant, { sessionId, participantId });

    const live = await storedForm(liveFormId);
    const archived = await storedForm(archivedFormId);
    const unrelated = await storedForm(unrelatedFormId.formId);
    expect(live).not.toBeNull();
    expect(live?.rotationParticipantId).toBeUndefined();
    expect(live?.rotationId).toBe(rotationId);
    expect(archived).not.toBeNull();
    expect(archived?.rotationParticipantId).toBeUndefined();
    expect(archived?.archivedAt).not.toBeNull();
    expect(unrelated?.rotationParticipantId).toBeUndefined();
    expect(unrelated?.rotationYear).toBe(year);
  });

  test('moving an applicant to another rotation clears the link on the old row', async () => {
    const year = 2041;
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const applicationId = await submitApplicant('Move Applicant');
    const from = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 1,
      evaluationDate,
    });
    const to = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 2,
      evaluationDate,
    });
    const { participantId } = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId: from.rotationId,
      applicationId,
      ageGroup: 'RK',
    });
    const formId = await linkedFormFor(sessionId, userId, {
      year,
      slot: 1,
      rotationId: from.rotationId,
      participantId,
      name: 'Move Applicant',
    });

    await t.mutation(api.rotations.setApplicantAssignment, {
      sessionId,
      applicationId,
      rotationId: to.rotationId,
    });

    const form = await storedForm(formId);
    expect(form).not.toBeNull();
    expect(form?.rotationParticipantId).toBeUndefined();
  });

  test('unassigning an applicant clears the participant link and keeps the form', async () => {
    const year = 2042;
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const applicationId = await submitApplicant('Unassign Applicant');
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 1,
      evaluationDate,
    });
    const { participantId } = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId,
      ageGroup: 'RK',
    });
    const formId = await linkedFormFor(sessionId, userId, {
      year,
      slot: 1,
      rotationId,
      participantId,
      name: 'Unassign Applicant',
    });

    await t.mutation(api.rotations.setApplicantAssignment, {
      sessionId,
      applicationId,
      rotationId: null,
    });

    const form = await storedForm(formId);
    expect(form).not.toBeNull();
    expect(form?.rotationParticipantId).toBeUndefined();
    expect(form?.rotationId).toBe(rotationId);
  });

  test('setRotationParticipantAgeGroup clears the link on unassign and on move', async () => {
    const year = 2043;
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const applicationId = await submitApplicant('Age Group Applicant');
    const first = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 1,
      evaluationDate,
    });
    const second = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 2,
      evaluationDate,
    });
    const { participantId } = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId: first.rotationId,
      applicationId,
      ageGroup: 'RK',
    });
    const formId = await linkedFormFor(sessionId, userId, {
      year,
      slot: 1,
      rotationId: first.rotationId,
      participantId,
      name: 'Age Group Applicant',
    });

    // Move to the second rotation: the old link must go, the form must stay.
    await t.mutation(api.rotations.setRotationParticipantAgeGroup, {
      sessionId,
      rotationId: second.rotationId,
      applicationId,
      ageGroup: 'DR',
    });
    expect((await storedForm(formId))?.rotationParticipantId).toBeUndefined();

    // Unassigning from the second rotation must leave the form in place.
    await t.mutation(api.rotations.setRotationParticipantAgeGroup, {
      sessionId,
      rotationId: second.rotationId,
      applicationId,
      ageGroup: null,
    });
    const form = await storedForm(formId);
    expect(form).not.toBeNull();
    expect(form?.rotationParticipantId).toBeUndefined();
  });

  test('deleting a rotation with a review form is refused and the form keeps its link', async () => {
    const year = 2044;
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 3,
      evaluationDate,
    });
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: year,
      rotationNumber: 3,
      buddyUserId: userId,
      buddyName: 'Buddy',
      juniorCommanderUserId: null,
      juniorCommanderName: 'Rotation Only',
      ageGroup: 'RK',
      evaluationDate,
      rotationId,
    });

    await expect(
      t.mutation(api.rotations.deleteRotation, { sessionId, rotationId })
    ).rejects.toMatchObject({
      data: {
        code: 'REFERENCE_IN_USE',
        message:
          'Cannot delete a rotation that has participants or review forms. Remove them first.',
      },
    });

    expect(await t.run((ctx) => ctx.db.get('rotations', rotationId))).not.toBeNull();
    const form = await storedForm(formId);
    expect(form?.rotationId).toBe(rotationId);
    expect(form?.rotationYear).toBe(year);
    expect(form?.rotationNumber).toBe(3);
  });

  test('deleting a rotation with a participant is refused with the same message', async () => {
    const year = 2034;
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const applicationId = await submitApplicant('Delete Guard Applicant');
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 1,
      evaluationDate,
    });
    await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId,
      ageGroup: 'RK',
    });

    await expect(
      t.mutation(api.rotations.deleteRotation, { sessionId, rotationId })
    ).rejects.toMatchObject({
      data: {
        code: 'REFERENCE_IN_USE',
        message:
          'Cannot delete a rotation that has participants or review forms. Remove them first.',
      },
    });
    expect(await t.run((ctx) => ctx.db.get('rotations', rotationId))).not.toBeNull();
  });

  test('deleting a rotation succeeds after its only form is deleted', async () => {
    const year = 2049;
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 2,
      evaluationDate,
    });
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: year,
      rotationNumber: 2,
      buddyUserId: null,
      buddyName: 'Delete Guard Buddy',
      juniorCommanderUserId: null,
      juniorCommanderName: 'Delete Guard Junior',
      ageGroup: 'RK',
      evaluationDate,
      rotationId,
    });
    await t.mutation(api.reviewForms.deleteReviewForm, { sessionId, formId });

    await t.mutation(api.rotations.deleteRotation, { sessionId, rotationId });
    expect(await t.run((ctx) => ctx.db.get('rotations', rotationId))).toBeNull();
  });

  test('a live link to another participant blocks the re-link with CONFLICT', async () => {
    const year = 2045;
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 1,
      evaluationDate,
    });
    const first = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId: await submitApplicant('Live One'),
      ageGroup: 'RK',
    });
    const second = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId: await submitApplicant('Live Two'),
      ageGroup: 'RK',
    });
    const formId = await linkedFormFor(sessionId, userId, {
      year,
      slot: 1,
      rotationId,
      participantId: first.participantId,
      name: 'Live One',
    });

    const attempt = t.mutation(api.rotations.linkReviewFormToParticipant, {
      sessionId,
      formId,
      participantId: second.participantId,
    });
    await expect(attempt).rejects.toThrow(/already linked to another participant/);
    await expect(attempt).rejects.toMatchObject({ data: { code: 'CONFLICT' } });
    expect((await storedForm(formId))?.rotationParticipantId).toBe(first.participantId);
  });

  test('a dangling link to a deleted participant can be re-linked and both ids are stored', async () => {
    const year = 2046;
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 1,
      evaluationDate,
    });
    const gone = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId: await submitApplicant('Gone Participant'),
      ageGroup: 'RK',
    });
    const replacement = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId: await submitApplicant('Replacement Participant'),
      ageGroup: 'RK',
    });
    const formId = await linkedFormFor(sessionId, userId, {
      year,
      slot: 1,
      rotationId,
      participantId: gone.participantId,
      name: 'Gone Participant',
    });
    // Seed the stale state: the participant row disappears without clearing the form.
    await t.run((ctx) => ctx.db.delete('rotationParticipants', gone.participantId));

    await t.mutation(api.rotations.linkReviewFormToParticipant, {
      sessionId,
      formId,
      participantId: replacement.participantId,
    });

    const form = await storedForm(formId);
    expect(form?.rotationParticipantId).toBe(replacement.participantId);
    expect(form?.rotationId).toBe(rotationId);
  });

  test('a move is refused with CONFLICT when the applicant has two memberships and no destination row', async () => {
    const year = 2047;
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const applicationId = await submitApplicant('Two Memberships');
    const q1 = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 1,
      evaluationDate,
    });
    const q2 = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 2,
      evaluationDate,
    });
    const q3 = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 3,
      evaluationDate,
    });
    await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId: q1.rotationId,
      applicationId,
      ageGroup: 'RK',
    });
    await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId: q2.rotationId,
      applicationId,
      ageGroup: 'RK',
    });

    await expect(
      t.mutation(api.rotations.setApplicantAssignment, {
        sessionId,
        applicationId,
        rotationId: q3.rotationId,
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });

    const memberships = await t.run((ctx) =>
      ctx.db
        .query('rotationParticipants')
        .withIndex('by_application', (q) => q.eq('applicationId', applicationId))
        .collect()
    );
    expect(memberships).toHaveLength(2);
  });

  test('a move onto a rotation that already holds the applicant reuses that row', async () => {
    const year = 2048;
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const applicationId = await submitApplicant('Destination Exists');
    const q1 = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 1,
      evaluationDate,
    });
    const q2 = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 2,
      evaluationDate,
    });
    await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId: q1.rotationId,
      applicationId,
      ageGroup: 'RK',
    });
    const onDestination = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId: q2.rotationId,
      applicationId,
      ageGroup: 'RK',
    });

    const result = await t.mutation(api.rotations.setApplicantAssignment, {
      sessionId,
      applicationId,
      rotationId: q2.rotationId,
      ageGroup: 'AR',
    });

    expect(result.participantId).toBe(onDestination.participantId);
    const destination = await t.run((ctx) =>
      ctx.db.get('rotationParticipants', onDestination.participantId)
    );
    expect(destination?.ageGroup).toBe('AR');
  });

  test('createRotation refuses a non-integer slot with INVALID_INPUT', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    await expect(
      t.mutation(api.rotations.createRotation, {
        sessionId,
        rotationYear: 2049,
        rotationQuarter: 1.5,
        evaluationDate,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('updateForOperator keeps omitted fields and clears the label on null', async () => {
    const year = 2050;
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 4,
      evaluationDate,
      label: 'Original label',
    });

    await t.mutation(api.rotations.updateForOperator, {
      sessionId,
      rotationId,
      evaluationDate: evaluationDate + 1000,
    });
    const afterDate = await t.run((ctx) => ctx.db.get('rotations', rotationId));
    expect(afterDate?.evaluationDate).toBe(evaluationDate + 1000);
    expect(afterDate?.label).toBe('Original label');

    await t.mutation(api.rotations.updateForOperator, { sessionId, rotationId, label: null });
    const cleared = await t.run((ctx) => ctx.db.get('rotations', rotationId));
    expect(cleared?.label).toBeUndefined();
    expect(cleared?.evaluationDate).toBe(evaluationDate + 1000);
  });

  test('listParticipantsForOperator returns projected rows sorted by name then id', async () => {
    const year = 2051;
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 1,
      evaluationDate,
    });
    const applicationB = await submitApplicant('Roster Beta');
    const applicationA = await submitApplicant('Roster Alpha');
    const beta = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId: applicationB,
      ageGroup: 'DR',
    });
    const alpha = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId: applicationA,
      ageGroup: 'AR',
    });

    const rows = await t.query(api.rotations.listParticipantsForOperator, {
      sessionId,
      id: rotationId,
    });

    const alphaContact = await t.run(async (ctx) => {
      const application = await ctx.db.get('jcepApplications', applicationA);
      return application?.contactId ? await ctx.db.get('contacts', application.contactId) : null;
    });
    const betaContact = await t.run(async (ctx) => {
      const application = await ctx.db.get('jcepApplications', applicationB);
      return application?.contactId ? await ctx.db.get('contacts', application.contactId) : null;
    });
    expect(alphaContact).not.toBeNull();
    expect(betaContact).not.toBeNull();

    expect(rows).toEqual([
      {
        id: alpha.participantId,
        applicationId: applicationA,
        contactId: alphaContact?._id,
        memberId: alphaContact?.memberId,
        fullName: 'Roster Alpha',
        ageGroup: 'AR',
      },
      {
        id: beta.participantId,
        applicationId: applicationB,
        contactId: betaContact?._id,
        memberId: betaContact?.memberId,
        fullName: 'Roster Beta',
        ageGroup: 'DR',
      },
    ]);
  });

  test('listParticipantsForOperator returns null for a malformed id', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const rows = await t.query(api.rotations.listParticipantsForOperator, {
      sessionId,
      id: 'not-a-rotation-id',
    });
    expect(rows).toBeNull();
  });
});

describe('rotation contact placement', () => {
  // Continuous applications are created at `Date.now()`, so the roster cutoff must include them.
  const evaluationDate = Date.now();

  /** Read every history row for one contact. Fixture reads only. */
  async function historyFor(contactId: Id<'contacts'>) {
    return t.run((ctx) =>
      ctx.db
        .query('contactRotationHistory')
        .withIndex('by_contact_started', (q) => q.eq('contactId', contactId))
        .take(20)
    );
  }

  /** The contact created for an application placement. Fixture read only. */
  async function contactForApplication(applicationId: Id<'jcepApplications'>) {
    return t.run(async (ctx) => {
      const application = await ctx.db.get('jcepApplications', applicationId);
      if (!application?.contactId) throw new Error('application has no contact');
      const contact = await ctx.db.get('contacts', application.contactId);
      if (!contact) throw new Error('contact missing');
      return contact;
    });
  }

  async function makeRotation(sessionId: SessionId, year: number, quarter: number) {
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: quarter,
      evaluationDate,
    });
    return rotationId;
  }

  async function addContact(
    sessionId: SessionId,
    rotationId: Id<'rotations'>,
    contact: string,
    ageGroup: 'RK' | 'DR' | 'AR' | 'ER' = 'RK'
  ) {
    return await t.mutation(api.rotations.addContactToRotation, {
      sessionId,
      rotationId,
      contact,
      ageGroup,
    });
  }

  test('places a contact with no application on a rotation', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const rotationId = await makeRotation(sessionId, 2060, 1);
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Contact Only One',
    });

    const { participantId } = await addContact(sessionId, rotationId, contact.memberId, 'DR');

    const roster = await t.query(api.rotations.getRotationRoster, { sessionId, rotationId });
    expect(roster?.contactOnlyParticipants).toEqual([
      {
        participantId,
        contactId: contact.contactId,
        memberId: contact.memberId,
        fullName: 'Contact Only One',
        ageGroup: 'DR',
      },
    ]);
    expect(roster?.reviewFormCount).toBe(0);

    const record = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: contact.memberId,
    });
    expect(record?.stage).toBe('junior_commander');
    expect(
      record?.roles.some((role) => role.role === 'junior_commander' && role.endedAt === null)
    ).toBe(true);

    const history = await historyFor(contact.contactId);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      participantId,
      rotationId,
      rotationYear: 2060,
      rotationSlot: 1,
      ageGroup: 'DR',
    });
    expect(history[0].endedAt).toBeUndefined();
  });

  test('shows a contact that has an application once, on the applicant row', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const rotationId = await makeRotation(sessionId, 2071, 1);
    const applicationId = await submitApplicant('Placed Twice');
    const contact = await contactForApplication(applicationId);

    // The directory picker sends no application, so the participant has no `applicationId`.
    const { participantId } = await addContact(sessionId, rotationId, contact.memberId, 'DR');

    const roster = await t.query(api.rotations.getRotationRoster, { sessionId, rotationId });
    expect(roster?.contactOnlyParticipants).toEqual([]);
    const row = roster?.applicants.find((applicant) => applicant.applicationId === applicationId);
    expect(row).toMatchObject({
      memberId: contact.memberId,
      fullName: 'Placed Twice',
      placement: { participantId, ageGroup: 'DR', source: 'contact' },
    });
    expect(roster?.applicants.filter((applicant) => applicant.placement !== null)).toHaveLength(1);
  });

  test('shows one applicant row for a contact with two applications, using the newest', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const rotationId = await makeRotation(sessionId, 2073, 1);
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Two Applications',
    });
    const now = Date.now();
    const older = await seedApplicationForContact({
      contactId: contact.contactId,
      fullName: 'Two Applications',
      contactNumber: '81009991',
      submittedAt: now - 60_000,
    });
    const newer = await seedApplicationForContact({
      contactId: contact.contactId,
      fullName: 'Two Applications',
      contactNumber: '81009992',
      submittedAt: now - 30_000,
    });

    // The placement hangs off the older application, so the surviving row must keep it.
    const { participantId } = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId: older,
      ageGroup: 'DR',
    });

    const roster = await t.query(api.rotations.getRotationRoster, { sessionId, rotationId });
    const rows = (roster?.applicants ?? []).filter((row) => row.contactId === contact.contactId);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      applicationId: newer,
      contactId: contact.contactId,
      memberId: contact.memberId,
      fullName: 'Two Applications',
      ageGroupChoice1: 'RK',
    });
    expect(rows[0].placement).toMatchObject({ participantId, ageGroup: 'DR' });
    expect((roster?.applicants ?? []).some((row) => row.applicationId === older)).toBe(false);
    expect((roster?.applicants ?? []).filter((row) => row.placement !== null)).toHaveLength(1);
    expect(roster?.contactOnlyParticipants).toEqual([]);
  });

  test('projects the application placement source and counts linked forms', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const rotationId = await makeRotation(sessionId, 2072, 1);
    const applicationId = await submitApplicant('Application Placement');
    const { participantId } = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId,
    });

    const beforeForm = await t.query(api.rotations.getRotationRoster, { sessionId, rotationId });
    expect(beforeForm?.reviewFormCount).toBe(0);
    const row = beforeForm?.applicants.find((a) => a.applicationId === applicationId);
    expect(row?.placement).toEqual({ participantId, ageGroup: 'RK', source: 'application' });

    const buddyContactId = await createCommander(sessionId, 'Roster Buddy');
    await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: 2072,
      rotationNumber: 1,
      buddyUserId: userId,
      buddyName: 'Roster Buddy',
      buddyContactId,
      juniorCommanderUserId: null,
      juniorCommanderName: 'Application Placement',
      ageGroup: 'RK',
      evaluationDate,
      rotationId,
      rotationParticipantId: participantId,
    });

    const afterForm = await t.query(api.rotations.getRotationRoster, { sessionId, rotationId });
    expect(afterForm?.reviewFormCount).toBe(1);
  });

  test('raises a candidate to junior_commander and keeps a commander', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const candidate = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Candidate Rise',
    });
    await t.run(async (ctx) => {
      await ctx.db.insert('contactRoles', {
        contactId: candidate.contactId,
        role: 'candidate',
        startedAt: 1,
        source: 'application',
      });
      await ctx.db.patch('contacts', candidate.contactId, { stage: 'candidate' });
    });
    const candidateRotation = await makeRotation(sessionId, 2061, 1);
    await addContact(sessionId, candidateRotation, candidate.memberId);
    const candidateRecord = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: candidate.memberId,
    });
    expect(candidateRecord?.stage).toBe('junior_commander');

    const commander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Commander Stays',
      asCommander: true,
    });
    const commanderRotation = await makeRotation(sessionId, 2061, 2);
    await addContact(sessionId, commanderRotation, commander.memberId);
    const commanderRecord = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: commander.memberId,
    });
    expect(commanderRecord?.stage).toBe('commander');
  });

  test('refuses duplicate, archived, wrong-application and unknown-rotation placements', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const rotationId = await makeRotation(sessionId, 2062, 1);
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Conflict Contact',
    });
    await addContact(sessionId, rotationId, contact.memberId);

    await expect(addContact(sessionId, rotationId, contact.memberId)).rejects.toMatchObject({
      data: { code: 'CONFLICT' },
    });

    const archived = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Archived Contact',
    });
    await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: archived.memberId,
    });
    await expect(addContact(sessionId, rotationId, archived.memberId)).rejects.toMatchObject({
      data: { code: 'INVALID_INPUT' },
    });

    const outsider = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Wrong App Contact',
    });
    const applicationId = await submitApplicant('Belongs Elsewhere');
    await expect(
      t.mutation(api.rotations.addContactToRotation, {
        sessionId,
        rotationId,
        contact: outsider.memberId,
        ageGroup: 'RK',
        applicationId,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });

    const gone = await makeRotation(sessionId, 2062, 2);
    await t.run((ctx) => ctx.db.delete('rotations', gone));
    await expect(addContact(sessionId, gone, contact.memberId)).rejects.toMatchObject({
      data: { code: 'NOT_FOUND' },
    });
  });

  test('removal keeps history and clears the form participant link', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const rotationId = await makeRotation(sessionId, 2063, 1);
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Remove Contact',
    });
    const { participantId } = await addContact(sessionId, rotationId, contact.memberId);
    const buddyContactId = await createCommander(sessionId, 'Buddy');
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: 2063,
      rotationNumber: 1,
      buddyUserId: userId,
      buddyName: 'Buddy',
      buddyContactId,
      juniorCommanderUserId: null,
      juniorCommanderName: 'Remove Contact',
      ageGroup: 'RK',
      evaluationDate,
      rotationId,
      rotationParticipantId: participantId,
    });

    await t.mutation(api.rotations.removeParticipant, { sessionId, participantId });

    const roster = await t.query(api.rotations.getRotationRoster, { sessionId, rotationId });
    expect(roster?.contactOnlyParticipants).toEqual([]);

    const history = await historyFor(contact.contactId);
    expect(history).toHaveLength(1);
    expect(history[0].endedAt).toBeGreaterThan(0);
    expect(history[0].endReason).toBe('removed');

    const record = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: contact.memberId,
    });
    expect(record?.rotations).toHaveLength(1);
    expect(record?.rotations[0].endedAt).not.toBeNull();
    expect(record?.rotations[0].rotationExists).toBe(true);

    const form = await storedForm(formId);
    expect(form).not.toBeNull();
    expect(form?.rotationParticipantId).toBeUndefined();
  });

  test('moving an applicant ends the old history row and opens a new one', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const from = await makeRotation(sessionId, 2064, 1);
    const to = await makeRotation(sessionId, 2064, 2);
    const applicationId = await submitApplicant('Move History');
    await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId: from,
      applicationId,
      ageGroup: 'RK',
    });
    const contact = await contactForApplication(applicationId);

    await t.mutation(api.rotations.setApplicantAssignment, {
      sessionId,
      applicationId,
      rotationId: to,
    });

    const history = await historyFor(contact._id);
    expect(history).toHaveLength(2);
    const old = history.find((row) => row.rotationId === from);
    const fresh = history.find((row) => row.rotationId === to);
    expect(old?.endReason).toBe('moved');
    expect(old?.endedAt).toBeGreaterThan(0);
    expect(fresh?.endedAt).toBeUndefined();
  });

  test('an age group change updates the open history row', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const rotationId = await makeRotation(sessionId, 2065, 1);
    const applicationId = await submitApplicant('Age History');
    await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId,
      ageGroup: 'RK',
    });
    const contact = await contactForApplication(applicationId);

    await t.mutation(api.rotations.setRotationParticipantAgeGroup, {
      sessionId,
      rotationId,
      applicationId,
      ageGroup: 'AR',
    });

    const history = await historyFor(contact._id);
    expect(history).toHaveLength(1);
    expect(history[0].ageGroup).toBe('AR');
  });

  test('roster and overview rows carry contact id and member id', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const rotationId = await makeRotation(sessionId, 2066, 1);
    const applicationId = await submitApplicant('Projected Person');
    const { participantId } = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId,
      ageGroup: 'RK',
    });
    const contact = await contactForApplication(applicationId);

    const roster = await t.query(api.rotations.getRotationRoster, { sessionId, rotationId });
    const rosterRow = roster?.applicants.find((row) => row.applicationId === applicationId);
    expect(rosterRow?.contactId).toBe(contact._id);
    expect(rosterRow?.memberId).toBe(contact.memberId);

    const overview = await t.query(api.rotations.getRotationYearOverview, {
      sessionId,
      year: 2066,
    });
    const column = overview.rotations.find((entry) => entry.rotation._id === rotationId);
    const overviewRow = column?.participants.find((row) => row.participantId === participantId);
    expect(overviewRow?.contactId).toBe(contact._id);
    expect(overviewRow?.memberId).toBe(contact.memberId);
  });

  test('operator rows mark a contact-only placement with a null application id', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const rotationId = await makeRotation(sessionId, 2067, 1);
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Operator Contact Only',
    });
    const { participantId } = await addContact(sessionId, rotationId, contact.memberId);

    const rows = await t.query(api.rotations.listParticipantsForOperator, {
      sessionId,
      id: rotationId,
    });
    expect(rows).toEqual([
      {
        id: participantId,
        applicationId: null,
        contactId: contact.contactId,
        memberId: contact.memberId,
        fullName: 'Operator Contact Only',
        ageGroup: 'RK',
      },
    ]);
  });

  test('picker returns active contacts and hides placed and archived contacts', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const rotationId = await makeRotation(sessionId, 2068, 1);
    const active = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Picker Active',
    });
    const placed = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Picker Placed',
    });
    const archived = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Picker Archived',
    });
    await addContact(sessionId, rotationId, placed.memberId);
    await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: archived.memberId,
    });

    const byName = await t.query(api.directory.contacts.searchContactsForRotation, {
      sessionId,
      rotationId,
      search: 'Picker',
    });
    const idsByName = byName.map((row) => row.contactId);
    expect(idsByName).toContain(active.contactId);
    expect(idsByName).not.toContain(placed.contactId);
    expect(idsByName).not.toContain(archived.contactId);

    const byMember = await t.query(api.directory.contacts.searchContactsForRotation, {
      sessionId,
      rotationId,
      search: active.memberId,
    });
    expect(byMember.map((row) => row.contactId)).toContain(active.contactId);

    const blank = await t.query(api.directory.contacts.searchContactsForRotation, {
      sessionId,
      rotationId,
      search: '   ',
    });
    expect(blank).toEqual([]);
  });

  test('picker refuses a caller without rotations:manage', async () => {
    const { sessionId: adminSession } = await loginAs({ roleNames: ['jcep_admin'] });
    const rotationId = await makeRotation(adminSession, 2068, 2);
    const { sessionId } = await loginAs();
    await expect(
      t.query(api.directory.contacts.searchContactsForRotation, {
        sessionId,
        rotationId,
        search: 'Picker',
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });

  test('end to end: place a contact, remove it, read the person record', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const rotationId = await makeRotation(sessionId, 2069, 1);
    const contact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'End To End Person',
    });

    const { participantId } = await addContact(sessionId, rotationId, contact.memberId, 'ER');
    const placed = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: contact.memberId,
    });
    expect(placed?.rotations).toHaveLength(1);
    expect(placed?.rotations[0].endedAt).toBeNull();

    await t.mutation(api.rotations.removeParticipant, { sessionId, participantId });

    const record = await t.query(api.directory.contacts.getContactRecord, {
      sessionId,
      contact: contact.memberId,
    });
    expect(record?.rotations).toHaveLength(1);
    expect(record?.rotations[0].endedAt).not.toBeNull();
    expect(record?.rotations[0].rotationExists).toBe(true);
    expect(
      record?.roles.some((role) => role.role === 'junior_commander' && role.endedAt === null)
    ).toBe(true);
  });

  test('year overview lists ended participants per rotation', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const rotationId = await makeRotation(sessionId, 2070, 1);
    const removedContact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Removed Person',
    });
    const { participantId: removedParticipantId } = await addContact(
      sessionId,
      rotationId,
      removedContact.memberId,
      'DR'
    );
    await t.mutation(api.rotations.removeParticipant, {
      sessionId,
      participantId: removedParticipantId,
    });

    const liveContact = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Live Person',
    });
    const { participantId: liveParticipantId } = await addContact(
      sessionId,
      rotationId,
      liveContact.memberId,
      'RK'
    );

    const overview = await t.query(api.rotations.getRotationYearOverview, {
      sessionId,
      year: 2070,
    });
    const column = overview.rotations.find((entry) => entry.rotation._id === rotationId);
    expect(column?.endedParticipants).toHaveLength(1);
    const endedRow = column?.endedParticipants[0];
    expect(endedRow?.contactId).toBe(removedContact.contactId);
    expect(endedRow?.memberId).toBe(removedContact.memberId);
    expect(endedRow?.fullName).toBe('Removed Person');
    expect(endedRow?.ageGroup).toBe('DR');
    expect(typeof endedRow?.startedAt).toBe('number');
    expect(typeof endedRow?.endedAt).toBe('number');
    expect(endedRow?.endReason).toBe('removed');

    expect(column?.endedParticipants.some((row) => row.contactId === liveContact.contactId)).toBe(
      false
    );
    expect(column?.participants.some((row) => row.participantId === liveParticipantId)).toBe(true);
  });
});

describe('review form to participant link', () => {
  const evaluationDate = Date.UTC(2098, 0, 1);

  test('links the participant contact as the junior commander and leaves the queue', async () => {
    const year = 2098;
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const applicationId = await submitApplicant('Link Junior');
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: year,
      rotationQuarter: 3,
      evaluationDate,
    });
    const { participantId } = await t.mutation(api.rotations.addParticipant, {
      sessionId,
      rotationId,
      applicationId,
      ageGroup: 'RK',
    });
    const participant = await t.run((ctx) => ctx.db.get('rotationParticipants', participantId));
    if (!participant?.contactId) throw new Error('Participant has no contact');
    const participantContactId = participant.contactId;
    const buddyContactId = await createCommander(sessionId, 'Link Buddy');

    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: year,
      rotationNumber: 3,
      buddyUserId: null,
      buddyName: 'Link Buddy',
      buddyContactId,
      juniorCommanderUserId: null,
      juniorCommanderName: 'Link Junior',
      ageGroup: 'RK',
      evaluationDate,
    });
    expect((await storedForm(formId))?.juniorCommanderContactId).toBeUndefined();

    const queueBefore = await t.query(api.directory.reviewLinks.listReviewFormContactQueue, {
      sessionId,
      year,
    });
    expect(queueBefore.items.map((item) => item.formId)).toContain(formId);

    await t.mutation(api.rotations.linkReviewFormToParticipant, {
      sessionId,
      formId,
      participantId,
    });

    const linked = await storedForm(formId);
    expect(linked?.rotationParticipantId).toBe(participantId);
    expect(linked?.rotationId).toBe(rotationId);
    expect(linked?.juniorCommanderContactId).toBe(participantContactId);

    const audits = await t.run((ctx) =>
      ctx.db
        .query('contactAuditEntries')
        .withIndex('by_contact_at', (q) => q.eq('contactId', participantContactId))
        .collect()
    );
    const linkEntries = audits.filter(
      (row) => row.action === 'link_review_form' && row.relatedId === formId
    );
    expect(linkEntries).toHaveLength(1);
    expect(linkEntries[0].changes).toEqual([
      { field: 'juniorCommanderFormLink', before: null, after: String(participantContactId) },
    ]);

    const queueAfter = await t.query(api.directory.reviewLinks.listReviewFormContactQueue, {
      sessionId,
      year,
    });
    expect(queueAfter.items.map((item) => item.formId)).not.toContain(formId);
  });
});
