import { describe, expect, test } from 'vitest';

import { loginAs } from '../test-utils/auth';
import { t } from '../test.setup';
import { api } from './_generated/api';

describe('programme admin permission enforcement', () => {
  describe('rotations:manage — listRotations', () => {
    test('denies plain user', async () => {
      const { sessionId } = await loginAs();
      await expect(t.query(api.rotations.listRotations, { sessionId })).rejects.toMatchObject({
        data: { code: 'FORBIDDEN' },
      });
    });

    test('allows jcep_admin', async () => {
      const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
      const result = await t.query(api.rotations.listRotations, { sessionId });
      expect(Array.isArray(result)).toBe(true);
    });

    test('allows system_admin', async () => {
      const { sessionId } = await loginAs({ accessLevel: 'system_admin' });
      const result = await t.query(api.rotations.listRotations, { sessionId });
      expect(Array.isArray(result)).toBe(true);
    });
  });

  describe('applications:manage — listApplications', () => {
    test('denies plain user', async () => {
      const { sessionId } = await loginAs();
      await expect(
        t.query(api.jcepApplications.listApplications, { sessionId })
      ).rejects.toMatchObject({
        data: { code: 'FORBIDDEN' },
      });
    });

    test('allows jcep_admin', async () => {
      const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
      const result = await t.query(api.jcepApplications.listApplications, { sessionId });
      expect(result).toBeDefined();
    });

    test('allows system_admin', async () => {
      const { sessionId } = await loginAs({ accessLevel: 'system_admin' });
      const result = await t.query(api.jcepApplications.listApplications, { sessionId });
      expect(result).toBeDefined();
    });
  });

  describe('reviews:manage — getAllReviewFormsByYear', () => {
    const year = new Date().getFullYear();

    test('denies plain user', async () => {
      const { sessionId } = await loginAs();
      await expect(
        t.query(api.reviewForms.getAllReviewFormsByYear, { sessionId, year })
      ).rejects.toThrow(/admin access required/);
    });

    test('allows jcep_admin', async () => {
      const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
      const result = await t.query(api.reviewForms.getAllReviewFormsByYear, { sessionId, year });
      expect(Array.isArray(result)).toBe(true);
    });

    test('allows system_admin', async () => {
      const { sessionId } = await loginAs({ accessLevel: 'system_admin' });
      const result = await t.query(api.reviewForms.getAllReviewFormsByYear, { sessionId, year });
      expect(Array.isArray(result)).toBe(true);
    });
  });
});

describe('directory:manage — listContacts', () => {
  const paginationOpts = { numItems: 10, cursor: null };

  test('denies plain user', async () => {
    const { sessionId } = await loginAs();
    await expect(
      t.query(api.directory.contacts.listContacts, { sessionId, paginationOpts })
    ).rejects.toMatchObject({
      data: { code: 'FORBIDDEN' },
    });
  });

  test('allows jcep_admin', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const result = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      paginationOpts,
    });
    expect(result).toBeDefined();
  });

  test('allows system_admin', async () => {
    const { sessionId } = await loginAs({ accessLevel: 'system_admin' });
    const result = await t.query(api.directory.contacts.listContacts, {
      sessionId,
      paginationOpts,
    });
    expect(result).toBeDefined();
  });
});

describe('reviews:manage — createReviewForm', () => {
  /** One rotation with one participant, plus a commander contact for the buddy. */
  async function seedParticipantFormInputs(year: number) {
    const evaluationDate = Date.UTC(year, 0, 1);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { applicationId } = await t.mutation(api.jcepApplications.submitApplication, {
      fullName: 'Permission Junior',
      contactNumber: `8700 ${year}`,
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
    const { contactId: buddyContactId } = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Permission Buddy',
      asCommander: true,
    });
    return { rotationId, participantId, buddyContactId, evaluationDate };
  }

  test('denies a plain user on the participant path', async () => {
    const year = 2094;
    const { participantId, buddyContactId, evaluationDate } = await seedParticipantFormInputs(year);
    const { sessionId } = await loginAs({});
    await expect(
      t.mutation(api.reviewForms.createReviewForm, {
        sessionId,
        rotationYear: year,
        rotationNumber: 1,
        buddyUserId: null,
        buddyContactId,
        juniorCommanderUserId: null,
        ageGroup: 'RK',
        evaluationDate,
        rotationParticipantId: participantId,
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });

  test('allows jcep_admin on the participant path', async () => {
    const year = 2095;
    const { participantId, buddyContactId, evaluationDate } = await seedParticipantFormInputs(year);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const result = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: year,
      rotationNumber: 1,
      buddyUserId: null,
      buddyContactId,
      juniorCommanderUserId: null,
      ageGroup: 'RK',
      evaluationDate,
      rotationParticipantId: participantId,
    });
    expect(result.formId).toBeTruthy();
  });

  test('denies a plain user on the self-service path', async () => {
    const year = 2096;
    const { sessionId: adminSession } = await loginAs({ roleNames: ['jcep_admin'] });
    const buddy = await t.mutation(api.directory.contacts.createContact, {
      sessionId: adminSession,
      displayName: 'Self Service Buddy',
      asCommander: true,
    });
    const juniorCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId: adminSession,
      displayName: 'Self Service Junior',
    });
    const { sessionId } = await loginAs({});
    await expect(
      t.mutation(api.reviewForms.createReviewForm, {
        sessionId,
        rotationYear: year,
        rotationNumber: 2,
        buddyUserId: null,
        buddyContactId: buddy.contactId,
        juniorCommanderUserId: null,
        juniorCommanderContactId: juniorCommander.contactId,
        ageGroup: 'RK',
        evaluationDate: Date.UTC(year, 0, 1),
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });

  test('allows jcep_admin on the self-service path', async () => {
    const year = 2097;
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const buddy = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Self Service Buddy',
      asCommander: true,
    });
    const juniorCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Self Service Junior',
    });
    const result = await t.mutation(api.reviewForms.createReviewForm, {
      sessionId,
      rotationYear: year,
      rotationNumber: 2,
      buddyUserId: null,
      buddyContactId: buddy.contactId,
      juniorCommanderUserId: null,
      juniorCommanderContactId: juniorCommander.contactId,
      ageGroup: 'RK',
      evaluationDate: Date.UTC(year, 0, 1),
    });
    expect(result.formId).toBeTruthy();
  });
});
