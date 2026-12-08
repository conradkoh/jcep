import { api } from '@workspace/backend/convex/_generated/api';
import type { SessionId } from 'convex-helpers/server/sessions';

import { expect, test } from '../../fixtures/admin.fixture';
import { referenceClient } from '../../support/reference-data';
import { TAG_DOWNSTREAM } from '../../support/tags';

/** A year outside the seeded batch values: this spec proves the free-text path. */
const YEAR = '2099';
const TAG = `jcep_batch:${YEAR}`;

test.describe('contact tag editing', { tag: TAG_DOWNSTREAM }, () => {
  test('adds a new year, removes it, undoes, and leaves no horizontal scroll at 390', async ({
    systemAdminPage: page,
  }) => {
    test.setTimeout(120_000);
    const sessionId = (await page.evaluate(() =>
      localStorage.getItem('sessionId')
    )) as SessionId | null;
    if (!sessionId) throw new Error('No sessionId in localStorage');

    const client = referenceClient();
    const list = await client.query(api.directory.contacts.listContacts, {
      sessionId,
      paginationOpts: { numItems: 1, cursor: null },
    });
    const memberId = list.items[0]?.memberId;
    if (memberId === undefined) {
      test.skip(true, 'No active contact on this deployment');
      return;
    }

    // A rerun must start from the same state: an active 2099 tag would disable the picker path.
    // A removal of a tag the contact does not hold changes nothing and audits nothing.
    await client.mutation(api.directory.tags.removeContactTag, {
      sessionId,
      contact: memberId,
      tag: TAG,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/app/contacts/${memberId}`);

    const addTrigger = page.getByRole('button', { name: 'Add tag' }).first();
    await expect(addTrigger).toBeEnabled();
    await addTrigger.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('New batch year').fill(YEAR);
    await dialog.getByRole('button', { name: 'Add tag' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(`JCEP batch ${YEAR} added`)).toBeVisible();

    const removeControl = page.getByRole('button', { name: `Remove JCEP batch ${YEAR}` }).first();
    await expect(removeControl).toBeVisible();
    await removeControl.click();

    const undo = page.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeVisible();
    await undo.click();
    await expect(page.getByText(`JCEP batch ${YEAR} restored`)).toBeVisible();
    await expect(
      page.getByRole('button', { name: `Remove JCEP batch ${YEAR}` }).first()
    ).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // Restore the deployment. The removal keeps an ended history row: that row is the audit
    // trail, so the contact's active tags, not its history, return to the starting state.
    await client.mutation(api.directory.tags.removeContactTag, {
      sessionId,
      contact: memberId,
      tag: TAG,
    });
    await page.reload();
    await expect(page.getByRole('button', { name: `Remove JCEP batch ${YEAR}` })).toHaveCount(0);
  });
});
