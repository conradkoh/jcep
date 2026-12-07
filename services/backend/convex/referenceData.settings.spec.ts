import { runToCompletion } from '@convex-dev/migrations';
import type { SessionId } from 'convex-helpers/server/sessions';
import { afterEach, describe, expect, test } from 'vitest';

import { api, components, internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { SEED_GROUPS } from './migrationData/auditedDataV1';
import {
  createReferenceTestConvex,
  loginAsAdmin,
  loginAsSystemAdmin,
  reseedAllAuditedData,
  seedAllAuditedData,
  seedCandidateIdentity,
} from '../test-utils/referenceData';

const WRITES_ENV = 'JCEP_REFERENCE_WRITES_ENABLED';

type TestConvex = ReturnType<typeof createReferenceTestConvex>;

afterEach(() => {
  delete process.env[WRITES_ENV];
});

async function readAnchor(t: TestConvex): Promise<Doc<'referenceDataBootstrap'> | undefined> {
  return await t.run(async (ctx) => (await ctx.db.query('referenceDataBootstrap').collect())[0]);
}

async function plainSessionId(t: TestConvex): Promise<SessionId> {
  const sessionId = `settings-plain-${Math.random().toString(36).slice(2)}` as SessionId;
  const login = await t.mutation(api.auth.loginAnon, { sessionId });
  if (!login.success) throw new Error('loginAnon failed');
  return sessionId;
}

async function collectAgeGroups(t: TestConvex): Promise<Doc<'ageGroupOptions'>[]> {
  return await t.run(async (ctx) => await ctx.db.query('ageGroupOptions').collect());
}

describe('reference settings: seed anchor and status', () => {
  test('records every group in SEED_GROUPS order with nothing pending or failed', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);

    expect((await readAnchor(t))?.completed).toEqual([...SEED_GROUPS]);
    expect(await t.query(internal.migrations.getReferenceSeedStatus, {})).toEqual({
      completed: [...SEED_GROUPS],
      pending: [],
      failed: [],
    });
  });
});

