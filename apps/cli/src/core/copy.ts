/**
 * Global user-facing literals: dispatcher refusals, target banners and the auth lines shared by
 * modules. Module sentences live in `modules/<name>/copy.ts`; help column headings and renderer
 * labels may sit with the code that lays them out. Every interpolated untrusted value goes through
 * `sanitizeInline`.
 */
import { sanitizeInline } from './terminalSafe';
import type { TargetLabel } from './types';

export function banner(targetLabel: TargetLabel): string {
  return `Target: ${targetLabel}`;
}

export function usageUnknownModule(): string {
  return 'Error: Unknown module. Run: pnpm jcep --help';
}

export function usageUnknownCommand(moduleName: string): string {
  return `Error: Unknown command for "${moduleName}". Run: pnpm jcep ${moduleName} --help`;
}

export function usageUnknownFlag(command: string, moduleName: string): string {
  return `Error: Unknown option for "${command}". Run: pnpm jcep ${moduleName} --help`;
}

export function usageFlagNotForCommand(flag: string, command: string, moduleName: string): string {
  return `Error: ${sanitizeInline(flag)} does not apply to ${command}. Run: pnpm jcep ${moduleName} --help`;
}

export function usageUnexpectedArgument(moduleName: string, command: string): string {
  return `Error: Unexpected argument for ${command}. Run: pnpm jcep ${moduleName} --help`;
}

export function usageMissingPositional(
  moduleName: string,
  command: string,
  label: string,
  positionalName: string
): string {
  return `Error: Missing ${label}. Run: pnpm jcep ${moduleName} ${command} <${positionalName}>`;
}

export function usageFlagNeedsValue(flag: string, moduleName: string): string {
  return `Error: ${sanitizeInline(flag)} needs a value. Run: pnpm jcep ${moduleName} --help`;
}

export function usageTargetConflict(): string {
  return 'Error: Use either --dev or --prod, not both.';
}

export function usageTargetRequired(command: string): string {
  return `Error: ${command} changes data. Add --prod or --dev. Writes never default to production.`;
}

export function usageConfirmationRequired(command: string): string {
  return `Error: ${command} needs confirmation. Add --yes, or run in a terminal to be asked. Nothing was changed.`;
}

export function targetNotConfigured(targetLabel: TargetLabel, missing: string): string {
  return `Error: The ${targetLabel} target is not configured on this machine. Missing: ${sanitizeInline(missing)}. Set it, then try again.`;
}

export function internal(): string {
  return 'Error: Unexpected internal error.';
}

/** Root-help fixed text, verbatim from the UX deck. */
export const ROOT_HELP_INTRO: readonly string[] = [
  'Usage: pnpm jcep <module> <command> [options]',
  '',
  'JCEP operator CLI. Production is the default target for reads.',
  'Writes need an explicit --prod or --dev.',
  'Agents: run "pnpm -s jcep ..." so pnpm prints nothing extra.',
  '',
];

export const ROOT_HELP_GLOBAL_OPTIONS: readonly string[] = [
  'Global options:',
  '  --prod          Target production. Default for reads.',
  '  --dev           Target the dev deployment, with its own stored login.',
  '  --json          Print one JSON line on stdout. Nothing on stderr.',
  '  --yes           Skip the write confirmation. Any command that writes.',
  '  -h, --help      Show help.',
  '',
];

export const ROOT_HELP_FOOTER: readonly string[] = [
  'Run "pnpm jcep <module> --help" for a module\'s commands.',
];

/** Why a stored login cannot be used, phrased for the `auth.not_logged_in` line. */
export type NotLoggedInReason =
  | 'no_stored_login'
  | 'session_not_found'
  | 'session_deauthorized'
  | 'user_not_found'
  | 'stored_login_unusable'
  | 'stored_login_other_deployment';

const NOT_LOGGED_IN_PHRASE: Record<NotLoggedInReason, string> = {
  no_stored_login: 'no stored login',
  session_not_found: 'session not found',
  session_deauthorized: 'session was signed out',
  user_not_found: 'account no longer exists',
  stored_login_unusable: 'stored login file is unreadable',
  stored_login_other_deployment: 'stored login is for a different deployment',
};

export function notLoggedInPhrase(reason: NotLoggedInReason): string {
  return NOT_LOGGED_IN_PHRASE[reason];
}

export function authNotLoggedIn(
  targetLabel: TargetLabel,
  reason: NotLoggedInReason,
  devFlag: string
): string {
  return `Error: Not logged in to ${targetLabel} (${notLoggedInPhrase(reason)}). Run: pnpm jcep auth login${devFlag}`;
}

export function authRemoved(targetLabel: TargetLabel): string {
  return `Removed the stored login for ${targetLabel} on this machine.`;
}

export function authUnreachableKept(targetLabel: TargetLabel): string {
  return `Error: Could not reach ${targetLabel}. Your stored login was kept. Try again when the network is available.`;
}

