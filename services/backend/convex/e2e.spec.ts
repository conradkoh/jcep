import { convexTest, type TestConvex } from 'convex-test';
import { afterEach, expect, test, vi } from 'vitest';

import { normalizeName } from '../application/directory/contract';
import {
  E2E_DATA_EPOCH_MS,
  E2E_FORM_EPOCH_MS,
  E2E_TAG,
  type PurgeCounts,
  type PurgeE2eResult,
} from '../application/e2e';
import { modules } from '../test.setup';
import { api, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { assertPurgeComplete } from './e2e';
import schema from './schema';

type TestDb = TestConvex<typeof schema>;

const BEFORE_EPOCH = E2E_DATA_EPOCH_MS - 60_000;
const AFTER_EPOCH = E2E_DATA_EPOCH_MS + 60_000;
const BEFORE_FORM_EPOCH = E2E_FORM_EPOCH_MS - 60_000;
const AFTER_FORM_EPOCH = E2E_FORM_EPOCH_MS + 60_000;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** A fresh in-process backend, so a purge test never sees another test's rows. */
function freshDb(): TestDb {
  return convexTest(schema, modules);
}

/** An anonymous user row, enough to satisfy every `createdBy`/`mergedBy` reference. */
async function seedUser(db: TestDb): Promise<Id<'users'>> {
  return await db.run((ctx) =>
    ctx.db.insert('users', { type: 'anonymous', name: 'E2E Fixture User' })
  );
}

/** One contact row with the fields the purge reads. */
async function seedContact(
  db: TestDb,
  input: {
    memberId: string;
    displayName: string;
    createdAt: number;
    status?: 'active' | 'archived' | 'merged';
    userId?: Id<'users'>;
    mergedIntoContactId?: Id<'contacts'>;
  }
): Promise<Id<'contacts'>> {
  return await db.run((ctx) =>
    ctx.db.insert('contacts', {
      memberId: input.memberId,
      displayName: input.displayName,
      nameKey: normalizeName(input.displayName),
      status: input.status ?? 'active',
      stage: 'contact_only',
      createdAt: input.createdAt,
      updatedAt: input.createdAt,
      ...(input.userId === undefined ? {} : { userId: input.userId }),
      ...(input.mergedIntoContactId === undefined
        ? {}
        : { mergedIntoContactId: input.mergedIntoContactId }),
    })
  );
}

/** One role row, so the cascade has a row to delete on that edge. */
async function seedRole(db: TestDb, contactId: Id<'contacts'>): Promise<void> {
  await db.run((ctx) =>
    ctx.db.insert('contactRoles', {
      contactId,
      role: 'applicant',
      startedAt: AFTER_EPOCH,
      source: 'application',
    })
  );
}

/** One tag row on a contact. */
async function seedTag(
  db: TestDb,
  contactId: Id<'contacts'>,
  value: string,
  endedAt?: number
): Promise<void> {
  await db.run((ctx) =>
    ctx.db.insert('contactTags', {
      contactId,
      namespace: 'jcep_batch',
      value,
      startedAt: BEFORE_EPOCH,
      ...(endedAt === undefined ? {} : { endedAt }),
    })
  );
}

/** One audit row. `changes` carries the tag string the tag phase matches. */
async function seedAudit(
  db: TestDb,
  contactId: Id<'contacts'>,
  action: 'create' | 'tag_add' | 'tag_remove',
  tag?: string
): Promise<void> {
  await db.run((ctx) =>
    ctx.db.insert('contactAuditEntries', {
      contactId,
      action,
      actorKind: 'system',
      at: AFTER_EPOCH,
      changes:
        tag === undefined
          ? []
          : [
              {
                field: 'tag',
                before: action === 'tag_remove' ? tag : null,
                after: action === 'tag_add' ? tag : null,
              },
            ],
    })
  );
}

/** One application row linked to a contact. */
async function seedApplication(
  db: TestDb,
  contactId: Id<'contacts'>
): Promise<Id<'jcepApplications'>> {
  return await db.run((ctx) =>
    ctx.db.insert('jcepApplications', {
      submittedAt: AFTER_EPOCH,
      submissionYear: 2026,
      contactId,
      fullName: 'E2E Applicant',
      contactNumber: '91234567',
      ageGroupChoice1: 'RK',
      reasonForChoice1: 'Test',
      ageGroupChoice2: null,
      reasonForChoice2: null,
      acknowledgedMottoAndPledge: true,
    })
  );
}

/** One review form row with the required fields and the optional contact links. */
async function seedForm(
  db: TestDb,
  input: {
    createdBy: Id<'users'>;
    juniorCommanderName: string;
    buddyName?: string;
    juniorCommanderContactId?: Id<'contacts'>;
    buddyContactId?: Id<'contacts'>;
  }
): Promise<Id<'reviewForms'>> {
  return await db.run((ctx) =>
    ctx.db.insert('reviewForms', {
      schemaVersion: 1,
      buddyAccessToken: `buddy-${Math.random()}`,
      jcAccessToken: `jc-${Math.random()}`,
      tokenExpiresAt: null,
      buddyResponsesVisibleToJC: false,
      jcResponsesVisibleToBuddy: false,
      visibilityChangedAt: null,
      visibilityChangedBy: null,
      rotationYear: 2025,
      rotationNumber: 1,
      buddyUserId: null,
      buddyName: input.buddyName ?? 'Buddy Name',
      juniorCommanderUserId: null,
      juniorCommanderName: input.juniorCommanderName,
      ...(input.juniorCommanderContactId === undefined
        ? {}
        : { juniorCommanderContactId: input.juniorCommanderContactId }),
      ...(input.buddyContactId === undefined ? {} : { buddyContactId: input.buddyContactId }),
      ageGroup: 'RK',
      evaluationDate: 0,
      nextRotationPreference: null,
      buddyEvaluation: null,
      jcReflection: null,
      jcFeedback: null,
      status: 'not_started',
      submittedAt: null,
      submittedBy: null,
      createdBy: input.createdBy,
      archivedAt: null,
    })
  );
}

/** A rotation and one participant on it, both real. The purge never deletes them. */
async function seedRotation(
  db: TestDb,
  createdBy: Id<'users'>,
  contactId: Id<'contacts'>
): Promise<{ rotationId: Id<'rotations'>; participantId: Id<'rotationParticipants'> }> {
  const rotationId = await db.run((ctx) =>
    ctx.db.insert('rotations', {
      rotationYear: 2025,
      rotationQuarter: 1,
      evaluationDate: BEFORE_EPOCH,
      label: 'Real rotation',
      createdAt: BEFORE_EPOCH,
      createdBy,
    })
  );
  const participantId = await db.run((ctx) =>
    ctx.db.insert('rotationParticipants', {
      rotationId,
      contactId,
      fullName: 'E2E Participant',
      ageGroup: 'RK',
      addedAt: AFTER_EPOCH,
      addedBy: createdBy,
    })
  );
  return { rotationId, participantId };
}

/** One placed participant history row. */
async function seedHistory(
  db: TestDb,
  input: {
    contactId: Id<'contacts'>;
    rotationId: Id<'rotations'>;
    participantId: Id<'rotationParticipants'>;
    startedBy: Id<'users'>;
  }
): Promise<void> {
  await db.run((ctx) =>
    ctx.db.insert('contactRotationHistory', {
      contactId: input.contactId,
      rotationId: input.rotationId,
      participantId: input.participantId,
      rotationYear: 2025,
      rotationSlot: 1,
      ageGroup: 'RK',
      startedAt: AFTER_EPOCH,
      startedBy: input.startedBy,
    })
  );
}

/** A frozen candidate row and its membership. */
async function seedCandidate(db: TestDb, contactId: Id<'contacts'>): Promise<void> {
  const candidateRowId = await db.run((ctx) =>
    ctx.db.insert('programmeCandidates', {
      candidateId: 'cand-e2e',
      fullName: 'E2E Candidate',
      birthYear: 2012,
      revision: 1,
      deleted: false,
      contactId,
    })
  );
  await db.run((ctx) =>
    ctx.db.insert('programmeCandidateMemberships', {
      candidateRowId,
      batchYear: 2028,
      startedAt: AFTER_EPOCH,
    })
  );
}

/** A directional duplicate hint between two contacts. */
async function seedSuggestion(
  db: TestDb,
  contactId: Id<'contacts'>,
  matchedContactId: Id<'contacts'>
): Promise<void> {
  await db.run((ctx) =>
    ctx.db.insert('contactDuplicateSuggestions', {
      contactId,
      matchedContactId,
      reasons: ['name'],
      status: 'open',
      createdAt: AFTER_EPOCH,
    })
  );
}

/** A merge row with empty moves, enough for the block rules and the cascade. */
async function seedMerge(
  db: TestDb,
  input: {
    sourceContactId: Id<'contacts'>;
    survivorContactId: Id<'contacts'>;
    mergedBy: Id<'users'>;
  }
): Promise<void> {
  await db.run((ctx) =>
    ctx.db.insert('contactMerges', {
      sourceContactId: input.sourceContactId,
      survivorContactId: input.survivorContactId,
      status: 'merged',
      sourceStatusBefore: 'active',
      moved: {
        applicationIds: [],
        participantIds: [],
        historyIds: [],
        jcFormIds: [],
        buddyFormIds: [],
        candidateRowIds: [],
        roleIds: [],
      },
      mergedAt: AFTER_EPOCH,
      mergedBy: input.mergedBy,
    })
  );
}

/** The zero counter set, so a test names only the counters it expects. */
function countsOf(overrides: Partial<PurgeCounts>): PurgeCounts {
  return {
    contacts: 0,
    contactRoles: 0,
    contactTags: 0,
    contactAuditEntries: 0,
    contactDuplicateSuggestions: 0,
    contactMerges: 0,
    contactRotationHistory: 0,
    rotationParticipants: 0,
    jcepApplications: 0,
    reviewForms: 0,
    programmeCandidates: 0,
    programmeCandidateMemberships: 0,
    ...overrides,
  };
}

/** Read a row and fail with a clear message when it is gone. */
async function requireRow<Table extends 'contacts' | 'reviewForms' | 'contactTags'>(
  db: TestDb,
  table: Table,
  id: Id<Table>
) {
  const row = await db.run((ctx) => ctx.db.get(table, id));
  expect(row, `${table} ${id} must survive`).not.toBeNull();
  return row;
}

test('purgeE2eData throws FORBIDDEN when env disabled', async () => {
  const db = freshDb();
  await expect(db.action(api.e2e.purgeE2eData, { dryRun: false })).rejects.toMatchObject({
    data: { code: 'FORBIDDEN' },
  });
});

test('every internal purge page throws FORBIDDEN when env disabled', async () => {
  const db = freshDb();
  await expect(
    db.mutation(internal.e2e.purgeContactPage, { cursor: null, dryRun: true })
  ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  await expect(
    db.mutation(internal.e2e.purgeOrphanFormPage, { cursor: null, dryRun: true })
  ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  await expect(
    db.mutation(internal.e2e.purgeSuggestionPage, { cursor: null, dryRun: true })
  ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  await expect(
    db.mutation(internal.e2e.purgeTagResidue, {
      cursor: null,
      dryRun: true,
      auditedContactIds: [],
    })
  ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
});

test('purgeE2eData is a dry run by default and deletes nothing', async () => {
  vi.stubEnv('E2E_SEEDING_ENABLED', 'true');
  const db = freshDb();
  const e2eId = await seedContact(db, {
    memberId: 'M10001',
    displayName: 'E2E Dry Run',
    createdAt: AFTER_EPOCH,
  });
  const realId = await seedContact(db, {
    memberId: 'M00013',
    displayName: 'Anne Tay',
    createdAt: BEFORE_EPOCH,
  });

  const result = await db.action(api.e2e.purgeE2eData, {});

  expect(result.dryRun).toBe(true);
  expect(result.counts).toEqual(countsOf({ contacts: 1 }));
  await requireRow(db, 'contacts', e2eId);
  await requireRow(db, 'contacts', realId);
});

test('purgeE2eData deletes the e2e set and keeps the real set', async () => {
  vi.stubEnv('E2E_SEEDING_ENABLED', 'true');
  const db = freshDb();
  const user = await seedUser(db);

  // Real contact M00013 with a 2024–2027 tag, an audit, an application and a form.
  const realId = await seedContact(db, {
    memberId: 'M00013',
    displayName: 'Anne Tay',
    createdAt: BEFORE_EPOCH,
  });
  const realPeerId = await seedContact(db, {
    memberId: 'M00014',
    displayName: 'Real Peer',
    createdAt: BEFORE_EPOCH,
  });
  await seedTag(db, realId, '2027');
  await seedAudit(db, realId, 'tag_add', 'jcep_batch:2027');
  await seedApplication(db, realId);
  await seedForm(db, {
    createdBy: user,
    juniorCommanderName: 'Anne Tay',
    juniorCommanderContactId: realId,
  });
  await seedSuggestion(db, realId, realPeerId);
  await seedMerge(db, { sourceContactId: realPeerId, survivorContactId: realId, mergedBy: user });

  // Old contact with E2E in its name but before the e2e window: real, so it survives.
  const oldE2eId = await seedContact(db, {
    memberId: 'M00015',
    displayName: 'E2E Old Real',
    createdAt: BEFORE_EPOCH,
  });

  // Rest of the real baseline: a real tag with its audit, and the 2099 residue to remove.
  await seedTag(db, realId, '2099', AFTER_EPOCH);
  await seedAudit(db, realId, 'tag_add', E2E_TAG);
  await seedAudit(db, realId, 'tag_remove', E2E_TAG);

  // Two E2E contacts with one row on every contact-keyed edge.
  const alphaId = await seedContact(db, {
    memberId: 'M10001',
    displayName: 'E2E Alpha',
    createdAt: AFTER_EPOCH,
  });
  const bravoId = await seedContact(db, {
    memberId: 'M10002',
    displayName: 'E2E Bravo',
    createdAt: AFTER_EPOCH,
  });
  await seedRole(db, alphaId);
  await seedRole(db, bravoId);
  await seedTag(db, alphaId, '2028');
  // The current tag spec writes 2099 to a contact it creates; the contact cascade owns it.
  await seedTag(db, alphaId, '2099', AFTER_EPOCH);
  await seedAudit(db, alphaId, 'tag_add', E2E_TAG);
  await seedAudit(db, alphaId, 'create');
  await seedAudit(db, bravoId, 'create');
  await seedApplication(db, alphaId);
  await seedApplication(db, bravoId);
  await seedSuggestion(db, alphaId, bravoId);
  const { rotationId, participantId } = await seedRotation(db, user, alphaId);
  await seedHistory(db, { contactId: alphaId, rotationId, participantId, startedBy: user });
  await seedHistory(db, { contactId: bravoId, rotationId, participantId, startedBy: user });
  await seedCandidate(db, alphaId);
  await seedMerge(db, { sourceContactId: alphaId, survivorContactId: bravoId, mergedBy: user });
  await seedForm(db, {
    createdBy: user,
    juniorCommanderName: 'E2E Alpha',
    juniorCommanderContactId: alphaId,
  });
  await seedForm(db, {
    createdBy: user,
    juniorCommanderName: 'Real Buddy',
    buddyName: 'E2E Bravo',
    buddyContactId: bravoId,
  });
  const orphanFormId = await seedForm(db, {
    createdBy: user,
    juniorCommanderName: 'E2E Label Orphan',
  });

  // The inventory must equal the real delete: a merge row links two e2e contacts, so the
  // phase ownership rule is what stops a dry run from counting that row twice.
  const inventory = await db.action(api.e2e.purgeE2eData, {});
  const result: PurgeE2eResult = await db.action(api.e2e.purgeE2eData, { dryRun: false });

  expect(inventory.dryRun).toBe(true);
  expect(inventory.counts).toEqual(result.counts);
  expect(inventory.blocked).toEqual(result.blocked);
  expect(result.dryRun).toBe(false);
  expect(result.blocked).toEqual([]);
  expect(result.counts).toEqual(
    countsOf({
      contacts: 2,
      contactRoles: 2,
      contactTags: 3,
      contactAuditEntries: 5,
      contactDuplicateSuggestions: 1,
      contactMerges: 1,
      contactRotationHistory: 2,
      rotationParticipants: 1,
      jcepApplications: 2,
      reviewForms: 3,
      programmeCandidates: 1,
      programmeCandidateMemberships: 1,
    })
  );

  await expect(db.run((ctx) => ctx.db.get('contacts', alphaId))).resolves.toBeNull();
  await expect(db.run((ctx) => ctx.db.get('contacts', bravoId))).resolves.toBeNull();
  await expect(db.run((ctx) => ctx.db.get('reviewForms', orphanFormId))).resolves.toBeNull();
  await requireRow(db, 'contacts', realId);
  await requireRow(db, 'contacts', oldE2eId);

  const realTags = await db.run((ctx) =>
    ctx.db
      .query('contactTags')
      .withIndex('by_contact_active', (q) => q.eq('contactId', realId))
      .take(10)
  );
  expect(realTags.map((row) => row.value)).toEqual(['2027']);

  const realAudits = await db.run((ctx) =>
    ctx.db
      .query('contactAuditEntries')
      .withIndex('by_contact_at', (q) => q.eq('contactId', realId))
      .take(10)
  );
  expect(realAudits.map((row) => row.action)).toEqual(['tag_add']);

  const survivingMerges = await db.run((ctx) =>
    ctx.db
      .query('contactMerges')
      .withIndex('by_source', (q) => q.eq('sourceContactId', realPeerId))
      .take(10)
  );
  expect(survivingMerges).toHaveLength(1);
});

test('purgeE2eData blocks a linked user, a merged contact, a mixed merge and a real-linked form', async () => {
  vi.stubEnv('E2E_SEEDING_ENABLED', 'true');
  const db = freshDb();
  const user = await seedUser(db);
  const realId = await seedContact(db, {
    memberId: 'M00013',
    displayName: 'Anne Tay',
    createdAt: BEFORE_EPOCH,
  });

  const linkedId = await seedContact(db, {
    memberId: 'M10001',
    displayName: 'E2E Linked',
    createdAt: AFTER_EPOCH,
    userId: user,
  });
  const mergedId = await seedContact(db, {
    memberId: 'M10002',
    displayName: 'E2E Merged',
    createdAt: AFTER_EPOCH,
    status: 'merged',
    mergedIntoContactId: realId,
  });
  const mixedId = await seedContact(db, {
    memberId: 'M10003',
    displayName: 'E2E Mixed',
    createdAt: AFTER_EPOCH,
  });
  await seedMerge(db, { sourceContactId: mixedId, survivorContactId: realId, mergedBy: user });
  const blockedFormId = await seedForm(db, {
    createdBy: user,
    juniorCommanderName: 'E2E Real Link',
    juniorCommanderContactId: realId,
  });

  const result = await db.action(api.e2e.purgeE2eData, { dryRun: false });

  expect(result.counts).toEqual(countsOf({}));
  expect(result.blocked).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ table: 'contacts', id: linkedId, reason: 'linked_user' }),
      expect.objectContaining({ table: 'contacts', id: mergedId, reason: 'merged' }),
      expect.objectContaining({ table: 'contacts', id: mixedId, reason: 'mixed_merge' }),
      expect.objectContaining({
        table: 'reviewForms',
        id: blockedFormId,
        reason: 'linked_real_contact',
      }),
    ])
  );
  expect(result.blocked).toHaveLength(4);
  await requireRow(db, 'contacts', linkedId);
  await requireRow(db, 'contacts', mergedId);
  await requireRow(db, 'contacts', mixedId);
  await requireRow(db, 'reviewForms', blockedFormId);
});

