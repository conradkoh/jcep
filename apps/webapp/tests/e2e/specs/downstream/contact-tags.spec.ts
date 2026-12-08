import type { Locator, Page } from '@playwright/test';
import { E2E_BATCH_YEAR } from '@workspace/backend/application/e2e';
import { api } from '@workspace/backend/convex/_generated/api';
import type { SessionId } from 'convex-helpers/server/sessions';

import { expect, test } from '../../fixtures/admin.fixture';
import { createE2eContact } from '../../support/e2e-data';
import { referenceClient } from '../../support/reference-data';
import { TAG_DOWNSTREAM } from '../../support/tags';

/** A year outside the seeded batch values: this spec proves the free-text path. */
const YEAR = E2E_BATCH_YEAR;
const TAG = `jcep_batch:${YEAR}`;
/** The narrow phone width the add dialog must fit inside. */
const PHONE = { width: 390, height: 844 };

/** Horizontal page overflow in CSS pixels: a positive number means the page scrolls sideways. */
function pageOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
}

interface OpenDialogOverflow {
  /** Horizontal page overflow while the dialog is open. */
  page: number;
  /** Horizontal overflow inside the dialog: content that spills out of the dialog box. */
  content: number;
  /** The dialog's left and right edges in viewport pixels. */
  left: number;
  right: number;
}

/** Measure every horizontal overflow an open dialog can cause at the phone width. */
async function measureOpenDialog(page: Page, dialog: Locator): Promise<OpenDialogOverflow> {
  const box = await dialog.boundingBox();
  if (box === null) throw new Error('Add tag dialog has no bounding box');
  const content = await dialog.evaluate((element) => element.scrollWidth - element.clientWidth);
  return {
    page: await pageOverflow(page),
    content,
    left: box.x,
    right: box.x + box.width,
  };
}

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
    // The spec owns its subject. Never write to a seeded contact: the purge cannot tell a
    // test tag from a real one once it sits on a real record.
    const subject = await createE2eContact(client, sessionId, 'Tag Subject');
    const memberId = subject.memberId;

    // A rerun must start from the same state: an active 2099 tag would disable the picker path.
    // A removal of a tag the contact does not hold changes nothing and audits nothing.
    await client.mutation(api.directory.tags.removeContactTag, {
      sessionId,
      contact: memberId,
      tag: TAG,
    });

    await page.setViewportSize(PHONE);
    await page.goto(`/app/contacts/${memberId}`);

    const addTrigger = page.getByRole('button', { name: 'Add tag' }).first();
    await expect(addTrigger).toBeEnabled();
    await addTrigger.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    // Overflow with the dialog open: the review R9 gap. Measure once the year is typed and the
    // picker has reached its terminal state, so the numbers describe the settled dialog.
    await dialog.getByLabel('New batch year').fill(YEAR);
    await expect(
      dialog
        .getByRole('list')
        .or(dialog.getByText('No other batch years.'))
        .or(dialog.getByText('Batch years did not load. Enter a year below.'))
    ).toBeVisible();

    const open = await measureOpenDialog(page, dialog);
    expect(open.page, 'page overflow while the add dialog is open at 390').toBeLessThanOrEqual(0);
    expect(open.content, 'content spilled out of the add dialog box at 390').toBeLessThanOrEqual(0);
    expect(open.left, 'dialog left edge inside the 390 viewport').toBeGreaterThanOrEqual(0);
    expect(open.right, 'dialog right edge inside the 390 viewport').toBeLessThanOrEqual(
      PHONE.width
    );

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

    expect(
      await pageOverflow(page),
      'page overflow after the tag cycle at 390'
    ).toBeLessThanOrEqual(0);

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
