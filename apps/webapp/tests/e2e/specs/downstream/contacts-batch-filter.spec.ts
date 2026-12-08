import { expect, test } from '../../fixtures/admin.fixture';
import { TAG_DOWNSTREAM } from '../../support/tags';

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

  for (const width of [390, 768, 1440]) {
    test(`filters by JCEP batch at ${width}px without horizontal scroll`, async ({
      systemAdminPage: page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/app/contacts');
      const trigger = page.locator('#batch-filter');
      test.skip((await trigger.count()) === 0, 'No active JCEP batch tags on this deployment');

      await trigger.click();
      await page.getByRole('checkbox').nth(1).click();
      await page.keyboard.press('Escape');

      await expect(page.locator('[data-slot="batch-tag-badges"]').first()).toBeVisible();
      expect(await page.locator('a[href^="/app/contacts/M"]').count()).toBeGreaterThan(0);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});
