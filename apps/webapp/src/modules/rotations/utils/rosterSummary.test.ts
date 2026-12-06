import { describe, expect, it } from 'vitest';

import type { ContactOnlyParticipant, RosterApplicant, RosterSummaryInput } from '../types';
import { canDeleteRotation, countRotationParticipants } from './rosterSummary';

const unplaced: RosterApplicant = {
  applicationId: 'a1' as never,
  contactId: 'c1' as never,
  memberId: 'M00012',
  fullName: 'Alice Tan',
  contactNumber: '91234567',
  ageGroupChoice1: 'RK',
  submissionYear: 2026,
  submittedAt: 1000,
  placement: null,
};

const applicationPlaced: RosterApplicant = {
  ...unplaced,
  applicationId: 'a2' as never,
  fullName: 'Bernard Lim',
  placement: { participantId: 'p1' as never, ageGroup: 'RK', source: 'application' },
};

const directoryPlaced: RosterApplicant = {
  ...unplaced,
  applicationId: 'a3' as never,
  fullName: 'Chloe Ng',
  placement: { participantId: 'p2' as never, ageGroup: 'DR', source: 'contact' },
};

const contactOnly: ContactOnlyParticipant = {
  participantId: 'p3' as never,
  contactId: 'c3' as never,
  memberId: 'M00034',
  fullName: 'Daniel Raj',
  ageGroup: 'AR',
};

function roster(overrides: Partial<RosterSummaryInput> = {}): RosterSummaryInput {
  return {
    applicants: [],
    contactOnlyParticipants: [],
    reviewFormCount: 0,
    ...overrides,
  };
}

describe('countRotationParticipants', () => {
  it('counts an application placement', () => {
    expect(countRotationParticipants(roster({ applicants: [applicationPlaced] }))).toBe(1);
  });

  it('counts a directory placement shown on an applicant row', () => {
    expect(countRotationParticipants(roster({ applicants: [directoryPlaced] }))).toBe(1);
  });

  it('counts a contact-only participant', () => {
    expect(countRotationParticipants(roster({ contactOnlyParticipants: [contactOnly] }))).toBe(1);
  });

  it('ignores an unplaced applicant row and sums the placed rows', () => {
    expect(
      countRotationParticipants(
        roster({
          applicants: [unplaced, applicationPlaced, directoryPlaced],
          contactOnlyParticipants: [contactOnly],
        })
      )
    ).toBe(3);
  });
});

describe('canDeleteRotation', () => {
  it('blocks a delete while a participant remains', () => {
    expect(canDeleteRotation(roster({ contactOnlyParticipants: [contactOnly] }))).toBe(false);
  });

  it('blocks a delete while a review form remains', () => {
    expect(canDeleteRotation(roster({ reviewFormCount: 1 }))).toBe(false);
  });

  it('allows a delete when the rotation is empty', () => {
    expect(canDeleteRotation(roster())).toBe(true);
  });
});