export function forbidden(targetLabel: TargetLabel, permission: string, devFlag: string): string {
  return `Error: Forbidden on ${targetLabel}: missing permission ${sanitizeInline(permission)}. Run: pnpm jcep auth whoami${devFlag}`;
}

export function unavailable(targetLabel: TargetLabel): string {
  return `Error: Could not reach ${targetLabel}. Try again when the network is available.`;
}

// ─── Reference-data commands ─────────────────────────────────────────────────

export function writeDisabled(targetLabel: TargetLabel): string {
  return `Error: Reference data writes are disabled on ${targetLabel}. Nothing was changed.`;
}

export function writeDisabledHint(targetLabel: TargetLabel): string {
  return `An operator enables them by setting JCEP_REFERENCE_WRITES_ENABLED=true on ${targetLabel}.`;
}

export function writeConflict(expectedRevision: number, currentRevision: number): string {
  return `Error: Revision mismatch: you expected revision ${expectedRevision}, the row is at ${currentRevision}. Nothing was changed.`;
}

export function invalidInput(): string {
  return 'Error: The target rejected the value. Nothing was changed.';
}

export function invalidPayloadField(field: string): string {
  return `Error: Invalid "${sanitizeInline(field)}" in the input file.`;
}

export function inputFileUnreadable(): string {
  return 'Error: Could not read the input file. Use a readable UTF-8 file under 64 KiB.';
}

export function inputFileMalformed(): string {
  return 'Error: The input file is not valid JSON.';
}

export function usageFlagRequired(flag: string, command: string, moduleName: string): string {
  return `Error: ${sanitizeInline(command)} needs ${sanitizeInline(flag)}. Run: pnpm jcep ${moduleName} --help`;
}

export function usageBadFlagValue(flag: string, expected: string, moduleName: string): string {
  return `Error: Invalid ${sanitizeInline(flag)}. ${expected} Run: pnpm jcep ${moduleName} --help`;
}

export function referenceListProgress(nounPlural: string, targetLabel: TargetLabel): string {
  return `Loading ${nounPlural} from ${targetLabel}...`;
}

export function referenceListHeading(
  title: string,
  count: number,
  targetLabel: TargetLabel
): string {
  return `${title} on ${targetLabel}: ${count}`;
}

export function referenceListEmpty(nounPlural: string, targetLabel: TargetLabel): string {
  return `No ${nounPlural} on ${targetLabel}.`;
}

export function referenceCursorHint(moduleName: string, cursor: string, devFlag: string): string {
  return `More rows: pnpm jcep ${moduleName} list --cursor "${sanitizeInline(cursor)}"${devFlag}`;
}

export function referenceNotFound(noun: string, id: string, targetLabel: TargetLabel): string {
  return `Error: No ${noun} ${sanitizeInline(id)} on ${targetLabel}. Check the ID and the target (--prod or --dev).`;
}

export function referenceShowProgress(noun: string, targetLabel: TargetLabel): string {
  return `Loading ${noun} from ${targetLabel}...`;
}

export function referenceWriteProgress(noun: string, targetLabel: TargetLabel): string {
  return `Checking ${noun} on ${targetLabel}...`;
}

export function referenceWriteConfirmationLines(options: {
  verb: string;
  noun: string;
  targetLabel: TargetLabel;
  idLabel?: string;
  id: string;
  expectedRevision: number | null;
}): string[] {
  const lines = [
    `${options.verb} ${options.noun} on ${options.targetLabel.toUpperCase()}?`,
    confirmField(options.idLabel ?? 'ID', sanitizeInline(options.id)),
  ];
  if (options.expectedRevision !== null) {
    lines.push(confirmField('Expected rev', String(options.expectedRevision)));
  }
  return lines;
}

function confirmField(label: string, value: string): string {
  return `  ${label.padEnd(14)}  ${value}`;
}

export function writeConfirmationPrompt(): string {
  return 'Type y or yes to continue. Anything else cancels: ';
}

export function writeCancelledNotice(): string {
  return 'Cancelled. Nothing was changed.';
}

export function referenceWriteResult(
  targetLabel: TargetLabel,
  verb: string,
  noun: string,
  id: string
): string {
  return `${verb} ${noun} ${sanitizeInline(id)} on ${targetLabel}.`;
}

export function referenceWriteOutcomeUnknown(options: {
  targetLabel: TargetLabel;
  moduleName: string;
  id: string | null;
  devFlag: string;
}): string {
  const check =
    options.id === null || options.id === ''
      ? `pnpm jcep ${options.moduleName} list${options.devFlag}`
      : `pnpm jcep ${options.moduleName} show ${sanitizeInline(options.id)}${options.devFlag}`;
  return `Error: Could not confirm the change on ${options.targetLabel}. It may or may not have been applied. Check with: ${check}`;
}
