import type { Page } from '@playwright/test';
import { api } from '@workspace/backend/convex/_generated/api';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import type { SessionId } from 'convex-helpers/server/sessions';

import { expect, test } from '../../fixtures/admin.fixture';
import { referenceClient } from '../../support/reference-data';
import { TAG_ADMIN, TAG_DOWNSTREAM } from '../../support/tags';

type ReferenceClient = ReturnType<typeof referenceClient>;

async function sessionIdFrom(page: Page): Promise<SessionId> {
  const sessionId = await page.evaluate(() => localStorage.getItem('sessionId'));
  if (!sessionId) throw new Error('No sessionId in localStorage');
  return sessionId as SessionId;
}

/** Reads the seeded RK row the UI is supposed to render from. Never a literal. */
async function ageGroupOption(code: 'RK' | 'DR' | 'AR' | 'ER') {
  const options = await referenceClient().query(api.ageGroups.getOptions, {});
  if (options.ready !== true) {
    throw new Error('ageGroupOptions is not seeded on this deployment. Run `pnpm migrate` first.');
  }
  const option = options.value.find((candidate) => candidate.code === code);
  if (!option) throw new Error(`ageGroupOptions has no row for ${code}`);
  return option;
}

/** The Back link on a form page must return to the same Browse Archived view. */
function expectedBackHref(year: number): string {
  return `/app/review-management?tab=browse&formStatus=archived&year=${year}&rotation=2`;
}

