import { describe, expect, it } from 'vitest';

import type { ContactRecord } from '../types';
import { buildMergeComparison, findMergeConflicts } from './merge';

function record(overrides: Partial<ContactRecord> = {}): ContactRecord {
  return {
    contactId: 'c1' as never,
    memberId: 'M00012',
    displayName: 'Jane Tan',
    phoneDisplay: '9123 4567',
    email: null,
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

describe('findMergeConflicts', () => {
  it('blocks two different linked accounts', () => {
    const source = record({
      account: {
        userId: 'u1' as never,
        name: 'One',
        email: 'one@example.com',
      },
    });
    const survivor = record({
      account: {
        userId: 'u2' as never,
        name: 'Two',
        email: 'two@example.com',
      },
    });
    expect(findMergeConflicts(source, survivor)).toEqual([
      'Both contacts have different linked accounts.',
    ]);
  });

  it('allows two candidates and compares their batch tags', () => {
    const source = record({
      tags: [{ namespace: 'jcep_batch', value: '2027', startedAt: 1, endedAt: null }],
    });
    const survivor = record({
      tags: [{ namespace: 'jcep_batch', value: '2028', startedAt: 1, endedAt: null }],
    });
    expect(findMergeConflicts(source, survivor)).toEqual([]);
    expect(buildMergeComparison(source, survivor).find((row) => row.label === 'Tags')).toEqual({
      label: 'Tags',
      source: '2027',
      survivor: '2028',
      result: 'Union',
    });
  });

  it('blocks the same rotation', () => {
    const rotation = {
      historyId: 'h1' as never,
      rotationId: 'r1' as never,
      rotationYear: 2026,
      rotationSlot: 2,
      ageGroup: 'ER' as const,
      applicationId: null,
      startedAt: 1,
      endedAt: null,
      endReason: null,
      rotationExists: true,
    };
    expect(
      findMergeConflicts(record({ rotations: [rotation] }), record({ rotations: [rotation] }))
    ).toEqual(['Both contacts are on 2026 · Rotation 2.']);
  });

  it('blocks the same review form', () => {
    const form = {
      formId: 'f1' as never,
      rotationYear: 2026,
      rotationNumber: 1,
      status: 'not_started' as const,
      role: 'jc' as const,
      archived: false,
      juniorCommanderName: 'Jane Tan',
      buddyName: 'Dan Lim',
    };
    expect(
      findMergeConflicts(record({ reviewForms: [form] }), record({ reviewForms: [form] }))
    ).toEqual(['Both contacts are on the review form for 2026 · Rotation 1.']);
  });
});

describe('buildMergeComparison', () => {
  it('shows moved counts and the union of roles', () => {
    const source = record({
      memberId: 'M00023',
      roles: [
        { role: 'applicant', startedAt: 1, endedAt: null, source: 'application' },
        { role: 'junior_commander', startedAt: 2, endedAt: null, source: 'promotion' },
      ],
      applications: [
        {
          applicationId: 'a1' as never,
          submissionYear: 2025,
          submittedAt: 1,
          ageGroupChoice1: 'ER',
          archived: false,
        },
      ],
    });
    const survivor = record({
      roles: [{ role: 'candidate', startedAt: 1, endedAt: null, source: 'backfill' }],
      applications: [],
    });
    const rows = buildMergeComparison(source, survivor);
    expect(rows.find((row) => row.label === 'Roles')?.result).toBe('Union');
    expect(rows.find((row) => row.label === 'Applications')?.result).toBe('1 moved');
    expect(rows.find((row) => row.label === 'Rotations')?.result).toBe('0 moved');
    expect(rows.find((row) => row.label === 'Review forms')?.result).toBe('0 moved');
  });

  it('keeps the higher stage and masks the phone', () => {
    const source = record({ memberId: 'M00023', stage: 'junior_commander' });
    const survivor = record({ stage: 'applicant' });
    const rows = buildMergeComparison(source, survivor);
    expect(rows.find((row) => row.label === 'Stage')?.result).toBe('JUNIOR COMMANDER');
    const phone = rows.find((row) => row.label === 'Phone');
    expect(phone?.source).toBe('•••• 4567');
    expect(phone?.survivor).toBe('•••• 4567');
  });
});
