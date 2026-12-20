import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

export interface HorizontalOverflow {
  /** documentElement scroll width minus client width. */
  document: number;
  /** main scroll width minus client width. */
  main: number;
  /** The right edge of the widest visible descendant of main, in CSS pixels. */
  widestRight: number;
  viewport: number;
}

export async function measureHorizontalOverflow(page: Page): Promise<HorizontalOverflow> {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    const doc = document.documentElement;
    if (!main) throw new Error('No main element');
    let widestRight = 0;
    for (const element of main.querySelectorAll('*')) {
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.right > widestRight) widestRight = rect.right;
    }
    return {
      document: doc.scrollWidth - doc.clientWidth,
      main: main.scrollWidth - main.clientWidth,
      widestRight: Number(widestRight.toFixed(1)),
      viewport: window.innerWidth,
    };
  });
}

/** Fail when the document, main, or any visible child can pass the viewport edge. */
export async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const overflow = await measureHorizontalOverflow(page);
  expect(overflow.document, `document overflow ${label}`).toBeLessThanOrEqual(0);
  expect(overflow.main, `main overflow ${label}`).toBeLessThanOrEqual(0);
  expect(overflow.widestRight, `widest visible child ${label}`).toBeLessThanOrEqual(
    overflow.viewport + 0.5
  );
}