describe('reference settings: age groups', () => {
  test('seeds the four audited rows in protocol order', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);

    expect(await t.query(api.ageGroups.list, { sessionId })).toEqual([
      {
        id: 'RK',
        reviewLabel: 'Ranger Kids',
        applicationDescriptionOverride: 'Rangers Kids',
        revision: 1,
      },
      {
        id: 'DR',
        reviewLabel: 'Discovery Rangers',
        applicationDescriptionOverride: null,
        revision: 1,
      },
      {
        id: 'AR',
        reviewLabel: 'Adventure Rangers',
        applicationDescriptionOverride: null,
        revision: 1,
      },
      {
        id: 'ER',
        reviewLabel: 'Expedition Rangers',
        applicationDescriptionOverride: null,
        revision: 1,
      },
    ]);
    expect(await t.query(api.ageGroups.show, { sessionId, code: 'RK' })).toEqual({
      id: 'RK',
      reviewLabel: 'Ranger Kids',
      applicationDescriptionOverride: 'Rangers Kids',
      revision: 1,
    });
    expect(await t.query(api.ageGroups.show, { sessionId, code: 'XX' })).toBeNull();
  });

  test('the public options read projects protocol order and the application description', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);

    expect(await t.query(api.ageGroups.getOptions, {})).toEqual({
      ready: true,
      value: [
        { code: 'RK', reviewLabel: 'Ranger Kids', applicationDescription: 'Rangers Kids' },
        {
          code: 'DR',
          reviewLabel: 'Discovery Rangers',
          applicationDescription: 'Discovery Rangers',
        },
        {
          code: 'AR',
          reviewLabel: 'Adventure Rangers',
          applicationDescription: 'Adventure Rangers',
        },
        {
          code: 'ER',
          reviewLabel: 'Expedition Rangers',
          applicationDescription: 'Expedition Rangers',
        },
      ],
    });
  });

  test('the public options read follows an operator edit and reports an incomplete catalogue', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    await t.mutation(api.ageGroups.update, {
      sessionId,
      code: 'ER',
      expectedRevision: 1,
      reviewLabel: 'Expedition Rangers (renamed)',
    });
    const renamed = await t.query(api.ageGroups.getOptions, {});
    expect(renamed.ready && renamed.value[3]).toEqual({
      code: 'ER',
      reviewLabel: 'Expedition Rangers (renamed)',
      applicationDescription: 'Expedition Rangers (renamed)',
    });

    await t.run(async (ctx) => {
      const row = await ctx.db
        .query('ageGroupOptions')
        .withIndex('by_code', (q) => q.eq('code', 'DR'))
        .first();
      if (row === null) throw new Error('missing seeded DR row');
      await ctx.db.delete('ageGroupOptions', row._id);
    });
    expect(await t.query(api.ageGroups.getOptions, {})).toEqual({
      ready: false,
      code: 'CONFIG_NOT_READY',
    });
  });

  test('a conflicting pre-existing row fails only its group and rolls back', async () => {
    const t = createReferenceTestConvex();
    await t.run(async (ctx) => {
      await ctx.db.insert('ageGroupOptions', {
        code: 'RK',
        reviewLabel: 'Conflicting Label',
        applicationDescriptionOverride: undefined,
        revision: 1,
      });
    });
    await t.mutation(internal.migrations.ensureReferenceSeedAnchor, {});

    await expect(
      t.run(async (ctx) => {
        await runToCompletion(ctx, components.migrations, internal.migrations.seedAgeGroupOptions);
      })
    ).rejects.toThrow(/Reference seed conflict for age group RK/);

    const rows = await collectAgeGroups(t);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.reviewLabel).toBe('Conflicting Label');
    expect((await readAnchor(t))?.completed).toEqual([]);
  });

  test('refuses writes while the gate is unset and allows them when set', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);

    delete process.env[WRITES_ENV];
    await expect(
      t.mutation(api.ageGroups.create, {
        sessionId,
        code: 'RK',
        reviewLabel: 'Ranger Kids Updated',
        applicationDescriptionOverride: null,
      })
    ).rejects.toMatchObject({ data: { code: 'WRITE_DISABLED' } });
    await expect(
      t.mutation(api.ageGroups.update, {
        sessionId,
        code: 'RK',
        expectedRevision: 1,
        reviewLabel: 'Ranger Kids Updated',
      })
    ).rejects.toMatchObject({ data: { code: 'WRITE_DISABLED' } });
    await expect(
      t.mutation(api.ageGroups.deleteAgeGroup, {
        sessionId,
        code: 'RK',
        expectedRevision: 1,
      })
    ).rejects.toMatchObject({ data: { code: 'WRITE_DISABLED' } });
    expect((await collectAgeGroups(t)).find((row) => row.code === 'RK')?.reviewLabel).toBe(
      'Ranger Kids'
    );

    process.env[WRITES_ENV] = 'true';
    const updated = await t.mutation(api.ageGroups.update, {
      sessionId,
      code: 'RK',
      expectedRevision: 1,
      reviewLabel: 'Ranger Kids Updated',
    });
    expect(updated).toEqual({
      id: 'RK',
      reviewLabel: 'Ranger Kids Updated',
      applicationDescriptionOverride: 'Rangers Kids',
      revision: 2,
    });
  });

  test('refuses every read and write without settings permissions', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const plain = await plainSessionId(t);
    const jcepAdmin = (await loginAsAdmin(t)).sessionId;
    process.env[WRITES_ENV] = 'true';

    for (const sessionId of [plain, jcepAdmin]) {
      await expect(t.query(api.ageGroups.list, { sessionId })).rejects.toMatchObject({
        data: { code: 'FORBIDDEN' },
      });
      await expect(t.query(api.ageGroups.show, { sessionId, code: 'RK' })).rejects.toMatchObject({
        data: { code: 'FORBIDDEN' },
      });
      await expect(
        t.mutation(api.ageGroups.create, {
          sessionId,
          code: 'RK',
          reviewLabel: 'Nope',
          applicationDescriptionOverride: null,
        })
      ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
      await expect(
        t.mutation(api.ageGroups.update, {
          sessionId,
          code: 'RK',
          expectedRevision: 1,
          reviewLabel: 'Nope',
        })
      ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
      await expect(
        t.mutation(api.ageGroups.deleteAgeGroup, {
          sessionId,
          code: 'RK',
          expectedRevision: 1,
        })
      ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    }
  });

  test('repeats are stable, stale revisions conflict, and overrides clear explicitly', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    expect(
      await t.mutation(api.ageGroups.create, {
        sessionId,
        code: 'RK',
        reviewLabel: 'Ranger Kids',
        applicationDescriptionOverride: 'Rangers Kids',
      })
    ).toMatchObject({ id: 'RK', revision: 1 });

    expect(
      await t.mutation(api.ageGroups.update, {
        sessionId,
        code: 'RK',
        expectedRevision: 1,
        reviewLabel: 'Ranger Kids',
      })
    ).toMatchObject({ revision: 1 });

    await expect(
      t.mutation(api.ageGroups.update, {
        sessionId,
        code: 'RK',
        expectedRevision: 99,
        reviewLabel: 'Different',
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', expectedRevision: 99, currentRevision: 1 },
    });

    await expect(
      t.mutation(api.ageGroups.create, {
        sessionId,
        code: 'RK',
        reviewLabel: 'Different',
        applicationDescriptionOverride: null,
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT', currentRevision: 1 } });

    expect(
      await t.mutation(api.ageGroups.update, {
        sessionId,
        code: 'RK',
        expectedRevision: 1,
        applicationDescriptionOverride: null,
      })
    ).toEqual({
      id: 'RK',
      reviewLabel: 'Ranger Kids',
      applicationDescriptionOverride: null,
      revision: 2,
    });
  });

  test('every protocol code is required', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    for (const code of ['RK', 'DR', 'AR', 'ER']) {
      await expect(
        t.mutation(api.ageGroups.deleteAgeGroup, {
          sessionId,
          code,
          expectedRevision: 1,
        })
      ).rejects.toMatchObject({ data: { code: 'REFERENCE_IN_USE' } });
    }
  });
});

describe('reference settings: programme schedule', () => {
  test('seeds the exact audited schedule and validates every field', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    expect(await t.query(api.programmeSchedule.list, { sessionId })).toEqual([
      {
        id: 'schedule',
        url: 'https://docs.google.com/spreadsheets/d/1oCii9CYZiTNhEi9IEkRD_40eTTzl4EAuyJPR9aBnZKI/edit?usp=drivesdk',
        title: 'JCEP 2026 Schedule',
        description: 'View the programme schedule and important dates',
        revision: 1,
      },
    ]);

    const invalidPatches = [
      { url: 'http://example.com' },
      { url: 'https://user:pass@example.com' },
      { url: `https://example.com/${'a'.repeat(2048)}` },
      { title: '' },
      { title: 'a'.repeat(161) },
      { description: 'a'.repeat(513) },
    ];
    for (const patch of invalidPatches) {
      await expect(
        t.mutation(api.programmeSchedule.update, {
          sessionId,
          key: 'schedule',
          expectedRevision: 1,
          ...patch,
        })
      ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    }

    expect(
      await t.mutation(api.programmeSchedule.update, {
        sessionId,
        key: 'schedule',
        expectedRevision: 1,
        title: 'JCEP 2026 Schedule',
      })
    ).toMatchObject({ revision: 1 });
    await expect(
      t.mutation(api.programmeSchedule.deleteSchedule, {
        sessionId,
        key: 'schedule',
        expectedRevision: 1,
      })
    ).rejects.toMatchObject({ data: { code: 'REFERENCE_IN_USE' } });
  });

  test('the dashboard read returns the seeded schedule to an authenticated user', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);

    expect(await t.query(api.programmeSchedule.getDashboardSchedule, { sessionId })).toEqual({
      ready: true,
      value: {
        url: 'https://docs.google.com/spreadsheets/d/1oCii9CYZiTNhEi9IEkRD_40eTTzl4EAuyJPR9aBnZKI/edit?usp=drivesdk',
        title: 'JCEP 2026 Schedule',
        description: 'View the programme schedule and important dates',
      },
    });

    await expect(
      t.query(api.programmeSchedule.getDashboardSchedule, {
        sessionId: 'unknown-session' as SessionId,
      })
    ).rejects.toThrow(/Session not found/);

    await t.run(async (ctx) => {
      for (const row of await ctx.db.query('programmeSchedule').collect()) {
        await ctx.db.delete('programmeSchedule', row._id);
      }
    });
    expect(await t.query(api.programmeSchedule.getDashboardSchedule, { sessionId })).toEqual({
      ready: false,
      code: 'CONFIG_NOT_READY',
    });
  });
});

