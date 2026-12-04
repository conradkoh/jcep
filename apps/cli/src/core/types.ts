export type Target = 'prod' | 'dev';

export type TargetLabel = 'production' | 'dev';

export const TARGET_LABEL: Record<Target, TargetLabel> = { prod: 'production', dev: 'dev' };

/** `module.command` for every command; the template type keeps new modules out of core. */
export type CommandId = `${string}.${string}`;

export type ErrorCode =
  | 'USAGE_UNKNOWN_COMMAND'
  | 'USAGE_INVALID_ARGUMENT'
  | 'USAGE_FLAG_NOT_FOR_COMMAND'
  | 'USAGE_TARGET_CONFLICT'
  | 'USAGE_TARGET_REQUIRED'
  | 'USAGE_CONFIRMATION_REQUIRED'
  | 'USAGE_CODE_REQUIRED'
  | 'INTERNAL'
  | 'NOT_LOGGED_IN'
  | 'LOGIN_CODE_REJECTED'
  | 'FORBIDDEN'
  | 'TARGET_UNAVAILABLE'
  | 'TARGET_NOT_CONFIGURED'
  | 'LOGIN_DISABLED'
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'REFERENCE_IN_USE'
  | 'WRITE_DISABLED'
  | 'CONFIG_NOT_READY'
  | 'CONFLICT';

export type ExitCode = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Exit code per error. Every error maps to exactly one code; 0 is reserved for success. */
export const EXIT_CODE_BY_ERROR: Record<ErrorCode, Exclude<ExitCode, 0>> = {
  USAGE_UNKNOWN_COMMAND: 2,
  USAGE_INVALID_ARGUMENT: 2,
  USAGE_FLAG_NOT_FOR_COMMAND: 2,
  USAGE_TARGET_CONFLICT: 2,
  USAGE_TARGET_REQUIRED: 2,
  USAGE_CONFIRMATION_REQUIRED: 2,
  USAGE_CODE_REQUIRED: 2,
  INTERNAL: 1,
  NOT_LOGGED_IN: 3,
  LOGIN_CODE_REJECTED: 3,
  FORBIDDEN: 4,
  TARGET_UNAVAILABLE: 5,
  TARGET_NOT_CONFIGURED: 5,
  LOGIN_DISABLED: 5,
  NOT_FOUND: 6,
  INVALID_INPUT: 2,
  REFERENCE_IN_USE: 4,
  WRITE_DISABLED: 5,
  CONFIG_NOT_READY: 5,
  CONFLICT: 7,
};

export interface CliErrorDetails {
  [key: string]: string | number | boolean | null;
}

export type Envelope =
  | { ok: true; target: Target | null; command: CommandId; data: unknown }
  | {
      ok: false;
      target: Target | null;
      command: CommandId | 'unknown';
      error: { code: ErrorCode; message: string; details?: CliErrorDetails };
    };

export interface Deployment {
  target: Target;
  url: string;
}

export type DeploymentResolution =
  { configured: true; deployment: Deployment } | { configured: false; missing: string };
