import type { Page } from '@playwright/test';
import { api } from '@workspace/backend/convex/_generated/api';
import type { SessionId } from 'convex-helpers/server/sessions';

import { expect, test } from '../../fixtures/admin.fixture';
import { referenceClient } from '../../support/reference-data';
import { TAG_DOWNSTREAM } from '../../support/tags';

const BATCH_NAMESPACE = 'jcep_batch';
const BATCH_PREFIX = `${BATCH_NAMESPACE}:`;
const VIEWPORT_WIDTHS = [390, 768, 1440];

async function sessionIdFrom(page: Page): Promise<SessionId> {
  const sessionId = await page.evaluate(() => localStorage.getItem('sessionId'));
  if (!sessionId) throw new Error('No sessionId in localStorage');
  return sessionId as SessionId;
}

/** A batch year the browser run can select, or the reason the deployment cannot supply one. */
type BatchTarget = { year: string } | { skip: string };

/**
 * Read the batch data through the queries the control uses.
 *
 * An empty value list is the only true reason to skip: the control renders nothing then.
 * The holder read picks a year that an active contact holds, so the filtered list cannot
 * come back empty and the badge proves the control instead of the data.
 */
async function readBatchTarget(page: Page): Promise<BatchTarget> {
  const client = referenceClient();
  const sessionId = await sessionIdFrom(page);
  const values = await client.query(api.directory.tags.listTagValues, {
    sessionId,
    namespace: BATCH_NAMESPACE,
  });
  if (values.length === 0) return { skip: 'No active JCEP batch tag on this deployment' };

  const holders = await client.query(api.directory.contacts.listContacts, {
    sessionId,
    filters: { tags: values.map((value) => `${BATCH_NAMESPACE}:${value}`) },
    paginationOpts: { numItems: 1, cursor: null },
  });
  const tag = holders.items[0]?.tags.find((candidate) => candidate.startsWith(BATCH_PREFIX));
  if (tag === undefined) return { skip: 'No active contact holds a JCEP batch tag' };
  return { year: tag.slice(BATCH_PREFIX.length) };
}

test.describe('contact batch filter', { tag: TAG_DOWNSTREAM }, () => {
  test('redirects the retired candidates page', async ({ systemAdminPage: page }) => {
    await page.goto('/app/programme-candidates');
    await expect(page).toHaveURL(/\/app\/contacts$/);
    await expect(page.getByRole('heading', { name: 'Contacts' })).toBeVisible();
  });

  test('removes the Programme Candidates card and keeps Contact Directory', async ({
    systemAdminPage: page,
  }) => {
    await page.goto('/app');
    await expect(page.getByRole('link', { name: /Programme Candidates/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Contact Directory/ })).toHaveCount(1);
  });

  for (const width of VIEWPORT_WIDTHS) {
    test(`filters by JCEP batch at ${width}px without horizontal scroll`, async ({
      systemAdminPage: page,
    }) => {
      test.setTimeout(90_000);
      const target = await readBatchTarget(page);
      if ('skip' in target) {
        test.skip(true, target.skip);
        return;
      }

      await page.setViewportSize({ width, height: 900 });
      await page.goto('/app/contacts');

      // The list settles first: a real contact row replaces the skeleton.
      await expect(page.locator('a[href^="/app/contacts/M"]:visible').first()).toBeVisible();

      // The values query settles next: the control replaces its skeleton.
      const trigger = page.locator('#batch-filter');
      await expect(trigger).toBeVisible({ timeout: 15_000 });
      await expect(trigger).toHaveText('All');

      await trigger.click();
      await page.getByRole('checkbox', { name: target.year }).click();
      await page.keyboard.press('Escape');

      await expect(trigger).toHaveText(target.year);
      const badges = page.locator('[data-slot="batch-tag-badges"]:visible');
      await expect(badges.first()).toHaveText(target.year);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});
