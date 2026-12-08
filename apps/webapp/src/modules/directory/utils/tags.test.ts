import { describe, expect, it } from 'vitest';

import {
  activeBatchYears,
  batchYearsFromTags,
  formatTagNamespace,
  groupTagsByNamespace,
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
