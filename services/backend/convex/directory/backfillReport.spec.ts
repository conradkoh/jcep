import { afterEach, describe, expect, test } from 'vitest';

import { loginAs } from '../../test-utils/auth';
import { t } from '../../test.setup';
import { api, internal } from '../_generated/api';

/** The shared instance keeps rows between tests; clear the two tables this file writes. */
afterEach(async () => {
  await t.run(async (ctx) => {
    for (const row of await ctx.db.query('sessions').collect()) {
      await ctx.db.delete('sessions', row._id);
    }
    for (const row of await ctx.db.query('users').collect()) {
      await ctx.db.delete('users', row._id);
    }
  });
});

describe('getBackfillReport', () => {
  test('refuses a plain user with FORBIDDEN', async () => {
    const { sessionId } = await loginAs({ accessLevel: 'user' });
    await expect(
      t.action(api.directory.backfill.getBackfillReport, { sessionId })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });

  test('returns the internal report to a directory manager', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const publicReport = await t.action(api.directory.backfill.getBackfillReport, { sessionId });
    const internalReport = await t.action(internal.directory.backfill.report, {});
    expect(publicReport).toEqual(internalReport);
  });
});
