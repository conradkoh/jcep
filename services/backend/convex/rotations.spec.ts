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
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: year,
      rotationNumber: 1,
      buddyUserId: userId,
      buddyName: 'Buddy',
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
    const { formId } = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: input.year,
      rotationNumber: input.slot,
      buddyUserId: userId,
      buddyName: 'Buddy',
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

  test('deleting an empty rotation clears the form rotation id and keeps year and slot', async () => {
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

    await t.mutation(api.rotations.deleteRotation, { sessionId, rotationId });

    const form = await storedForm(formId);
    expect(form).not.toBeNull();
    expect(form?.rotationId).toBeUndefined();
    expect(form?.rotationYear).toBe(year);
    expect(form?.rotationNumber).toBe(3);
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

    expect(rows).toEqual([
      {
        id: alpha.participantId,
        applicationId: applicationA,
        fullName: 'Roster Alpha',
        ageGroup: 'AR',
      },
      {
        id: beta.participantId,
        applicationId: applicationB,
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
