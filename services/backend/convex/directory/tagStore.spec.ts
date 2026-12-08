import { afterEach, describe, expect, test } from 'vitest';

import { addTag, readActiveTags, readTagHistory, removeTag, replaceActiveTags } from './tagStore';
import { loginAs } from '../../test-utils/auth';
import { t } from '../../test.setup';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

const batch = (value: string) => ({ namespace: 'jcep_batch', value });

/** Ignore the contact's `create` audit row when counting tag changes. */
async function tagAudit(ctx: QueryCtx, contactId: Id<'contacts'>) {
  const rows = await ctx.db
    .query('contactAuditEntries')
    .withIndex('by_contact_at', (q) => q.eq('contactId', contactId))
    .collect();
  return rows.filter((row) => row.action === 'tag_add' || row.action === 'tag_remove');
}

async function newContact(): Promise<{ contactId: Id<'contacts'>; userId: Id<'users'> }> {
  const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
  const created = await t.mutation(api.directory.contacts.createContact, {
    sessionId,
    displayName: 'Test Person',
  });
  return { contactId: created.contactId, userId };
}

afterEach(async () => {
  await t.run(async (ctx) => {
    for (const table of [
      'contactTags',
      'contactAuditEntries',
      'contactRoles',
      'contacts',
      'contactMemberIdCounter',
    ] as const) {
      for (const row of await ctx.db.query(table).collect()) {
        await ctx.db.delete(table, row._id);
      }
    }
  });
});

describe('contact tag store', () => {
  test('adds one active row and one audit entry for a repeated add', async () => {
    const { contactId, userId } = await newContact();
    const actor = { kind: 'user' as const, userId };
    const changed = await t.run(async (ctx) => [
      await addTag(ctx, contactId, batch('2027'), { actor }),
      await addTag(ctx, contactId, batch('2027'), { actor }),
    ]);
    expect(changed).toEqual([true, false]);

    await t.run(async (ctx) => {
      const rows = await ctx.db
        .query('contactTags')
        .withIndex('by_contact_active', (q) => q.eq('contactId', contactId))
        .collect();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.endedAt).toBeUndefined();
      const audit = await tagAudit(ctx, contactId);
      expect(audit).toHaveLength(1);
      expect(audit[0]?.action).toBe('tag_add');
      expect(audit[0]?.changes).toEqual([{ field: 'tag', before: null, after: 'jcep_batch:2027' }]);
    });
  });

  test('holds two batch years at once and two namespaces at once', async () => {
    const { contactId, userId } = await newContact();
    const actor = { kind: 'user' as const, userId };
    await t.run(async (ctx) => {
      await addTag(ctx, contactId, batch('2027'), { actor });
      await addTag(ctx, contactId, batch('2028'), { actor });
      await addTag(ctx, contactId, { namespace: 'other_ns', value: 'x' }, { actor });
    });
    expect(await t.run((ctx) => readActiveTags(ctx, contactId))).toEqual([
      'jcep_batch:2027',
      'jcep_batch:2028',
      'other_ns:x',
    ]);
  });

  test('keeps a removed row and creates a new active row on re-add', async () => {
    const { contactId, userId } = await newContact();
    const actor = { kind: 'user' as const, userId };
    await t.run(async (ctx) => {
      await addTag(ctx, contactId, batch('2027'), { actor, startedAt: 100 });
      expect(await removeTag(ctx, contactId, batch('2027'), { actor, endedAt: 200 })).toBe(true);
      expect(await addTag(ctx, contactId, batch('2027'), { actor, startedAt: 300 })).toBe(true);
    });
    const rows = await t.run((ctx) => readTagHistory(ctx, contactId));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ value: '2027', startedAt: 300, endedAt: null });
    expect(rows[1]).toMatchObject({ value: '2027', startedAt: 100, endedAt: 200 });
  });

  test('remove of a missing tag returns false and writes no audit row', async () => {
    const { contactId, userId } = await newContact();
    const changed = await t.run((ctx) =>
      removeTag(ctx, contactId, batch('2027'), { actor: { kind: 'user', userId } })
    );
    expect(changed).toBe(false);
    const audit = await t.run((ctx) => tagAudit(ctx, contactId));
    expect(audit).toHaveLength(0);
  });

  test('tagging an applicant leaves the stage and roles alone', async () => {
    const { contactId, userId } = await newContact();
    await t.run((ctx) =>
      addTag(ctx, contactId, batch('2027'), { actor: { kind: 'user', userId } })
    );
    const contact = await t.run((ctx) => ctx.db.get('contacts', contactId));
    expect(contact?.stage).toBe('contact_only');
    const roles = await t.run(async (ctx) =>
      ctx.db
        .query('contactRoles')
        .withIndex('by_contact_role', (q) => q.eq('contactId', contactId))
        .collect()
    );
    expect(roles).toHaveLength(0);
  });

  test('audit: false writes no audit entry', async () => {
    const { contactId } = await newContact();
    await t.run((ctx) =>
      addTag(ctx, contactId, batch('2027'), { actor: { kind: 'system' }, audit: false })
    );
    const audit = await t.run((ctx) => tagAudit(ctx, contactId));
    expect(audit).toHaveLength(0);
  });

  test('refuses the 101st active tag', async () => {
    const { contactId, userId } = await newContact();
    const actor = { kind: 'user' as const, userId };
    for (let i = 0; i < 100; i += 1) {
      await t.run((ctx) =>
        addTag(ctx, contactId, { namespace: 'test_ns', value: `v${i}` }, { actor, audit: false })
      );
    }
    await expect(
      t.run((ctx) => addTag(ctx, contactId, { namespace: 'test_ns', value: 'overflow' }, { actor }))
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT', message: 'Too many tags' } });
  });

  test('replaces the active set of a namespace and reports the diff', async () => {
    const { contactId, userId } = await newContact();
    const actor = { kind: 'user' as const, userId };
    await t.run((ctx) => addTag(ctx, contactId, batch('2027'), { actor }));
    const diff = await t.run((ctx) =>
      replaceActiveTags(ctx, contactId, 'jcep_batch', ['2028'], actor)
    );
    expect(diff).toEqual({ added: ['2028'], removed: ['2027'] });
    expect(await t.run((ctx) => readActiveTags(ctx, contactId))).toEqual(['jcep_batch:2028']);
  });
});
