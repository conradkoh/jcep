import type { SessionId } from 'convex-helpers/server/sessions';
import { afterEach, describe, expect, test } from 'vitest';

import { api } from './_generated/api';
import type { Doc } from './_generated/dataModel';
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

/** Transcribed from `apps/webapp/src/modules/review/components/v1/formQuestions.ts` at e9d167d. */
const GEN_ONE_PROMPTS = {
  buddyEvaluation: {
    tasksParticipated: 'What were some tasks that the Junior Commander participated in?',
    strengths:
      "What are some of the Junior Commander's strengths, and which areas did they perform well in?",
    areasForImprovement: 'What are some areas of improvement for the Junior Commander?',
    wordsOfEncouragement: 'Any words of encouragement for the Junior Commander?',
  },
  jcReflection: {
    activitiesParticipated: 'What were some activities that you participated in?',
    learningsFromJCEP: 'What have you learned in your experience during the JCEP?',
    whatToDoDifferently: 'Is there anything you would have done differently in this rotation?',
    goalsForNextRotation:
      'What are some things you would do differently in your next rotation? Any areas that you need encouragement in / prayer for?',
  },
  jcFeedback: {
    gratitudeToBuddy: 'Any words of encouragement / gratitude to your buddy? :)',
    programFeedback: 'Any feedback for the JCEP programme?',
  },
};

const GEN_TWO_PROMPTS = {
  ...GEN_ONE_PROMPTS,
  buddyEvaluation: {
    ...GEN_ONE_PROMPTS.buddyEvaluation,
    tasksParticipated: 'Which tasks did the Junior Commander take part in?',
  },
};

/** Transcribed from `apps/webapp/src/app/apply/page.tsx` step 1 at e9d167d. */
const APPLICATION_COPY = {
  heading: 'Royal Rangers Outpost 1 - Junior Commander Exposure Programme 2025',
  motto: {
    title: 'Royal Rangers Motto',
    emphasis: 'Ready',
    body: "Meaning of Motto: Ready for anything! Ready to work, play, serve, worship, live, and obey God's Word.",
  },
  pledge: {
    title: 'Royal Rangers Pledge',
    body: "With God's help, I will do my best to: Serve God, my church, and my fellow man. To live by the Ranger Code. To make the golden rule my daily rule.",
  },
  code: {
    title: 'Royal Rangers Code',
    entries: [
      { label: 'ALERT', body: 'He is mentally, physically, and spiritually alert.' },
      { label: 'CLEAN', body: 'He is clean in body, mind, and speech.' },
      { label: 'HONEST', body: 'He does not lie, cheat, or steal.' },
      { label: 'COURAGEOUS', body: 'He is brave in spite of danger, criticism, or threats.' },
      { label: 'LOYAL', body: 'He is faithful to his church, family, outpost, and friends.' },
      { label: 'COURTEOUS', body: 'He is polite, kind, and thoughtful.' },
      { label: 'OBEDIENT', body: 'He obeys his parents, leaders, and those in authority.' },
      { label: 'SPIRITUAL', body: 'He prays, reads the Bible, and witnesses.' },
    ],
  },
  acknowledgement:
    'By applying for this programme, I agree to commit to coming for weekly programmes, and understand that my mentor(s) may give me feedback with the intention of preparing me to readiness towards becoming a commander.',
};

const PAGE = { numItems: 50, cursor: null };

async function bankRows(t: TestConvex): Promise<Doc<'reviewQuestionBanks'>[]> {
  return await t.run(async (ctx) => await ctx.db.query('reviewQuestionBanks').collect());
}

describe('review question banks: seed', () => {
  test('seeds published generation 1 with the ten literal prompts from the webapp', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);

    const rows = await bankRows(t);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      schemaVersion: 1,
      generation: 1,
      state: 'published',
      revision: 1,
      content: GEN_ONE_PROMPTS,
    });

    expect(
      await t.query(api.reviewQuestionBanks.getPublished, { schemaVersion: 1, generation: 1 })
    ).toEqual({ ready: true, value: GEN_ONE_PROMPTS });
  });
});