/** Asserts the restored Review Management view: URL keys, tabs, filter controls, and the fixture. */
async function expectArchivedBrowseView(page: Page, year: number, juniorCommanderName: string) {
  // Wait for the navigation to finish before reading the URL.
  await expect(page).toHaveURL(/\/app\/review-management\?/);
  const url = new URL(page.url());
  expect(url.pathname).toBe('/app/review-management');
  expect(url.searchParams.get('tab')).toBe('browse');
  expect(url.searchParams.get('formStatus')).toBe('archived');
  expect(url.searchParams.get('year')).toBe(String(year));
  expect(url.searchParams.get('rotation')).toBe('2');

  await expect(page.getByRole('tab', { name: /Browse All Forms/ })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(page.getByRole('tab', { name: /Archived/ })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(page.getByRole('combobox', { name: 'Year' })).toContainText(String(year));
  await expect(page.getByRole('combobox', { name: 'Rotation' })).toContainText('Rotation 2');
  // The name renders in both layouts. Count only the copy the current viewport shows.
  await expect(
    page.getByText(juniorCommanderName, { exact: true }).filter({ visible: true })
  ).toHaveCount(1);
}

/** Finds a rotation slot that no rotation uses yet, in the five prior years of the picker window. */
async function unusedPriorRotationSlot(
  client: ReferenceClient,
  sessionId: SessionId
): Promise<{ year: number; quarter: number }> {
  const rotations = await client.query(api.rotations.listRotations, { sessionId });
  const taken = new Set(
    rotations.map((rotation) => `${rotation.rotationYear}-${rotation.rotationQuarter}`)
  );
  const currentYear = new Date().getFullYear();
  for (let offset = 1; offset <= 5; offset += 1) {
    for (let quarter = 1; quarter <= 4; quarter += 1) {
      const year = currentYear - offset;
      if (!taken.has(`${year}-${quarter}`)) return { year, quarter };
    }
  }
  throw new Error('No unused rotation slot in the five prior picker years');
}

type GenerateFixture = {
  year: number;
  quarter: number;
  rotationId: Id<'rotations'>;
  rotationLabel: string;
  participantName: string;
  reviewLabel: string;
};

/** Asserts the restored Generate view: URL keys, the selected rotation, and the fixture participant. */
async function expectGenerateRotationView(page: Page, fixture: GenerateFixture) {
  await expect
    .poll(() => Object.fromEntries(new URL(page.url()).searchParams.entries()))
    .toEqual({
      tab: 'generate',
      formStatus: 'active',
      year: String(fixture.year),
      rotation: String(fixture.quarter),
      rotationId: fixture.rotationId,
    });
  expect(new URL(page.url()).pathname).toBe('/app/review-management');

  await expect(page.getByRole('tab', { name: /Generate Forms/ })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(page.getByRole('combobox', { name: 'Rotation to manage' })).toContainText(
    fixture.rotationLabel
  );
  // The name renders in both layouts. Count only the copy the current viewport shows.
  await expect(
    page.getByText(fixture.participantName, { exact: true }).filter({ visible: true })
  ).toHaveCount(1);
}

test.describe('Review form Back returns to Review Management', () => {
  test(
    'restores Browse Archived after Back on desktop and mobile, including a reload',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      const client = referenceClient();
      const sessionId = await sessionIdFrom(page);
      const rk = await ageGroupOption('RK');
      const year = new Date().getFullYear() - 1;
      const juniorCommanderName = `E2E Return JC ${Date.now()}`;
      let formId: Id<'reviewForms'> | undefined;

      try {
        const juniorCommander = await client.mutation(api.directory.contacts.createContact, {
          sessionId,
          displayName: juniorCommanderName,
        });
        const buddy = await client.mutation(api.directory.contacts.createContact, {
          sessionId,
          displayName: `E2E Return Buddy ${Date.now()}`,
          asCommander: true,
        });
        const created = await client.mutation(api.reviewForms.createReviewForm, {
          sessionId,
          rotationYear: year,
          rotationNumber: 2,
          buddyUserId: null,
          buddyContactId: buddy.contactId,
          juniorCommanderUserId: null,
          juniorCommanderContactId: juniorCommander.contactId,
          ageGroup: 'RK',
          evaluationDate: Date.now(),
        });
        formId = created.formId;
        await client.mutation(api.reviewForms.archiveReviewForm, { sessionId, formId });

        // Open the archived fixture from the URL that names the year and rotation.
        await page.goto(`/app/review-management?year=${year}&rotation=2`);
        await page.getByRole('tab', { name: /Browse All Forms/ }).click();
        await page.getByRole('tab', { name: /Archived/ }).click();

        // Desktop: open the fixture row's action menu and follow View Form.
        const row = page.getByRole('row').filter({ hasText: juniorCommanderName });
        await expect(row).toBeVisible();
        await row.getByRole('button', { name: 'Open menu' }).click();
        await page.getByRole('menuitem', { name: 'View Form' }).click();

        // Wait for the loaded detail before Back. The header text confirms the fixture loaded.
        await expect(page.getByText(`${juniorCommanderName} (${rk.reviewLabel})`)).toBeVisible();
        const back = page.getByRole('link', { name: 'Back to Review Management' });
        await expect(back).toHaveAttribute('href', expectedBackHref(year));

        await back.click();
        await expectArchivedBrowseView(page, year, juniorCommanderName);

        await page.reload();
        await expectArchivedBrowseView(page, year, juniorCommanderName);

        // Mobile: the same fixture, opened from its list item.
        await page.setViewportSize({ width: 390, height: 844 });
        const item = page.getByRole('listitem').filter({ hasText: juniorCommanderName });
        await expect(item).toBeVisible();
        await item.getByRole('button', { name: 'Actions' }).click();
        await page.getByRole('menuitem', { name: 'View Form' }).click();

        await expect(page.getByText(`${juniorCommanderName} (${rk.reviewLabel})`)).toBeVisible();
        const mobileBack = page.getByRole('link', { name: 'Back to Review Management' });
        await expect(mobileBack).toHaveAttribute('href', expectedBackHref(year));

        await mobileBack.click();
        await expectArchivedBrowseView(page, year, juniorCommanderName);
      } finally {
        if (formId) {
          await client.mutation(api.reviewForms.deleteReviewForm, { sessionId, formId });
        }
      }
    }
  );

  test(
    'restores Generate with the same rotation after Back on desktop and mobile, including a reload',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      const client = referenceClient();
      const sessionId = await sessionIdFrom(page);
      const rk = await ageGroupOption('RK');
      const stamp = Date.now();
      const participantName = `E2E Generate Applicant ${stamp}`;
      const rotationLabel = `E2E Return Rotation ${stamp}`;
      const { year, quarter } = await unusedPriorRotationSlot(client, sessionId);
      let rotationId: Id<'rotations'> | undefined;
      let applicationId: Id<'jcepApplications'> | undefined;
      let participantId: Id<'rotationParticipants'> | undefined;
      let formId: Id<'reviewForms'> | undefined;

      try {
        const rotation = await client.mutation(api.rotations.createRotation, {
          sessionId,
          rotationYear: year,
          rotationQuarter: quarter,
          evaluationDate: Date.now(),
          label: rotationLabel,
        });
        rotationId = rotation.rotationId;

        const submitted = await client.mutation(api.jcepApplications.submitApplication, {
          fullName: participantName,
          contactNumber: '91234572',
          ageGroupChoice1: 'RK',
          reasonForChoice1: 'Ranger Kids first.',
          acknowledgedMottoAndPledge: true,
        });
        applicationId = submitted.applicationId;

        const added = await client.mutation(api.rotations.addParticipant, {
          sessionId,
          rotationId,
          applicationId,
        });
        participantId = added.participantId;

        const buddyName = `E2E Generate Buddy ${stamp}`;
        const commander = await client.mutation(api.directory.contacts.createContact, {
          sessionId,
          displayName: buddyName,
          asCommander: true,
        });

        const created = await client.mutation(api.reviewForms.createReviewForm, {
          sessionId,
          rotationYear: year,
          rotationNumber: quarter,
          rotationId,
          rotationParticipantId: participantId,
          buddyUserId: null,
          buddyContactId: commander.contactId,
          juniorCommanderUserId: null,
          ageGroup: 'RK',
          evaluationDate: Date.now(),
        });
        formId = created.formId;

        const fixture: GenerateFixture = {
          year,
          quarter,
          rotationId,
          rotationLabel,
          participantName,
          reviewLabel: rk.reviewLabel,
        };

        // Give the initial URL an explicit year key, so only the manual picker action runs.
        await page.goto(`/app/review-management?year=${new Date().getFullYear()}`);
        const picker = page.getByRole('combobox', { name: 'Rotation to manage' });
        await expect(picker).toBeEnabled();
        await picker.click();
        await page.getByRole('option', { name: rotationLabel }).click();

        await expect
          .poll(() => new URL(page.url()).searchParams.get('rotationId'))
          .toBe(rotationId);
        await expect
          .poll(() => Object.fromEntries(new URL(page.url()).searchParams.entries()))
          .toEqual({
            tab: 'generate',
            formStatus: 'active',
            year: String(year),
            rotation: String(quarter),
            rotationId,
          });

        // Desktop: open the fixture row's View link and wait for the loaded detail.
        const row = page.getByRole('row').filter({ hasText: participantName });
        await expect(row).toBeVisible();
        await row.getByRole('link', { name: 'View' }).click();

        await expect(page.getByText(`${participantName} (${rk.reviewLabel})`)).toBeVisible();
        const back = page.getByRole('link', { name: 'Back to Review Management' });
        await expect(back).toHaveAttribute(
          'href',
          `/app/review-management?tab=generate&formStatus=active&year=${year}&rotation=${quarter}&rotationId=${rotationId}`
        );

        await back.click();
        await expectGenerateRotationView(page, fixture);

        await page.reload();
        await expectGenerateRotationView(page, fixture);

        // Mobile: the same fixture, opened from its visible list item.
        await page.setViewportSize({ width: 390, height: 844 });
        const item = page.getByRole('listitem').filter({ hasText: participantName });
        await expect(item).toBeVisible();
        await item.getByRole('link', { name: 'View' }).click();

        await expect(page.getByText(`${participantName} (${rk.reviewLabel})`)).toBeVisible();
        const mobileBack = page.getByRole('link', { name: 'Back to Review Management' });
        await expect(mobileBack).toHaveAttribute(
          'href',
          `/app/review-management?tab=generate&formStatus=active&year=${year}&rotation=${quarter}&rotationId=${rotationId}`
        );

        await mobileBack.click();
        await expectGenerateRotationView(page, fixture);
      } finally {
        // Remove in dependency order: form, participant, application, then the rotation.
        if (formId) {
          await client.mutation(api.reviewForms.deleteReviewForm, { sessionId, formId });
        }
        if (participantId) {
          await client.mutation(api.rotations.removeParticipant, { sessionId, participantId });
        }
        if (applicationId) {
          await client.mutation(api.jcepApplications.archiveApplication, {
            sessionId,
            applicationId,
          });
        }
        if (rotationId) {
          await client.mutation(api.rotations.deleteRotation, { sessionId, rotationId });
        }
      }
    }
  );

  test(
    'shows the current year and All Rotations for malformed Browse filters, then a usable picker',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      const currentYear = new Date().getFullYear();

      await page.goto(
        '/app/review-management?tab=browse&year=abc&rotation=5&rotationId=not-a-rotation-id'
      );

      await expect(page.getByRole('tab', { name: /Browse All Forms/ })).toHaveAttribute(
        'aria-selected',
        'true'
      );
      await expect(page.getByRole('combobox', { name: 'Year', exact: true })).toContainText(
        String(currentYear)
      );
      await expect(page.getByRole('combobox', { name: 'Rotation', exact: true })).toContainText(
        'All Rotations'
      );

      await page.getByRole('tab', { name: /Generate Forms/ }).click();

      await expect(page.getByText('No rotation selected')).toBeVisible();
      const picker = page.getByRole('combobox', { name: 'Rotation to manage' });
      await expect(picker).toBeEnabled();
      await picker.click();
      await expect(page.getByRole('option', { name: /Select a rotation/ })).toBeVisible();
      await page.keyboard.press('Escape');
    }
  );
});
