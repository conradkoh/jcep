import { api } from '@workspace/backend/convex/_generated/api';
import type { SessionId } from 'convex-helpers/server/sessions';

import { expect, test } from '../../fixtures/admin.fixture';
import { referenceClient } from '../../support/reference-data';
import { TAG_ADMIN, TAG_DOWNSTREAM } from '../../support/tags';

test.describe('Review form creation is an admin task', { tag: [TAG_DOWNSTREAM, TAG_ADMIN] }, () => {
  test('an admin creates a form from the contact pickers', async ({ systemAdminPage: page }) => {
    const client = referenceClient();
    const sessionId = (await page.evaluate(() => localStorage.getItem('sessionId'))) as SessionId;
    const stamp = Date.now();
    const juniorCommanderName = `E2E Create JC ${stamp}`;
    const buddyName = `E2E Create Buddy ${stamp}`;

    const juniorCommander = await client.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: juniorCommanderName,
    });
    const buddy = await client.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: buddyName,
      asCommander: true,
    });

    await page.goto('/app/review/create');
    await expect(page.getByRole('heading', { name: 'Create Review Form' })).toBeVisible();
    // The buddy picker uses commander mode; the Junior Commander picker uses directory mode.
    await expect(page.getByPlaceholder('Search by name, member ID, phone or email')).toHaveCount(1);
    await expect(page.getByPlaceholder('Search name, member ID, phone or email')).toHaveCount(1);

    await page.getByPlaceholder('Search by name, member ID, phone or email').fill(buddyName);
    await page
      .getByRole('button', { name: new RegExp(buddyName) })
      .first()
      .click();
    await page.getByPlaceholder('Search name, member ID, phone or email').fill(juniorCommanderName);
    await page
      .getByRole('button', { name: new RegExp(juniorCommanderName) })
      .first()
      .click();

    await page.getByRole('button', { name: 'Create Form' }).click();
    // Anchor the URL: /app/review/create also matches an unanchored /app/review pattern.
    await expect(page).toHaveURL(/\/app\/review$/);

    const forms = await client.query(api.reviewForms.getAllReviewFormsByYear, {
      sessionId,
      year: new Date().getFullYear(),
    });
    const created = forms.find(
      (form) => form.juniorCommanderContactId === juniorCommander.contactId
    );
    expect(created?.buddyContactId).toBe(buddy.contactId);
  });
});
