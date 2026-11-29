import { describe, expect, it } from 'vitest';

import { fitColumn, sanitizeBlock, sanitizeInline, wrapText } from './terminalSafe';

describe('sanitizeInline', () => {
  it.each([
    ['\u001b[31mJane\u001b[0m', 'Jane'],
    ['a\nb\tc\rd', 'a b c d'],
    ['\u202Eevil\u2069', 'evil'],
    ['bell\u0007', 'bell'],
    ['café', 'café'],
    ['\u001b]0;title\u0007kept', 'kept'],
  ])('sanitises %j', (input, expected) => {
    expect(sanitizeInline(input)).toBe(expected);
  });
});

describe('sanitizeBlock', () => {
  it.each([
    ['Line one\rLine two', 'Line one\nLine two'],
    ['a\r\nb', 'a\nb'],
    ['\u001b[31mred\u001b[0m\nkept', 'red\nkept'],
    ['a\tb', 'ab'],
    ['α\nβ', 'α\nβ'],
  ])('sanitises %j', (input, expected) => {
    expect(sanitizeBlock(input)).toBe(expected);
  });

  it('keeps newlines while dropping other control characters', () => {
    expect(sanitizeBlock('one\n\ttwo\u0007')).toBe('one\ntwo');
  });
});

describe('fitColumn', () => {
  it('truncates a long name to the column width', () => {
    const fitted = fitColumn('Jonathan Alexander Tan Wei Ming', 24);
    expect(fitted).toBe('Jonathan Alexander Ta...');
    expect(Array.from(fitted)).toHaveLength(24);
  });

  it('leaves text that fits untouched', () => {
    expect(fitColumn('Jane Tan', 24)).toBe('Jane Tan');
  });

  it('truncates a short width without an ellipsis when there is room for one', () => {
    expect(fitColumn('abcdef', 4)).toBe('a...');
  });

  it('counts an emoji as one code point', () => {
    const fitted = fitColumn('😀'.repeat(30), 24);
    expect(Array.from(fitted)).toHaveLength(24);
    expect(fitted.endsWith('...')).toBe(true);
  });
});

describe('wrapText', () => {
  it('hard-splits a word wider than the width', () => {
    expect(wrapText('a'.repeat(70), 62)).toEqual(['a'.repeat(62), 'a'.repeat(8)]);
  });

  it('returns one entry for a sentence that fits', () => {
    expect(wrapText('Wants to serve younger boys', 62)).toEqual(['Wants to serve younger boys']);
  });

  it('wraps a two-word sentence on the space', () => {
    expect(wrapText('hello world', 8)).toEqual(['hello', 'world']);
  });

  it('never returns an empty list', () => {
    expect(wrapText('', 62)).toEqual(['']);
  });
});
