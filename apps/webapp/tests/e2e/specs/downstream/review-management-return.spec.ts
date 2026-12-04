import type { Page } from '@playwright/test';
import { api } from '@workspace/backend/convex/_generated/api';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import type { SessionId } from 'convex-helpers/server/sessions';

import { expect, test } from '../../fixtures/admin.fixture';
import { referenceClient } from '../../support/reference-data';
import { TAG_ADMIN, TAG_DOWNSTREAM } from '../../support/tags';

async function sessionIdFrom(page: Page): Promise<SessionId> {
  const sessionId = await page.evaluate(() => localStorage.getItem('sessionId'));
  if (!sessionId) throw new Error('No sessionId in localStorage');
  return sessionId as SessionId;
}

/** The Back link on a form page must return to the same Browse Archived view. */
function expectedBackHref(year: number): string {
  return `/app/review-management?tab=browse&formStatus=archived&year=${year}&rotation=2`;
}

/** Asserts the restored Review Management view: URL keys, tabs, filter controls, and the fixture. */
async function expectArchivedBrowseView(page: Page, year: number, juniorCommanderName: string) {
  // Wait for the navigation to finish before reading the URL.
  await expect(page).toHaveURL(/\/app\/review-management\?/);
  const url = new URL(page.url());
  expect(url.pathname).toBe('/app/review-management');
  expect(url.searchParams.get('tab')).toBe('browse');
  expect(url.searchParams.get('formStatus')).toBe('archived');
  expect(url.searchParams.get('year')).toBe(String(year));
  expect(url.searchParams.get('rotation')).toBe('2');

  await expect(page.getByRole('tab', { name: /Browse All Forms/ })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(page.getByRole('tab', { name: /Archived/ })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(page.getByRole('combobox', { name: 'Year' })).toContainText(String(year));
  await expect(page.getByRole('combobox', { name: 'Rotation' })).toContainText('Rotation 2');
  // The name renders in both layouts. Count only the copy the current viewport shows.
  await expect(
    page.getByText(juniorCommanderName, { exact: true }).filter({ visible: true })
  ).toHaveCount(1);
}

test.describe('Review form Back returns to Review Management', () => {
  test(
    'restores Browse Archived after Back on desktop and mobile, including a reload',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      const client = referenceClient();
      const sessionId = await sessionIdFrom(page);
      const year = new Date().getFullYear() - 1;
      const juniorCommanderName = `E2E Return JC ${Date.now()}`;
      let formId: Id<'reviewForms'> | undefined;

      try {
        const created = await client.mutation(api.reviewForms.createReviewForm, {
          sessionId,
          rotationYear: year,
          rotationNumber: 2,
          buddyUserId: null,
          buddyName: `E2E Return Buddy ${Date.now()}`,
          juniorCommanderUserId: null,
          juniorCommanderName,
          ageGroup: 'RK',
          evaluationDate: Date.now(),
        });
        formId = created.formId;
        await client.mutation(api.reviewForms.archiveReviewForm, { sessionId, formId });

        // Open the archived fixture from the URL that names the year and rotation.
        await page.goto(`/app/review-management?year=${year}&rotation=2`);
        await page.getByRole('tab', { name: /Browse All Forms/ }).click();
        await page.getByRole('tab', { name: /Archived/ }).click();

        // Desktop: open the fixture row's action menu and follow View Form.
        const row = page.getByRole('row').filter({ hasText: juniorCommanderName });
        await expect(row).toBeVisible();
        await row.getByRole('button', { name: 'Open menu' }).click();
        await page.getByRole('menuitem', { name: 'View Form' }).click();

        const back = page.getByRole('link', { name: 'Back to Review Management' });
        await expect(back).toHaveAttribute('href', expectedBackHref(year));

        await back.click();
        await expectArchivedBrowseView(page, year, juniorCommanderName);

        await page.reload();
        await expectArchivedBrowseView(page, year, juniorCommanderName);

        // Mobile: the same fixture, opened from its list item.
        await page.setViewportSize({ width: 390, height: 844 });
        const item = page.getByRole('listitem').filter({ hasText: juniorCommanderName });
        await expect(item).toBeVisible();
        await item.getByRole('button', { name: 'Actions' }).click();
        await page.getByRole('menuitem', { name: 'View Form' }).click();

        const mobileBack = page.getByRole('link', { name: 'Back to Review Management' });
        await expect(mobileBack).toHaveAttribute('href', expectedBackHref(year));

        await mobileBack.click();
        await expectArchivedBrowseView(page, year, juniorCommanderName);
      } finally {
        if (formId) {
          await client.mutation(api.reviewForms.deleteReviewForm, { sessionId, formId });
        }
      }
    }
  );
});
