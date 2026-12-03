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
  'roles',
  'permissions',
  'user-role-presets',
  'invite-statuses',
  'invite-expiry',
  'review-years',
  'branding',
  'signup-methods',
];

const PERMISSION_KEYS = [
  'system_admin:access',
  'users:list',
  'users:read',
  'users:write',
  'settings:read',
  'settings:write',
  'auth:provider:manage',
  'invites:manage',
  'attendance:read',
  'attendance:manage',
  'presentation:read',
  'reviews:manage',
  'rotations:manage',
  'applications:manage',
];

async function plainSessionId(t: TestConvex): Promise<SessionId> {
  const sessionId = `contracts-plain-${Math.random().toString(36).slice(2)}` as SessionId;
  const login = await t.mutation(api.auth.loginAnon, { sessionId });
  if (login.success !== true) throw new Error('loginAnon failed');
  return sessionId;
}

describe('reference contracts', () => {
  test('lists the fourteen contracts in the documented order with titles', async () => {
    const t = createReferenceTestConvex();
    const { sessionId } = await loginAsSystemAdmin(t);

    const contracts = await t.query(api.referenceContracts.list, { sessionId });
    expect(contracts.map((contract) => contract.id)).toEqual(CONTRACT_IDS);
    expect(contracts).toHaveLength(14);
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

    const roles = await t.query(api.referenceContracts.show, { sessionId, id: 'roles' });
    expect(roles).toMatchObject({
      id: 'roles',
      value: {
        roles: [
          { role: 'user', permissions: ['attendance:read', 'presentation:read'] },
          {
            role: 'jcep_admin',
            permissions: ['reviews:manage', 'rotations:manage', 'applications:manage'],
          },
          { role: 'system_admin' },
        ],
      },
    });
    expect(
      (roles as { value: { roles: { permissions: string[] }[] } }).value.roles[2]?.permissions
    ).toHaveLength(14);

    const permissions = await t.query(api.referenceContracts.show, {
      sessionId,
      id: 'permissions',
    });
    expect(permissions).toMatchObject({ id: 'permissions' });
    const permissionEntries = (
      permissions as { value: { permissions: { key: string; description: string }[] } }
    ).value.permissions;
    expect(permissionEntries.map((entry) => entry.key)).toEqual(PERMISSION_KEYS);
    expect(permissionEntries.every((entry) => entry.description !== '')).toBe(true);

    expect(
      await t.query(api.referenceContracts.show, { sessionId, id: 'user-role-presets' })
    ).toEqual({
      id: 'user-role-presets',
      title: 'Role presets and user types',
      value: {
        effectiveRoles: ['standard_user', 'jcep_admin', 'system_admin'],
        userTypes: ['full', 'anonymous'],
      },
    });
    expect(
      await t.query(api.referenceContracts.show, { sessionId, id: 'invite-statuses' })
    ).toEqual({
      id: 'invite-statuses',
      title: 'Invite statuses',
      value: {
        statuses: [
          { code: 'active', label: 'Active' },
          { code: 'disabled', label: 'Disabled' },
          { code: 'expired', label: 'Expired' },
          { code: 'used', label: 'Used' },
        ],
      },
    });
    expect(await t.query(api.referenceContracts.show, { sessionId, id: 'invite-expiry' })).toEqual({
      id: 'invite-expiry',
      title: 'Invite expiry default',
      value: { days: 30 },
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
    expect(await t.query(api.referenceContracts.show, { sessionId, id: 'branding' })).toEqual({
      id: 'branding',
      title: 'Deployment branding',
      value: {
        name: 'JCEP',
        shortName: 'JCEP',
        description: 'Junior Commander Exposure Programme',
        organization: 'Royal Rangers Singapore Outpost 1',
        pwaInitialFallback: 'App',
      },
    });
    expect(await t.query(api.referenceContracts.show, { sessionId, id: 'signup-methods' })).toEqual(
      {
        id: 'signup-methods',
        title: 'Signup methods',
        value: { supported: ['self', 'invite'] },
      }
    );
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
        id: 'permissions',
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

describe('invites operator projection', () => {
  test('pages by createdAt descending, exposes four fields, and derives the status precedence', async () => {
    const t = createReferenceTestConvex();
    const { sessionId, userId } = await loginAsSystemAdmin(t);
    const now = Date.now();
    const rows = [
      {
        code: 'AAAA',
        createdAt: 4,
        disabled: true,
        usedAt: now,
        expiresAt: now - 1000,
      },
      { code: 'BBBB', createdAt: 3, disabled: false, usedAt: now, expiresAt: now - 1000 },
      { code: 'CCCC', createdAt: 2, disabled: false, usedAt: undefined, expiresAt: now - 1000 },
      {
        code: 'DDDD',
        createdAt: 1,
        disabled: false,
        usedAt: undefined,
        expiresAt: now + 1_000_000,
      },
    ];
    await t.run(async (ctx) => {
      for (const row of rows) {
        await ctx.db.insert('invites', {
          code: row.code,
          inviteeName: 'Person',
          inviteeEmail: 'person@example.com',
          createdBy: userId,
          createdAt: row.createdAt,
          expiresAt: row.expiresAt,
          disabled: row.disabled,
          usedAt: row.usedAt,
        });
      }
    });

    const first = await t.query(api.system.invites.listForOperator, {
      sessionId,
      paginationOpts: { numItems: 3, cursor: null },
    });
    expect(first.items.map((row) => row.createdAt)).toEqual([4, 3, 2]);
    expect(first.items.map((row) => row.status)).toEqual(['disabled', 'used', 'expired']);
    expect(first.nextCursor).not.toBeNull();
    for (const row of first.items) {
      expect(Object.keys(row).sort()).toEqual(['createdAt', 'expiresAt', 'id', 'status']);
    }

    const second = await t.query(api.system.invites.listForOperator, {
      sessionId,
      paginationOpts: { numItems: 3, cursor: first.nextCursor },
    });
    expect(second.items).toHaveLength(1);
    expect(second.items[0]?.status).toBe('active');
    expect(second.nextCursor).toBeNull();
  });

  test('show handles a real, a removed, and a malformed id; invites:manage is required', async () => {
    const t = createReferenceTestConvex();
    const systemAdmin = await loginAsSystemAdmin(t);
    const jcepAdmin = await loginAsAdmin(t);
    const created = await t.mutation(api.system.invites.createInvite, {
      sessionId: systemAdmin.sessionId,
      inviteeName: 'Person',
      inviteeEmail: 'person@example.com',
    });

    expect(
      await t.query(api.system.invites.getForOperator, {
        sessionId: systemAdmin.sessionId,
        id: created._id,
      })
    ).toMatchObject({ id: created._id, status: 'active' });
    expect(
      await t.query(api.system.invites.getForOperator, {
        sessionId: systemAdmin.sessionId,
        id: 'not-an-id',
      })
    ).toBeNull();

    await t.run(async (ctx) => {
      await ctx.db.delete('invites', created._id);
    });
    expect(
      await t.query(api.system.invites.getForOperator, {
        sessionId: systemAdmin.sessionId,
        id: created._id,
      })
    ).toBeNull();

    await expect(
      t.query(api.system.invites.listForOperator, {
        sessionId: jcepAdmin.sessionId,
        paginationOpts: PAGE,
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.query(api.system.invites.getForOperator, {
        sessionId: jcepAdmin.sessionId,
        id: created._id,
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });
});
