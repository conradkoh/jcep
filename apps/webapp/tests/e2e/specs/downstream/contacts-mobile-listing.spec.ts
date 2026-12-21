import type { Locator, Page } from '@playwright/test';
import { api } from '@workspace/backend/convex/_generated/api';
import type { SessionId } from 'convex-helpers/server/sessions';

import { expect, test } from '../../fixtures/admin.fixture';
import { createE2eContact } from '../../support/e2e-data';
import { expectNoHorizontalOverflow } from '../../support/overflow';
import { referenceClient } from '../../support/reference-data';
import { TAG_DOWNSTREAM } from '../../support/tags';

/**
 * The longest display name the form accepts, as one unbroken token.
 * `E2E ` + this 142-character label + ` ` + a 13-digit stamp is exactly 160 characters.
 */
const LONG_NAME_LABEL = 'AlexandriaMontgomeryFitzgeraldOConnorWorthingtonLee'
  .repeat(3)
  .slice(0, 142);
const CARD_HEIGHT = 62;
const CARD_HEIGHT_WITH_DUPLICATE = 88;
const WIDTHS = [320, 390, 768, 1440];
const PHONE_WIDTHS = [320, 390];
const MD_BREAKPOINT = 768;

async function sessionIdFrom(page: Page): Promise<SessionId> {
  const sessionId = await page.evaluate(() => localStorage.getItem('sessionId'));
  if (!sessionId) throw new Error('No sessionId in localStorage');
  return sessionId as SessionId;
}

/**
 * Open `/app/contacts`, search one member by ID, and wait for the filtered list to settle.
 *
 * The search is debounced, so the unfiltered list shows the member link first. Wait for the
 * footer count, which proves the filtered query rendered, before the card assertions run.
 */
async function searchMember(page: Page, memberId: string): Promise<void> {
  const search = page.getByPlaceholder('Search name, member ID, phone or email');
  await expect(search).toBeVisible({ timeout: 15_000 });
  await search.fill(memberId);
  await expect(page.getByText('1 contacts loaded', { exact: true })).toHaveCount(1, {
    timeout: 15_000,
  });
  await expect(page.locator(`a[href="/app/contacts/${memberId}"]:visible`).first()).toBeVisible({
    timeout: 15_000,
  });
}

/** Open the list at one phone width, search one member, and return its single card. */
async function openMemberCard(page: Page, width: number, memberId: string): Promise<Locator> {
  await page.setViewportSize({ width, height: 844 });
  await page.goto('/app/contacts');
  await searchMember(page, memberId);

  const card = page.locator('[data-slot="data-list-item"]').first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.getByRole('link')).toHaveCount(1);
  await expect(card.locator('a, button')).toHaveCount(1);
  return card;
}

/** The rendered card height in whole CSS pixels. */
async function cardHeight(card: Locator, label: string): Promise<number> {
  const box = await card.boundingBox();
  expect(box, `card has a box ${label}`).not.toBeNull();
  return Math.round(box?.height ?? 0);
}

test.describe('contact listing width and density', { tag: TAG_DOWNSTREAM }, () => {
  test('keeps one long name inside the viewport at every width', async ({
    systemAdminPage: page,
  }) => {
    test.setTimeout(120_000);
    const client = referenceClient();
    const subject = await createE2eContact(client, await sessionIdFrom(page), LONG_NAME_LABEL);
    expect(subject.displayName).toHaveLength(160);

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/app/contacts');
      await searchMember(page, subject.memberId);

      const mainOverflowX = await page.evaluate(() => {
        const main = document.querySelector('main');
        if (!main) throw new Error('No main element');
        return getComputedStyle(main).overflowX;
      });
      expect(mainOverflowX, `main overflow-x at ${width}`).toBe('hidden');
      await expectNoHorizontalOverflow(page, `long name at ${width}`);

      if (width >= MD_BREAKPOINT) {
        const table = page.locator('[data-slot="table-container"]');
        await expect(table).toBeVisible();
        const tableOverflow = await table.evaluate(
          (element) => element.scrollWidth - element.clientWidth
        );
        expect(tableOverflow, `table container scroll at ${width}`).toBeLessThanOrEqual(0);

        const nameLink = table.getByRole('link', { name: subject.displayName, exact: true });
        await expect(nameLink).toHaveCount(1);
        const linkClass = (await nameLink.getAttribute('class')) ?? '';
        expect(linkClass, `name link at ${width}`).toContain('line-clamp-2');
        expect(linkClass, `name link at ${width}`).toContain('wrap-anywhere');
        const cellClass = await nameLink.evaluate(
          (element) => element.closest('td')?.className ?? ''
        );
        expect(cellClass, `name cell at ${width}`).toContain('whitespace-normal');
      }
    }
  });

  test('renders one 62 px card link at 320 and 390', async ({ systemAdminPage: page }) => {
    test.setTimeout(120_000);
    const client = referenceClient();
    const subject = await createE2eContact(client, await sessionIdFrom(page), LONG_NAME_LABEL);

    for (const width of PHONE_WIDTHS) {
      const card = await openMemberCard(page, width, subject.memberId);
      const label = `at ${width}`;
      expect(await cardHeight(card, label), `card height ${label}`).toBe(CARD_HEIGHT);

      const name = card.getByText(subject.displayName, { exact: true });
      const clipped = await name.evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(clipped, `name clips inside one line ${label}`).toBeGreaterThan(0);

      await expectNoHorizontalOverflow(page, `card ${label}`);
    }
  });

  test('renders one 88 px card for a flagged duplicate at 320 and 390', async ({
    systemAdminPage: page,
  }) => {
    test.setTimeout(120_000);
    const client = referenceClient();
    const sessionId = await sessionIdFrom(page);
    const subject = await createE2eContact(client, sessionId, 'Duplicate Twin');
    // The twin carries the same display name, so both contacts hold an open duplicate suggestion.
    await client.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: subject.displayName,
    });

    for (const width of PHONE_WIDTHS) {
      const card = await openMemberCard(page, width, subject.memberId);
      const label = `at ${width}`;
      await expect(card.getByRole('link').getByText('POSSIBLE DUPLICATE')).toHaveCount(1);

      const height = await cardHeight(card, `duplicate ${label}`);
      expect(height, `duplicate card height ${label}`).toBe(CARD_HEIGHT_WITH_DUPLICATE);
      await expectNoHorizontalOverflow(page, `duplicate card ${label}`);
    }
  });
});
