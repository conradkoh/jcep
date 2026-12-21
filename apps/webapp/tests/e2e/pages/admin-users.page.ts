import { expect, type Locator, type Page } from '@playwright/test';

import { BasePage } from './base.page';

/** Rows the read-only check exercises; the user list grows with every anonymous e2e login. */
const MAX_VERIFIED_ROWS = 10;

export class AdminUsersPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  get heading(): Locator {
    return this.page.getByRole('heading', { name: 'User Roles' });
  }

  get allUsersCard(): Locator {
    return this.page.getByText('All Users', { exact: true });
  }

  get firstUserRow(): Locator {
    return this.userRows.first();
  }

  get userRows(): Locator {
    const allUsersCard = this.page.locator('div').filter({
      has: this.page.getByText('All Users', { exact: true }),
    });
    return allUsersCard.locator('.rounded-lg.border.p-3');
  }

  override async navigate(path = '/app/admin/users'): Promise<void> {
    await this.page.goto(path);
    await expect(this.heading).toBeVisible();
    await expect(this.allUsersCard).toBeVisible();
    await expect(this.firstUserRow).toBeVisible();
  }

  /**
   * Verifies user-row role selects are present and operable WITHOUT changing
   * any role: open the combobox, assert the role options are visible, then
   * Escape to close. No option is ever selected (that would fire the
   * `updateUserRoles` mutation).
   *
   * The list holds every anonymous user the e2e fixtures ever created, so it grows on every
   * run. A bounded sample keeps the read-only check fast without depending on row count.
   */
  async verifyReadOnlyInteractions(): Promise<void> {
    await expect(this.heading).toBeVisible();
    await expect(this.allUsersCard).toBeVisible();

    const rows = this.userRows;
    await expect(rows.first()).toBeVisible();
    const count = await rows.count();
    expect(count).toBeGreaterThan(0);

    const sample = Math.min(count, MAX_VERIFIED_ROWS);
    for (let i = 0; i < sample; i++) {
      const trigger = rows.nth(i).getByRole('combobox');
      await expect(trigger).toBeVisible();
      await expect(trigger).toBeEnabled();

      await trigger.click();
      const listbox = this.page.getByRole('listbox');
      await expect(listbox.getByRole('option', { name: 'Standard User' })).toBeVisible();
      await expect(listbox.getByRole('option', { name: 'System Administrator' })).toBeVisible();
      await this.page.keyboard.press('Escape');
      await expect(listbox).toBeHidden();
    }
  }
}