describe('review question banks: operator reads', () => {
  test('list defaults to published rows and drafts need --drafts', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    process.env[WRITES_ENV] = 'true';

    expect(
      await t.query(api.reviewQuestionBanks.list, { sessionId, paginationOpts: PAGE })
    ).toEqual({
      items: [
        {
          id: '1:1',
          schemaVersion: 1,
          generation: 1,
          state: 'published',
          revision: 1,
          content: GEN_ONE_PROMPTS,
        },
      ],
      nextCursor: null,
    });

    await t.mutation(api.reviewQuestionBanks.create, {
      sessionId,
      id: '1:2',
      content: GEN_TWO_PROMPTS,
    });

    const published = await t.query(api.reviewQuestionBanks.list, {
      sessionId,
      paginationOpts: PAGE,
    });
    expect(published.items.map((row) => row.id)).toEqual(['1:1']);

    const drafts = await t.query(api.reviewQuestionBanks.list, {
      sessionId,
      paginationOpts: PAGE,
      drafts: true,
    });
    expect(drafts.items.map((row) => row.id)).toEqual(['1:2']);
  });

  test('show returns a draft, a published row, and null for absent or malformed ids', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    process.env[WRITES_ENV] = 'true';

    expect(await t.query(api.reviewQuestionBanks.show, { sessionId, id: '1:1' })).toMatchObject({
      id: '1:1',
      state: 'published',
      content: GEN_ONE_PROMPTS,
    });
    expect(await t.query(api.reviewQuestionBanks.show, { sessionId, id: '1:9' })).toBeNull();
    await expect(
      t.query(api.reviewQuestionBanks.show, { sessionId, id: '2:1' })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('getPublished never returns drafts', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    process.env[WRITES_ENV] = 'true';

    await t.mutation(api.reviewQuestionBanks.create, {
      sessionId,
      id: '1:2',
      content: GEN_TWO_PROMPTS,
    });

    expect(
      await t.query(api.reviewQuestionBanks.getPublished, { schemaVersion: 1, generation: 2 })
    ).toEqual({ ready: false, code: 'NOT_FOUND' });
  });

  test('every operator command requires reviews:manage', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const plain = await plainSessionId(t);
    process.env[WRITES_ENV] = 'true';

    await expect(
      t.query(api.reviewQuestionBanks.list, {
        sessionId: plain,
        paginationOpts: PAGE,
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.query(api.reviewQuestionBanks.show, { sessionId: plain, id: '1:1' })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });

  test('rejects a page size above 100', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);

    await expect(
      t.query(api.reviewQuestionBanks.list, {
        sessionId,
        paginationOpts: { numItems: 101, cursor: null },
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });
});

describe('review question banks: lifecycle', () => {
  test('create allocates the next generation and refuses collisions', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    process.env[WRITES_ENV] = 'true';

    expect(
      await t.mutation(api.reviewQuestionBanks.create, {
        sessionId,
        id: '1:2',
        content: GEN_TWO_PROMPTS,
      })
    ).toEqual({
      id: '1:2',
      schemaVersion: 1,
      generation: 2,
      state: 'draft',
      revision: 1,
      content: GEN_TWO_PROMPTS,
    });

    // Identical repeat at revision 1 is the first result, not a second row.
    expect(
      await t.mutation(api.reviewQuestionBanks.create, {
        sessionId,
        id: '1:2',
        content: GEN_TWO_PROMPTS,
      })
    ).toMatchObject({ id: '1:2', revision: 1 });
    expect((await bankRows(t)).filter((row) => row.generation === 2)).toHaveLength(1);

    await expect(
      t.mutation(api.reviewQuestionBanks.create, {
        sessionId,
        id: '1:2',
        content: GEN_ONE_PROMPTS,
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT', currentRevision: 1 } });

    await expect(
      t.mutation(api.reviewQuestionBanks.create, {
        sessionId,
        id: '1:1',
        content: GEN_ONE_PROMPTS,
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });

    // A gap below the high-water mark is never allocatable.
    await expect(
      t.mutation(api.reviewQuestionBanks.create, {
        sessionId,
        id: '1:2',
        content: GEN_ONE_PROMPTS,
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });
  });

  test('update bumps once, no-ops on identical content, and conflicts on a stale revision', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    process.env[WRITES_ENV] = 'true';

    await t.mutation(api.reviewQuestionBanks.create, {
      sessionId,
      id: '1:2',
      content: GEN_TWO_PROMPTS,
    });

    const updated = await t.mutation(api.reviewQuestionBanks.update, {
      sessionId,
      id: '1:2',
      expectedRevision: 1,
      content: { jcFeedback: { gratitudeToBuddy: 'Thanks!', programFeedback: 'Great!' } },
    });
    expect(updated.revision).toBe(2);
    expect(updated.content.jcFeedback).toEqual({
      gratitudeToBuddy: 'Thanks!',
      programFeedback: 'Great!',
    });
    expect(updated.content.buddyEvaluation).toEqual(GEN_TWO_PROMPTS.buddyEvaluation);

    const same = await t.mutation(api.reviewQuestionBanks.update, {
      sessionId,
      id: '1:2',
      expectedRevision: 2,
      content: { jcFeedback: { gratitudeToBuddy: 'Thanks!', programFeedback: 'Great!' } },
    });
    expect(same.revision).toBe(2);

    await expect(
      t.mutation(api.reviewQuestionBanks.update, {
        sessionId,
        id: '1:2',
        expectedRevision: 1,
        content: { jcFeedback: { gratitudeToBuddy: 'Stale', programFeedback: 'Stale' } },
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', expectedRevision: 1, currentRevision: 2 },
    });
  });

  test('publishing is one-way and a newer publication blocks an older draft', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    process.env[WRITES_ENV] = 'true';

    await t.mutation(api.reviewQuestionBanks.create, {
      sessionId,
      id: '1:2',
      content: GEN_TWO_PROMPTS,
    });
    const published = await t.mutation(api.reviewQuestionBanks.publish, {
      sessionId,
      id: '1:2',
      expectedRevision: 1,
    });
    expect(published).toMatchObject({ state: 'published', revision: 2 });

    await expect(
      t.mutation(api.reviewQuestionBanks.update, {
        sessionId,
        id: '1:2',
        expectedRevision: 2,
        content: { jcFeedback: { gratitudeToBuddy: 'No', programFeedback: 'No' } },
      })
    ).rejects.toMatchObject({ data: { code: 'REFERENCE_IN_USE' } });
    await expect(
      t.mutation(api.reviewQuestionBanks.deleteBank, {
        sessionId,
        id: '1:2',
        expectedRevision: 2,
      })
    ).rejects.toMatchObject({ data: { code: 'REFERENCE_IN_USE' } });
    await expect(
      t.mutation(api.reviewQuestionBanks.publish, {
        sessionId,
        id: '1:2',
        expectedRevision: 2,
      })
    ).rejects.toMatchObject({ data: { code: 'REFERENCE_IN_USE' } });

    await t.mutation(api.reviewQuestionBanks.create, {
      sessionId,
      id: '1:3',
      content: GEN_ONE_PROMPTS,
    });
    await expect(
      t.mutation(api.reviewQuestionBanks.publish, {
        sessionId,
        id: '1:3',
        expectedRevision: 99,
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', expectedRevision: 99, currentRevision: 1 },
    });

    await t.mutation(api.reviewQuestionBanks.create, {
      sessionId,
      id: '1:4',
      content: GEN_ONE_PROMPTS,
    });
    await t.mutation(api.reviewQuestionBanks.publish, {
      sessionId,
      id: '1:4',
      expectedRevision: 1,
    });
    await expect(
      t.mutation(api.reviewQuestionBanks.publish, {
        sessionId,
        id: '1:3',
        expectedRevision: 1,
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });
  });

  test('draft delete leaves a tombstone, hides the row, and repeats idempotently', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    process.env[WRITES_ENV] = 'true';

    await t.mutation(api.reviewQuestionBanks.create, {
      sessionId,
      id: '1:2',
      content: GEN_TWO_PROMPTS,
    });
    expect(
      await t.mutation(api.reviewQuestionBanks.deleteBank, {
        sessionId,
        id: '1:2',
        expectedRevision: 1,
      })
    ).toEqual({ id: '1:2', deleted: true, revision: 2 });

    expect(
      (
        await t.query(api.reviewQuestionBanks.list, {
          sessionId,
          paginationOpts: PAGE,
          drafts: true,
        })
      ).items
    ).toEqual([]);
    expect(await t.query(api.reviewQuestionBanks.show, { sessionId, id: '1:2' })).toBeNull();

    expect(
      await t.mutation(api.reviewQuestionBanks.deleteBank, {
        sessionId,
        id: '1:2',
        expectedRevision: 2,
      })
    ).toEqual({ id: '1:2', deleted: true, revision: 2 });
    await expect(
      t.mutation(api.reviewQuestionBanks.deleteBank, {
        sessionId,
        id: '1:2',
        expectedRevision: 1,
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', expectedRevision: 1, currentRevision: 2 },
    });
  });

  test('the write gate refuses every bank mutation while closed', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    delete process.env[WRITES_ENV];

    for (const work of [
      () =>
        t.mutation(api.reviewQuestionBanks.create, {
          sessionId,
          id: '1:2',
          content: GEN_TWO_PROMPTS,
        }),
      () =>
        t.mutation(api.reviewQuestionBanks.update, {
          sessionId,
          id: '1:1',
          expectedRevision: 1,
          content: { jcFeedback: { gratitudeToBuddy: 'No', programFeedback: 'No' } },
        }),
      () =>
        t.mutation(api.reviewQuestionBanks.deleteBank, {
          sessionId,
          id: '1:1',
          expectedRevision: 1,
        }),
      () =>
        t.mutation(api.reviewQuestionBanks.publish, {
          sessionId,
          id: '1:1',
          expectedRevision: 1,
        }),
    ]) {
      await expect(work()).rejects.toMatchObject({ data: { code: 'WRITE_DISABLED' } });
    }
  });

  test('rejects prompts that are empty or over 512 characters', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);
    process.env[WRITES_ENV] = 'true';

    const empty = {
      ...GEN_TWO_PROMPTS,
      jcFeedback: { gratitudeToBuddy: '   ', programFeedback: 'Fine' },
    };
    await expect(
      t.mutation(api.reviewQuestionBanks.create, { sessionId, id: '1:2', content: empty })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });

    const tooLong = {
      ...GEN_TWO_PROMPTS,
      jcFeedback: { gratitudeToBuddy: 'x'.repeat(513), programFeedback: 'Fine' },
    };
    await expect(
      t.mutation(api.reviewQuestionBanks.create, { sessionId, id: '1:2', content: tooLong })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });
});

/** A plain user session: neither `reviews:manage` nor `settings:read`. */
async function plainSessionId(t: TestConvex): Promise<SessionId> {
  const sessionId = `versioned-plain-${Math.random().toString(36).slice(2)}` as SessionId;
  const login = await t.mutation(api.auth.loginAnon, { sessionId });
  if (login.success !== true) throw new Error('loginAnon failed');
  return sessionId;
}

describe('programme content: seed', () => {
  test('seeds published revision 1 from the application page copy', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);

    const rows = await t.run(
      async (ctx) => await ctx.db.query('programmeApplicationContent').collect()
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      generation: 1,
      state: 'published',
      revision: 1,
      content: APPLICATION_COPY,
    });

    expect(await t.query(api.programmeApplicationContent.getPublished, {})).toEqual({
      ready: true,
      value: { ...APPLICATION_COPY, generation: 1 },
    });
    expect(await t.query(api.programmeApplicationContent.getPublished, { generation: 1 })).toEqual({
      ready: true,
      value: { ...APPLICATION_COPY, generation: 1 },
    });
    expect(await t.query(api.programmeApplicationContent.getPublished, { generation: 2 })).toEqual({
      ready: false,
      code: 'NOT_FOUND',
    });
  });
});

describe('programme content: operator reads', () => {
  test('list defaults to published rows and drafts need --drafts', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    expect(
      await t.query(api.programmeApplicationContent.list, { sessionId, paginationOpts: PAGE })
    ).toEqual({
      items: [
        {
          id: '1',
          generation: 1,
          state: 'published',
          revision: 1,
          content: APPLICATION_COPY,
        },
      ],
      nextCursor: null,
    });

    await t.mutation(api.programmeApplicationContent.create, {
      sessionId,
      id: '2',
      content: { ...APPLICATION_COPY, heading: 'Programme 2026' },
    });

    expect(
      (
        await t.query(api.programmeApplicationContent.list, {
          sessionId,
          paginationOpts: PAGE,
        })
      ).items.map((row) => row.id)
    ).toEqual(['1']);
    expect(
      (
        await t.query(api.programmeApplicationContent.list, {
          sessionId,
          paginationOpts: PAGE,
          drafts: true,
        })
      ).items.map((row) => row.id)
    ).toEqual(['2']);
  });

  test('show returns a revision and null for absent or malformed ids', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);

    expect(
      await t.query(api.programmeApplicationContent.show, { sessionId, id: '1' })
    ).toMatchObject({ id: '1', generation: 1, content: APPLICATION_COPY });
    expect(await t.query(api.programmeApplicationContent.show, { sessionId, id: '9' })).toBeNull();
    await expect(
      t.query(api.programmeApplicationContent.show, { sessionId, id: '01' })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('every operator command requires settings:read', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsAdmin(t);

    await expect(
      t.query(api.programmeApplicationContent.list, { sessionId, paginationOpts: PAGE })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.query(api.programmeApplicationContent.show, { sessionId, id: '1' })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });
});

describe('programme content: lifecycle', () => {
  test('create allocates generation 2 and refuses collisions', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    expect(
      await t.mutation(api.programmeApplicationContent.create, {
        sessionId,
        id: '2',
        content: { ...APPLICATION_COPY, heading: 'Programme 2026' },
      })
    ).toEqual({
      id: '2',
      generation: 2,
      state: 'draft',
      revision: 1,
      content: { ...APPLICATION_COPY, heading: 'Programme 2026' },
    });

    await expect(
      t.mutation(api.programmeApplicationContent.create, {
        sessionId,
        id: '2',
        content: APPLICATION_COPY,
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT', currentRevision: 1 } });
    await expect(
      t.mutation(api.programmeApplicationContent.create, {
        sessionId,
        id: '1',
        content: APPLICATION_COPY,
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });
  });

  test('update bumps once and publishing is one-way', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    await t.mutation(api.programmeApplicationContent.create, {
      sessionId,
      id: '2',
      content: { ...APPLICATION_COPY, heading: 'Programme 2026' },
    });
    const updated = await t.mutation(api.programmeApplicationContent.update, {
      sessionId,
      id: '2',
      expectedRevision: 1,
      content: { heading: 'Programme 2027' },
    });
    expect(updated).toMatchObject({ revision: 2, content: { heading: 'Programme 2027' } });
    expect(updated.content.code).toEqual(APPLICATION_COPY.code);

    const same = await t.mutation(api.programmeApplicationContent.update, {
      sessionId,
      id: '2',
      expectedRevision: 2,
      content: { heading: 'Programme 2027' },
    });
    expect(same.revision).toBe(2);

    const published = await t.mutation(api.programmeApplicationContent.publish, {
      sessionId,
      id: '2',
      expectedRevision: 2,
    });
    expect(published).toMatchObject({ state: 'published', revision: 3 });

    await expect(
      t.mutation(api.programmeApplicationContent.update, {
        sessionId,
        id: '2',
        expectedRevision: 3,
        content: { heading: 'Nope' },
      })
    ).rejects.toMatchObject({ data: { code: 'REFERENCE_IN_USE' } });
    await expect(
      t.mutation(api.programmeApplicationContent.deleteContent, {
        sessionId,
        id: '2',
        expectedRevision: 3,
      })
    ).rejects.toMatchObject({ data: { code: 'REFERENCE_IN_USE' } });
  });

  test('a stale publish conflicts and an older draft cannot publish past the head', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    await t.mutation(api.programmeApplicationContent.create, {
      sessionId,
      id: '2',
      content: APPLICATION_COPY,
    });
    await expect(
      t.mutation(api.programmeApplicationContent.publish, {
        sessionId,
        id: '2',
        expectedRevision: 99,
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', expectedRevision: 99, currentRevision: 1 },
    });

    await t.mutation(api.programmeApplicationContent.create, {
      sessionId,
      id: '3',
      content: APPLICATION_COPY,
    });
    await t.mutation(api.programmeApplicationContent.publish, {
      sessionId,
      id: '3',
      expectedRevision: 1,
    });
    await expect(
      t.mutation(api.programmeApplicationContent.publish, {
        sessionId,
        id: '2',
        expectedRevision: 1,
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });
  });

  test('draft delete leaves a tombstone and hides the row', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    await t.mutation(api.programmeApplicationContent.create, {
      sessionId,
      id: '2',
      content: APPLICATION_COPY,
    });
    expect(
      await t.mutation(api.programmeApplicationContent.deleteContent, {
        sessionId,
        id: '2',
        expectedRevision: 1,
      })
    ).toEqual({ id: '2', deleted: true, revision: 2 });
    expect(
      (
        await t.query(api.programmeApplicationContent.list, {
          sessionId,
          paginationOpts: PAGE,
          drafts: true,
        })
      ).items
    ).toEqual([]);
    expect(await t.query(api.programmeApplicationContent.show, { sessionId, id: '2' })).toBeNull();
  });

  test('rejects copy outside the documented length bounds', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    for (const content of [
      { ...APPLICATION_COPY, heading: '' },
      { ...APPLICATION_COPY, heading: 'x'.repeat(257) },
      {
        ...APPLICATION_COPY,
        code: {
          title: APPLICATION_COPY.code.title,
          entries: [{ label: 'ALERT', body: 'x'.repeat(513) }],
        },
      },
      {
        ...APPLICATION_COPY,
        code: { title: APPLICATION_COPY.code.title, entries: [] },
      },
    ]) {
      await expect(
        t.mutation(api.programmeApplicationContent.create, { sessionId, id: '2', content })
      ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    }
  });
});
