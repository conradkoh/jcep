import { describe, expect, it } from 'vitest';

import { getAgeGroupLabel } from './useAgeGroupOptions';

const OPTIONS = [
  { code: 'RK' as const, reviewLabel: 'Ranger Kids', applicationDescription: 'Rangers Kids' },
  {
    code: 'DR' as const,
    reviewLabel: 'Discovery Rangers',
    applicationDescription: 'Discovery Rangers',
  },
];

describe('getAgeGroupLabel', () => {
  it('returns the review label by default', () => {
    expect(getAgeGroupLabel(OPTIONS, 'RK')).toBe('Ranger Kids');
  });

  it('returns the application description for the application context', () => {
    expect(getAgeGroupLabel(OPTIONS, 'RK', 'application')).toBe('Rangers Kids');
    expect(getAgeGroupLabel(OPTIONS, 'DR', 'application')).toBe('Discovery Rangers');
  });

  it('returns an empty label for a code the catalogue does not hold', () => {
    expect(getAgeGroupLabel(OPTIONS, 'ER', 'application')).toBe('');
  });
});
