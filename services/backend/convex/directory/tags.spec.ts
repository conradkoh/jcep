import type { SessionId } from 'convex-helpers/server/sessions';
import { afterEach, describe, expect, test } from 'vitest';

import { loginAs } from '../../test-utils/auth';
import { t } from '../../test.setup';
import { api } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

async function newContact(): Promise<{
  sessionId: SessionId;
  contactId: Id<'contacts'>;
  userId: Id<'users'>;
}> {
  const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
  const created = await t.mutation(api.directory.contacts.createContact, {
    sessionId,
    displayName: 'Tag Person',
  });
  return { sessionId, contactId: created.contactId, userId };
}

async function tagAudit(ctx: QueryCtx, contactId: Id<'contacts'>) {
  const rows = await ctx.db
    .query('contactAuditEntries')
    .withIndex('by_contact_at', (q) => q.eq('contactId', contactId))
    .collect();
  return rows.filter((row) => row.action === 'tag_add' || row.action === 'tag_remove');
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

describe('public contact-tag functions', () => {
  test('lists active values newest first and omits removed-only years', async () => {
    const { sessionId, contactId, userId } = await newContact();
    const args = { sessionId, namespace: 'jcep_batch' };
    expect(await t.query(api.directory.tags.listTagValues, args)).toEqual([]);

    await t.mutation(api.directory.tags.addContactTag, {
      sessionId,
      contact: 'M00001',
      tag: 'jcep_batch:2027',
    });
    await t.mutation(api.directory.tags.addContactTag, {
      sessionId,
      contact: 'M00001',
      tag: 'jcep_batch:2028',
    });
    await t.mutation(api.directory.tags.addContactTag, {
      sessionId,
      contact: 'M00001',
      tag: 'jcep_batch:2026',
    });
    await t.mutation(api.directory.tags.removeContactTag, {
      sessionId,
      contact: 'M00001',
      tag: 'jcep_batch:2026',
    });
    expect(await t.query(api.directory.tags.listTagValues, args)).toEqual(['2028', '2027']);
    expect(userId).toBeDefined();
    expect(contactId).toBeDefined();
  });

  test('caps the values list at 48', async () => {
    const { sessionId, contactId } = await newContact();
    await t.run(async (ctx) => {
      for (let year = 1900; year < 1950; year += 1) {
        await ctx.db.insert('contactTags', {
          contactId,
          namespace: 'jcep_batch',
          value: String(year),
          startedAt: 1,
        });
      }
    });
    const values = await t.query(api.directory.tags.listTagValues, {
      sessionId,
      namespace: 'jcep_batch',
    });
    expect(values).toHaveLength(48);
    expect(values[0]).toBe('1949');
  });

  test('refuses an unknown namespace', async () => {
    const { sessionId } = await newContact();
    await expect(
      t.query(api.directory.tags.listTagValues, { sessionId, namespace: 'role' })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('refuses a user without directory:manage and reads no tag data', async () => {
    const { sessionId } = await loginAs({ roleNames: ['user'] });
    await expect(
      t.query(api.directory.tags.listTagValues, { sessionId, namespace: 'jcep_batch' })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.mutation(api.directory.tags.addContactTag, {
        sessionId,
        contact: 'M00001',
        tag: 'jcep_batch:2027',
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.mutation(api.directory.tags.removeContactTag, {
        sessionId,
        contact: 'M00001',
        tag: 'jcep_batch:2027',
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });

  test('adds a tag idempotently with one audited change', async () => {
    const { sessionId, contactId, userId } = await newContact();
    const first = await t.mutation(api.directory.tags.addContactTag, {
      sessionId,
      contact: 'M00001',
      tag: 'jcep_batch:2027',
    });
    const second = await t.mutation(api.directory.tags.addContactTag, {
      sessionId,
      contact: 'M00001',
      tag: 'jcep_batch:2027',
    });
    expect(first.changed).toBe(true);
    expect(second.changed).toBe(false);
    expect(first.tag).toBe('jcep_batch:2027');

    const audit = await t.run((ctx) => tagAudit(ctx, contactId));
    expect(audit).toHaveLength(1);
    expect(audit[0]?.action).toBe('tag_add');
    expect(audit[0]?.actorUserId).toBe(userId);
    expect(audit[0]?.changes).toEqual([{ field: 'tag', before: null, after: 'jcep_batch:2027' }]);
  });

  test('removes a tag, keeps history and audits the change', async () => {
    const { sessionId, contactId } = await newContact();
    await t.mutation(api.directory.tags.addContactTag, {
      sessionId,
      contact: 'M00001',
      tag: 'jcep_batch:2027',
    });
    const first = await t.mutation(api.directory.tags.removeContactTag, {
      sessionId,
      contact: 'M00001',
      tag: 'jcep_batch:2027',
    });
    const second = await t.mutation(api.directory.tags.removeContactTag, {
      sessionId,
      contact: 'M00001',
      tag: 'jcep_batch:2027',
    });
    expect(first.changed).toBe(true);
    expect(second.changed).toBe(false);

    const rows = await t.run(async (ctx) =>
      ctx.db
        .query('contactTags')
        .withIndex('by_contact_active', (q) => q.eq('contactId', contactId))
        .collect()
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.endedAt).toBeTypeOf('number');
    const audit = await t.run((ctx) => tagAudit(ctx, contactId));
    expect(audit.map((row) => row.action)).toEqual(['tag_add', 'tag_remove']);
  });

  test('refuses archived and merged contacts and a missing member', async () => {
    const { sessionId } = await newContact();
    await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: 'M00001',
    });
    await expect(
      t.mutation(api.directory.tags.addContactTag, {
        sessionId,
        contact: 'M00001',
        tag: 'jcep_batch:2027',
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT', message: 'Contact is archived' } });

    await t.mutation(api.directory.contacts.unarchiveContact, {
      sessionId,
      contact: 'M00001',
    });
    const { sessionId: otherSession } = await loginAs({ roleNames: ['jcep_admin'] });
    const other = await t.mutation(api.directory.contacts.createContact, {
      sessionId: otherSession,
      displayName: 'Survivor',
    });
    await t.run(async (ctx) => {
      const merged = await ctx.db
        .query('contacts')
        .withIndex('by_member_id', (q) => q.eq('memberId', 'M00001'))
        .first();
      if (merged === null) throw new Error('Seed contact missing');
      await ctx.db.patch('contacts', merged._id, {
        status: 'merged',
        mergedIntoContactId: other.contactId,
      });
    });
    await expect(
      t.mutation(api.directory.tags.removeContactTag, {
        sessionId,
        contact: 'M00001',
        tag: 'jcep_batch:2027',
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT', message: 'Contact was merged' } });

    await expect(
      t.mutation(api.directory.tags.addContactTag, {
        sessionId,
        contact: 'M99999',
        tag: 'jcep_batch:2027',
      })
    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND' } });
  });

  test('refuses malformed tags', async () => {
    const { sessionId } = await newContact();
    for (const tag of ['jcep_batch:27', 'jcep_batch:10000', 'role:commander', 'jcep_batch:']) {
      await expect(
        t.mutation(api.directory.tags.addContactTag, {
          sessionId,
          contact: 'M00001',
          tag,
        })
      ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    }
  });
});
