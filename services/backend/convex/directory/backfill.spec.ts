import { runToCompletion } from '@convex-dev/migrations';
import { getFunctionName } from 'convex/server';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { createReferenceTestConvex } from '../../test-utils/referenceData';
import { components, internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';

type TestConvex = ReturnType<typeof createReferenceTestConvex>;

/** A fresh instance per test keeps the migrations component state isolated. */
let t: TestConvex;
beforeEach(() => {
  t = createReferenceTestConvex();
});

/** Clear every table this file creates, as `contacts.spec.ts` does for the shared instance. */
afterEach(async () => {
  await t.run(async (ctx) => {
    for (const row of await ctx.db.query('contactAuditEntries').collect()) {
      await ctx.db.delete('contactAuditEntries', row._id);
    }
    for (const row of await ctx.db.query('contactDuplicateSuggestions').collect()) {
      await ctx.db.delete('contactDuplicateSuggestions', row._id);
    }
    for (const row of await ctx.db.query('contactRoles').collect()) {
      await ctx.db.delete('contactRoles', row._id);
    }
    for (const row of await ctx.db.query('contacts').collect()) {
      await ctx.db.delete('contacts', row._id);
    }
    for (const row of await ctx.db.query('contactMemberIdCounter').collect()) {
      await ctx.db.delete('contactMemberIdCounter', row._id);
    }
    for (const row of await ctx.db.query('jcepApplications').collect()) {
      await ctx.db.delete('jcepApplications', row._id);
    }
    for (const row of await ctx.db.query('programmeCandidates').collect()) {
      await ctx.db.delete('programmeCandidates', row._id);
    }
    for (const row of await ctx.db.query('programmeCandidateBatches').collect()) {
      await ctx.db.delete('programmeCandidateBatches', row._id);
    }
    for (const row of await ctx.db.query('programmeCandidateMemberships').collect()) {
      await ctx.db.delete('programmeCandidateMemberships', row._id);
    }
    for (const row of await ctx.db.query('programmeCandidateIdCounter').collect()) {
      await ctx.db.delete('programmeCandidateIdCounter', row._id);
    }
    for (const row of await ctx.db.query('contactRotationHistory').collect()) {
      await ctx.db.delete('contactRotationHistory', row._id);
    }
    for (const row of await ctx.db.query('reviewForms').collect()) {
      await ctx.db.delete('reviewForms', row._id);
    }
    for (const row of await ctx.db.query('rotationParticipants').collect()) {
      await ctx.db.delete('rotationParticipants', row._id);
    }
    for (const row of await ctx.db.query('rotations').collect()) {
      await ctx.db.delete('rotations', row._id);
    }
    for (const row of await ctx.db.query('users').collect()) {
      await ctx.db.delete('users', row._id);
    }
    for (const row of await ctx.db.query('sessions').collect()) {
      await ctx.db.delete('sessions', row._id);
    }
  });
});

interface SeededBackfill {
  userId: Id<'users'>;
  applicationIds: Id<'jcepApplications'>[];
  participantIds: Id<'rotationParticipants'>[];
  preLinkedContactId: Id<'contacts'>;
  preLinkedParticipantId: Id<'rotationParticipants'>;
}

/** Three applications (two from one full account, one signed out) and three candidates. */
async function seedBackfillRows(): Promise<SeededBackfill> {
  return await t.run(async (ctx) => {
    const now = Date.now();
    const userId = await ctx.db.insert('users', {
      type: 'full',
      name: 'Account User',
      email: 'account@example.com',
      accessLevel: 'user',
    });

    const baseApplication = {
      submittedAt: now,
      submissionYear: 2026,
      programmeContentGeneration: 1,
      fullName: 'Tan Wei Ming',
      reasonForChoice1: 'I want to serve.',
      ageGroupChoice1: 'RK' as const,
      ageGroupChoice2: null,
      reasonForChoice2: null,
      acknowledgedMottoAndPledge: true,
    };

    const firstAccountApplication = await ctx.db.insert('jcepApplications', {
      ...baseApplication,
      userId,
      contactNumber: '+65 9123 4567',
    });
    const secondAccountApplication = await ctx.db.insert('jcepApplications', {
      ...baseApplication,
      userId,
      fullName: 'Tan Wei Siang',
      contactNumber: '+65 9123 0000',
    });
    // Same normalized name and phone as the first account application: a duplicate hint.
    const signedOutApplication = await ctx.db.insert('jcepApplications', {
      ...baseApplication,
      contactNumber: '+65 9123 4567',
    });

    await ctx.db.insert('programmeCandidates', {
      candidateId: 'cand-b1',
      fullName: 'Bryan Lim',
      birthYear: 2007,
      revision: 1,
      deleted: false,
    });
    await ctx.db.insert('programmeCandidates', {
      candidateId: 'cand-b2',
      fullName: 'Chloe Ng',
      birthYear: 2008,
      revision: 1,
      deleted: false,
    });
    await ctx.db.insert('programmeCandidates', {
      candidateId: 'cand-b3',
      fullName: 'Deleted Person',
      birthYear: 2008,
      revision: 1,
      deleted: true,
    });

    // Two existing contacts that share an email, to prove the email reason.
    await ctx.db.insert('contactMemberIdCounter', { key: 'member', lastIssued: 2 });
    const emailOneId = await ctx.db.insert('contacts', {
      memberId: 'M00001',
      displayName: 'Email One',
      nameKey: 'email one',
      email: 'same@example.com',
      emailNormalized: 'same@example.com',
      status: 'active',
      stage: 'contact_only',
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert('contacts', {
      memberId: 'M00002',
      displayName: 'Email Two',
      nameKey: 'email two',
      email: 'same@example.com',
      emailNormalized: 'same@example.com',
      status: 'active',
      stage: 'contact_only',
      createdAt: now,
      updatedAt: now,
    });

    const rotationA = await ctx.db.insert('rotations', {
      rotationYear: 2026,
      rotationQuarter: 1,
      evaluationDate: now,
      createdAt: now,
      createdBy: userId,
    });
    const rotationB = await ctx.db.insert('rotations', {
      rotationYear: 2026,
      rotationQuarter: 2,
      evaluationDate: now,
      createdAt: now,
      createdBy: userId,
    });

    // Two participants await a contact link. Each sits on a distinct application.
    const accountParticipant = await ctx.db.insert('rotationParticipants', {
      rotationId: rotationA,
      applicationId: firstAccountApplication,
      fullName: 'Tan Wei Ming',
      ageGroup: 'RK',
      addedAt: now,
      addedBy: userId,
    });
    const signedOutParticipant = await ctx.db.insert('rotationParticipants', {
      rotationId: rotationA,
      applicationId: signedOutApplication,
      fullName: 'Tan Wei Ming',
      ageGroup: 'RK',
      addedAt: now,
      addedBy: userId,
    });
    // A third participant is already linked and already has a history row.
    const preLinkedParticipant = await ctx.db.insert('rotationParticipants', {
      rotationId: rotationB,
      contactId: emailOneId,
      fullName: 'Email One',
      ageGroup: 'DR',
      addedAt: now,
      addedBy: userId,
    });
    await ctx.db.insert('contactRotationHistory', {
      contactId: emailOneId,
      rotationId: rotationB,
      participantId: preLinkedParticipant,
      rotationYear: 2026,
      rotationSlot: 2,
      ageGroup: 'DR',
      startedAt: now,
      startedBy: userId,
    });

    return {
      userId,
      applicationIds: [firstAccountApplication, secondAccountApplication, signedOutApplication],
      participantIds: [accountParticipant, signedOutParticipant],
      preLinkedContactId: emailOneId,
      preLinkedParticipantId: preLinkedParticipant,
    };
  });
}

async function runBackfill(cursor: string | null | undefined): Promise<void> {
  await t.run(async (ctx) => {
    await runToCompletion(
      ctx,
      components.migrations,
      internal.directory.backfill.backfillCandidateContacts,
      { cursor }
    );
    await runToCompletion(
      ctx,
      components.migrations,
      internal.directory.backfill.backfillApplicationContacts,
      { cursor }
    );
    await runToCompletion(
      ctx,
      components.migrations,
      internal.directory.backfill.backfillParticipantContacts,
      { cursor }
    );
    await runToCompletion(
      ctx,
      components.migrations,
      internal.directory.backfill.backfillReviewFormContacts,
      { cursor }
    );
    await runToCompletion(
      ctx,
      components.migrations,
      internal.directory.backfill.backfillDuplicateSuggestions,
      { cursor }
    );
  });
}

async function readReport() {
  return await t.action(internal.directory.backfill.report, {});
}

interface FormSeed {
  userId: Id<'users'>;
  rotationId?: Id<'rotations'>;
  participantId?: Id<'rotationParticipants'>;
  juniorCommanderName: string;
  buddyName: string;
  year: number;
}

/** Insert a legacy-style form with no contact links. */
async function insertForm(seed: FormSeed): Promise<Id<'reviewForms'>> {
  return await t.run(async (ctx) =>
    ctx.db.insert('reviewForms', {
      schemaVersion: 1,
      buddyAccessToken: `buddy-${Math.random()}`,
      jcAccessToken: `jc-${Math.random()}`,
      tokenExpiresAt: null,
      buddyResponsesVisibleToJC: false,
      jcResponsesVisibleToBuddy: false,
      visibilityChangedAt: null,
      visibilityChangedBy: null,
      rotationYear: seed.year,
      rotationNumber: 1,
      buddyUserId: null,
      buddyName: seed.buddyName,
      juniorCommanderUserId: null,
      juniorCommanderName: seed.juniorCommanderName,
      ageGroup: 'RK',
      evaluationDate: Date.now(),
      rotationId: seed.rotationId,
      rotationParticipantId: seed.participantId,
      nextRotationPreference: null,
      buddyEvaluation: null,
      jcReflection: null,
      jcFeedback: null,
      status: 'not_started',
      submittedAt: null,
      submittedBy: null,
      createdBy: seed.userId,
    })
  );
}

interface FormBackfillSeed {
  userId: Id<'users'>;
  rotationId: Id<'rotations'>;
  applicationId: Id<'jcepApplications'>;
  participantId: Id<'rotationParticipants'>;
  commanderId: Id<'contacts'>;
}

/** One participant with no contact yet, one commander contact, and one form for the participant. */
async function seedFormBackfill(): Promise<FormBackfillSeed> {
  return await t.run(async (ctx) => {
    const now = Date.now();
    const userId = await ctx.db.insert('users', {
      type: 'full',
      name: 'Form Backfill User',
      email: 'form-backfill@example.com',
      accessLevel: 'user',
    });
    const applicationId = await ctx.db.insert('jcepApplications', {
      submittedAt: now,
      submissionYear: 2026,
      fullName: 'Form Backfill Junior',
      contactNumber: '+65 8000 0001',
      reasonForChoice1: 'I want to serve.',
      ageGroupChoice1: 'RK',
      ageGroupChoice2: null,
      reasonForChoice2: null,
      acknowledgedMottoAndPledge: true,
    });
    const rotationId = await ctx.db.insert('rotations', {
      rotationYear: 2026,
      rotationQuarter: 1,
      evaluationDate: now,
      createdAt: now,
      createdBy: userId,
    });
    const participantId = await ctx.db.insert('rotationParticipants', {
      rotationId,
      applicationId,
      fullName: 'Form Backfill Junior',
      ageGroup: 'RK',
      addedAt: now,
      addedBy: userId,
    });
    await ctx.db.insert('contactMemberIdCounter', { key: 'member', lastIssued: 1 });
    const commanderId = await ctx.db.insert('contacts', {
      memberId: 'M00001',
      displayName: 'Unique Commander',
      nameKey: 'unique commander',
      status: 'active',
      stage: 'commander',
      createdAt: now,
      updatedAt: now,
    });
    return { userId, rotationId, applicationId, participantId, commanderId };
  });
}

describe('review form contact backfill', () => {
  test('links the Junior Commander through the participant and the buddy by unique name', async () => {
    const seeded = await seedFormBackfill();
    const formId = await insertForm({
      userId: seeded.userId,
      rotationId: seeded.rotationId,
      participantId: seeded.participantId,
      juniorCommanderName: 'Typed JC Name',
      buddyName: 'Unique Commander',
      year: 2026,
    });

    await runBackfill(undefined);

    const state = await t.run(async (ctx) => ({
      participant: await ctx.db.get('rotationParticipants', seeded.participantId),
      form: await ctx.db.get('reviewForms', formId),
      audits: await ctx.db.query('contactAuditEntries').collect(),
    }));
    expect(state.participant?.contactId).toBeDefined();
    expect(state.form?.juniorCommanderContactId).toBe(state.participant?.contactId);
    expect(state.form?.buddyContactId).toBe(seeded.commanderId);
    // Typed names are snapshots and never rewritten.
    expect(state.form?.juniorCommanderName).toBe('Typed JC Name');
    expect(state.form?.buddyName).toBe('Unique Commander');
    const formAudits = state.audits.filter(
      (row) => row.action === 'link_review_form' && row.relatedId === String(formId)
    );
    expect(formAudits).toHaveLength(2);
  });

  test('leaves the buddy unlinked when two commanders share the exact name', async () => {
    const userId = await t.run(async (ctx) => {
      const now = Date.now();
      const id = await ctx.db.insert('users', {
        type: 'full',
        name: 'Twin User',
        email: 'twin@example.com',
        accessLevel: 'user',
      });
      for (const memberId of ['M00001', 'M00002']) {
        await ctx.db.insert('contacts', {
          memberId,
          displayName: 'Twin Commander',
          nameKey: 'twin commander',
          status: 'active',
          stage: 'commander',
          createdAt: now,
          updatedAt: now,
        });
      }
      return id;
    });
    const formId = await insertForm({
      userId,
      juniorCommanderName: 'Twin Junior',
      buddyName: 'Twin Commander',
      year: 2027,
    });

    await runBackfill(undefined);

    const form = await t.run((ctx) => ctx.db.get('reviewForms', formId));
    expect(form?.buddyContactId).toBeUndefined();
  });

  test('leaves the buddy unlinked when the exact name belongs to a non-commander', async () => {
    const userId = await t.run(async (ctx) => {
      const now = Date.now();
      const id = await ctx.db.insert('users', {
        type: 'full',
        name: 'Plain User',
        email: 'plain@example.com',
        accessLevel: 'user',
      });
      await ctx.db.insert('contacts', {
        memberId: 'M00001',
        displayName: 'Plain Name',
        nameKey: 'plain name',
        status: 'active',
        stage: 'applicant',
        createdAt: now,
        updatedAt: now,
      });
      return id;
    });
    const formId = await insertForm({
      userId,
      juniorCommanderName: 'Plain Junior',
      buddyName: 'Plain Name',
      year: 2028,
    });

    await runBackfill(undefined);

    const form = await t.run((ctx) => ctx.db.get('reviewForms', formId));
    expect(form?.buddyContactId).toBeUndefined();
  });

  test('a second run creates no contact, reuses member IDs and writes no extra audit row', async () => {
    const seeded = await seedFormBackfill();
    const formId = await insertForm({
      userId: seeded.userId,
      rotationId: seeded.rotationId,
      participantId: seeded.participantId,
      juniorCommanderName: 'Second Run JC',
      buddyName: 'Unique Commander',
      year: 2029,
    });

    await runBackfill(undefined);
    const first = await t.run(async (ctx) => ({
      contacts: (await ctx.db.query('contacts').collect()).length,
      audits: (await ctx.db.query('contactAuditEntries').collect()).length,
      form: await ctx.db.get('reviewForms', formId),
    }));
    const firstReport = await readReport();

    await runBackfill(null);

    const second = await t.run(async (ctx) => ({
      contacts: (await ctx.db.query('contacts').collect()).length,
      audits: (await ctx.db.query('contactAuditEntries').collect()).length,
      form: await ctx.db.get('reviewForms', formId),
    }));
    const secondReport = await readReport();
    expect(second.contacts).toBe(first.contacts);
    expect(second.audits).toBe(first.audits);
    expect(second.form?.juniorCommanderContactId).toBe(first.form?.juniorCommanderContactId);
    expect(second.form?.buddyContactId).toBe(first.form?.buddyContactId);
    expect(secondReport.memberIdHighWater).toBe(firstReport.memberIdHighWater);
    expect(secondReport.formsMissingJcContact).toBe(0);
    expect(secondReport.formsMissingBuddyContact).toBe(0);
  });

  test('the report counts missing and resolvable form links before the run', async () => {
    const seeded = await seedFormBackfill();
    const jcContactId = await t.run(async (ctx) => {
      const now = Date.now();
      const counter = await ctx.db.query('contactMemberIdCounter').first();
      if (counter) {
        await ctx.db.patch('contactMemberIdCounter', counter._id, { lastIssued: 2 });
      }
      return await ctx.db.insert('contacts', {
        memberId: 'M00002',
        displayName: 'Pre Linked JC',
        nameKey: 'pre linked jc',
        status: 'active',
        stage: 'junior_commander',
        createdAt: now,
        updatedAt: now,
      });
    });
    await t.run((ctx) =>
      ctx.db.patch('rotationParticipants', seeded.participantId, { contactId: jcContactId })
    );
    await insertForm({
      userId: seeded.userId,
      rotationId: seeded.rotationId,
      participantId: seeded.participantId,
      juniorCommanderName: 'Report JC',
      buddyName: 'Unique Commander',
      year: 2030,
    });

    const before = await readReport();
    expect(before.formsMissingJcContact).toBe(1);
    expect(before.formsMissingBuddyContact).toBe(1);
    expect(before.formsJcResolvable).toBe(1);
    expect(before.formsBuddyResolvable).toBe(1);

    await runBackfill(undefined);

    const after = await readReport();
    expect(after.formsMissingJcContact).toBe(0);
    expect(after.formsMissingBuddyContact).toBe(0);
    expect(after.formsJcResolvable).toBe(0);
    expect(after.formsBuddyResolvable).toBe(0);
  });
});

describe('directory backfill', () => {
  test('links candidates and applications, suggests duplicates, and reports before and after', async () => {
    const seeded = await seedBackfillRows();

    const before = await readReport();
    expect(before).toMatchObject({
      contactsTotal: 2,
      memberIdHighWater: 2,
      pendingCandidates: 2,
      pendingApplications: 3,
      pendingParticipants: 2,
      formsMissingJcContact: 0,
      formsMissingBuddyContact: 0,
      formsJcResolvable: 0,
      formsBuddyResolvable: 0,
      wouldCreateContacts: 4,
      openDuplicateSuggestions: 0,
    });

    await runBackfill(undefined);

    const after = await readReport();
    expect(after).toEqual({
      contactsTotal: 6,
      memberIdHighWater: 6,
      pendingCandidates: 0,
      pendingApplications: 0,
      pendingParticipants: 0,
      formsMissingJcContact: 0,
      formsMissingBuddyContact: 0,
      formsJcResolvable: 0,
      formsBuddyResolvable: 0,
      wouldCreateContacts: 0,
      openDuplicateSuggestions: 4,
    });
    // The four new contacts are exactly the count predicted before the run.
    expect(after.contactsTotal - before.contactsTotal).toBe(before.wouldCreateContacts);

    const state = await t.run(async (ctx) => {
      const candidates = await ctx.db.query('programmeCandidates').collect();
      const applications = await ctx.db.query('jcepApplications').collect();
      const contacts = await ctx.db.query('contacts').collect();
      const roles = await ctx.db.query('contactRoles').collect();
      const participants = await ctx.db.query('rotationParticipants').collect();
      const history = await ctx.db.query('contactRotationHistory').collect();
      const suggestions = await ctx.db
        .query('contactDuplicateSuggestions')
        .withIndex('by_status', (q) => q.eq('status', 'open'))
        .take(20);
      return { candidates, applications, contacts, roles, participants, history, suggestions };
    });

    const byId = new Map(state.applications.map((row) => [row._id, row]));
    const [firstApp, secondApp, signedOutApp] = seeded.applicationIds.map((id) => {
      const row = byId.get(id);
      if (!row) throw new Error('application missing after backfill');
      return row;
    });

    // The two applications from one account share one account-linked contact.
    expect(firstApp.contactId).toBeDefined();
    expect(secondApp.contactId).toBe(firstApp.contactId);
    // The signed-out application gets its own contact.
    expect(signedOutApp.contactId).toBeDefined();
    expect(signedOutApp.contactId).not.toBe(firstApp.contactId);
    const accountContact = state.contacts.find((row) => row._id === firstApp.contactId);
    expect(accountContact?.userId).toBe(seeded.userId);
    expect(accountContact?.displayName).toBe('Tan Wei Ming');
    const signedOutContact = state.contacts.find((row) => row._id === signedOutApp.contactId);
    expect(signedOutContact?.userId).toBeUndefined();

    // Active candidates gain a contact with a candidate role from the backfill.
    const activeCandidates = state.candidates.filter((row) => !row.deleted);
    expect(activeCandidates).toHaveLength(2);
    for (const candidate of activeCandidates) {
      expect(candidate.contactId).toBeDefined();
      const role = state.roles.find(
        (row) =>
          row.contactId === candidate.contactId &&
          row.role === 'candidate' &&
          row.source === 'backfill'
      );
      expect(role?.sourceRef).toBe(candidate.candidateId);
    }
    const deletedCandidate = state.candidates.find((row) => row.candidateId === 'cand-b3');
    expect(deletedCandidate?.contactId).toBeUndefined();
    expect(state.contacts.some((row) => row.displayName === 'Deleted Person')).toBe(false);

    // Every participant is linked and has exactly one history row, including the pre-set row.
    for (const participantId of seeded.participantIds) {
      const participant = state.participants.find((row) => row._id === participantId);
      expect(participant?.contactId).toBeDefined();
    }
    for (const participant of state.participants) {
      expect(state.history.filter((row) => row.participantId === participant._id)).toHaveLength(1);
    }
    expect(
      state.history.filter((row) => row.participantId === seeded.preLinkedParticipantId)
    ).toHaveLength(1);

    // The linked application contact takes the junior-commander role and stage.
    const accountContactId = firstApp.contactId;
    expect(accountContactId).toBeDefined();
    const rotationRole = state.roles.find(
      (row) =>
        row.contactId === accountContactId &&
        row.role === 'junior_commander' &&
        row.source === 'backfill'
    );
    expect(rotationRole).toBeDefined();
    const juniorCommanderContact = state.contacts.find((row) => row._id === accountContactId);
    expect(juniorCommanderContact?.stage).toBe('junior_commander');

    // Name and phone match between two distinct contacts: both directions, both reasons.
    const namePhonePair = state.suggestions.filter(
      (row) =>
        row.reasons.includes('name') &&
        row.reasons.includes('phone') &&
        [row.contactId, row.matchedContactId].every(
          (id) => id === firstApp.contactId || id === signedOutApp.contactId
        )
    );
    expect(namePhonePair).toHaveLength(2);

    // Email match between the two pre-existing contacts: both directions.
    const emailPair = state.suggestions.filter((row) => row.reasons.includes('email'));
    expect(emailPair).toHaveLength(2);

    // Suggestions never merge or auto-link a contact.
    expect(state.contacts.every((row) => row.status !== 'merged')).toBe(true);
    expect(state.contacts.filter((row) => row.userId !== undefined)).toHaveLength(1);
  });

  test('a second run changes no contact, member ID or suggestion', async () => {
    await seedBackfillRows();
    await runBackfill(undefined);

    const firstRun = await t.run(async (ctx) => {
      const contacts = await ctx.db.query('contacts').collect();
      const suggestions = await ctx.db.query('contactDuplicateSuggestions').collect();
      const roles = await ctx.db.query('contactRoles').collect();
      const history = await ctx.db.query('contactRotationHistory').collect();
      return { contacts, suggestions, roles, history };
    });

    await runBackfill(null);

    const secondRun = await t.run(async (ctx) => {
      const contacts = await ctx.db.query('contacts').collect();
      const suggestions = await ctx.db.query('contactDuplicateSuggestions').collect();
      const roles = await ctx.db.query('contactRoles').collect();
      const history = await ctx.db.query('contactRotationHistory').collect();
      return { contacts, suggestions, roles, history };
    });
    expect(secondRun.contacts.map((row) => row.memberId).sort()).toEqual(
      firstRun.contacts.map((row) => row.memberId).sort()
    );
    expect(secondRun.suggestions).toHaveLength(firstRun.suggestions.length);
    expect(secondRun.suggestions).toHaveLength(4);
    expect(secondRun.roles).toHaveLength(firstRun.roles.length);
    expect(secondRun.history).toHaveLength(firstRun.history.length);
    expect(secondRun.history).toHaveLength(3);

    const report = await readReport();
    expect(report.contactsTotal).toBe(6);
    expect(report.memberIdHighWater).toBe(6);
    expect(report.pendingCandidates).toBe(0);
    expect(report.pendingApplications).toBe(0);
    expect(report.pendingParticipants).toBe(0);
  });

  test('every contact backfill step is part of the deploy series', async () => {
    // The deploy runs these steps through `migrations.runAll`. This guard fails when a step
    // leaves the deploy series and the standalone runner keeps it.
    const status = await t.query(internal.migrations.getRunAllStatus, {});
    const deploySteps = new Set(status.pending);
    const contactSteps = [
      internal.directory.backfill.backfillCandidateContacts,
      internal.directory.backfill.backfillApplicationContacts,
      internal.directory.backfill.backfillParticipantContacts,
      internal.directory.backfill.backfillReviewFormContacts,
      internal.directory.backfill.backfillDuplicateSuggestions,
    ];
    for (const step of contactSteps) {
      expect(deploySteps.has(getFunctionName(step))).toBe(true);
    }
  });
});