test('purgeE2eData is idempotent', async () => {
  vi.stubEnv('E2E_SEEDING_ENABLED', 'true');
  const db = freshDb();
  const contactId = await seedContact(db, {
    memberId: 'M10001',
    displayName: 'E2E Repeat',
    createdAt: AFTER_EPOCH,
  });
  await seedRole(db, contactId);

  const first = await db.action(api.e2e.purgeE2eData, { dryRun: false });
  expect(first.counts).toEqual(countsOf({ contacts: 1, contactRoles: 1 }));

  const second = await db.action(api.e2e.purgeE2eData, { dryRun: false });
  expect(second.counts).toEqual(countsOf({}));
  expect(second.blocked).toEqual([]);
});

test('purgeE2eData pages across more than one batch', async () => {
  vi.stubEnv('E2E_SEEDING_ENABLED', 'true');
  const db = freshDb();
  for (let index = 0; index < 60; index += 1) {
    await seedContact(db, {
      memberId: `M2${String(index).padStart(4, '0')}`,
      displayName: `E2E Page ${index}`,
      createdAt: AFTER_EPOCH,
    });
  }

  const result = await db.action(api.e2e.purgeE2eData, { dryRun: false });

  expect(result.counts.contacts).toBe(60);
  expect(result.batches).toBeGreaterThan(1);
  const remaining = await db.run((ctx) => ctx.db.query('contacts').take(100));
  expect(remaining).toEqual([]);
});

