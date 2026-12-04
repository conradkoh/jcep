import { expect, type Locator, type Page } from '@playwright/test';

import { BasePage } from './base.page';

export class ApplicationEditPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  get heading(): Locator {
    return this.page.getByRole('heading', { name: 'Edit Application' });
  }

  get noSecondChoice(): Locator {
    return this.page.getByText('No second choice', { exact: true });
  }

  get saveButton(): Locator {
    return this.page.getByRole('button', { name: 'Save Changes' });
  }

  choiceOption(choice: 1 | 2, code: string): Locator {
    return this.page
      .getByRole('radiogroup')
      .nth(choice - 1)
      .getByRole('radio', { name: new RegExp(`^${code} - `) });
  }

  override async navigate(path: string): Promise<void> {
    await this.page.goto(path);
    await expect(this.heading).toBeVisible();
  }
}
