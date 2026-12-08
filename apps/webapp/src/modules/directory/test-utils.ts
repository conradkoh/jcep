import type { ContactListRow, ContactRecord } from './types';

/** A complete contact record for component tests. Override only the fields a case needs. */
export function directoryRecord(overrides: Partial<ContactRecord> = {}): ContactRecord {
  return {
    contactId: 'c1' as ContactRecord['contactId'],
    memberId: 'M00012',
    displayName: 'Jane Tan',
    phoneDisplay: '9123 4567',
    email: 'jane@example.com',
    birthYear: 2001,
    status: 'active',
    stage: 'applicant',
    mergedIntoMemberId: null,
    roles: [{ role: 'applicant', startedAt: 1, endedAt: null, source: 'application' }],
    account: null,
    candidate: null,
    tags: [],
    legacyCandidateId: null,
    applications: [],
    rotations: [],
    reviewForms: [],
    latestNextRotationPreference: null,
    openDuplicates: [],
    merges: [],
    ...overrides,
  };
}

/** A complete list row for component tests. */
export function directoryRow(overrides: Partial<ContactListRow> = {}): ContactListRow {
  return {
    contactId: 'c1' as ContactListRow['contactId'],
    memberId: 'M00012',
    displayName: 'Jane Tan',
    stage: 'applicant',
    status: 'active',
    phoneLast4: '1234',
    birthYear: 2001,
    hasAccount: false,
    possibleDuplicate: false,
    tags: [],
    ...overrides,
  };
}