test('purgeE2eData keeps a form created before the form epoch', async () => {
  vi.stubEnv('E2E_SEEDING_ENABLED', 'true');
  const db = freshDb();

  // All inserts happen under the fake clock: a contact row stamped at real time would push
  // the monotonic `_creationTime` past both form instants.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(BEFORE_FORM_EPOCH);
  const user = await seedUser(db);
  const oldFormId = await seedForm(db, {
    createdBy: user,
    juniorCommanderName: 'E2E Label Old',
  });
  vi.setSystemTime(AFTER_FORM_EPOCH);
  const newFormId = await seedForm(db, {
    createdBy: user,
    juniorCommanderName: 'E2E Label New',
  });
  vi.useRealTimers();

  const result = await db.action(api.e2e.purgeE2eData, { dryRun: false });

  expect(result.counts).toEqual(countsOf({ reviewForms: 1 }));
  await requireRow(db, 'reviewForms', oldFormId);
  await expect(db.run((ctx) => ctx.db.get('reviewForms', newFormId))).resolves.toBeNull();
});

test('purgeE2eData keeps an e2e buddy contact whose form links a real Junior Commander', async () => {
  vi.stubEnv('E2E_SEEDING_ENABLED', 'true');
  const db = freshDb();
  const user = await seedUser(db);
  const realJcId = await seedContact(db, {
    memberId: 'M00013',
    displayName: 'Anne Tay',
    createdAt: BEFORE_EPOCH,
  });
  const buddyId = await seedContact(db, {
    memberId: 'M10001',
    displayName: 'E2E Buddy',
    createdAt: AFTER_EPOCH,
  });
  const formId = await seedForm(db, {
    createdBy: user,
    juniorCommanderName: 'Anne Tay',
    juniorCommanderContactId: realJcId,
    buddyName: 'E2E Buddy',
    buddyContactId: buddyId,
  });

  const inventory = await db.action(api.e2e.purgeE2eData, {});
  const result = await db.action(api.e2e.purgeE2eData, { dryRun: false });

  expect(inventory.counts).toEqual(result.counts);
  expect(result.counts).toEqual(countsOf({}));
  expect(result.blocked).toEqual([
    expect.objectContaining({
      table: 'reviewForms',
      id: formId,
      reason: 'linked_real_contact',
    }),
  ]);
  await requireRow(db, 'contacts', buddyId);
  await requireRow(db, 'contacts', realJcId);
  await requireRow(db, 'reviewForms', formId);
});

