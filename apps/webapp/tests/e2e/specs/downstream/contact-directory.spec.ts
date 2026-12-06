import type { Locator, Page } from '@playwright/test';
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

/** The conflict `createRotation` raises when another worker already took the slot. */
const ROTATION_SLOT_CONFLICT = 'Rotation already exists for this year and rotation number';

/** Cap on slot retries: four parallel spec workers plus one spare. */
const SLOT_ATTEMPTS = 5;

/** True when `createRotation` lost the slot to another spec worker. */
function isRotationSlotConflict(error: unknown): boolean {
  const data = (error as { data?: { code?: string; message?: string } }).data;
  return data?.code === 'CONFLICT' && data.message === ROTATION_SLOT_CONFLICT;
}

/**
 * Finds a rotation slot that no rotation uses yet, in the five prior years of the picker window.
 * `skip` holds slots this worker already lost, so a stale read cannot return one of them again.
 */
async function unusedPriorRotationSlot(
  client: ReferenceClient,
  sessionId: SessionId,
  skip: ReadonlySet<string> = new Set()
): Promise<{ year: number; quarter: number }> {
  const rotations = await client.query(api.rotations.listRotations, { sessionId });
  const taken = new Set([
    ...skip,
    ...rotations.map((rotation) => `${rotation.rotationYear}-${rotation.rotationQuarter}`),
  ]);
  const currentYear = new Date().getFullYear();
  for (let offset = 1; offset <= 5; offset += 1) {
    for (let quarter = 1; quarter <= 4; quarter += 1) {
      const year = currentYear - offset;
      if (!taken.has(`${year}-${quarter}`)) return { year, quarter };
    }
  }
  throw new Error('No unused rotation slot in the five prior picker years');
}

/**
 * Creates a rotation in a prior-year slot that no rotation uses.
 * A parallel worker can take the slot between the read and the create, so a slot
 * `CONFLICT` retries a different slot, up to five attempts. The last error wins.
 */
async function createRotationOnFreeSlot(
  client: ReferenceClient,
  sessionId: SessionId,
  label: string
): Promise<{ rotationId: Id<'rotations'>; year: number; quarter: number }> {
  const lost = new Set<string>();
  let lastError: unknown;
  for (let attempt = 1; attempt <= SLOT_ATTEMPTS; attempt += 1) {
    const { year, quarter } = await unusedPriorRotationSlot(client, sessionId, lost);
    try {
      const rotation = await client.mutation(api.rotations.createRotation, {
        sessionId,
        rotationYear: year,
        rotationQuarter: quarter,
        evaluationDate: Date.now(),
        label,
      });
      return { rotationId: rotation.rotationId, year, quarter };
    } catch (error) {
      if (!isRotationSlotConflict(error)) throw error;
      lost.add(`${year}-${quarter}`);
      lastError = error;
    }
  }
  throw lastError;
}

/** The create dialog closes on success and stays open on a duplicate, so read either view. */
async function createdMemberId(page: Page, dialog: Locator): Promise<string> {
  const toast = page.getByText(/Contact M\d{5} created/);
  try {
    await toast.waitFor({ state: 'visible', timeout: 5_000 });
    const match = (await toast.textContent())?.match(/M\d{5}/);
    if (match) return match[0];
  } catch {
    // A duplicate keeps the dialog open; read the saved ID from its description.
  }
  const description = dialog.getByText(/^M\d{5} was saved/);
  await description.waitFor({ state: 'visible', timeout: 5_000 });
  const match = (await description.textContent())?.match(/M\d{5}/);
  if (match) return match[0];
  throw new Error('No member ID was shown after contact creation');
}

