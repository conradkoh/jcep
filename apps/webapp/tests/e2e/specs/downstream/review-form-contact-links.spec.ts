import type { Page } from '@playwright/test';
import { e2eContactName } from '@workspace/backend/application/e2e';
import { api } from '@workspace/backend/convex/_generated/api';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import type { SessionId } from 'convex-helpers/server/sessions';

import { expect, test } from '../../fixtures/admin.fixture';
import { createE2eContact } from '../../support/e2e-data';
import { referenceClient } from '../../support/reference-data';
import { TAG_ADMIN, TAG_DOWNSTREAM } from '../../support/tags';

async function sessionIdFrom(page: Page): Promise<SessionId> {
  const sessionId = await page.evaluate(() => localStorage.getItem('sessionId'));
  if (!sessionId) throw new Error('No sessionId in localStorage');
  return sessionId as SessionId;
}

const RESPONSE = { questionText: 'Question', answer: 'Answer' };

const BUDDY_EVALUATION = {
  tasksParticipated: RESPONSE,
  strengths: RESPONSE,
  areasForImprovement: RESPONSE,
  wordsOfEncouragement: RESPONSE,
};

const JC_REFLECTION = {
  nextRotationPreference: 'RK' as const,
  activitiesParticipated: RESPONSE,
  learningsFromJCEP: RESPONSE,
  whatToDoDifferently: RESPONSE,
  goalsForNextRotation: RESPONSE,
};

