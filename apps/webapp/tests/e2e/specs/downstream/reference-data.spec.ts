import type { Page } from '@playwright/test';
import { api } from '@workspace/backend/convex/_generated/api';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import type { SessionId } from 'convex-helpers/server/sessions';

import { test, expect } from '../../fixtures/admin.fixture';
import { AppDashboardPage } from '../../pages/app-dashboard.page';
import { ApplicationDetailPage } from '../../pages/application-detail.page';
import { ApplicationEditPage } from '../../pages/application-edit.page';
import { ApplyPage } from '../../pages/apply.page';
import {
  latestProgrammeGeneration,
  publishIdenticalProgrammeRevision,
  referenceClient,
} from '../../support/reference-data';
import { TAG_ADMIN, TAG_DOWNSTREAM } from '../../support/tags';

const SHEETS_URL =
  'https://docs.google.com/spreadsheets/d/1oCii9CYZiTNhEi9IEkRD_40eTTzl4EAuyJPR9aBnZKI/edit?usp=drivesdk';

const CODE_ENTRY_TEXT = [
  'ALERT: He is mentally, physically, and spiritually alert.',
  'CLEAN: He is clean in body, mind, and speech.',
  'HONEST: He does not lie, cheat, or steal.',
  'COURAGEOUS: He is brave in spite of danger, criticism, or threats.',
  'LOYAL: He is faithful to his church, family, outpost, and friends.',
  'COURTEOUS: He is polite, kind, and thoughtful.',
  'OBEDIENT: He obeys his parents, leaders, and those in authority.',
  'SPIRITUAL: He prays, reads the Bible, and witnesses.',
];

interface ListedApplication {
  _id: Id<'jcepApplications'>;
  fullName: string;
  programmeContentGeneration?: number;
  ageGroupChoice1: string;
  ageGroupChoice2: string | null;
  reasonForChoice1: string;
  reasonForChoice2: string | null;
  acknowledgedMottoAndPledge: boolean;
}

async function sessionIdFrom(page: Page): Promise<SessionId> {
  const sessionId = await page.evaluate(() => localStorage.getItem('sessionId'));
  if (!sessionId) throw new Error('No sessionId in localStorage');
  return sessionId as SessionId;
}

