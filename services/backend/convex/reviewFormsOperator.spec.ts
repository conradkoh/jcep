import type { SessionId } from 'convex-helpers/server/sessions';
import { describe, expect, test } from 'vitest';

import { loginAs } from '../test-utils/auth';
import { t } from '../test.setup';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';

/** Each application needs its own contact number. */
let applicantCounter = 0;
async function submitApplicant(fullName: string): Promise<Id<'jcepApplications'>> {
  applicantCounter += 1;
  const { applicationId } = await t.mutation(api.jcepApplications.submitApplication, {
    fullName,
    contactNumber: `8200${String(applicantCounter).padStart(4, '0')}`,
    ageGroupChoice1: 'RK',
    reasonForChoice1: 'Test',
    acknowledgedMottoAndPledge: true,
  });
  return applicationId;
}

/** Create a rotation and one participant on it. Returns the ids the operator endpoints need. */
async function seedParticipant(
  sessionId: SessionId,
  input: {
    year: number;
    slot: number;
    name: string;
    ageGroup: 'RK' | 'DR' | 'AR' | 'ER';
    evaluationDate: number;
  }
) {
  const applicationId = await submitApplicant(input.name);
  const existing = await t.run((ctx) =>
    ctx.db
      .query('rotations')
      .withIndex('by_year_quarter', (q) =>
        q.eq('rotationYear', input.year).eq('rotationQuarter', input.slot)
      )
      .first()
  );
  const rotationId =
    existing?._id ??
    (
      await t.mutation(api.rotations.createRotation, {
        sessionId,
        rotationYear: input.year,
        rotationQuarter: input.slot,
        evaluationDate: input.evaluationDate,
        label: 'Synthetic test rotation',
      })
    ).rotationId;
  const { participantId } = await t.mutation(api.rotations.addParticipant, {
    sessionId,
    rotationId,
    applicationId,
    ageGroup: input.ageGroup,
  });
  return { rotationId, participantId };
}

/** Create a commander contact. Returns the member ID the create command now requires. */
async function createCommander(sessionId: SessionId, displayName: string): Promise<string> {
  const { memberId } = await t.mutation(api.directory.contacts.createContact, {
    sessionId,
    displayName,
    asCommander: true,
  });
  return memberId;
}

/** Read a contact's member ID, or null when the link is absent. */
async function memberIdFor(contactId: Id<'contacts'> | undefined): Promise<string | null> {
  if (contactId === undefined) return null;
  const contact = await t.run((ctx) => ctx.db.get('contacts', contactId));
  return contact?.memberId ?? null;
}

/** Walk every page with one item each. Returns the ids in page order. */ async function collectIdsOnePerPage(
  sessionId: SessionId,
  year: number
): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null = null;
  for (;;) {
    const page: { items: { id: string }[]; nextCursor: string | null } = await t.query(
      api.reviewForms.listForOperator,
      { sessionId, year, paginationOpts: { numItems: 1, cursor } }
    );
    ids.push(...page.items.map((item) => item.id));
    if (page.nextCursor === null) return ids;
    cursor = page.nextCursor;
  }
}

const operatorPage = (numItems = 50) => ({ numItems, cursor: null });