test('purgeE2eData keeps a merge row while its blocked source survives', async () => {
  vi.stubEnv('E2E_SEEDING_ENABLED', 'true');
  const db = freshDb();
  const user = await seedUser(db);
  const survivorId = await seedContact(db, {
    memberId: 'M10002',
    displayName: 'E2E Survivor',
    createdAt: AFTER_EPOCH,
  });
  const sourceId = await seedContact(db, {
    memberId: 'M10001',
    displayName: 'E2E Source',
    createdAt: AFTER_EPOCH,
    status: 'merged',
    mergedIntoContactId: survivorId,
  });
  await seedMerge(db, {
    sourceContactId: sourceId,
    survivorContactId: survivorId,
    mergedBy: user,
  });

  const result = await db.action(api.e2e.purgeE2eData, { dryRun: false });

  expect(result.counts).toEqual(countsOf({}));
  expect(result.blocked).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ table: 'contacts', id: sourceId, reason: 'merged' }),
      expect.objectContaining({ table: 'contacts', id: survivorId, reason: 'mixed_merge' }),
    ])
  );
  expect(result.blocked).toHaveLength(2);
  const source = await requireRow(db, 'contacts', sourceId);
  expect(source?.mergedIntoContactId).toBe(survivorId);
  await requireRow(db, 'contacts', survivorId);

  const mergeRows = await db.run((ctx) =>
    ctx.db
      .query('contactMerges')
      .withIndex('by_source', (q) => q.eq('sourceContactId', sourceId))
      .take(10)
  );
  expect(mergeRows).toHaveLength(1);
});

