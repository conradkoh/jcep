import type { Page } from '@playwright/test';
import { api } from '@workspace/backend/convex/_generated/api';
import type { SessionId } from 'convex-helpers/server/sessions';

import { test, expect } from '../../fixtures/admin.fixture';
import { ApplicationDetailPage } from '../../pages/application-detail.page';
import { ApplyPage } from '../../pages/apply.page';
import { referenceClient } from '../../support/reference-data';
import { TAG_ADMIN, TAG_DOWNSTREAM } from '../../support/tags';

async function sessionIdFrom(page: Page): Promise<SessionId> {
  const sessionId = await page.evaluate(() => localStorage.getItem('sessionId'));
  if (!sessionId) throw new Error('No sessionId in localStorage');
  return sessionId as SessionId;
}

/** Reads the seeded table the UI is supposed to render from. Never a literal. */
async function ageGroupOption(code: 'RK' | 'DR' | 'AR' | 'ER') {
  const options = await referenceClient().query(api.ageGroups.getOptions, {});
  if (options.ready !== true) {
    throw new Error('ageGroupOptions is not seeded on this deployment. Run `pnpm migrate` first.');
  }
  const option = options.value.find((candidate) => candidate.code === code);
  if (!option) throw new Error(`ageGroupOptions has no row for ${code}`);
  return option;
}

test.describe('Age-group labels come from the reference table', () => {
  test(
    'renders the review age-group label from the seeded ageGroupOptions row',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      const client = referenceClient();
      const sessionId = await sessionIdFrom(page);
      const rk = await ageGroupOption('RK');
      const stamp = Date.now();
      const juniorCommanderName = `E2E Label JC ${stamp}`;
      const buddyName = `E2E Label Buddy ${stamp}`;

      const juniorCommander = await client.mutation(api.directory.contacts.createContact, {
        sessionId,
        displayName: juniorCommanderName,
      });
      const buddy = await client.mutation(api.directory.contacts.createContact, {
        sessionId,
        displayName: buddyName,
        asCommander: true,
      });

      const { formId } = await client.mutation(api.reviewForms.createReviewForm, {
        sessionId,
        rotationYear: new Date().getFullYear(),
        rotationNumber: 1,
        buddyUserId: null,
        buddyContactId: buddy.contactId,
        juniorCommanderUserId: null,
        juniorCommanderContactId: juniorCommander.contactId,
        ageGroup: 'RK',
        evaluationDate: Date.now(),
      });

      await page.goto(`/app/review/${formId}`);
      // ParticularsSection header renders "<buddy> & <jc> (<review label>)"
      await expect(page.getByText(`${juniorCommanderName} (${rk.reviewLabel})`)).toBeVisible();
    }
  );

  test(
    'renders the rotation roster age-group label from the seeded ageGroupOptions row',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      const client = referenceClient();
      const sessionId = await sessionIdFrom(page);
      const er = await ageGroupOption('ER');
      const fullName = `E2E Roster ${Date.now()}`;

      await client.mutation(api.jcepApplications.submitApplication, {
        fullName,
        contactNumber: '91234570',
        ageGroupChoice1: 'ER',
        reasonForChoice1: 'Expedition Rangers first.',
        acknowledgedMottoAndPledge: true,
      });

      const year = new Date().getFullYear();
      const rotations = await client.query(api.rotations.listRotations, { sessionId });
      const existing = rotations.find((rotation) => rotation.rotationYear === year);
      const rotationId = existing
        ? existing._id
        : (
            await client.mutation(api.rotations.createRotation, {
              sessionId,
              rotationYear: year,
              rotationQuarter: 1,
              evaluationDate: Date.now(),
            })
          ).rotationId;

      await page.goto(`/app/rotations/${rotationId}`);
      const row = page.getByRole('row', { name: new RegExp(fullName) });
      // The roster now leads with the MEMBER column, so the preference cell is index 3.
      await expect(row.getByRole('cell').nth(3)).toHaveText(er.reviewLabel);
    }
  );

  test(
    'keeps both RK spellings, each from its own projected field',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      const rk = await ageGroupOption('RK');
      // Design C1: the review label and the application description are different strings.
      expect(rk.reviewLabel).toBe('Ranger Kids');
      expect(rk.applicationDescription).toBe('Rangers Kids');

      const apply = new ApplyPage(page);
      await apply.navigate();
      await apply.acknowledgementCheckbox.click();
      await apply.nextButton.click();
      await apply.fullNameInput.fill(`E2E Spellings ${Date.now()}`);
      await apply.contactNumberInput.fill('91234571');
      await apply.nextButton.click();
      // Choice 1 and choice 2 each render the same ordered options; assert the first group.
      await expect(
        page
          .getByRole('radiogroup')
          .first()
          .getByRole('radio', { name: new RegExp(`^RK - ${rk.applicationDescription}`) })
      ).toBeVisible();

      const { applicationId } = await referenceClient().mutation(
        api.jcepApplications.submitApplication,
        {
          fullName: `E2E Spelling Detail ${Date.now()}`,
          contactNumber: '91234572',
          ageGroupChoice1: 'RK',
          reasonForChoice1: 'Ranger Kids first.',
          acknowledgedMottoAndPledge: true,
        }
      );
      const detail = new ApplicationDetailPage(page);
      await detail.navigate(`/app/applications/${applicationId}`);
      await expect(detail.choiceLabel('RK')).toHaveText(rk.applicationDescription);
    }
  );
});
