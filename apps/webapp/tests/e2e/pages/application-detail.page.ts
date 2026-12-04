import { expect, type Locator, type Page } from '@playwright/test';

import { BasePage } from './base.page';

export class ApplicationDetailPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  get heading(): Locator {
    return this.page.getByRole('heading', { name: 'Application Details' });
  }

  get acknowledgementStatus(): Locator {
    return this.page.getByText(/Applicant has (?:not )?acknowledged the Motto, Pledge, and Code\./);
  }

  get viewDetailsButton(): Locator {
    return this.page.getByRole('button', { name: 'View Details' });
  }

  get dialogTitle(): Locator {
    return this.page.getByRole('heading', {
      name: 'Royal Rangers Motto, Pledge, and Code',
    });
  }

  get dialogGenerationCaption(): Locator {
    return this.page.getByText(/Programme content revision \d+/);
  }

  get dialogAcknowledgement(): Locator {
    return this.page.getByText(
      'By applying for this programme, I agree to commit to coming for weekly programmes, and understand that my mentor(s) may give me feedback with the intention of preparing me to readiness towards becoming a commander.'
    );
  }

  get archivedNotice(): Locator {
    return this.page.getByText(/This application was archived on/);
  }

  get editLink(): Locator {
    return this.page.getByRole('link', { name: 'Edit Application' });
  }

  choiceCode(code: string): Locator {
    return this.page.getByText(code, { exact: true });
  }

  choiceLabel(code: string): Locator {
    return this.page
      .locator('div.mb-2')
      .filter({ has: this.page.getByText(code, { exact: true }) })
      .locator('span.text-muted-foreground');
  }

  override async navigate(path: string): Promise<void> {
    await this.page.goto(path);
    await expect(this.heading).toBeVisible();
  }
}
