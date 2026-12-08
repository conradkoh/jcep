import { describe, expect, test } from 'vitest';

import {
  classifySearchTerm,
  formatMemberId,
  MEMBER_ID_PATTERN,
  normalizeEmail,
  normalizeName,
  normalizePhone,
  phoneLast4,
  stageFromRoles,
  stageRank,
} from './contract';

describe('contact directory contract', () => {
  test('normalizes phone numbers', () => {
    expect(normalizePhone('+65 9123 4567')).toBe('91234567');
    expect(normalizePhone('9123 4567')).toBe('91234567');
    expect(normalizePhone('')).toBeNull();
    expect(normalizePhone('n/a')).toBeNull();
  });

  test('keeps only the last four phone digits', () => {
    expect(phoneLast4('91234567')).toBe('4567');
    expect(phoneLast4('123')).toBeNull();
    expect(phoneLast4(null)).toBeNull();
  });

  test('formats member IDs', () => {
    expect(formatMemberId(1)).toBe('M00001');
    expect(formatMemberId(123456)).toBe('M123456');
    expect(MEMBER_ID_PATTERN.test('M00001')).toBe(true);
    expect(MEMBER_ID_PATTERN.test('X00001')).toBe(false);
  });

  test('normalizes names and emails', () => {
    expect(normalizeName('  Tan   Wei  Ming ')).toBe('tan wei ming');
    expect(normalizeEmail('  Foo@Example.COM ')).toBe('foo@example.com');
    expect(normalizeEmail('')).toBeNull();
  });

  test('projects the highest role onto the stage scale', () => {
    expect(stageFromRoles([])).toBe('contact_only');
    expect(stageFromRoles(['applicant'])).toBe('applicant');
    expect(stageFromRoles(['applicant', 'commander', 'candidate'])).toBe('commander');
    expect(stageRank('contact_only')).toBe(0);
    expect(stageRank('commander')).toBe(4);
  });

  test('classifies search terms in priority order', () => {
    expect(classifySearchTerm('m00012')).toEqual({ kind: 'member_id', value: 'M00012' });
    expect(classifySearchTerm('4567')).toEqual({ kind: 'phone_last4', value: '4567' });
    expect(classifySearchTerm('+65 9123 4567')).toEqual({
      kind: 'phone',
      value: '91234567',
    });
    expect(classifySearchTerm('a@b.com')).toEqual({ kind: 'email', value: 'a@b.com' });
    expect(classifySearchTerm('Tan Wei')).toEqual({ kind: 'name', value: 'Tan Wei' });
  });
});
