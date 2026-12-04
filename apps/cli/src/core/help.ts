import { ROOT_HELP_FOOTER, ROOT_HELP_GLOBAL_OPTIONS, ROOT_HELP_INTRO } from './copy';
import type { CommandSpec, FlagSpec, ModuleSpec } from './registry';

/** Column where command and flag descriptions start, counted from column 0. */
const COMMAND_COLUMN = 21;
const FLAG_COLUMN = 17;
const DESCRIPTION_COLUMN = 23;
const INDENT = ' '.repeat(DESCRIPTION_COLUMN);

export function rootHelp(modules: readonly ModuleSpec[]): string[] {
  const moduleLines =
    modules.length === 0
      ? []
      : [
          'Modules:',
          ...modules.map((module) => `  ${moduleName(module.name)}${module.summary}`),
          '',
        ];
  return [...ROOT_HELP_INTRO, ...moduleLines, ...ROOT_HELP_GLOBAL_OPTIONS, ...ROOT_HELP_FOOTER];
}

export function moduleHelp(module: ModuleSpec): string[] {
  const commandLines = module.commands.flatMap(commandBlock);
  return [
    `Usage: pnpm jcep ${module.name} <command> [options]`,
    '',
    'Commands:',
    ...commandLines,
    '',
    ...module.helpFooter,
  ];
}

function commandBlock(command: CommandSpec): string[] {
  return [
    commandSummaryLine(command),
    ...(command.helpLines ?? []).map((extra) => `${INDENT}${extra}`),
    ...(command.flags ?? []).flatMap(flagBlock),
  ];
}

function commandSummaryLine(command: CommandSpec): string {
  const usage = command.positional
    ? `${command.name} <${command.positional.usageName ?? command.positional.name}>`
    : command.name;
  // A usage string at or past the column keeps one space so the summary never fuses with it.
  const padded = usage.length >= COMMAND_COLUMN ? `${usage} ` : usage.padEnd(COMMAND_COLUMN);
  return `  ${padded}${command.summary}`;
}

function flagBlock(flag: FlagSpec): string[] {
  const flagUsage = flag.value ? `${flag.name} <${flag.value.placeholder}>` : flag.name;
  return [
    `      ${paddedToken(flagUsage, FLAG_COLUMN)}${flag.summary}`,
    ...(flag.helpLines ?? []).map((extra) => `${INDENT}${extra}`),
  ];
}

/** A token at or past its column keeps one space so the description never fuses with it. */
function paddedToken(token: string, column: number): string {
  return token.length >= column ? `${token} ` : token.padEnd(column);
}

function moduleName(name: string): string {
  return name.length >= 16 ? `${name} ` : name.padEnd(16);
}