test.describe('Reference data parity: programme and applications', () => {
  test.describe.configure({ mode: 'serial' });

  test(
    'renders every wizard step from the published revision and pins the generation it showed',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      const client = referenceClient();
      const sessionId = await sessionIdFrom(page);
      const pinned = await latestProgrammeGeneration(client);
      const applicantName = `E2E Parity ${Date.now()}`;
      const reason1 = 'I want to serve the youngest Rangers.';
      const reason2 = 'I would also like to serve the expedition group.';

      const apply = new ApplyPage(page);
      await apply.navigate();

      await expect(apply.heading).toBeVisible();
      await expect(apply.subtitle).toBeVisible();
      await expect(apply.acknowledgementText).toBeVisible();
      await expect(apply.mottoText).toBeVisible();
      await expect(apply.pledgeText).toBeVisible();
      await expect(apply.codeEntries).toHaveText(CODE_ENTRY_TEXT);

      await apply.acknowledgementCheckbox.click();
      await apply.nextButton.click();
      await expect(page.getByText('Step 2 of 4')).toBeVisible();

      await apply.fullNameInput.fill(applicantName);
      await apply.contactNumberInput.fill('91234567');
      await apply.nextButton.click();
      await expect(page.getByText('Step 3 of 4')).toBeVisible();

      await apply.choice(1, 'RK').click();
      await apply.reason1Textarea.fill(reason1);
      await apply.choice(2, 'ER').click();
      await apply.reason2Textarea.fill(reason2);

      const published = await publishIdenticalProgrammeRevision(client, sessionId);
      expect(published).toBe(pinned + 1);

      await apply.backButton.click();
      await expect(page.getByText('Step 2 of 4')).toBeVisible();
      await apply.backButton.click();
      await expect(page.getByText('Step 1 of 4')).toBeVisible();
      await expect(apply.acknowledgementText).toBeVisible();

      await apply.nextButton.click();
      await expect(page.getByText('Step 2 of 4')).toBeVisible();
      await apply.nextButton.click();
      await expect(page.getByText('Step 3 of 4')).toBeVisible();
      await expect(apply.reason1Textarea).toHaveValue(reason1);
      await expect(apply.reason2Textarea).toHaveValue(reason2);

      await apply.nextButton.click();
      await expect(page.getByText('Step 4 of 4')).toBeVisible();
      await expect(page.getByText(reason1)).toBeVisible();
      await expect(page.getByText(reason2)).toBeVisible();
      await expect(page.getByText('RK', { exact: true })).toBeVisible();
      await expect(page.getByText('ER', { exact: true })).toBeVisible();

      await apply.submitButton.click();
      await expect(apply.successHeading).toBeVisible();

      const listing = await client.query(api.jcepApplications.listApplications, { sessionId });
      const rows = Object.values(listing.groupedByYear).flat() as unknown as ListedApplication[];
      const submitted = rows.find((row) => row.fullName === applicantName);
      expect(submitted).toBeDefined();
      if (!submitted) throw new Error('submitted application not found');
      expect(submitted.programmeContentGeneration).toBe(pinned);
      expect(submitted.ageGroupChoice1).toBe('RK');
      expect(submitted.ageGroupChoice2).toBe('ER');
      expect(submitted.reasonForChoice1).toBe(reason1);
      expect(submitted.reasonForChoice2).toBe(reason2);
      expect(submitted.acknowledgedMottoAndPledge).toBe(true);

      const detail = new ApplicationDetailPage(page);
      await detail.navigate(`/app/applications/${submitted._id}`);
      await expect(detail.choiceLabel('RK')).toHaveText('Rangers Kids');
      await expect(detail.choiceLabel('ER')).toHaveText('Expedition Rangers');

      await detail.viewDetailsButton.click();
      await expect(detail.dialogTitle).toBeVisible();
      await expect(detail.dialogGenerationCaption).toHaveText(
        `Programme content revision ${pinned}`
      );
      await expect(detail.dialogAcknowledgement).toBeVisible();
      await page.keyboard.press('Escape');
    }
  );

  test(
    'edits an application from the shared age projection',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      const client = referenceClient();
      const sessionId = await sessionIdFrom(page);
      const fullName = `E2E Edit ${Date.now()}`;

      const { applicationId } = await client.mutation(api.jcepApplications.submitApplication, {
        fullName,
        contactNumber: '91234568',
        ageGroupChoice1: 'DR',
        reasonForChoice1: 'Discovery first.',
        acknowledgedMottoAndPledge: true,
      });

      const edit = new ApplicationEditPage(page);
      await edit.navigate(`/app/applications/${applicationId}/edit`);

      for (const [code, label] of [
        ['RK', 'Rangers Kids'],
        ['DR', 'Discovery Rangers'],
        ['AR', 'Adventure Rangers'],
        ['ER', 'Expedition Rangers'],
      ]) {
        await expect(page.locator(`#choice1-${code}-label`)).toHaveText(`${code} - ${label}`);
      }
      await expect(edit.noSecondChoice).toBeVisible();

      await edit.choiceOption(2, 'AR').click();
      await page.getByLabel('Reason for Choice 2').fill('Adventure second.');
      await edit.saveButton.click();

      const detail = new ApplicationDetailPage(page);
      await expect(detail.heading).toBeVisible();
      await expect(detail.choiceLabel('AR')).toHaveText('Adventure Rangers');

      const stored = await client.query(api.jcepApplications.getApplication, {
        sessionId,
        applicationId,
      });
      expect(stored?.ageGroupChoice2).toBe('AR');
    }
  );

  test(
    'renders the dashboard schedule card from the seeded row',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      const dashboard = new AppDashboardPage(page);
      await dashboard.navigate();

      const card = dashboard.scheduleCard;
      await expect(card).toBeVisible();
      await expect(card).toHaveAttribute('href', SHEETS_URL);
      await expect(card).toHaveAttribute('target', '_blank');
      expect(await card.getAttribute('rel')).toContain('noopener');
      await expect(card.getByText('View the programme schedule and important dates')).toBeVisible();
    }
  );

  test(
    "renders an existing application's stored acknowledgement",
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      const client = referenceClient();
      const sessionId = await sessionIdFrom(page);
      const fullName = `E2E Acknowledged ${Date.now()}`;

      // `submitApplication` refuses an unacknowledged submission, so the public path can only
      // store `true`; the stored value is still what the detail page renders.
      const { applicationId } = await client.mutation(api.jcepApplications.submitApplication, {
        fullName,
        contactNumber: '91234569',
        ageGroupChoice1: 'DR',
        reasonForChoice1: 'Discovery first.',
        acknowledgedMottoAndPledge: true,
      });

      const detail = new ApplicationDetailPage(page);
      await detail.navigate(`/app/applications/${applicationId}`);
      await expect(detail.acknowledgementStatus).toHaveText(
        'Applicant has acknowledged the Motto, Pledge, and Code.'
      );

      await client.mutation(api.jcepApplications.archiveApplication, { sessionId, applicationId });
      await page.reload();
      await expect(detail.archivedNotice).toBeVisible();
    }
  );
});
