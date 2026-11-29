import type { CliErrorDetails, ErrorCode } from './types';

/** A failure with a fixed, sanitised stderr line. Anything else thrown becomes `INTERNAL`. */
export class CliFailure extends Error {
  constructor(
    readonly code: ErrorCode,
    /** Full human stderr line, always starting with `Error: `. */
    readonly line: string,
    /** `followUp`: extra stderr lines, human mode only. */
    readonly options: { details?: CliErrorDetails; followUp?: readonly string[] } = {}
  ) {
    super(code);
  }
}