const JC_FEEDBACK = {
  gratitudeToBuddy: RESPONSE,
  programFeedback: RESPONSE,
};

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
]) {
  test(
    `edits Buddy and Junior Commander contacts, warns on duplicates, refuses a conflict, and keeps token names read-only at ${viewport.width}x${viewport.height}`,
    { tag: [TAG_DOWNSTREAM, TAG_ADMIN] },
    async ({ systemAdminPage: page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(viewport);
      const client = referenceClient();
      const sessionId = await sessionIdFrom(page);
      const year = new Date().getFullYear();
      let formId: Id<'reviewForms'> | undefined;

      // Both viewport tests run in parallel against one deployment, so the width
      // keeps every contact name unique to this test.
      const labelFor = (label: string) => `${label} ${viewport.width}`;

      const buddy = await createE2eContact(client, sessionId, labelFor('Links Buddy'), {
        asCommander: true,
      });
      const conflictBuddy = await createE2eContact(
        client,
        sessionId,
        labelFor('Links Conflict Buddy'),
        { asCommander: true }
      );
      const jc = await createE2eContact(client, sessionId, labelFor('Links JC'));
      const jcTarget = await createE2eContact(client, sessionId, labelFor('Links JC Target'));
      const duplicateContact = await createE2eContact(
        client,
        sessionId,
        labelFor('Links Duplicate')
      );

      try {
        ({ formId } = await client.mutation(api.reviewForms.createReviewForm, {
          sessionId,
          rotationYear: year,
          rotationNumber: 1,
          buddyUserId: null,
          buddyContactId: buddy.contactId,
          juniorCommanderUserId: null,
          juniorCommanderContactId: jc.contactId,
          ageGroup: 'RK',
          evaluationDate: Date.now(),
        }));

        const horizontalOverflow = () =>
          page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

        await page.goto(`/app/review/${formId}`);
        await expect(page.getByRole('button', { name: 'Edit Buddy' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Edit Junior Commander' })).toBeVisible();
        expect(await horizontalOverflow()).toBeLessThanOrEqual(0);

        // Edit Buddy: one-character hint, fullscreen geometry at 390px, typed create.
        await page.getByRole('button', { name: 'Edit Buddy' }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        await expect(dialog.getByText('Edit Buddy')).toBeVisible();
        const search = dialog.getByPlaceholder('Search by name, member ID, phone or email');
        await expect(dialog.getByText('Type at least 2 characters.')).toBeVisible();
        await search.fill('Z');
        await expect(dialog.getByText('Type at least 2 characters.')).toBeVisible();
        await expect(dialog.getByRole('button', { name: /^Create/ })).toHaveCount(0);

        if (viewport.width === 390) {
          // Wait for the open animation to settle before measuring the fullscreen frame.
          await expect
            .poll(async () => {
              const box = await dialog.boundingBox();
              if (!box) return null;
              return [
                Math.round(box.x),
                Math.round(box.y),
                Math.round(box.width),
                Math.round(box.height),
              ];
            })
            .toEqual([0, 0, 390, 844]);
        }

        const newBuddyName = e2eContactName(labelFor('Links New Buddy'));
        await search.fill(newBuddyName);
        const createBuddy = dialog.getByRole('button', {
          name: `Create commander contact “${newBuddyName}”`,
        });
        await expect(createBuddy).toBeVisible();
        if (viewport.width === 390) {
          const buttonBox = await createBuddy.boundingBox();
          expect(buttonBox).not.toBeNull();
          expect(buttonBox?.x ?? 0).toBeGreaterThanOrEqual(24);
          expect((buttonBox?.x ?? 0) + (buttonBox?.width ?? 0)).toBeLessThanOrEqual(367);
        }
        await createBuddy.click();
        await expect(dialog.locator('[data-slot="fixed-size-dialog-title"]')).toHaveText(
          'Create commander contact'
        );
        await expect(dialog.getByLabel('Display name')).toHaveValue(newBuddyName);
        await expect(dialog.getByLabel('Also add the Commander role')).toHaveCount(0);
        await dialog.getByRole('button', { name: 'Create and link' }).click();
        await expect(dialog).toBeHidden();

        const buddyToast = page.getByText(/^Buddy linked to M\d{5}$/);
        await expect(buddyToast).toBeVisible();
        const toastMemberId = (await buddyToast.textContent())?.match(/M\d{5}/)?.[0] ?? '';
        expect(toastMemberId).toMatch(/^M\d{5}$/);

        const afterCreate = await client.query(api.reviewForms.getReviewForm, {
          sessionId,
          formId,
        });
        expect(afterCreate?.buddyName).toBe(newBuddyName);
        expect(afterCreate?.buddyContactId).toBeDefined();
        const createdBuddy = await client.query(api.directory.contacts.getContactRecord, {
          sessionId,
          contact: String(afterCreate?.buddyContactId),
        });
        expect(createdBuddy?.displayName).toBe(newBuddyName);
        expect(createdBuddy?.stage).toBe('commander');
        expect(createdBuddy?.status).toBe('active');
        expect(createdBuddy?.memberId).toBe(toastMemberId);
        await expect(page.getByText(newBuddyName).first()).toBeVisible();
        await expect(page.getByRole('link', { name: createdBuddy?.memberId ?? '' })).toBeVisible();

        // Edit Junior Commander: exact-name search, no create action, select and Save.
        await page.getByRole('button', { name: 'Edit Junior Commander' }).click();
        const jcDialog = page.getByRole('dialog');
        await expect(jcDialog).toBeVisible();
        await expect(jcDialog.locator('[data-slot="fixed-size-dialog-title"]')).toHaveText(
          'Edit Junior Commander'
        );
        const jcSearch = jcDialog.getByPlaceholder('Search by name, member ID, phone or email');
        await jcSearch.fill(jcTarget.displayName);
        await expect(
          jcDialog.getByText('A contact with this name already exists. Select one below.')
        ).toBeVisible();
        await expect(jcDialog.getByRole('button', { name: /^Create contact/ })).toHaveCount(0);
        await jcDialog.getByRole('button', { name: new RegExp(jcTarget.displayName) }).click();
        const saveJc = jcDialog.getByRole('button', { name: 'Save' });
        await expect(saveJc).toBeEnabled();
        await expect(saveJc).toBeVisible();
        await saveJc.click();
        await expect(jcDialog).toBeHidden();
        await expect(
          page.getByText(new RegExp(`^Junior Commander linked to ${jcTarget.memberId}$`))
        ).toBeVisible();

        const afterJc = await client.query(api.reviewForms.getReviewForm, { sessionId, formId });
        expect(afterJc?.juniorCommanderContactId).toBe(jcTarget.contactId);
        expect(afterJc?.juniorCommanderName).toBe(jcTarget.displayName);
        await expect(page.getByRole('link', { name: jcTarget.memberId })).toBeVisible();

        // Cancel writes nothing.
        await page.getByRole('button', { name: 'Edit Buddy' }).click();
        const cancelDialog = page.getByRole('dialog');
        await cancelDialog
          .getByPlaceholder('Search by name, member ID, phone or email')
          .fill('Somebody Else');
        await cancelDialog.getByRole('button', { name: 'Cancel' }).click();
        await expect(cancelDialog).toBeHidden();
        const afterCancel = await client.query(api.reviewForms.getReviewForm, {
          sessionId,
          formId,
        });
        expect(afterCancel?.buddyContactId).toBe(afterJc?.buddyContactId);
        expect(afterCancel?.buddyName).toBe(afterJc?.buddyName);
        expect(afterCancel?.juniorCommanderContactId).toBe(afterJc?.juniorCommanderContactId);
        expect(afterCancel?.juniorCommanderName).toBe(afterJc?.juniorCommanderName);

        // Duplicate of an out-of-scope non-commander name creates the contact and warns.
        await page.getByRole('button', { name: 'Edit Buddy' }).click();
        const dupDialog = page.getByRole('dialog');
        await dupDialog
          .getByPlaceholder('Search by name, member ID, phone or email')
          .fill(duplicateContact.displayName);
        await dupDialog
          .getByRole('button', {
            name: `Create commander contact “${duplicateContact.displayName}”`,
          })
          .click();
        await dupDialog.getByRole('button', { name: 'Create and link' }).click();
        await expect(dupDialog).toBeHidden();

        const alert = page
          .locator('[data-slot="alert"]')
          .filter({ hasText: 'This contact may duplicate' });
        await expect(alert).toContainText(
          `This contact may duplicate ${duplicateContact.memberId}.`
        );
        const afterDuplicate = await client.query(api.reviewForms.getReviewForm, {
          sessionId,
          formId,
        });
        expect(afterDuplicate?.buddyName).toBe(duplicateContact.displayName);
        const duplicateCreated = await client.query(api.directory.contacts.getContactRecord, {
          sessionId,
          contact: String(afterDuplicate?.buddyContactId),
        });
        expect(duplicateCreated?.stage).toBe('commander');
        const openRecord = page.getByRole('link', { name: 'Open record' });
        await expect(openRecord).toHaveAttribute(
          'href',
          `/app/contacts/${duplicateCreated?.memberId ?? ''}`
        );

        // Link conflict: change the link from outside the open dialog, then Save.
        const buddyAtOpen = afterDuplicate?.buddyContactId;
        if (buddyAtOpen === undefined) throw new Error('Buddy link missing after duplicate');
        await page.getByRole('button', { name: 'Edit Buddy' }).click();
        await expect(page.locator('[data-slot="alert"]')).toHaveCount(0);
        const conflictDialog = page.getByRole('dialog');
        await conflictDialog
          .getByPlaceholder('Search by name, member ID, phone or email')
          .fill(buddy.displayName);
        await conflictDialog.getByRole('button', { name: new RegExp(buddy.displayName) }).click();
        await client.mutation(api.reviewForms.updateParticularsContact, {
          sessionId,
          formId,
          role: 'buddy',
          expectedContactId: buddyAtOpen,
          save: { contactId: conflictBuddy.contactId },
        });
        await conflictDialog.getByRole('button', { name: 'Save' }).click();
        await expect(conflictDialog.getByRole('alert')).toContainText(
          'The contact link changed since you opened this field. Close the dialog and open the field again.'
        );
        await expect(conflictDialog.getByRole('button', { name: 'Save' })).toHaveCount(0);
        await expect(conflictDialog.locator('[data-slot="fixed-size-dialog-close"]')).toHaveCount(
          0
        );
        await conflictDialog.getByRole('button', { name: 'Close' }).click();
        await expect(conflictDialog).toBeHidden();

        const afterConflict = await client.query(api.reviewForms.getReviewForm, {
          sessionId,
          formId,
        });
        expect(afterConflict?.buddyContactId).toBe(conflictBuddy.contactId);
        expect(afterConflict?.buddyName).toBe(conflictBuddy.displayName);

        // Token route: read-only names, no directory data, rotation still saves.
        const buddyAccessToken = afterConflict?.buddyAccessToken ?? '';
        await page.goto(`/review/token/${buddyAccessToken}`);
        const particularsCard = page.locator('div.grid.grid-cols-2').first();
        await expect(particularsCard).toBeVisible();
        await expect(page.getByRole('button', { name: 'Edit Buddy' })).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Edit Junior Commander' })).toHaveCount(0);
        await expect(particularsCard).not.toContainText(/M\d{5}/);
        await expect(particularsCard).not.toContainText('Not linked');
        await expect(
          particularsCard.getByText(conflictBuddy.displayName, { exact: true })
        ).toBeVisible();
        await expect(
          particularsCard.getByText(jcTarget.displayName, { exact: true })
        ).toBeVisible();

        // Only the three other-field pencils remain in the card; Rotation is first in grid order.
        await expect(particularsCard.getByRole('button')).toHaveCount(3);
        const nextYear = year + 1;
        await particularsCard.getByRole('button').first().click();
        await particularsCard.locator('input[type="number"]').first().fill(String(nextYear));
        await particularsCard.locator('button:has(svg.lucide-check)').first().click();
        await expect
          .poll(async () => {
            const read = await client.query(api.reviewForms.getReviewFormByToken, {
              accessToken: buddyAccessToken,
            });
            return read?.form.rotationYear;
          })
          .toBe(nextYear);

        // Submitted lock: both name pencils disappear after submit.
        await client.mutation(api.reviewForms.updateBuddyEvaluation, {
          sessionId,
          formId,
          ...BUDDY_EVALUATION,
        });
        await client.mutation(api.reviewForms.updateJCReflection, {
          sessionId,
          formId,
          ...JC_REFLECTION,
        });
        await client.mutation(api.reviewForms.updateJCFeedback, {
          sessionId,
          formId,
          ...JC_FEEDBACK,
        });
        await client.mutation(api.reviewForms.submitReviewForm, { sessionId, formId });

        await page.goto(`/app/review/${formId}`);
        await expect(page.getByText('Submitted')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Edit Buddy' })).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Edit Junior Commander' })).toHaveCount(0);
        expect(await horizontalOverflow()).toBeLessThanOrEqual(0);
      } finally {
        if (formId) {
          await client.mutation(api.reviewForms.deleteReviewForm, { sessionId, formId });
        }
        // Contacts carry the `E2E ` prefix, so the e2e purge removes them between runs.
      }
    }
  );
}
