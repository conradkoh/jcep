import { describe, expect, it } from 'vitest';

import { sanitizeInline } from './terminalSafe';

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
