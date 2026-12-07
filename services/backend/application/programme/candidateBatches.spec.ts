import { describe, expect, test } from 'vitest';

import { diffBatchYears, isBatchYear, normalizeBatchYears } from './candidateBatches';

describe('batch year bounds', () => {
  test('accepts the inclusive bounds', () => {
    expect(isBatchYear(1000)).toBe(true);
    expect(isBatchYear(9999)).toBe(true);
  });

  test.each([999, 10000, 2027.5, NaN])('rejects %s', (value) => {
    expect(isBatchYear(value)).toBe(false);
  });
});

describe('batch year normalisation', () => {
  test('deduplicates and sorts ascending', () => {
    expect(normalizeBatchYears([2028, 2027, 2028])).toEqual([2027, 2028]);
  });

  test('refuses an empty set', () => {
    expect(() => normalizeBatchYears([])).toThrow(RangeError);
  });

  test('refuses an invalid year', () => {
    expect(() => normalizeBatchYears([2027.5])).toThrow(RangeError);
  });
});

describe('batch year diffing', () => {
  test('ends a removed year and starts a new year', () => {
    expect(diffBatchYears([2027], [2028])).toEqual({ toEnd: [2027], toAdd: [2028] });
  });

  test('keeps a year that remains active', () => {
    expect(diffBatchYears([2027, 2028], [2028])).toEqual({ toEnd: [2027], toAdd: [] });
  });

  test('returns two empty arrays for identical sets', () => {
    expect(diffBatchYears([2027, 2028], [2028, 2027])).toEqual({ toEnd: [], toAdd: [] });
  });
});
