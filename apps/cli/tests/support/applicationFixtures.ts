import type { FakeApplication } from './fakeBackend';

export const ACTIVE_2026_ID = 'jd7fag745s4vf4jhbsxcapk2r58k5a3x';
export const LONG_NAME_2026_ID = 'k3m9p0q2w7x1z5v8b4n6c2d9f1g3h5j7';
export const ARCHIVED_2025_ID = 'n8r4t6y1u3i5o7p9a2s4d6f8g0h2j4k6';
export const ACTIVE_2025_ID = 'q0w2e4r6t8y0u1i3o5p7a9s1d3f5g7h9';

export const ACTIVE_2026: FakeApplication = {
  _id: ACTIVE_2026_ID,
  submittedAt: Date.UTC(2026, 10, 29, 14, 5),
  submissionYear: 2026,
  fullName: 'Jane Tan',
  ageGroupChoice1: 'RK',
  ageGroupChoice2: 'DR',
  archivedAt: null,
  archivedBy: null,
  contactNumber: '+65 9123 4567',
  reasonForChoice1: 'Wants to serve younger boys',
  reasonForChoice2: null,
  acknowledgedMottoAndPledge: true,
  userId: null,
  memberId: 'M00001',
};

export const LONG_NAME_2026: FakeApplication = {
  _id: LONG_NAME_2026_ID,
  submittedAt: Date.UTC(2026, 10, 27, 9, 0),
  submissionYear: 2026,
  fullName: 'Jonathan Alexander Tan Wei Ming',
  ageGroupChoice1: 'RK',
  ageGroupChoice2: null,
  archivedAt: null,
  archivedBy: null,
  contactNumber: '+65 9876 5432',
  reasonForChoice1: 'Has been helping at camp',
  reasonForChoice2: null,
  acknowledgedMottoAndPledge: true,
  userId: null,
  memberId: 'M00002',
};

export const ARCHIVED_2025: FakeApplication = {
  _id: ARCHIVED_2025_ID,
  submittedAt: Date.UTC(2025, 11, 30, 10, 0),
  submissionYear: 2025,
  fullName: 'Siti binte Rahman',
  ageGroupChoice1: 'DR',
  ageGroupChoice2: 'AR',
  archivedAt: Date.UTC(2026, 0, 15, 11, 30),
  archivedBy: 'users_operator',
  contactNumber: '+65 8123 6789',
  reasonForChoice1: 'Enjoys outdoor activities',
  reasonForChoice2: 'Wants to lead a small group',
  acknowledgedMottoAndPledge: true,
  userId: null,
  memberId: 'M00004',
};

export const ACTIVE_2025: FakeApplication = {
  _id: ACTIVE_2025_ID,
  submittedAt: Date.UTC(2025, 10, 2, 8, 0),
  submissionYear: 2025,
  fullName: 'Tan Ah Kow',
  ageGroupChoice1: 'ER',
  ageGroupChoice2: null,
  archivedAt: null,
  archivedBy: null,
  contactNumber: '+65 9234 5678',
  reasonForChoice1: 'Grew up in Rangers',
  reasonForChoice2: null,
  acknowledgedMottoAndPledge: true,
  userId: null,
  memberId: 'M00003',
};

/** A fresh mutable copy per test, so an archive cannot leak into another case. */
export function sampleApplications(): FakeApplication[] {
  return [ACTIVE_2026, LONG_NAME_2026, ARCHIVED_2025, ACTIVE_2025].map((application) => ({
    ...application,
  }));
}
