const ANSI_PATTERN =
  /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;
const BIDI_PATTERN = /[\u202a-\u202e\u2066-\u2069]/g;
const LINE_BREAK_PATTERN = /[\t\n\r]/g;
const CONTROL_PATTERN = /[\u0000-\u001f\u007f-\u009f]/g;

/**
 * Makes untrusted text safe for a single terminal line: strips ANSI/bidi sequences, turns tabs and
 * newlines into spaces, and drops other control characters. Only the sanitiser needed by the
 * commands in this package lives here; column and date helpers arrive with the modules that use them.
 */
export function sanitizeInline(text: string): string {
  return text
    .replace(ANSI_PATTERN, '')
    .replace(BIDI_PATTERN, '')
    .replace(LINE_BREAK_PATTERN, ' ')
    .replace(CONTROL_PATTERN, '');
}
