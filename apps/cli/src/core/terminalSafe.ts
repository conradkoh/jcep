const ANSI_PATTERN =
  /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;
const BIDI_PATTERN = /[\u202a-\u202e\u2066-\u2069]/g;
const LINE_BREAK_PATTERN = /[\t\n\r]/g;
const CONTROL_PATTERN = /[\u0000-\u001f\u007f-\u009f]/g;
const BLOCK_CONTROL_PATTERN = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g;
const CARRIAGE_RETURN_PATTERN = /\r\n?/g;

/**
 * Makes untrusted text safe for a single terminal line: strips ANSI/bidi sequences, turns tabs and
 * newlines into spaces, and drops other control characters. Column fitting and wrapping also live
 * here so every renderer counts code points the same way.
 */
export function sanitizeInline(text: string): string {
  return text
    .replace(ANSI_PATTERN, '')
    .replace(BIDI_PATTERN, '')
    .replace(LINE_BREAK_PATTERN, ' ')
    .replace(CONTROL_PATTERN, '');
}

/** Multi-line text: keeps line breaks, normalises CR, drops every other control character. */
export function sanitizeBlock(text: string): string {
  return text
    .replace(ANSI_PATTERN, '')
    .replace(BIDI_PATTERN, '')
    .replace(CARRIAGE_RETURN_PATTERN, '\n')
    .replace(BLOCK_CONTROL_PATTERN, '');
}

/** Hard-truncates to `width` code points, ending in `...` only when it had to cut. */
export function fitColumn(text: string, width: number): string {
  const characters = Array.from(text);
  if (characters.length <= width) return text;
  if (width <= 3) return characters.slice(0, Math.max(0, width)).join('');
  return `${characters.slice(0, width - 3).join('')}...`;
}

/** Greedy word wrap by code point; a word wider than `width` is hard-split. Never returns []. */
export function wrapText(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const candidate = joinWords(line, word);
    if (codePointLength(candidate) <= width) {
      line = candidate;
      continue;
    }
    if (line !== '') lines.push(line);
    const split = splitLongWord(word, width);
    lines.push(...split.head);
    line = split.rest;
  }
  lines.push(line);
  return lines;
}

function joinWords(line: string, word: string): string {
  return line === '' ? word : `${line} ${word}`;
}

/** Splits off as many full-width chunks as a word has, returning them plus the remainder. */
function splitLongWord(word: string, width: number): { head: string[]; rest: string } {
  const head: string[] = [];
  let rest = Array.from(word);
  while (rest.length > width) {
    head.push(rest.slice(0, width).join(''));
    rest = rest.slice(width);
  }
  return { head, rest: rest.join('') };
}

function codePointLength(value: string): number {
  return Array.from(value).length;
}
