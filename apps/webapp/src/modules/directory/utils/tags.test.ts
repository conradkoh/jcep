import { describe, expect, it } from 'vitest';

import {
  activeBatchYears,
  batchYearsFromTags,
  formatTagNamespace,
  groupTagsByNamespace,
  isValidBatchYear,
  tagErrorMessage,
  visibleBatchYears,
} from './tags';

describe('tags', () => {
  it('reads batch years ascending', () => {
    expect(batchYearsFromTags(['jcep_batch:2028', 'jcep_batch:2027'])).toEqual(['2027', '2028']);
  });

  it('shows matched years only while a filter is active', () => {
    const tags = ['jcep_batch:2026', 'jcep_batch:2027'];
    expect(visibleBatchYears(tags, [])).toEqual(['2026', '2027']);
    expect(visibleBatchYears(tags, ['2027'])).toEqual(['2027']);
    expect(visibleBatchYears(tags, ['2025'])).toEqual([]);
  });

  it('reads active batch years from record tags', () => {
    expect(
      activeBatchYears([
        { namespace: 'jcep_batch', value: '2028', startedAt: 1, endedAt: null },
        { namespace: 'jcep_batch', value: '2027', startedAt: 1, endedAt: 2 },
        { namespace: 'jcep_batch', value: '2026', startedAt: 1, endedAt: null },
      ])
    ).toEqual(['2026', '2028']);
  });

  it('labels the registered namespace', () => {
    expect(formatTagNamespace('jcep_batch')).toBe('JCEP batch');
    expect(formatTagNamespace('other_ns')).toBe('other_ns');
  });

  it('groups active before removed and puts jcep_batch first', () => {
    const groups = groupTagsByNamespace([
      { namespace: 'jcep_batch', value: '2027', startedAt: 1, endedAt: null },
      { namespace: 'jcep_batch', value: '2026', startedAt: 1, endedAt: 2 },
      { namespace: 'other_ns', value: 'x', startedAt: 1, endedAt: null },
    ]);
    expect(groups.map((group) => group.namespace)).toEqual(['jcep_batch', 'other_ns']);
    expect(groups[0]?.active.map((tag) => tag.value)).toEqual(['2027']);
    expect(groups[0]?.removed.map((tag) => tag.value)).toEqual(['2026']);
  });
});

describe('isValidBatchYear', () => {
  it('accepts four digits from 1000 to 9999', () => {
    expect(isValidBatchYear('2029')).toBe(true);
    expect(isValidBatchYear('1000')).toBe(true);
    expect(isValidBatchYear('9999')).toBe(true);
  });

  it('refuses three digits, five digits and a year below 1000', () => {
    expect(isValidBatchYear('999')).toBe(false);
    expect(isValidBatchYear('20290')).toBe(false);
    expect(isValidBatchYear('0999')).toBe(false);
    expect(isValidBatchYear('')).toBe(false);
  });
});

describe('tagErrorMessage', () => {
  it('names the cause the backend reports', () => {
    expect(
      tagErrorMessage(new Error('{"code":"INVALID_INPUT","message":"Contact is archived"}'), 'x')
    ).toBe('Archived contacts cannot receive new tags.');
    expect(
      tagErrorMessage(new Error('{"code":"INVALID_INPUT","message":"Contact was merged"}'), 'x')
    ).toBe('This contact was merged.');
    expect(
      tagErrorMessage(new Error('{"code":"INVALID_INPUT","message":"Invalid tag"}'), 'x')
    ).toBe('Enter a four-digit year from 1000 to 9999.');
  });

  it('keeps the caller fallback for an unknown failure', () => {
    expect(tagErrorMessage(new Error('boom'), 'JCEP batch 2029 was not added.')).toBe(
      'JCEP batch 2029 was not added.'
    );
    expect(tagErrorMessage(undefined, 'JCEP batch 2029 was not added.')).toBe(
      'JCEP batch 2029 was not added.'
    );
  });
});
