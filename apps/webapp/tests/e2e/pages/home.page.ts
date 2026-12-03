import { expect, type Locator, type Page } from '@playwright/test';

import { BasePage } from './base.page';

/**
 * Page Object Model for the Home page ("/").
 */
export class HomePage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  /** The main heading text on the home page. */
  get heading(): Locator {
    return this.page.getByRole('heading', { name: 'Junior Commander Exposure Programme' });
  }

  /** The organisation line under the landing page heading. */
  get organisation(): Locator {
    return this.page.getByText('Royal Rangers Singapore Outpost 1', { exact: true });
  }

  /** The app logo/brand text in the navigation header. */
  get brandLink(): Locator {
    return this.page.getByRole('link', { name: 'JCEP' });
  }

  /**
   * The landing page footer slot. It is an empty layout placeholder — the app
   * version line renders on /app/admin (see admin-dashboard.page.ts).
   */
  get footer(): Locator {
    return this.page.locator('footer');
  }

  /** The login button, visible when the user is not authenticated. */
  get loginButton(): Locator {
    return this.page.getByRole('link', { name: 'Login' });
  }

  /** Navigate to the home page and wait for the main content to render. */
  override async navigate(path = '/'): Promise<void> {
    await this.page.goto(path);
    await expect(this.heading).toBeVisible();
  }

  /** Get the main heading text content. */
  async getHeadingText(): Promise<string> {
    return (await this.heading.textContent()) ?? '';
  }

  /** Check if the login button is visible. */
  async isLoginButtonVisible(): Promise<boolean> {
    return await this.loginButton.isVisible();
  }
}