test('purgeE2eData reports E2E_PURGE_INCOMPLETE when residue remains', () => {
  let error: unknown;
  try {
    assertPurgeComplete(countsOf({ contacts: 2, contactTags: 1 }));
  } catch (caught) {
    error = caught;
  }

  expect(error).toMatchObject({
    data: {
      code: 'E2E_PURGE_INCOMPLETE',
      message: 'e2e purge left 3 rows',
      counts: countsOf({ contacts: 2, contactTags: 1 }),
    },
  });
  expect(() => assertPurgeComplete(countsOf({}))).not.toThrow();
});

test('purgeE2eData pages the tag residue past one page', async () => {
  vi.stubEnv('E2E_SEEDING_ENABLED', 'true');
  const db = freshDb();
  for (let index = 0; index < 250; index += 1) {
    const realId = await seedContact(db, {
      memberId: `M4${String(index).padStart(4, '0')}`,
      displayName: `Real Tag Owner ${index}`,
      createdAt: BEFORE_EPOCH,
    });
    await seedTag(db, realId, '2099', AFTER_EPOCH);
    await seedAudit(db, realId, 'tag_add', E2E_TAG);
  }

  const inventory = await db.action(api.e2e.purgeE2eData, {});
  const result = await db.action(api.e2e.purgeE2eData, { dryRun: false });

  expect(inventory.counts).toEqual(result.counts);
  expect(result.counts).toEqual(countsOf({ contactTags: 250, contactAuditEntries: 250 }));
  expect(result.batches).toBeGreaterThan(3);
  const remaining = await db.run((ctx) => ctx.db.query('contactTags').take(500));
  expect(remaining).toEqual([]);
});
