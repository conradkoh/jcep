import { expect, type Locator, type Page } from '@playwright/test';

import { BasePage } from './base.page';

export class ApplyPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  get heading(): Locator {
    return this.page.getByRole('heading', { name: 'JCEP Application', exact: true });
  }

  get subtitle(): Locator {
    return this.page.getByText(
      'Royal Rangers Outpost 1 - Junior Commander Exposure Programme 2025'
    );
  }

  get stepIndicator(): Locator {
    return this.page.getByText(/^Step \d of 4$/);
  }

  get nextButton(): Locator {
    return this.page.getByRole('button', { name: 'Next', exact: true });
  }

  get backButton(): Locator {
    return this.page.getByRole('button', { name: 'Back', exact: true });
  }

  get submitButton(): Locator {
    return this.page.getByRole('button', { name: 'Submit Application', exact: true });
  }

  get acknowledgementCheckbox(): Locator {
    return this.page.getByRole('checkbox', { name: 'I acknowledge and agree' });
  }

  get acknowledgementText(): Locator {
    return this.page.getByText(
      'By applying for this programme, I agree to commit to coming for weekly programmes, and understand that my mentor(s) may give me feedback with the intention of preparing me to readiness towards becoming a commander.'
    );
  }

  get mottoText(): Locator {
    return this.page.getByText(
      '"Ready" - Meaning of Motto: Ready for anything! Ready to work, play, serve, worship, live, and obey God\'s Word.'
    );
  }

  get pledgeText(): Locator {
    return this.page.getByText(
      "With God's help, I will do my best to: Serve God, my church, and my fellow man. To live by the Ranger Code. To make the golden rule my daily rule."
    );
  }

  get codeEntries(): Locator {
    return this.page.locator('p', {
      hasText: /^(ALERT|CLEAN|HONEST|COURAGEOUS|LOYAL|COURTEOUS|OBEDIENT|SPIRITUAL):/,
    });
  }

  choice(choice: 1 | 2, code: string): Locator {
    return this.page
      .getByRole('radiogroup')
      .nth(choice - 1)
      .getByRole('radio', { name: new RegExp(`^${code} - `) });
  }

  get fullNameInput(): Locator {
    return this.page.getByLabel('Full Name');
  }

  get contactNumberInput(): Locator {
    return this.page.getByLabel('Contact Number');
  }

  get reason1Textarea(): Locator {
    return this.page.getByLabel('Reason for Choice 1');
  }

  get reason2Textarea(): Locator {
    return this.page.getByLabel('Reason for Choice 2');
  }

  get successHeading(): Locator {
    return this.page.getByRole('heading', { name: 'Application Submitted!' });
  }

  override async navigate(path = '/apply'): Promise<void> {
    await this.page.goto(path);
    await expect(this.stepIndicator).toBeVisible();
  }
}
