import { runToCompletion } from '@convex-dev/migrations';
import { getFunctionName } from 'convex/server';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { createReferenceTestConvex, runSeedSeries } from '../test-utils/referenceData';
import { components, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';

const WRITES_ENV = 'JCEP_REFERENCE_WRITES_ENABLED';

afterEach(() => {
  delete process.env[WRITES_ENV];
});

type TestConvex = ReturnType<typeof createReferenceTestConvex>;

/**
 * The deploy order: the thirteen older steps, then the seven backfill steps and the two tag steps.
 * The directory and candidate steps run in the order the design fixes, not the runner order.
 */
const EXPECTED_STEP_NAMES = [
  'migrations:unsetSessionExpiration',
  'migrations:setUserAccessLevelDefault',
  'migrations:backfillUserRoleNames',
  'migrations:stripManagerRoleNames',
  'migrations:backfillSessionActivity',
  'migrations:backfillReviewFormRotationNumber',
  'migrations:verifyReviewFormRotationNumber',
  'migrations:clearMisassignedBuddyOnReviewForms',
  'migrations:seedCandidates',
  'migrations:seedAgeGroupOptions',
  'migrations:seedProgrammeSchedule',
  'migrations:seedReviewQuestionBanks',
  'migrations:seedProgrammeContent',
  'directory/backfill:backfillCandidateContacts',
  'candidates/backfill:backfillCandidateMemberships',
  'candidates/backfill:convertCandidateBatches',
  'directory/backfill:backfillApplicationContacts',
  'directory/backfill:backfillParticipantContacts',
  'directory/backfill:backfillReviewFormContacts',
  'directory/backfill:backfillDuplicateSuggestions',
  'candidates/backfill:backfillCandidateRoles',
  'candidates/backfill:backfillCandidateTags',
];

interface LegacyDeployment {
  preLinkedContactId: Id<'contacts'>;
  commanderContactId: Id<'contacts'>;
  formApplicationId: Id<'jcepApplications'>;
  duplicateApplicationId: Id<'jcepApplications'>;
}

/**
 * A deployment that ran the candidate seed before the identity and contact steps existed:
 * 32 frozen rows, four legacy birth-year catalogue rows, one deleted row, one pre-linked row,
 * two signed-out applications that share a name and phone, one participant with an application,
 * one participant without one, and one review form whose buddy is a commander contact.
 */
async function seedLegacyDeployment(t: TestConvex): Promise<LegacyDeployment> {
  await t.mutation(internal.migrations.ensureReferenceSeedAnchor, {});
  await t.run(async (ctx) => {
    await runToCompletion(ctx, components.migrations, internal.migrations.seedCandidates);
  });

  return await t.run(async (ctx) => {
    const now = Date.now();
    const userId = await ctx.db.insert('users', {
      type: 'full',
      name: 'Rotation Owner',
      email: 'owner@example.com',
      accessLevel: 'user',
    });

    await ctx.db.insert('contactMemberIdCounter', { key: 'member', lastIssued: 2 });
    const preLinkedContactId = await ctx.db.insert('contacts', {
      memberId: 'M00001',
      displayName: 'Tan Tian Sheng',
      nameKey: 'tan tian sheng',
      status: 'active',
      stage: 'candidate',
      createdAt: now,
      updatedAt: now,
    });
    const commanderContactId = await ctx.db.insert('contacts', {
      memberId: 'M00002',
      displayName: 'Commander One',
      nameKey: 'commander one',
      status: 'active',
      stage: 'commander',
      createdAt: now,
      updatedAt: now,
    });

    const deletedRow = await ctx.db
      .query('programmeCandidates')
      .withIndex('by_candidate_id', (q) => q.eq('candidateId', 'cand-012'))
      .first();
    if (deletedRow === null) throw new Error('Legacy fixture row missing: cand-012');
    await ctx.db.patch('programmeCandidates', deletedRow._id, { deleted: true });

    const linkedRow = await ctx.db
      .query('programmeCandidates')
      .withIndex('by_candidate_id', (q) => q.eq('candidateId', 'cand-013'))
      .first();
    if (linkedRow === null) throw new Error('Legacy fixture row missing: cand-013');
    await ctx.db.patch('programmeCandidates', linkedRow._id, { contactId: preLinkedContactId });

    const legacyCatalogue: [number, number][] = [
      [2005, 13],
      [2006, 5],
      [2007, 6],
      [2008, 8],
    ];
    for (const [birthYear, activeCount] of legacyCatalogue) {
      await ctx.db.insert('programmeCandidateBatches', { birthYear, activeCount });
    }

    const baseApplication = {
      submittedAt: now,
      submissionYear: 2026,
      programmeContentGeneration: 1,
      reasonForChoice1: 'I want to serve.',
      ageGroupChoice1: 'RK' as const,
      ageGroupChoice2: null,
      reasonForChoice2: null,
      acknowledgedMottoAndPledge: true,
      contactNumber: '+65 9123 4567',
    };
    const formApplicationId = await ctx.db.insert('jcepApplications', {
      ...baseApplication,
      fullName: 'Tan Wei Ming',
    });
    const duplicateApplicationId = await ctx.db.insert('jcepApplications', {
      ...baseApplication,
      fullName: 'Tan Wei Ming',
    });

    const rotationId = await ctx.db.insert('rotations', {
      rotationYear: 2026,
      rotationQuarter: 1,
      evaluationDate: now,
      createdAt: now,
      createdBy: userId,
    });

    const participantWithApplicationId = await ctx.db.insert('rotationParticipants', {
      rotationId,
      applicationId: formApplicationId,
      fullName: 'Tan Wei Ming',
      ageGroup: 'RK',
      addedAt: now,
      addedBy: userId,
    });
    await ctx.db.insert('rotationParticipants', {
      rotationId,
      fullName: 'Unlinked Participant',
      ageGroup: 'DR',
      addedAt: now,
      addedBy: userId,
    });

    await ctx.db.insert('reviewForms', {
      schemaVersion: 1,
      buddyAccessToken: `buddy-${now}`,
      jcAccessToken: `jc-${now}`,
      tokenExpiresAt: null,
      buddyResponsesVisibleToJC: false,
      jcResponsesVisibleToBuddy: false,
      visibilityChangedAt: null,
      visibilityChangedBy: null,
      rotationYear: 2026,
      rotationNumber: 1,
      buddyUserId: null,
      buddyName: 'Commander One',
      juniorCommanderUserId: null,
      juniorCommanderName: 'Tan Wei Ming',
      ageGroup: 'RK',
      evaluationDate: now,
      rotationId,
      rotationParticipantId: participantWithApplicationId,
      nextRotationPreference: null,
      buddyEvaluation: null,
      jcReflection: null,
      jcFeedback: null,
      status: 'not_started',
      submittedAt: null,
      submittedBy: null,
      createdBy: userId,
    });

    return {
      preLinkedContactId,
      commanderContactId,
      formApplicationId,
      duplicateApplicationId,
    };
  });
}

/** Every table the series can write, read as plain documents for a deep comparison. */
async function readState(t: TestConvex) {
  return await t.run(async (ctx) => ({
    candidates: await ctx.db.query('programmeCandidates').collect(),
    memberships: await ctx.db.query('programmeCandidateMemberships').collect(),
    catalogue: await ctx.db.query('programmeCandidateBatches').collect(),
    counter: await ctx.db.query('programmeCandidateIdCounter').collect(),
    contacts: await ctx.db.query('contacts').collect(),
    memberCounter: await ctx.db.query('contactMemberIdCounter').collect(),
    roles: await ctx.db.query('contactRoles').collect(),
    history: await ctx.db.query('contactRotationHistory').collect(),
    suggestions: await ctx.db.query('contactDuplicateSuggestions').collect(),
    audit: await ctx.db.query('contactAuditEntries').collect(),
    applications: await ctx.db.query('jcepApplications').collect(),
    participants: await ctx.db.query('rotationParticipants').collect(),
    forms: await ctx.db.query('reviewForms').collect(),
  }));
}

type FinalState = Awaited<ReturnType<typeof readState>>;

/** The converted legacy deployment. Shared by the clean run and the resumed run. */
function expectConverted(state: FinalState, fixture: LegacyDeployment): void {
  const deleted = state.candidates.filter((row) => row.deleted);
  const active = state.candidates.filter((row) => !row.deleted);
  expect(state.candidates).toHaveLength(32);
  expect(deleted).toHaveLength(1);
  expect(active).toHaveLength(31);

  for (const row of active) {
    expect(row.contactId).toBeDefined();
    const open = state.memberships.filter(
      (membership) => membership.candidateRowId === row._id && membership.endedAt === undefined
    );
    expect(open).toHaveLength(1);
  }
  // The deleted row gets neither a contact nor a membership.
  expect(deleted[0]?.contactId).toBeUndefined();
  expect(state.memberships.filter((row) => row.candidateRowId === deleted[0]?._id)).toHaveLength(0);

  expect(state.counter).toEqual([]);

  // The catalogue holds batch years only.
  expect(
    state.catalogue.map((row) => row.batchYear).sort((left, right) => (left ?? 0) - (right ?? 0))
  ).toEqual([2024, 2025, 2026, 2027]);
  for (const row of state.catalogue) {
    expect(row.birthYear).toBeUndefined();
    expect(row.activeCount).toBeUndefined();
  }

  // Every application is linked, and the two signed-out applications keep their own contacts.
  for (const application of state.applications) expect(application.contactId).toBeDefined();
  const formContact = state.applications.find(
    (row) => row._id === fixture.formApplicationId
  )?.contactId;
  const duplicateContact = state.applications.find(
    (row) => row._id === fixture.duplicateApplicationId
  )?.contactId;
  if (formContact === undefined || duplicateContact === undefined) {
    throw new Error('Expected both signed-out applications to have a contact');
  }
  expect(formContact).not.toEqual(duplicateContact);

  // A hint pair exists between the two contacts the application step created.
  const openPairs = state.suggestions.filter((row) => row.status === 'open');
  const linked = openPairs.some(
    (row) =>
      (row.contactId === formContact && row.matchedContactId === duplicateContact) ||
      (row.contactId === duplicateContact && row.matchedContactId === formContact)
  );
  expect(linked).toBe(true);

  // The participant with an application links to that application contact; the other stays pending.
  const withApplication = state.participants.find(
    (row) => row.applicationId === fixture.formApplicationId
  );
  const withoutApplication = state.participants.find((row) => row.applicationId === undefined);
  expect(withApplication?.contactId).toEqual(formContact);
  expect(withoutApplication?.contactId).toBeUndefined();

  // The form resolves the Junior Commander from the participant and the buddy from the commander.
  expect(state.forms).toHaveLength(1);
  expect(state.forms[0]?.juniorCommanderContactId).toEqual(formContact);
  expect(state.forms[0]?.buddyContactId).toEqual(fixture.commanderContactId);
}

/** Drive a standalone runner and drain the batches the component schedules. */
async function runContactSeries(t: TestConvex): Promise<void> {
  vi.useFakeTimers();
  try {
    await t.mutation(internal.directory.backfill.runContactBackfill, {});
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
  }
}

async function runIdentitySeries(t: TestConvex): Promise<void> {
  vi.useFakeTimers();
  try {
    await t.mutation(internal.candidates.backfill.runCandidateIdentityMigration, {});
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
  }
}

describe('deploy migration series', () => {
  test('reports every step pending in order before any run', async () => {
    const t = createReferenceTestConvex();
    const status = await t.query(internal.migrations.getRunAllStatus, {});
    expect(status.state).toBe('idle');
    expect(status.failed).toEqual([]);
    expect(status.pending).toEqual(EXPECTED_STEP_NAMES);
  });

  test('converts a legacy deployment in one series and changes nothing on a rerun', async () => {
    const t = createReferenceTestConvex();
    const fixture = await seedLegacyDeployment(t);

    await runSeedSeries(t);

    const status = await t.query(internal.migrations.getRunAllStatus, {});
    expect(status.state).toBe('done');
    expect(status.pending).toEqual([]);
    expect(status.failed).toEqual([]);

    const first = await readState(t);
    expectConverted(first, fixture);

    const report = await t.action(internal.directory.backfill.report, {});
    expect(report.pendingCandidates).toBe(0);
    expect(report.pendingApplications).toBe(0);
    expect(report.pendingParticipants).toBe(1);
    expect(report.openDuplicateSuggestions).toBeGreaterThan(0);

    await runSeedSeries(t);
    expect(await readState(t)).toEqual(first);
  });

  test('halts on a failed step, reports it, and finishes after the cause is fixed', async () => {
    const t = createReferenceTestConvex();
    const fixture = await seedLegacyDeployment(t);
    await t.run(async (ctx) => {
      await ctx.db.insert('programmeCandidates', {
        candidateId: 'cand-legacy-bad',
        fullName: 'Malformed Legacy Row',
        birthYear: 1899,
        revision: 1,
        deleted: false,
      });
    });

    await runSeedSeries(t);

    const stopped = await t.query(internal.migrations.getRunAllStatus, {});
    expect(stopped.state).toBe('failed');
    expect(stopped.failed).toHaveLength(1);
    expect(stopped.failed[0]?.name).toBe(
      getFunctionName(internal.directory.backfill.backfillCandidateContacts)
    );
    expect(stopped.failed[0]?.error).toContain('Birth year is not valid');
    // The twelve older steps finished, so the backfill order is proven from the run itself.
    const seeds = await t.query(internal.migrations.getReferenceSeedStatus, {});
    expect(seeds.pending).toEqual([]);
    expect(seeds.failed).toEqual([]);

    // Nothing after the failed step ran: no contact, no membership, no suggestion.
    const halted = await readState(t);
    expect(halted.contacts).toHaveLength(2);
    expect(halted.memberships).toHaveLength(0);
    expect(halted.roles).toHaveLength(0);
    expect(halted.suggestions).toHaveLength(0);
    expect(
      halted.candidates.filter((row) => !row.deleted && row.contactId === undefined)
    ).toHaveLength(31);

    // Fix the cause. No reset, no cleared state.
    await t.run(async (ctx) => {
      const rows = await ctx.db
        .query('programmeCandidates')
        .withIndex('by_candidate_id', (q) => q.eq('candidateId', 'cand-legacy-bad'))
        .collect();
      for (const row of rows) await ctx.db.delete('programmeCandidates', row._id);
    });

    await runSeedSeries(t);

    const resumed = await t.query(internal.migrations.getRunAllStatus, {});
    expect(resumed.state).toBe('done');
    expect(resumed.pending).toEqual([]);
    expect(resumed.failed).toEqual([]);
    expectConverted(await readState(t), fixture);
  });

  test('accepts any legacy candidate id without a pattern', async () => {
    const t = createReferenceTestConvex();
    await seedLegacyDeployment(t);
    const legacyIds = ['cand-40', 'cand-0040', 'LEGACY-0001'];
    await t.run(async (ctx) => {
      for (const candidateId of legacyIds) {
        await ctx.db.insert('programmeCandidates', {
          candidateId,
          fullName: `Legacy ${candidateId}`,
          birthYear: 2006,
          revision: 1,
          deleted: false,
        });
      }
    });

    await runSeedSeries(t);

    const status = await t.query(internal.migrations.getRunAllStatus, {});
    expect(status.state).toBe('done');
    expect(status.pending).toEqual([]);
    expect(status.failed).toEqual([]);
    const state = await readState(t);
    expect(state.candidates).toHaveLength(35);
    expect(state.counter).toEqual([]);
    for (const candidateId of legacyIds) {
      const row = state.candidates.find((candidate) => candidate.candidateId === candidateId);
      expect(row?.contactId).toBeDefined();
      const roles = state.roles.filter(
        (role) => role.contactId === row?.contactId && role.role === 'candidate'
      );
      expect(roles.every((role) => role.endedAt === undefined)).toBe(true);
      expect(roles.map((role) => role.sourceRef)).toEqual([candidateId]);
    }
  });

  test('the standalone runners are no-ops after the deploy series', async () => {
    const t = createReferenceTestConvex();
    const fixture = await seedLegacyDeployment(t);
    await runSeedSeries(t);
    const first = await readState(t);

    await runContactSeries(t);
    await runIdentitySeries(t);

    expect(await readState(t)).toEqual(first);
    expectConverted(first, fixture);
  });
});
