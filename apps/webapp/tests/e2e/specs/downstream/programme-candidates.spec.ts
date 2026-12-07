import { expect, test } from '../../fixtures/admin.fixture';
import { TAG_DOWNSTREAM } from '../../support/tags';

test.describe('programme candidates batch years', { tag: TAG_DOWNSTREAM }, () => {
  test('keeps one row per candidate and no horizontal scroll at 390px', async ({
    systemAdminPage: page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/programme-candidates');
    await expect(page.getByRole('heading', { name: 'Programme Candidates' })).toBeVisible();

    const trigger = page.locator('#batch-filter');
    await trigger.click();
    for (const box of await page.getByRole('checkbox').all()) {
      await box.click();
      if ((await page.locator('#batch-filter').getAttribute('aria-expanded')) === 'false') {
        await page.locator('#batch-filter').click();
      }
    }
    await page.keyboard.press('Escape');

    const names = await page.locator('[data-slot="candidate-name"]').allTextContents();
    expect(new Set(names).size).toBe(names.length);
    expect(
      await page.locator('[data-slot="candidate-batch-years"][data-placement="inline"]').count()
    ).toBe(names.length);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('uses the column placement and no page overflow at 1440px', async ({
    systemAdminPage: page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app/programme-candidates');
    await expect(page.getByRole('columnheader', { name: 'Batch years' })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
