import { describe, expect, it } from 'vitest';

import {
  BATCH_NAMESPACE,
  BATCH_NAMESPACE_LABEL,
  batchTag,
  batchYearsOf,
  formatTag,
  isRegisteredNamespace,
  labelOfNamespace,
  normalizeBatchYearTags,
  parseTag,
} from './tags';

const invalid = [
  'jcep_batch:27',
  'jcep_batch:10000',
  'jcep_batch:',
  'role:commander',
  'JCEP_BATCH:2027',
  'jcep_batch:2027:1',
  '',
];

describe('contact tag registry', () => {
  it('parses a registered tag', () => {
    expect(parseTag('jcep_batch:2027')).toEqual({ namespace: BATCH_NAMESPACE, value: '2027' });
  });

  it('refuses malformed, unknown and invalid tags', () => {
    for (const input of invalid) {
      expect(() => parseTag(input)).toThrow(RangeError);
    }
  });

  it('formats a parsed tag', () => {
    expect(formatTag({ namespace: BATCH_NAMESPACE, value: '2027' })).toBe('jcep_batch:2027');
  });

  it('bounds a batch year', () => {
    expect(batchTag(2027)).toBe('jcep_batch:2027');
    expect(batchTag(1000)).toBe('jcep_batch:1000');
    expect(batchTag(9999)).toBe('jcep_batch:9999');
    expect(() => batchTag(27)).toThrow(RangeError);
    expect(() => batchTag(10000)).toThrow(RangeError);
    expect(() => batchTag(2027.5)).toThrow(RangeError);
  });

  it('normalises batch years ascending without duplicates', () => {
    expect(normalizeBatchYearTags([2028, 2027, 2027])).toEqual([
      'jcep_batch:2027',
      'jcep_batch:2028',
    ]);
    expect(normalizeBatchYearTags([])).toEqual([]);
    expect(() => normalizeBatchYearTags([27])).toThrow(RangeError);
  });

  it('reads batch years ignoring other namespaces and malformed values', () => {
    expect(batchYearsOf(['jcep_batch:2028', 'other:x', 'jcep_batch:2027'])).toEqual([2027, 2028]);
    expect(batchYearsOf(['jcep_batch:27', 'jcep_batch:10000'])).toEqual([]);
  });

  it('reports registered namespaces and their labels', () => {
    expect(isRegisteredNamespace(BATCH_NAMESPACE)).toBe(true);
    expect(isRegisteredNamespace('role')).toBe(false);
    expect(labelOfNamespace(BATCH_NAMESPACE)).toBe(BATCH_NAMESPACE_LABEL);
    expect(labelOfNamespace('other_ns')).toBe('other_ns');
  });
});