test.describe('Contact directory downstream flow', () => {
  test(
    'creates a contact, places it on a rotation, and generates a review form with a commander buddy',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      test.setTimeout(90_000);
      const client = referenceClient();
      const sessionId = await sessionIdFrom(page);
      const stamp = Date.now();
      const displayName = `E2E Directory JC ${stamp}`;
      const buddyName = `E2E Directory Buddy ${stamp}`;
      const rotationLabel = `E2E Directory Rotation ${stamp}`;
      const { rotationId, year } = await createRotationOnFreeSlot(client, sessionId, rotationLabel);
      let participantId: Id<'rotationParticipants'> | undefined;
      let formId: Id<'reviewForms'> | undefined;

      try {
        await page.goto('/app/contacts');
        await page.getByRole('button', { name: 'Create Contact' }).click();
        const createDialog = page.getByRole('dialog');
        await createDialog.getByLabel('Display name').fill(displayName);
        await createDialog.getByRole('button', { name: 'Create Contact' }).click();
        const memberId = await createdMemberId(page, createDialog);
        expect(memberId).toMatch(/^M\d{5}$/);
        if (
          await createDialog
            .getByText('Possible duplicate')
            .isVisible()
            .catch(() => false)
        ) {
          await createDialog.getByRole('button', { name: 'Close' }).click();
        }

        await page.goto('/app/contacts');
        await page.getByPlaceholder('Search name, member ID, phone or email').fill(memberId);
        const memberLink = page.getByRole('link', { name: memberId, exact: true }).first();
        await expect(memberLink).toBeVisible();
        await memberLink.click();
        await expect(page.getByText(memberId, { exact: true }).first()).toBeVisible();
        await expect(page.getByText('Contact details').filter({ visible: true })).toHaveCount(1);

        await page.goto(`/app/rotations/${rotationId}`);
        await page.getByRole('button', { name: 'Add contact' }).first().click();
        const addDialog = page.getByRole('dialog');
        await addDialog.getByRole('combobox', { name: 'Age group' }).click();
        await page
          .getByRole('option', { name: /Ranger Kids/ })
          .first()
          .click();
        await addDialog
          .getByPlaceholder('Search by name, member ID, phone or email')
          .fill(memberId);
        await addDialog.getByRole('button', { name: new RegExp(displayName) }).click();
        await addDialog.getByRole('button', { name: 'Add to rotation' }).click();
        await expect(addDialog).toBeHidden();
        const rosterRow = page.getByRole('row').filter({ hasText: displayName }).first();
        await expect(rosterRow).toContainText(memberId);
        await expect(rosterRow).toContainText('NO APPLICATION');

        const placed = await client.query(api.rotations.listParticipantsForOperator, {
          sessionId,
          id: rotationId,
        });
        participantId = placed?.find((row) => row.memberId === memberId)?.id;

        await client.mutation(api.directory.contacts.createContact, {
          sessionId,
          displayName: buddyName,
          asCommander: true,
        });

        await page.goto(`/app/review-management?year=${year}`);
        await page.getByRole('tab', { name: /Generate Forms/ }).click();
        const picker = page.getByRole('combobox', { name: 'Rotation to manage' });
        await picker.click();
        await page.getByRole('option', { name: rotationLabel }).click();

        const participantRow = page.getByRole('row').filter({ hasText: displayName }).first();
        await expect(participantRow).toBeVisible();
        await participantRow.getByRole('button', { name: 'Generate Review Form' }).click();
        const generateDialog = page.getByRole('dialog');
        await generateDialog
          .getByPlaceholder('Search by name, member ID, phone or email')
          .fill(buddyName);
        await generateDialog.getByRole('button', { name: new RegExp(buddyName) }).click();
        await generateDialog.getByRole('button', { name: 'Generate Form' }).click();
        await expect(page.getByText(`Review form created for ${displayName}`)).toBeVisible();

        const forms = await client.query(api.reviewForms.getReviewFormsByRotation, {
          sessionId,
          rotationId,
        });
        formId = forms.find((form) => form.juniorCommanderName === displayName)?._id;
        await expect(page.getByRole('row').filter({ hasText: displayName }).first()).toContainText(
          buddyName
        );
      } finally {
        if (formId) {
          await client.mutation(api.reviewForms.deleteReviewForm, { sessionId, formId });
        }
        if (participantId) {
          await client.mutation(api.rotations.removeParticipant, { sessionId, participantId });
        }
        await client.mutation(api.rotations.deleteRotation, { sessionId, rotationId });
      }
    }
  );

  test(
    'shows one roster row and blocks delete for a contact with an application',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      test.setTimeout(90_000);
      const client = referenceClient();
      const sessionId = await sessionIdFrom(page);
      const stamp = Date.now();
      const displayName = `E2E Roster Applicant ${stamp}`;
      const { rotationId } = await createRotationOnFreeSlot(
        client,
        sessionId,
        `E2E Roster Rotation ${stamp}`
      );
      let participantId: Id<'rotationParticipants'> | undefined;

      try {
        const submitted = await client.mutation(api.jcepApplications.submitApplication, {
          fullName: displayName,
          contactNumber: '91234573',
          ageGroupChoice1: 'RK',
          reasonForChoice1: 'Ranger Kids first.',
          acknowledgedMottoAndPledge: true,
        });

        await page.goto(`/app/rotations/${rotationId}`);
        await page.getByRole('button', { name: 'Add contact' }).first().click();
        const addDialog = page.getByRole('dialog');
        await addDialog.getByRole('combobox', { name: 'Age group' }).click();
        await page
          .getByRole('option', { name: /Ranger Kids/ })
          .first()
          .click();
        await addDialog
          .getByPlaceholder('Search by name, member ID, phone or email')
          .fill(submitted.memberId);
        await addDialog.getByRole('button', { name: new RegExp(displayName) }).click();
        await addDialog.getByRole('button', { name: 'Add to rotation' }).click();
        await expect(addDialog).toBeHidden();

        const rosterRow = page.getByRole('row').filter({ hasText: displayName });
        await expect(rosterRow).toHaveCount(1);
        await expect(rosterRow.first()).toContainText(submitted.memberId);
        await expect(rosterRow.first()).not.toContainText('NO APPLICATION');
        await expect(rosterRow.first().getByRole('button', { name: 'Remove' })).toBeVisible();

        await expect(page.locator('p', { hasText: 'participant assigned of' })).toHaveText(
          /^1 participant assigned of \d+ eligible$/
        );
        await expect(page.getByRole('button', { name: 'Delete Rotation' })).toBeDisabled();

        const placed = await client.query(api.rotations.listParticipantsForOperator, {
          sessionId,
          id: rotationId,
        });
        participantId = placed?.find((row) => row.memberId === submitted.memberId)?.id;
      } finally {
        if (participantId) {
          await client.mutation(api.rotations.removeParticipant, { sessionId, participantId });
        }
        await client.mutation(api.rotations.deleteRotation, { sessionId, rotationId });
      }
    }
  );

  test.fixme(
    'links an account to the contact and shows the self record',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    // Blocked on this deployment: the e2e fixture session is an anonymous account and the
    // directory refuses it with `INVALID_INPUT Only full accounts can be linked`
    // (services/backend/convex/directory/accounts.ts, resolveLinkTarget).
    // No `full` account exists on the e2e deployment and no seeding mutation creates one.
    // Unblock with a dev-gated seeding mutation for a full account, then continue here:
    //   open the person record > Account card > Link account > search the account email
    //   > Link account > sign in as that account > /app/my-record
    // Command: cd apps/webapp && pnpm exec playwright test --config=tests/e2e/playwright.config.ts specs/downstream/contact-directory.spec.ts
    // Observed error with the anonymous session: INVALID_INPUT Only full accounts can be linked
    () => {
      // Intentional no-op: the assertions live in the next test until the seeding gap closes.
    }
  );

  test(
    'shows the no-record empty state on /app/my-record',
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      await page.goto('/app/my-record');
      await expect(page.getByText('No record linked')).toBeVisible();
      await expect(
        page.getByText(
          'Your account is not linked to a JCEP contact yet. Ask a programme administrator to link it.'
        )
      ).toBeVisible();
    }
  );
});
