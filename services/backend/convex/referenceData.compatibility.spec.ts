import type { SessionId } from 'convex-helpers/server/sessions';
import { afterEach, describe, expect, test } from 'vitest';

import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import {
  createReferenceTestConvex,
  loginAsAdmin,
  loginAsSystemAdmin,
  seedAllAuditedData,
} from '../test-utils/referenceData';

const WRITES_ENV = 'JCEP_REFERENCE_WRITES_ENABLED';

afterEach(() => {
  delete process.env[WRITES_ENV];
});

type TestConvex = ReturnType<typeof createReferenceTestConvex>;

const EVALUATION_DATE = 1_750_000_000_000;

interface CreatedForm {
  formId: Id<'reviewForms'>;
  buddyAccessToken: string;
  jcAccessToken: string;
}

async function createForm(
  t: TestConvex,
  sessionId: SessionId,
  options: { questionBankProtocol?: 1 } = {}
): Promise<CreatedForm> {
  const buddy = await t.mutation(api.directory.contacts.createContact, {
    sessionId,
    displayName: 'Buddy',
    asCommander: true,
  });
  const juniorCommander = await t.mutation(api.directory.contacts.createContact, {
    sessionId,
    displayName: 'Junior Commander',
  });
  const result = await t.mutation(api.reviewForms.createReviewForm, {
    sessionId,
    rotationYear: 2025,
    rotationNumber: 1,
    buddyUserId: null,
    buddyContactId: buddy.contactId,
    juniorCommanderUserId: null,
    juniorCommanderContactId: juniorCommander.contactId,
    ageGroup: 'RK',
    evaluationDate: EVALUATION_DATE,
    ...options,
  });
  return result as CreatedForm;
}

async function readForm(t: TestConvex, formId: Id<'reviewForms'>) {
  return await t.run(async (ctx) => await ctx.db.get('reviewForms', formId));
}

const RESPONSE = { questionText: 'Question', answer: 'Answer' };

async function publishBankGenerationTwo(t: TestConvex): Promise<void> {
  const { sessionId } = await loginAsAdmin(t);
  process.env[WRITES_ENV] = 'true';
  await t.mutation(api.reviewQuestionBanks.create, {
    sessionId,
    id: '1:2',
    content: {
      buddyEvaluation: {
        tasksParticipated: 'Task?',
        strengths: 'Strength?',
        areasForImprovement: 'Area?',
        wordsOfEncouragement: 'Encouragement?',
      },
      jcReflection: {
        activitiesParticipated: 'Activity?',
        learningsFromJCEP: 'Learning?',
        whatToDoDifferently: 'Different?',
        goalsForNextRotation: 'Goals?',
      },
      jcFeedback: {
        gratitudeToBuddy: 'Gratitude?',
        programFeedback: 'Feedback?',
      },
    },
  });
  await t.mutation(api.reviewQuestionBanks.publish, {
    sessionId,
    id: '1:2',
    expectedRevision: 1,
  });
}

describe('review form generation compatibility', () => {
  test('a seeded deployment pins a new form to the published generation', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);

    const { formId } = await createForm(t, sessionId);
    expect((await readForm(t, formId))?.questionBankGeneration).toBe(1);

    const legacy = await t.query(api.reviewForms.getReviewForm, { sessionId, formId });
    expect(legacy).not.toBeNull();
  });

  test('an unseeded deployment still creates a form at generation 1', async () => {
    const t = createReferenceTestConvex();
    const { sessionId } = await loginAsAdmin(t);

    const { formId } = await createForm(t, sessionId);
    expect((await readForm(t, formId))?.questionBankGeneration).toBe(1);
  });

  test('a form pinned above generation 1 refuses legacy reads and writes', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    await publishBankGenerationTwo(t);
    const { sessionId } = await loginAsAdmin(t);

    const { formId, buddyAccessToken } = await createForm(t, sessionId, {
      questionBankProtocol: 1,
    });
    expect((await readForm(t, formId))?.questionBankGeneration).toBe(2);

    await expect(
      t.query(api.reviewForms.getReviewForm, { sessionId, formId })
    ).rejects.toMatchObject({ data: { code: 'UPGRADE_REQUIRED' } });
    expect(
      await t.query(api.reviewForms.getReviewForm, {
        sessionId,
        formId,
        questionBankProtocol: 1,
      })
    ).toMatchObject({ questionBankGeneration: 2 });

    await expect(
      t.query(api.reviewForms.getReviewFormByToken, { accessToken: buddyAccessToken })
    ).rejects.toMatchObject({ data: { code: 'UPGRADE_REQUIRED' } });
    expect(
      await t.query(api.reviewForms.getReviewFormByToken, {
        accessToken: buddyAccessToken,
        questionBankProtocol: 1,
      })
    ).toMatchObject({ accessLevel: 'buddy' });

    await expect(
      t.mutation(api.reviewForms.updateBuddyEvaluation, {
        sessionId,
        formId,
        tasksParticipated: RESPONSE,
        strengths: RESPONSE,
        areasForImprovement: RESPONSE,
        wordsOfEncouragement: RESPONSE,
      })
    ).rejects.toMatchObject({ data: { code: 'UPGRADE_REQUIRED' } });
    await t.mutation(api.reviewForms.updateBuddyEvaluation, {
      sessionId,
      formId,
      tasksParticipated: RESPONSE,
      strengths: RESPONSE,
      areasForImprovement: RESPONSE,
      wordsOfEncouragement: RESPONSE,
      questionBankProtocol: 1,
    });
    expect((await readForm(t, formId))?.buddyEvaluation).not.toBeNull();
  });

  test('a stored form without the field reads as generation 1', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    const { formId, jcAccessToken } = await createForm(t, sessionId);
    await t.run(async (ctx) => {
      await ctx.db.patch('reviewForms', formId, { questionBankGeneration: undefined });
    });

    expect((await readForm(t, formId))?.questionBankGeneration).toBeUndefined();
    expect(await t.query(api.reviewForms.getReviewForm, { sessionId, formId })).not.toBeNull();
    expect(
      await t.query(api.reviewForms.getReviewFormByToken, { accessToken: jcAccessToken })
    ).toMatchObject({ accessLevel: 'jc' });
  });
});

