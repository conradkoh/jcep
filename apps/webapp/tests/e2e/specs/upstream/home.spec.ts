import { expect, test } from '@playwright/test';

import { HomePage } from '../../pages/home.page';
import { TAG_NAV, TAG_UPSTREAM } from '../../support/tags';
import { UPSTREAM_FLOWS } from '../../support/upstream-flows';

test.describe('Home Page', { tag: [TAG_UPSTREAM, TAG_NAV] }, () => {
  test(`covers upstream flow: ${UPSTREAM_FLOWS.home.path}`, async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.navigate();

    const title = await homePage.getTitle();
    expect(title).toBe('JCEP');

    await expect(homePage.brandLink).toBeVisible();
    await expect(homePage.brandLink).toHaveText('JCEP');

    await expect(homePage.heading).toBeVisible();
    const headingText = await homePage.getHeadingText();
    expect(headingText).toContain('Junior Commander Exposure Programme');

    await expect(homePage.organisation).toBeVisible();

    // The landing page footer is an empty layout slot; it is attached, not visible.
    await expect(homePage.footer).toBeAttached();
  });
});
