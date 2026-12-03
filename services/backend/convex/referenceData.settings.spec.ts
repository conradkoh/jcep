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

describe('reference settings: directory labels', () => {
  test('seeds the five audited labels in key order', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);

    expect(await t.query(api.system.users.listDirectoryLabels, { sessionId })).toEqual([
      { id: 'standard_user', label: 'Standard User', revision: 1 },
      { id: 'jcep_admin', label: 'JCEP Admin', revision: 1 },
      { id: 'system_admin', label: 'System Administrator', revision: 1 },
      { id: 'full', label: 'Full', revision: 1 },
      { id: 'anonymous', label: 'Anonymous', revision: 1 },
    ]);
    expect(await t.query(api.system.users.getDirectoryLabel, { sessionId, key: 'full' })).toEqual({
      id: 'full',
      label: 'Full',
      revision: 1,
    });
  });

  test('updates with CAS, keeps repeats stable and protects every key', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    expect(
      await t.mutation(api.system.users.updateDirectoryLabel, {
        sessionId,
        key: 'jcep_admin',
        expectedRevision: 1,
        label: 'JCEP Administrator',
      })
    ).toEqual({ id: 'jcep_admin', label: 'JCEP Administrator', revision: 2 });
    expect(
      await t.mutation(api.system.users.updateDirectoryLabel, {
        sessionId,
        key: 'jcep_admin',
        expectedRevision: 2,
        label: 'JCEP Administrator',
      })
    ).toMatchObject({ revision: 2 });
    await expect(
      t.mutation(api.system.users.updateDirectoryLabel, {
        sessionId,
        key: 'jcep_admin',
        expectedRevision: 1,
        label: 'Nope',
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', expectedRevision: 1, currentRevision: 2 },
    });
    await expect(
      t.mutation(api.system.users.createDirectoryLabel, {
        sessionId,
        key: 'full',
        label: 'Different',
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT', currentRevision: 1 } });

    for (const key of ['standard_user', 'jcep_admin', 'system_admin', 'full', 'anonymous']) {
      await expect(
        t.mutation(api.system.users.deleteDirectoryLabel, {
          sessionId,
          key,
          expectedRevision: 1,
        })
      ).rejects.toMatchObject({ data: { code: 'REFERENCE_IN_USE' } });
    }
  });

  test('a conflicting pre-existing label fails only its group', async () => {
    const t = createReferenceTestConvex();
    await t.run(async (ctx) => {
      await ctx.db.insert('userDirectoryLabels', {
        key: 'standard_user',
        label: 'Conflicting Label',
        revision: 1,
      });
    });
    await t.mutation(internal.migrations.ensureReferenceSeedAnchor, {});
    await expect(
      t.run(async (ctx) => {
        await runToCompletion(ctx, components.migrations, internal.migrations.seedDirectoryLabels);
      })
    ).rejects.toThrow(/Reference seed conflict for directory label standard_user/);
    expect(
      await t.run(async (ctx) => await ctx.db.query('userDirectoryLabels').collect())
    ).toHaveLength(1);
    expect((await readAnchor(t))?.completed).toEqual([]);
  });
});

describe('reference settings: anonymous name words', () => {
  test('seeds 30 words and pages them in frozen key order', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);

    const rows = await t.run(async (ctx) => await ctx.db.query('anonymousNameWords').collect());
    expect(rows).toHaveLength(30);
    expect(rows.every((row) => row.word !== '' && !row.deleted)).toBe(true);

    const seen: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page += 1) {
      const result: { items: { id: string }[]; nextCursor: string | null } = await t.query(
        api.anonymousNameWords.list,
        {
          sessionId,
          paginationOpts: { numItems: 10, cursor },
        }
      );
      seen.push(...result.items.map((row) => row.id));
      cursor = result.nextCursor;
      if (cursor === null) break;
    }
    const expectedKeys = [
      ...Array.from(
        { length: 15 },
        (_, index) => `adjective:${String(index + 1).padStart(3, '0')}`
      ),
      ...Array.from({ length: 15 }, (_, index) => `noun:${String(index + 1).padStart(3, '0')}`),
    ];
    expect(seen).toEqual(expectedKeys);

    for (const [key, word] of [
      ['adjective:001', 'Happy'],
      ['adjective:013', 'Silly'],
      ['noun:001', 'Penguin'],
      ['noun:015', 'Turtle'],
    ]) {
      expect(await t.query(api.anonymousNameWords.show, { sessionId, key })).toMatchObject({
        id: key,
        word,
      });
    }
    expect(await t.query(api.anonymousNameWords.show, { sessionId, key: 'noun:009' })).toEqual({
      id: 'noun:009',
      kind: 'noun',
      word: 'Owl',
      revision: 1,
    });

    for (const numItems of [0, 101]) {
      await expect(
        t.query(api.anonymousNameWords.list, {
          sessionId,
          paginationOpts: { numItems, cursor: null },
        })
      ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    }
    await expect(
      t.query(api.anonymousNameWords.list, {
        sessionId,
        paginationOpts: { numItems: 10, cursor: 'not-a-cursor' },
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('enforces the word rules and keeps a tombstoned key pinned to its word', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    for (const key of ['Word:001', 'noun:', 'noun:001:extra']) {
      await expect(
        t.mutation(api.anonymousNameWords.create, { sessionId, key, word: 'Valid' })
      ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    }
    for (const word of ['Tiger2', 'Ti-ger', 'A'.repeat(25)]) {
      await expect(
        t.mutation(api.anonymousNameWords.create, {
          sessionId,
          key: 'adjective:016',
          word,
        })
      ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    }
    await expect(
      t.mutation(api.anonymousNameWords.create, {
        sessionId,
        key: 'adjective:016',
        word: 'happy',
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });

    expect(
      await t.mutation(api.anonymousNameWords.create, {
        sessionId,
        key: 'adjective:016',
        word: 'Zesty',
      })
    ).toEqual({ id: 'adjective:016', kind: 'adjective', word: 'Zesty', revision: 1 });

    expect(
      await t.mutation(api.anonymousNameWords.deleteWord, {
        sessionId,
        key: 'noun:015',
        expectedRevision: 1,
      })
    ).toEqual({ id: 'noun:015', deleted: true, revision: 2 });
    // A different word behind a retired key would recycle the id: refused, tombstone untouched.
    await expect(
      t.mutation(api.anonymousNameWords.create, {
        sessionId,
        key: 'noun:015',
        word: 'Tortoise',
      })
    ).rejects.toMatchObject({ data: { code: 'CONFLICT', currentRevision: 2 } });
    expect(
      await t.run(async (ctx) =>
        ctx.db
          .query('anonymousNameWords')
          .withIndex('by_key', (q) => q.eq('key', 'noun:015'))
          .first()
      )
    ).toMatchObject({ key: 'noun:015', word: 'Turtle', deleted: true, revision: 2 });
    // The buried word itself may come back: same key, same word, next revision.
    expect(
      await t.mutation(api.anonymousNameWords.create, {
        sessionId,
        key: 'noun:015',
        word: 'Turtle',
      })
    ).toEqual({ id: 'noun:015', kind: 'noun', word: 'Turtle', revision: 3 });
  });

  test('protects the last active word of each kind', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    for (let index = 1; index <= 14; index += 1) {
      await t.mutation(api.anonymousNameWords.deleteWord, {
        sessionId,
        key: `noun:${String(index).padStart(3, '0')}`,
        expectedRevision: 1,
      });
    }
    await expect(
      t.mutation(api.anonymousNameWords.deleteWord, {
        sessionId,
        key: 'noun:015',
        expectedRevision: 1,
      })
    ).rejects.toMatchObject({ data: { code: 'REFERENCE_IN_USE' } });
  });

  test('a conflicting pre-existing word fails only its group', async () => {
    const t = createReferenceTestConvex();
    await t.run(async (ctx) => {
      await ctx.db.insert('anonymousNameWords', {
        key: 'noun:001',
        kind: 'noun',
        word: 'Conflicting',
        revision: 1,
        deleted: false,
      });
    });
    await t.mutation(internal.migrations.ensureReferenceSeedAnchor, {});
    await expect(
      t.run(async (ctx) => {
        await runToCompletion(
          ctx,
          components.migrations,
          internal.migrations.seedAnonymousNameWords
        );
      })
    ).rejects.toThrow(/Reference seed conflict for word noun:001/);
    expect(
      await t.run(async (ctx) => await ctx.db.query('anonymousNameWords').collect())
    ).toHaveLength(1);
    expect((await readAnchor(t))?.completed).toEqual([]);
  });
});

describe('reference settings: signup settings', () => {
  test('seeds the self-only policy and keeps ordering-insensitive repeats stable', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    expect(await t.query(api.signupSettings.list, { sessionId })).toEqual([
      { id: 'signup', allowedMethods: ['self'], revision: 1 },
    ]);
    expect(await t.query(api.signupSettings.show, { sessionId, key: 'invite' })).toBeNull();
    expect(
      await t.mutation(api.signupSettings.create, {
        sessionId,
        key: 'signup',
        allowedMethods: ['self'],
      })
    ).toMatchObject({ revision: 1 });

    expect(
      await t.mutation(api.signupSettings.update, {
        sessionId,
        key: 'signup',
        expectedRevision: 1,
        allowedMethods: ['invite', 'self'],
      })
    ).toEqual({ id: 'signup', allowedMethods: ['self', 'invite'], revision: 2 });
    expect(
      await t.mutation(api.signupSettings.update, {
        sessionId,
        key: 'signup',
        expectedRevision: 2,
        allowedMethods: ['self', 'invite'],
      })
    ).toMatchObject({ revision: 2 });

    await expect(
      t.mutation(api.signupSettings.update, {
        sessionId,
        key: 'signup',
        expectedRevision: 99,
        allowedMethods: ['self'],
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', expectedRevision: 99, currentRevision: 2 },
    });
    await expect(
      t.mutation(api.signupSettings.create, {
        sessionId,
        key: 'signup',
        allowedMethods: ['magic'],
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    await expect(
      t.mutation(api.signupSettings.deleteSignupSettings, {
        sessionId,
        key: 'signup',
        expectedRevision: 1,
      })
    ).rejects.toMatchObject({ data: { code: 'REFERENCE_IN_USE' } });
  });

  test('reports an unsupported signup method as a coded invalid input and changes nothing', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    await expect(
      t.mutation(api.signupSettings.update, {
        sessionId,
        key: 'signup',
        expectedRevision: 1,
        allowedMethods: ['magic'],
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    expect(await t.query(api.signupSettings.show, { sessionId, key: 'signup' })).toEqual({
      id: 'signup',
      allowedMethods: ['self'],
      revision: 1,
    });
  });

  test('accepts the empty array as a deliberate disable', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    expect(
      await t.mutation(api.signupSettings.update, {
        sessionId,
        key: 'signup',
        expectedRevision: 1,
        allowedMethods: [],
      })
    ).toEqual({ id: 'signup', allowedMethods: [], revision: 2 });
    expect(
      await t.mutation(api.signupSettings.update, {
        sessionId,
        key: 'signup',
        expectedRevision: 2,
        allowedMethods: ['self'],
      })
    ).toEqual({ id: 'signup', allowedMethods: ['self'], revision: 3 });
  });

  test('a duplicate pre-existing singleton row fails the group', async () => {
    const t = createReferenceTestConvex();
    await t.run(async (ctx) => {
      await ctx.db.insert('signupSettings', {
        key: 'signup',
        allowedMethods: ['self'],
        revision: 1,
      });
      await ctx.db.insert('signupSettings', {
        key: 'signup',
        allowedMethods: ['self'],
        revision: 1,
      });
    });
    await t.mutation(internal.migrations.ensureReferenceSeedAnchor, {});
    await expect(
      t.run(async (ctx) => {
        await runToCompletion(ctx, components.migrations, internal.migrations.seedSignupSettings);
      })
    ).rejects.toThrow(/Reference seed found duplicate signup rows/);
    expect((await readAnchor(t))?.completed).toEqual([]);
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
});

describe('reference settings: app version', () => {
  async function versionRows(t: TestConvex): Promise<Doc<'appInfo'>[]> {
    return await t.run(async (ctx) => await ctx.db.query('appInfo').collect());
  }

  test('seeds the fallback only when the legacy lookup had no version', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    expect(await versionRows(t)).toEqual([
      expect.objectContaining({ key: 'version', latestVersion: '1.0.0', revision: 1 }),
    ]);
    expect((await t.query(api.appinfo.get, {})).version).toBe('1.0.0');
  });

  test('adopts the earliest legacy row so the legacy query keeps its value', async () => {
    const t = createReferenceTestConvex();
    await t.run(async (ctx) => {
      await ctx.db.insert('appInfo', { latestVersion: '2.3.4' });
    });
    await seedAllAuditedData(t);
    const rows = await versionRows(t);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: 'version', latestVersion: '2.3.4', revision: 1 });
    expect((await t.query(api.appinfo.get, {})).version).toBe('2.3.4');
  });

  test('leaves a later legacy row untouched', async () => {
    const t = createReferenceTestConvex();
    await t.run(async (ctx) => {
      await ctx.db.insert('appInfo', { latestVersion: '2.3.4' });
      await ctx.db.insert('appInfo', { latestVersion: '9.9.9' });
    });
    await seedAllAuditedData(t);
    const rows = await versionRows(t);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ key: 'version', latestVersion: '2.3.4' });
    expect(rows[1]).toMatchObject({ latestVersion: '9.9.9' });
    expect((await t.query(api.appinfo.get, {})).version).toBe('2.3.4');
  });

  test('validates the version and preserves CAS rules', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
    const { sessionId } = await loginAsSystemAdmin(t);
    process.env[WRITES_ENV] = 'true';

    for (const version of ['', 'a'.repeat(65)]) {
      await expect(
        t.mutation(api.appinfo.updateVersion, {
          sessionId,
          id: 'version',
          expectedRevision: 1,
          version,
        })
      ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    }
    expect(
      await t.mutation(api.appinfo.updateVersion, {
        sessionId,
        id: 'version',
        expectedRevision: 1,
        version: '1.0.0',
      })
    ).toMatchObject({ revision: 1 });
    expect(
      await t.mutation(api.appinfo.createVersion, {
        sessionId,
        id: 'version',
        version: '1.0.0',
      })
    ).toEqual({ id: 'version', version: '1.0.0', revision: 1 });
    await expect(
      t.mutation(api.appinfo.updateVersion, {
        sessionId,
        id: 'version',
        expectedRevision: 99,
        version: '2.0.0',
      })
    ).rejects.toMatchObject({
      data: { code: 'CONFLICT', expectedRevision: 99, currentRevision: 1 },
    });
    await expect(
      t.mutation(api.appinfo.deleteVersion, {
        sessionId,
        id: 'version',
        expectedRevision: 1,
      })
    ).rejects.toMatchObject({ data: { code: 'REFERENCE_IN_USE' } });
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
    await t.mutation(api.anonymousNameWords.deleteWord, {
      sessionId,
      key: 'noun:015',
      expectedRevision: 1,
    });
    await t.mutation(api.signupSettings.update, {
      sessionId,
      key: 'signup',
      expectedRevision: 1,
      allowedMethods: ['self', 'invite'],
    });
    await t.mutation(api.appinfo.updateVersion, {
      sessionId,
      id: 'version',
      expectedRevision: 1,
      version: '1.2.0',
    });

    await seedAllAuditedData(t);
    await reseedAllAuditedData(t);

    expect((await collectAgeGroups(t)).find((row) => row.code === 'RK')?.reviewLabel).toBe(
      'Ranger Kids Edited'
    );
    const words = await t.run(async (ctx) => await ctx.db.query('anonymousNameWords').collect());
    expect(words).toHaveLength(30);
    expect(words.find((row) => row.key === 'noun:015')?.deleted).toBe(true);
    expect(await t.query(api.signupSettings.list, { sessionId })).toEqual([
      { id: 'signup', allowedMethods: ['self', 'invite'], revision: 2 },
    ]);
    expect(await t.query(api.appinfo.listVersion, { sessionId })).toEqual([
      { id: 'version', version: '1.2.0', revision: 2 },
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
        () => t.query(api.system.users.listDirectoryLabels, { sessionId }),
        () =>
          t.query(api.anonymousNameWords.list, {
            sessionId,
            paginationOpts: { numItems: 10, cursor: null },
          }),
        () => t.query(api.signupSettings.list, { sessionId }),
        () => t.query(api.programmeSchedule.list, { sessionId }),
        () => t.query(api.appinfo.listVersion, { sessionId }),
      ]) {
        await expect(read()).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
      }
      await expect(
        t.mutation(api.signupSettings.update, {
          sessionId,
          key: 'signup',
          expectedRevision: 1,
          allowedMethods: ['self'],
        })
      ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
      await expect(
        t.mutation(api.programmeSchedule.update, {
          sessionId,
          key: 'schedule',
          expectedRevision: 1,
          title: 'Nope',
        })
      ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
      await expect(
        t.mutation(api.appinfo.updateVersion, {
          sessionId,
          id: 'version',
          expectedRevision: 1,
          version: '9.9.9',
        })
      ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    }
  });
});

describe('reference settings: legacy reads unchanged', () => {
  test('candidate batches and app info keep their additive shape after a full seed', async () => {
    const t = createReferenceTestConvex();
    await seedAllAuditedData(t);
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
