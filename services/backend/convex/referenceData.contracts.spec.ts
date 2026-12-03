import type { SessionId } from 'convex-helpers/server/sessions';
import { describe, expect, test } from 'vitest';

import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import * as referenceContracts from './referenceContracts';
import {
  createReferenceTestConvex,
  loginAsAdmin,
  loginAsSystemAdmin,
} from '../test-utils/referenceData';

type TestConvex = ReturnType<typeof createReferenceTestConvex>;

const PAGE = { numItems: 50, cursor: null };

const CONTRACT_IDS = [
  'candidate-batch',
  'rotation-calendar',
  'rotation-slots',
  'review-statuses',
  'review-sections',
  'review-schema',
  'review-years',
];

async function plainSessionId(t: TestConvex): Promise<SessionId> {
  const sessionId = `contracts-plain-${Math.random().toString(36).slice(2)}` as SessionId;
  const login = await t.mutation(api.auth.loginAnon, { sessionId });
  if (login.success !== true) throw new Error('loginAnon failed');
  return sessionId;
}

describe('reference contracts', () => {
  test('lists the seven contracts in the documented order with titles', async () => {
    const t = createReferenceTestConvex();
    const { sessionId } = await loginAsSystemAdmin(t);

    const contracts = await t.query(api.referenceContracts.list, { sessionId });
    expect(contracts.map((contract) => contract.id)).toEqual(CONTRACT_IDS);
    expect(contracts).toHaveLength(7);
    for (const contract of contracts) {
      expect(contract.title).not.toBe('');
    }
  });

  test('shows every documented value', async () => {
    const t = createReferenceTestConvex();
    const { sessionId } = await loginAsSystemAdmin(t);

    expect(
      await t.query(api.referenceContracts.show, { sessionId, id: 'candidate-batch' })
    ).toEqual({
      id: 'candidate-batch',
      title: 'Candidate batch year rule',
      value: { offset: 19 },
    });
    expect(
      await t.query(api.referenceContracts.show, { sessionId, id: 'rotation-calendar' })
    ).toEqual({
      id: 'rotation-calendar',
      title: 'Rotation calendar defaults',
      value: { monthDefaults: [1, 1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3] },
    });
    expect(await t.query(api.referenceContracts.show, { sessionId, id: 'rotation-slots' })).toEqual(
      {
        id: 'rotation-slots',
        title: 'Rotation slots',
        value: {
          options: [
            { value: 1, label: 'Rotation 1' },
            { value: 2, label: 'Rotation 2' },
            { value: 3, label: 'Rotation 3' },
            { value: 4, label: 'Rotation 4' },
          ],
        },
      }
    );
    expect(
      await t.query(api.referenceContracts.show, { sessionId, id: 'review-statuses' })
    ).toEqual({
      id: 'review-statuses',
      title: 'Review form statuses',
      value: {
        statuses: [
          { code: 'not_started', label: 'Not Started', filterLabel: 'Not Started' },
          { code: 'in_progress', label: 'In Progress', filterLabel: 'In progress' },
          { code: 'complete', label: 'Complete', filterLabel: 'Complete' },
          { code: 'submitted', label: 'Submitted', filterLabel: 'Submitted' },
        ],
      },
    });
    expect(
      await t.query(api.referenceContracts.show, { sessionId, id: 'review-sections' })
    ).toEqual({
      id: 'review-sections',
      title: 'Review form sections',
      value: {
        sections: [
          { key: 'particulars', label: 'Particulars', countsTowardCompletion: false },
          { key: 'buddyEvaluation', label: 'Buddy Evaluation', countsTowardCompletion: true },
          { key: 'jcReflection', label: 'JC Reflection', countsTowardCompletion: true },
          { key: 'jcFeedback', label: 'JC Feedback', countsTowardCompletion: true },
        ],
      },
    });
    expect(await t.query(api.referenceContracts.show, { sessionId, id: 'review-schema' })).toEqual({
      id: 'review-schema',
      title: 'Review form schema versions',
      value: { current: 1, supported: [1] },
    });

    expect(await t.query(api.referenceContracts.show, { sessionId, id: 'review-years' })).toEqual({
      id: 'review-years',
      title: 'Review year window',
      value: {
        defaultCount: 6,
        years: [
          new Date().getFullYear(),
          new Date().getFullYear() - 1,
          new Date().getFullYear() - 2,
          new Date().getFullYear() - 3,
          new Date().getFullYear() - 4,
          new Date().getFullYear() - 5,
        ],
      },
    });
  });

  test('an unknown id is null and settings:read is required', async () => {
    const t = createReferenceTestConvex();
    const systemAdmin = await loginAsSystemAdmin(t);
    const jcepAdmin = await loginAsAdmin(t);

    expect(
      await t.query(api.referenceContracts.show, {
        sessionId: systemAdmin.sessionId,
        id: 'not-a-contract',
      })
    ).toBeNull();
    await expect(
      t.query(api.referenceContracts.list, { sessionId: jcepAdmin.sessionId })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.query(api.referenceContracts.show, {
        sessionId: jcepAdmin.sessionId,
        id: 'review-years',
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });

  test('exposes no write endpoint', () => {
    expect(Object.keys(referenceContracts).sort()).toEqual(['list', 'show']);
  });
});

describe('rotations operator projection', () => {
  test('pages in year/slot descending order and filters by year', async () => {
    const t = createReferenceTestConvex();
    const { sessionId } = await loginAsAdmin(t);
    for (const [year, slot] of [
      [2025, 1],
      [2025, 2],
      [2026, 1],
    ] as const) {
      await t.mutation(api.rotations.createRotation, {
        sessionId,
        rotationYear: year,
        rotationQuarter: slot,
        evaluationDate: year * 1000 + slot,
        label: `${year} Rotation ${slot}`,
      });
    }

    const first = await t.query(api.rotations.listForOperator, {
      sessionId,
      paginationOpts: { numItems: 2, cursor: null },
    });
    expect(first.items.map((row) => [row.year, row.slot])).toEqual([
      [2026, 1],
      [2025, 2],
    ]);
    expect(first.nextCursor).not.toBeNull();
    for (const row of first.items) {
      expect(Object.keys(row).sort()).toEqual(['evaluationDate', 'id', 'label', 'slot', 'year']);
    }

    const second = await t.query(api.rotations.listForOperator, {
      sessionId,
      paginationOpts: { numItems: 2, cursor: first.nextCursor },
    });
    expect(second.items.map((row) => [row.year, row.slot])).toEqual([[2025, 1]]);
    expect(second.nextCursor).toBeNull();

    const filtered = await t.query(api.rotations.listForOperator, {
      sessionId,
      paginationOpts: PAGE,
      year: 2025,
    });
    expect(filtered.items.map((row) => [row.year, row.slot])).toEqual([
      [2025, 2],
      [2025, 1],
    ]);
  });

  test('show handles a real, a removed, and a malformed id; rotations:manage is required', async () => {
    const t = createReferenceTestConvex();
    const { sessionId } = await loginAsAdmin(t);
    const plain = await plainSessionId(t);
    const { rotationId } = await t.mutation(api.rotations.createRotation, {
      sessionId,
      rotationYear: 2025,
      rotationQuarter: 1,
      evaluationDate: 1,
      label: 'Rotation label',
    });

    expect(
      await t.query(api.rotations.getForOperator, { sessionId, id: rotationId })
    ).toMatchObject({ year: 2025, slot: 1, label: 'Rotation label' });
    expect(await t.query(api.rotations.getForOperator, { sessionId, id: 'not-an-id' })).toBeNull();

    await t.run(async (ctx) => {
      await ctx.db.delete('rotations', rotationId as Id<'rotations'>);
    });
    expect(await t.query(api.rotations.getForOperator, { sessionId, id: rotationId })).toBeNull();

    await expect(
      t.query(api.rotations.listForOperator, { sessionId: plain, paginationOpts: PAGE })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.query(api.rotations.getForOperator, { sessionId: plain, id: rotationId })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });
});