describe('operator review forms', () => {
  test('createForOperator derives the form from the participant and rotation', async () => {
    const evaluationDate = Date.UTC(2060, 4, 1);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { rotationId, participantId } = await seedParticipant(sessionId, {
      year: 2060,
      slot: 2,
      name: 'Derived Junior',
      ageGroup: 'DR',
      evaluationDate,
    });
    const buddyMemberId = await createCommander(sessionId, '  Buddy Name  ');

    const created = await t.mutation(api.reviewForms.createForOperator, {
      sessionId,
      participantId,
      buddyContact: buddyMemberId,
    });
    const participant = await t.run((ctx) => ctx.db.get('rotationParticipants', participantId));
    const juniorCommanderMemberId = await memberIdFor(participant?.contactId);
    expect(created).toEqual({
      formId: created.formId,
      juniorCommanderMemberId,
      buddyMemberId,
    });

    const form = await t.query(api.reviewForms.getForOperator, { sessionId, id: created.formId });
    expect(form).toEqual({
      id: created.formId,
      year: 2060,
      rotationNumber: 2,
      rotationId,
      participantId,
      buddyName: 'Buddy Name',
      juniorCommanderName: 'Derived Junior',
      juniorCommanderMemberId,
      buddyMemberId,
      ageGroup: 'DR',
      evaluationDate,
      status: 'not_started',
    });
  });

  test('createForOperator never returns or reads back the access tokens', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { participantId } = await seedParticipant(sessionId, {
      year: 2061,
      slot: 1,
      name: 'Token Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2061, 0, 1),
    });
    const buddyContact = await createCommander(sessionId, 'Token Buddy');

    const created = await t.mutation(api.reviewForms.createForOperator, {
      sessionId,
      participantId,
      buddyContact,
    });
    const stored = await t.run((ctx) => ctx.db.get('reviewForms', created.formId));
    expect(stored?.buddyAccessToken).toEqual(expect.any(String));
    expect(stored?.jcAccessToken).toEqual(expect.any(String));

    const form = await t.query(api.reviewForms.getForOperator, { sessionId, id: created.formId });
    const page = await t.query(api.reviewForms.listForOperator, {
      sessionId,
      year: 2061,
      paginationOpts: operatorPage(),
    });
    const serialised = JSON.stringify({ created, form, page });
    expect(serialised).not.toContain(stored?.buddyAccessToken ?? '');
    expect(serialised).not.toContain(stored?.jcAccessToken ?? '');
  });

  test('createForOperator refuses a second active form for the same participant', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { participantId } = await seedParticipant(sessionId, {
      year: 2062,
      slot: 1,
      name: 'Duplicate Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2062, 0, 1),
    });
    const buddyContact = await createCommander(sessionId, 'First Buddy');
    await t.mutation(api.reviewForms.createForOperator, {
      sessionId,
      participantId,
      buddyContact,
    });

    await expect(
      t.mutation(api.reviewForms.createForOperator, {
        sessionId,
        participantId,
        buddyContact,
      })
    ).rejects.toMatchObject({ data: { code: 'REFERENCE_IN_USE' } });
  });

  test('createForOperator refuses a missing or non-commander buddy contact with INVALID_INPUT', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { participantId } = await seedParticipant(sessionId, {
      year: 2063,
      slot: 1,
      name: 'Blank Buddy Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2063, 0, 1),
    });
    const nonCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Not A Commander',
    });

    await expect(
      t.mutation(api.reviewForms.createForOperator, {
        sessionId,
        participantId,
        buddyContact: nonCommander.memberId,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    await expect(
      t.mutation(api.reviewForms.createForOperator, {
        sessionId,
        participantId,
        buddyContact: 'M99999',
      })
    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND' } });
  });

  test('list applies filters before paging and keeps archived forms out of the list', async () => {
    const year = 2064;
    const evaluationDate = Date.UTC(2064, 0, 1);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const first = await seedParticipant(sessionId, {
      year,
      slot: 1,
      name: 'List First',
      ageGroup: 'RK',
      evaluationDate,
    });
    const second = await seedParticipant(sessionId, {
      year,
      slot: 1,
      name: 'List Second',
      ageGroup: 'RK',
      evaluationDate,
    });
    const third = await seedParticipant(sessionId, {
      year,
      slot: 2,
      name: 'List Third',
      ageGroup: 'DR',
      evaluationDate,
    });
    const firstForm = await t.mutation(api.reviewForms.createForOperator, {
      sessionId,
      participantId: first.participantId,
      buddyContact: await createCommander(sessionId, 'List Buddy One'),
    });
    const archivedForm = await t.mutation(api.reviewForms.createForOperator, {
      sessionId,
      participantId: second.participantId,
      buddyContact: await createCommander(sessionId, 'List Buddy Two'),
    });
    const thirdForm = await t.mutation(api.reviewForms.createForOperator, {
      sessionId,
      participantId: third.participantId,
      buddyContact: await createCommander(sessionId, 'List Buddy Three'),
    });
    await t.mutation(api.reviewForms.archiveReviewForm, {
      sessionId,
      formId: archivedForm.formId,
    });

    const yearOnly = await t.query(api.reviewForms.listForOperator, {
      sessionId,
      year,
      paginationOpts: operatorPage(),
    });
    expect(yearOnly.items.map((item) => item.id)).toEqual([thirdForm.formId, firstForm.formId]);
    expect(yearOnly.nextCursor).toBeNull();

    const slotOne = await t.query(api.reviewForms.listForOperator, {
      sessionId,
      year,
      rotationNumber: 1,
      paginationOpts: operatorPage(),
    });
    expect(slotOne.items.map((item) => item.id)).toEqual([firstForm.formId]);

    const notStarted = await t.query(api.reviewForms.listForOperator, {
      sessionId,
      year,
      status: 'not_started',
      paginationOpts: operatorPage(),
    });
    expect(notStarted.items.map((item) => item.id)).toEqual([thirdForm.formId, firstForm.formId]);

    const submittedNowhere = await t.query(api.reviewForms.listForOperator, {
      sessionId,
      year,
      rotationNumber: 1,
      status: 'submitted',
      paginationOpts: operatorPage(),
    });
    expect(submittedNowhere.items).toEqual([]);

    // One item per page: the cursor walks the full active list without repeats.
    const seen = await collectIdsOnePerPage(sessionId, year);
    expect(seen).toEqual([thirdForm.formId, firstForm.formId]);
  });

  test('list refuses a rotation number outside one to four', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    await expect(
      t.query(api.reviewForms.listForOperator, {
        sessionId,
        year: 2065,
        rotationNumber: 5,
        paginationOpts: operatorPage(),
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
  });

  test('getForOperator returns archived forms and null for a malformed id', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { participantId } = await seedParticipant(sessionId, {
      year: 2066,
      slot: 1,
      name: 'Archived Read',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2066, 0, 1),
    });
    const { formId } = await t.mutation(api.reviewForms.createForOperator, {
      sessionId,
      participantId,
      buddyContact: await createCommander(sessionId, 'Archived Buddy'),
    });
    await t.mutation(api.reviewForms.archiveReviewForm, { sessionId, formId });

    const archived = await t.query(api.reviewForms.getForOperator, { sessionId, id: formId });
    expect(archived?.id).toBe(formId);
    const malformed = await t.query(api.reviewForms.getForOperator, {
      sessionId,
      id: 'not-a-form-id',
    });
    expect(malformed).toBeNull();
  });

  test('updateParticularsForOperator links a contact, snapshots its name and keeps omitted fields', async () => {
    const evaluationDate = Date.UTC(2067, 0, 1);
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { participantId } = await seedParticipant(sessionId, {
      year: 2067,
      slot: 1,
      name: 'Update Junior',
      ageGroup: 'AR',
      evaluationDate,
    });
    const { formId } = await t.mutation(api.reviewForms.createForOperator, {
      sessionId,
      participantId,
      buddyContact: await createCommander(sessionId, 'Old Buddy'),
    });
    const newBuddy = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: '  New Buddy  ',
      asCommander: true,
    });

    const result = await t.mutation(api.reviewForms.updateParticularsForOperator, {
      sessionId,
      formId,
      buddyContact: newBuddy.memberId,
    });
    expect(result).toEqual({ formId });

    const form = await t.query(api.reviewForms.getForOperator, { sessionId, id: formId });
    expect(form?.buddyName).toBe('New Buddy');
    expect(form?.buddyMemberId).toBe(newBuddy.memberId);
    expect(form?.juniorCommanderName).toBe('Update Junior');
    expect(form?.ageGroup).toBe('AR');
    expect(form?.evaluationDate).toBe(evaluationDate);
  });

  test('updateParticularsForOperator links an active contact_only Junior Commander', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { participantId } = await seedParticipant(sessionId, {
      year: 2071,
      slot: 1,
      name: 'Plain JC Old',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2071, 0, 1),
    });
    const { formId } = await t.mutation(api.reviewForms.createForOperator, {
      sessionId,
      participantId,
      buddyContact: await createCommander(sessionId, 'Plain JC Buddy'),
    });
    const plain = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Plain New JC',
    });

    await t.mutation(api.reviewForms.updateParticularsForOperator, {
      sessionId,
      formId,
      juniorCommanderContact: plain.memberId,
    });

    const stored = await t.run((ctx) => ctx.db.get('reviewForms', formId));
    expect(stored?.juniorCommanderContactId).toBe(plain.contactId);
    expect(stored?.juniorCommanderName).toBe('Plain New JC');
    expect(stored?.buddyName).toBe('Plain JC Buddy');
    const form = await t.query(api.reviewForms.getForOperator, { sessionId, id: formId });
    expect(form?.juniorCommanderMemberId).toBe(plain.memberId);
  });

  test('updateParticularsForOperator refuses an empty update and an unknown contact', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { participantId } = await seedParticipant(sessionId, {
      year: 2068,
      slot: 1,
      name: 'Empty Update Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2068, 0, 1),
    });
    const { formId } = await t.mutation(api.reviewForms.createForOperator, {
      sessionId,
      participantId,
      buddyContact: await createCommander(sessionId, 'Empty Update Buddy'),
    });

    await expect(
      t.mutation(api.reviewForms.updateParticularsForOperator, { sessionId, formId })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT' } });
    await expect(
      t.mutation(api.reviewForms.updateParticularsForOperator, {
        sessionId,
        formId,
        juniorCommanderContact: 'M99999',
      })
    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND' } });
    await expect(
      t.mutation(api.reviewForms.updateParticularsForOperator, {
        sessionId,
        formId,
        buddyContact: '   ',
      })
    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND' } });
  });

  test('updateParticularsForOperator refuses archived, merged and non-commander contacts', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { participantId } = await seedParticipant(sessionId, {
      year: 2072,
      slot: 1,
      name: 'Refusal Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2072, 0, 1),
    });
    const { formId } = await t.mutation(api.reviewForms.createForOperator, {
      sessionId,
      participantId,
      buddyContact: await createCommander(sessionId, 'Refusal Buddy'),
    });
    const before = await t.run((ctx) => ctx.db.get('reviewForms', formId));

    const archived = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Archived Commander',
      asCommander: true,
    });
    await t.mutation(api.directory.contacts.archiveContact, {
      sessionId,
      contact: archived.memberId,
    });
    const mergedSource = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Merged Commander',
      asCommander: true,
    });
    const survivor = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Merge Survivor',
    });
    await t.mutation(api.directory.merges.mergeContacts, {
      sessionId,
      source: mergedSource.memberId,
      survivor: survivor.memberId,
    });
    const nonCommander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Plain Refusal Contact',
    });

    await expect(
      t.mutation(api.reviewForms.updateParticularsForOperator, {
        sessionId,
        formId,
        buddyContact: archived.memberId,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT', message: 'Contact is archived' } });
    await expect(
      t.mutation(api.reviewForms.updateParticularsForOperator, {
        sessionId,
        formId,
        juniorCommanderContact: mergedSource.memberId,
      })
    ).rejects.toMatchObject({ data: { code: 'INVALID_INPUT', message: 'Contact was merged' } });
    await expect(
      t.mutation(api.reviewForms.updateParticularsForOperator, {
        sessionId,
        formId,
        buddyContact: nonCommander.memberId,
      })
    ).rejects.toMatchObject({
      data: { code: 'INVALID_INPUT', message: 'Buddy must be a commander contact' },
    });

    expect(await t.run((ctx) => ctx.db.get('reviewForms', formId))).toEqual(before);
  });

  test('updateParticularsForOperator audits the new and the previous contact', async () => {
    const { sessionId, userId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { participantId } = await seedParticipant(sessionId, {
      year: 2073,
      slot: 1,
      name: 'Audit Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2073, 0, 1),
    });
    const oldBuddy = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Audit Old Buddy',
      asCommander: true,
    });
    const { formId } = await t.mutation(api.reviewForms.createForOperator, {
      sessionId,
      participantId,
      buddyContact: oldBuddy.memberId,
    });
    const newBuddy = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Audit New Buddy',
      asCommander: true,
    });

    await t.mutation(api.reviewForms.updateParticularsForOperator, {
      sessionId,
      formId,
      buddyContact: newBuddy.memberId,
    });

    const auditsFor = async (contactId: Id<'contacts'>) =>
      await t.run((ctx) =>
        ctx.db
          .query('contactAuditEntries')
          .withIndex('by_contact_at', (q) => q.eq('contactId', contactId))
          .collect()
      );
    const newAudits = (await auditsFor(newBuddy.contactId)).filter(
      (row) => row.action === 'link_review_form'
    );
    const oldAudits = (await auditsFor(oldBuddy.contactId)).filter(
      (row) => row.action === 'link_review_form'
    );
    expect(newAudits).toHaveLength(1);
    expect(newAudits[0]).toMatchObject({
      relatedId: String(formId),
      actorKind: 'user',
      actorUserId: userId,
      changes: [
        {
          field: 'buddyFormLink',
          before: String(oldBuddy.contactId),
          after: String(newBuddy.contactId),
        },
      ],
    });
    expect(oldAudits).toHaveLength(1);
    expect(oldAudits[0]).toMatchObject({ relatedId: String(formId), actorUserId: userId });

    // A same-contact link keeps the link and writes no new audit row.
    await t.mutation(api.reviewForms.updateParticularsForOperator, {
      sessionId,
      formId,
      buddyContact: newBuddy.memberId,
    });
    expect(
      (await auditsFor(newBuddy.contactId)).filter((row) => row.action === 'link_review_form')
    ).toHaveLength(1);
  });

  test('updateParticularsForOperator refuses a submitted form', async () => {
    const { sessionId } = await loginAs({ roleNames: ['jcep_admin'] });
    const { participantId } = await seedParticipant(sessionId, {
      year: 2069,
      slot: 1,
      name: 'Submitted Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2069, 0, 1),
    });
    const commander = await t.mutation(api.directory.contacts.createContact, {
      sessionId,
      displayName: 'Submitted Buddy',
      asCommander: true,
    });
    const { formId } = await t.mutation(api.reviewForms.createForOperator, {
      sessionId,
      participantId,
      buddyContact: commander.memberId,
    });
    // Seed the submitted state directly: the test covers only the refusal.
    await t.run((ctx) => ctx.db.patch('reviewForms', formId, { status: 'submitted' }));

    await expect(
      t.mutation(api.reviewForms.updateParticularsForOperator, {
        sessionId,
        formId,
        buddyContact: commander.memberId,
      })
    ).rejects.toMatchObject({
      data: {
        code: 'INVALID_INPUT',
        message: expect.stringContaining('Cannot edit submitted form'),
      },
    });
  });

  test('every operator endpoint refuses a caller without reviews:manage', async () => {
    const { sessionId: adminSession } = await loginAs({ roleNames: ['jcep_admin'] });
    const { participantId } = await seedParticipant(adminSession, {
      year: 2070,
      slot: 1,
      name: 'Denied Junior',
      ageGroup: 'RK',
      evaluationDate: Date.UTC(2070, 0, 1),
    });
    const { formId } = await t.mutation(api.reviewForms.createForOperator, {
      sessionId: adminSession,
      participantId,
      buddyContact: await createCommander(adminSession, 'Denied Buddy'),
    });
    const { sessionId } = await loginAs({});

    await expect(
      t.query(api.reviewForms.listForOperator, {
        sessionId,
        year: 2070,
        paginationOpts: operatorPage(),
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.query(api.reviewForms.getForOperator, { sessionId, id: formId })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.mutation(api.reviewForms.createForOperator, {
        sessionId,
        participantId,
        buddyContact: 'M00001',
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
    await expect(
      t.mutation(api.reviewForms.updateParticularsForOperator, {
        sessionId,
        formId,
        buddyContact: 'M00001',
      })
    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });
});
