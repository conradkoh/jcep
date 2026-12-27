import type { Page } from '@playwright/test';
import type { SessionId } from 'convex-helpers/server/sessions';

import { expect, test } from '../../fixtures/admin.fixture';
import { createE2eContact } from '../../support/e2e-data';
import { referenceClient } from '../../support/reference-data';
import { TAG_DOWNSTREAM } from '../../support/tags';

/** Phone width. The tab strip renders inside `lg:hidden`, so the viewport must stay below `lg`. */
const PHONE = { width: 390, height: 844 };

/** The tabs primitive sets this slot on its list. The contact record renders one list. */
const STRIP_SELECTOR = '[data-slot="tabs-list"]';

/** The largest gap, in CSS pixels, the stuck strip may leave below the header. */
const GAP_TOLERANCE_PX = 0.5;

/** Scroll distance that proves the strip left its natural position and is stuck. */
const MIN_STUCK_SCROLL = 200;

interface StickyTabGap {
  /** Bottom edge of the navigation header, in CSS pixels. */
  headerBottom: number;
  /** Top edge of the stuck tab strip, in CSS pixels. */
  stripTop: number;
  /** `stripTop - headerBottom`. Zero means the strip touches the header. */
  gap: number;
  /** How far the scroll container moved. Proves the strip is in the stuck state. */
  scrolled: number;
}

/**
 * Scroll the page scroll container to its end, so the contact tab strip sticks, then
 * measure the distance between the navigation header bottom and the strip top.
 *
 * The app scrolls inside `<main>` (AppMain.tsx), not the document. Sticky offsets resolve
 * against that box, so the header bottom and the scrollport top are the same edge.
 */
async function measureStickyTabGap(page: Page): Promise<StickyTabGap> {
  return page.evaluate((stripSelector) => {
    const main = document.querySelector('main');
    const header = document.querySelector('header');
    const strip = document.querySelector(stripSelector);
    if (!main || !header || !strip) throw new Error('Missing main, header, or tabs-list');

    main.scrollTop = main.scrollHeight;

    const headerRect = header.getBoundingClientRect();
    const stripRect = strip.getBoundingClientRect();
    return {
      headerBottom: Number(headerRect.bottom.toFixed(1)),
      stripTop: Number(stripRect.top.toFixed(1)),
      gap: Number((stripRect.top - headerRect.bottom).toFixed(1)),
      scrolled: main.scrollTop,
    };
  }, STRIP_SELECTOR);
}

test.describe('contact record sticky tab strip', { tag: TAG_DOWNSTREAM }, () => {
  test('touches the navigation header bottom while stuck at 390', async ({
    systemAdminPage: page,
  }) => {
    test.setTimeout(120_000);
    // The session hook stores the convex-helpers session ID as a plain string.
    const sessionId = (await page.evaluate(() =>
      localStorage.getItem('sessionId')
    )) as SessionId | null;
    if (!sessionId) throw new Error('No sessionId in localStorage');

    const client = referenceClient();
    const subject = await createE2eContact(client, sessionId, 'Sticky Tabs Subject');

    await page.setViewportSize(PHONE);
    await page.goto(`/app/contacts/${subject.memberId}`);

    await expect(page.locator(STRIP_SELECTOR)).toBeVisible();

    const measured = await measureStickyTabGap(page);
    const detail = `headerBottom=${measured.headerBottom} stripTop=${measured.stripTop} scrolled=${measured.scrolled}`;

    expect(measured.scrolled, `the scroll container must scroll; ${detail}`).toBeGreaterThan(
      MIN_STUCK_SCROLL
    );
    expect(measured.gap, `strip must not sit below the header; ${detail}`).toBeLessThanOrEqual(
      GAP_TOLERANCE_PX
    );
    expect(measured.gap, `strip must not slide under the header; ${detail}`).toBeGreaterThanOrEqual(
      -GAP_TOLERANCE_PX
    );
  });
});
