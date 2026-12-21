import { describe, expect, it } from 'vitest';

import { EMPTY_DIRECTORY_FILTERS } from '../types';
import { countActiveFilters, toContactFilters } from './DirectoryFilters';

describe('toContactFilters', () => {
  it('maps every filter value and batch year to the backend filter object', () => {
    expect(
      toContactFilters(
        {
          stage: 'applicant',
          status: 'archived',
          role: 'candidate',
          applicationYear: '2026',
          rotationId: 'rotation-1',
          reviewStatus: 'submitted',
          hasAccount: 'linked',
        },
        ['2028', '2027']
      )
    ).toEqual({
      stage: 'applicant',
      status: 'archived',
      role: 'candidate',
      applicationYear: 2026,
      rotationId: 'rotation-1',
      reviewStatus: 'submitted',
      hasAccount: true,
      tags: ['jcep_batch:2028', 'jcep_batch:2027'],
    });
  });

  it('omits blank filters and maps not_linked to false', () => {
    expect(toContactFilters({ ...EMPTY_DIRECTORY_FILTERS, hasAccount: 'not_linked' })).toEqual({
      hasAccount: false,
    });
  });
});

describe('countActiveFilters', () => {
  it('counts every filter value that is not blank', () => {
    expect(countActiveFilters(EMPTY_DIRECTORY_FILTERS)).toBe(0);
    expect(
      countActiveFilters({ ...EMPTY_DIRECTORY_FILTERS, stage: 'applicant', hasAccount: 'linked' })
    ).toBe(2);
  });
});
