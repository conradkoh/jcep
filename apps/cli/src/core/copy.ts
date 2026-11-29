/**
 * The only file with global user-facing literals. Copy is verbatim from the UX deck.
 * Every interpolated untrusted value goes through `sanitizeInline`.
 * Module copy lives with its module; this file holds only what the dispatcher and help print.
 */
import { sanitizeInline } from './terminalSafe';
import type { TargetLabel } from './types';

export function banner(targetLabel: TargetLabel): string {
  return `Target: ${targetLabel}`;
}

export function usageUnknownModule(input: string): string {
  return `Error: Unknown module "${sanitizeInline(input)}". Run: pnpm jcep --help`;
}

export function usageUnknownCommand(moduleName: string, input: string): string {
  return `Error: Unknown command "${sanitizeInline(input)}" for ${moduleName}. Run: pnpm jcep ${moduleName} --help`;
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
  '  --yes           Skip the write confirmation. Archive and unarchive only.',
  '  -h, --help      Show help.',
  '',
];

export const ROOT_HELP_FOOTER: readonly string[] = [
  'Run "pnpm jcep <module> --help" for a module\'s commands.',
];