describe('reference settings: rerun preserves operator edits', () => {
  test('a second seed run and a reset change nothing', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    await t.mutation(api.ageGroups.update, {
      sessionId,
      code: 'RK',
      expectedRevision: 1,
      reviewLabel: 'Ranger Kids Edited',
    });
    await t.mutation(api.programmeSchedule.update, {
      sessionId,
      key: 'schedule',
      expectedRevision: 1,
      title: 'JCEP 2026 Schedule (edited)',
    });

    await seedAllAuditedData(t);
    await reseedAllAuditedData(t);

    expect((await collectAgeGroups(t)).find((row) => row.code === 'RK')?.reviewLabel).toBe(
      'Ranger Kids Edited'
    );
    expect(await t.query(api.programmeSchedule.list, { sessionId })).toEqual([
      {
        id: 'schedule',
        url: 'https://docs.google.com/spreadsheets/d/1oCii9CYZiTNhEi9IEkRD_40eTTzl4EAuyJPR9aBnZKI/edit?usp=drivesdk',
        title: 'JCEP 2026 Schedule (edited)',
        description: 'View the programme schedule and important dates',
        revision: 2,
      },
    ]);
    expect((await readAnchor(t))?.completed).toEqual([...SEED_GROUPS]);
  });
});

describe('reference settings: permissions', () => {
  test('refuses settings reads and writes for plain and jcep_admin sessions', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const plain = await plainSessionId(t);
    const jcepAdmin = (await loginAsAdmin(t)).sessionId;
    process.env[WRITES_ENV] = 'true';

    for (const sessionId of [plain, jcepAdmin]) {
      for (const read of [
        () => t.query(api.ageGroups.list, { sessionId }),
        () => t.query(api.programmeSchedule.list, { sessionId }),
      ]) {
        await expect(read()).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
      }
      await expect(
        t.mutation(api.programmeSchedule.update, {
          sessionId,
          key: 'schedule',
          expectedRevision: 1,
          title: 'Nope',
        })
      ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    }
  });
});

describe('reference settings: legacy reads unchanged', () => {
  test('candidate batches and app info keep their additive shape after a full seed', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    await seedCandidateIdentity(t);
    const { sessionId } = await loginAsAdmin(t);

    expect(await t.query(api.programmeAdministration.listCandidateBatches, { sessionId })).toEqual([
      2027, 2026, 2025, 2024,
    ]);
    expect(await t.query(api.appinfo.get, {})).toMatchObject({
      version: '1.0.0',
      googleAuthAvailable: false,
    });
  });
});