describe('application generation compatibility', () => {
  const APPLICATION = {
    fullName: 'Compatibility Applicant',
    contactNumber: '90000002',
    ageGroupChoice1: 'RK' as const,
    reasonForChoice1: 'Because',
    acknowledgedMottoAndPledge: true,
  };

  test('a legacy submission stores generation 1 and returns it', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);

    const { applicationId } = await t.mutation(api.jcepApplications.submitApplication, APPLICATION);
    const stored = await t.query(api.jcepApplications.getApplication, {
      sessionId,
      applicationId,
    });
    expect(stored?.programmeContentGeneration).toBe(1);
  });

  test('a stored application without the field keeps reading as generation 1', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);

    const applicationId = await t.run(
      async (ctx) =>
        await ctx.db.insert('jcepApplications', {
          submittedAt: Date.now(),
          submissionYear: 2025,
          userId: null,
          fullName: 'Legacy Applicant',
          contactNumber: '90000003',
          ageGroupChoice1: 'DR',
          reasonForChoice1: 'Because',
          ageGroupChoice2: null,
          reasonForChoice2: null,
          acknowledgedMottoAndPledge: true,
        })
    );

    const stored = await t.query(api.jcepApplications.getApplication, { sessionId, applicationId });
    expect(stored?.programmeContentGeneration).toBeUndefined();
    expect(
      await t.query(api.programmeApplicationContent.getPublished, {
        generation: stored?.programmeContentGeneration ?? 1,
      })
    ).toMatchObject({ ready: true, value: { generation: 1 } });
  });

  test('an explicit generation 1 succeeds; an unpublished generation is invalid input', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);

    const { applicationId } = await t.mutation(api.jcepApplications.submitApplication, {
      ...APPLICATION,
      programmeContentGeneration: 1,
    });
    expect(
      (
        await t.query(api.jcepApplications.getApplication, {
          sessionId,
          applicationId,
        })
      )?.programmeContentGeneration
    ).toBe(1);

    await expect(
      t.mutation(api.jcepApplications.submitApplication, {
        ...APPLICATION,
        programmeContentGeneration: 2,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('a published generation 2 is accepted and stored', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const systemAdmin = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';
    await t.mutation(api.programmeApplicationContent.create, {
      sessionId: systemAdmin.sessionId,
      id: '2',
      content: {
        heading: 'Programme 2026',
        motto: { title: 'Motto', emphasis: 'Ready', body: 'Body' },
        pledge: { title: 'Pledge', body: 'Pledge body' },
        code: { title: 'Code', entries: [{ label: 'ALERT', body: 'Alert body' }] },
        acknowledgement: 'I acknowledge',
      },
    });
    await t.mutation(api.programmeApplicationContent.publish, {
      sessionId: systemAdmin.sessionId,
      id: '2',
      expectedRevision: 1,
    });

    const { applicationId } = await t.mutation(api.jcepApplications.submitApplication, {
      ...APPLICATION,
      programmeContentGeneration: 2,
    });
    expect(
      (
        await t.query(api.jcepApplications.getApplication, {
          sessionId: systemAdmin.sessionId,
          applicationId,
        })
      )?.programmeContentGeneration
    ).toBe(2);
  });
});
