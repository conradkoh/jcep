import {
  usageFlagNeedsValue,
  usageFlagNotForCommand,
  usageMissingPositional,
  usageUnexpectedArgument,
  usageUnknownCommand,
  usageUnknownFlag,
  usageUnknownModule,
} from './copy';
import { CliFailure } from './failure';
import type { CommandInput, CommandSpec, ModuleSpec } from './registry';
import type { CommandId } from './types';

export interface InvocationGlobals {
  dev: boolean;
  prod: boolean;
  json: boolean;
  yes: boolean;
}

export type Invocation =
  | { kind: 'help-root'; global: InvocationGlobals }
  | { kind: 'help-module'; module: ModuleSpec; global: InvocationGlobals }
  | {
      kind: 'command';
      module: ModuleSpec;
      spec: CommandSpec;
      commandId: CommandId;
      input: CommandInput;
      global: InvocationGlobals;
    };

type BooleanGlobal = keyof InvocationGlobals;

const BOOLEAN_GLOBAL_FLAGS = new Map<string, BooleanGlobal>([
  ['--dev', 'dev'],
  ['--prod', 'prod'],
  ['--json', 'json'],
  ['--yes', 'yes'],
]);
const HELP_FLAGS = new Set(['-h', '--help']);

/** Where the module and command tokens sit, plus what a flag or positional may refer to. */
interface ScanContext {
  module: ModuleSpec;
  spec: CommandSpec;
  commandId: CommandId;
  moduleIndex: number;
  /** One index for a one-word command, two for a nested command. */
  commandIndices: readonly number[];
  /** The last command word. A value flag must come after it. */
  lastCommandIndex: number;
}

interface MatchedCommand {
  spec: CommandSpec;
  commandIndices: number[];
}

interface ScanResult {
  flags: Map<string, string | true>;
  positional: string | null;
}

/**
 * Parses argv into an invocation or a usage failure. Pure: no I/O, no dependencies.
 * A word is a token that does not start with `-` (or is exactly `-`). The first two words are the
 * module and the command; every other token is a global, a flag, a flag value or a positional.
 */
// fallow-ignore-next-line complexity
export function parseInvocation(
  argv: readonly string[],
  modules: readonly ModuleSpec[]
): Invocation | CliFailure {
  const { global, help } = readGlobals(argv);
  const words = wordIndices(argv);
  const moduleIndex = words[0] ?? -1;
  const commandIndex = words[1] ?? -1;

  if (moduleIndex === -1) return parseWithoutModule(argv, global, help);

  const moduleToken = argv[moduleIndex];
  const module = modules.find((candidate) => candidate.name === moduleToken);
  if (module === undefined) {
    return new CliFailure('USAGE_UNKNOWN_COMMAND', usageUnknownModule());
  }
  if (help || commandIndex === -1) return { kind: 'help-module', module, global };

  const matched = matchCommand(module, argv, words);
  if (matched === null) {
    return new CliFailure('USAGE_UNKNOWN_COMMAND', usageUnknownCommand(module.name));
  }
  const { spec, commandIndices } = matched;
  const commandId = `${module.name}.${spec.name.split(' ').join('.')}` as CommandId;

  const ctx: ScanContext = {
    module,
    spec,
    commandId,
    moduleIndex,
    commandIndices,
    lastCommandIndex: commandIndices[commandIndices.length - 1] ?? commandIndex,
  };
  const scanned = scanTokens(argv, ctx);
  if (scanned instanceof CliFailure) return scanned;
  if (spec.positional !== undefined && scanned.positional === null) {
    return new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageMissingPositional(module.name, spec.name, spec.positional.label, spec.positional.name)
    );
  }

  return {
    kind: 'command',
    module,
    spec,
    commandId,
    input: { positional: scanned.positional, flags: scanned.flags },
    global,
  };
}

/**
 * A declared two-word command wins over a one-word command. The third word is the second command
 * word. When no two-word command matches, the second word alone is tried.
 */
function matchCommand(
  module: ModuleSpec,
  argv: readonly string[],
  words: readonly number[]
): MatchedCommand | null {
  const first = words[1];
  if (first === undefined) return null;
  return matchNestedCommand(module, argv, words) ?? matchOneWordCommand(module, argv[first], first);
}

function matchNestedCommand(
  module: ModuleSpec,
  argv: readonly string[],
  words: readonly number[]
): MatchedCommand | null {
  const first = words[1];
  const second = words[2];
  if (first === undefined || second === undefined) return null;
  const pair = `${argv[first]} ${argv[second]}`;
  const spec = module.commands.find((candidate) => candidate.name === pair);
  return spec === undefined ? null : { spec, commandIndices: [first, second] };
}

function matchOneWordCommand(
  module: ModuleSpec,
  token: string,
  index: number
): MatchedCommand | null {
  const spec = module.commands.find((candidate) => candidate.name === token);
  return spec === undefined ? null : { spec, commandIndices: [index] };
}

/** Without a module token only help or the root listing is valid; any other token is refused. */
function parseWithoutModule(
  argv: readonly string[],
  global: InvocationGlobals,
  help: boolean
): Invocation | CliFailure {
  if (help) return { kind: 'help-root', global };
  const hasUnexpected = argv.some(
    (token) => !BOOLEAN_GLOBAL_FLAGS.has(token) && !HELP_FLAGS.has(token)
  );
  if (hasUnexpected) {
    return new CliFailure('USAGE_INVALID_ARGUMENT', usageUnexpectedArgument('<module>', 'unknown'));
  }
  return { kind: 'help-root', global };
}

function readGlobals(argv: readonly string[]): { global: InvocationGlobals; help: boolean } {
  const global: InvocationGlobals = { dev: false, prod: false, json: false, yes: false };
  let help = false;
  for (const token of argv) {
    const key = BOOLEAN_GLOBAL_FLAGS.get(token);
    if (key !== undefined) global[key] = true;
    else if (HELP_FLAGS.has(token)) help = true;
  }
  return { global, help };
}

function wordIndices(argv: readonly string[]): number[] {
  return argv.flatMap((token, index) => (isWord(token) ? [index] : []));
}

/** Walks every token except the module and command words; stops at the first refusal. */
function scanTokens(argv: readonly string[], ctx: ScanContext): ScanResult | CliFailure {
  const result: ScanResult = { flags: new Map(), positional: null };
  let index = 0;
  while (index < argv.length) {
    const used = scanToken(argv, index, ctx, result);
    if (used instanceof CliFailure) return used;
    index += used;
  }
  return result;
}

/** Consumes the token at `index` and returns how many tokens it used. */
// fallow-ignore-next-line complexity
function scanToken(
  argv: readonly string[],
  index: number,
  ctx: ScanContext,
  result: ScanResult
): number | CliFailure {
  if (index === ctx.moduleIndex || ctx.commandIndices.includes(index)) return 1;
  const token = argv[index];
  if (!isFlagToken(token)) return takePositional(token, ctx, result);
  if (BOOLEAN_GLOBAL_FLAGS.has(token) || HELP_FLAGS.has(token)) {
    // Globals are applied by readGlobals. `--yes` is still refused on commands that never confirm.
    return token === '--yes' && !ctx.spec.changesData ? notForCommand('--yes', ctx) : 1;
  }
  return takeFlag(argv, index, ctx, result);
}

function takePositional(token: string, ctx: ScanContext, result: ScanResult): number | CliFailure {
  if (ctx.spec.positional === undefined || result.positional !== null) {
    // The value is never echoed: it may be a secret or arbitrary input.
    return new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageUnexpectedArgument(ctx.module.name, ctx.commandId)
    );
  }
  result.positional = token;
  return 1;
}

// fallow-ignore-next-line complexity
function takeFlag(
  argv: readonly string[],
  index: number,
  ctx: ScanContext,
  result: ScanResult
): number | CliFailure {
  const token = argv[index];
  const separator = token.indexOf('=');
  const name = separator === -1 ? token : token.slice(0, separator);
  const inline = separator === -1 ? undefined : token.slice(separator + 1);

  if (BOOLEAN_GLOBAL_FLAGS.has(name) || HELP_FLAGS.has(name)) {
    return new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageUnexpectedArgument(ctx.module.name, ctx.commandId)
    );
  }
  if (index < ctx.lastCommandIndex) return unknownFlag(ctx);
  const flagSpec = ctx.spec.flags?.find((candidate) => candidate.name === name);
  if (flagSpec === undefined) return unknownFlag(ctx);
  if (flagSpec.value === undefined) {
    result.flags.set(name, true);
    return 1;
  }
  return takeValue(argv, index, name, inline, flagSpec, ctx, result);
}

/** A repeated flag joins its values; every other flag keeps the last one. */
function storeValue(result: ScanResult, name: string, value: string, repeatable: boolean): void {
  const previous = result.flags.get(name);
  result.flags.set(
    name,
    repeatable && typeof previous === 'string' ? `${previous},${value}` : value
  );
}

/** A value flag takes `=value`, or the next token when that token is a plain value. */
// fallow-ignore-next-line complexity
function takeValue(
  argv: readonly string[],
  index: number,
  name: string,
  inline: string | undefined,
  flagSpec: { repeatable?: true },
  ctx: ScanContext,
  result: ScanResult
): number | CliFailure {
  if (inline !== undefined) {
    storeValue(result, name, inline, flagSpec.repeatable === true);
    return 1;
  }
  const nextIndex = index + 1;
  const next = argv[nextIndex];
  const nextIsValue =
    next !== undefined &&
    !next.startsWith('-') &&
    nextIndex !== ctx.moduleIndex &&
    !ctx.commandIndices.includes(nextIndex);
  if (!nextIsValue) {
    return new CliFailure('USAGE_INVALID_ARGUMENT', usageFlagNeedsValue(name, ctx.module.name));
  }
  storeValue(result, name, next, flagSpec.repeatable === true);
  return 2;
}

function notForCommand(name: string, ctx: ScanContext): CliFailure {
  return new CliFailure(
    'USAGE_FLAG_NOT_FOR_COMMAND',
    usageFlagNotForCommand(name, ctx.commandId, ctx.module.name)
  );
}

/**
 * An option the command does not declare, or one placed before the command. The rejected token is
 * never echoed: it may be a login code typed into the wrong slot.
 */
function unknownFlag(ctx: ScanContext): CliFailure {
  return new CliFailure(
    'USAGE_FLAG_NOT_FOR_COMMAND',
    usageUnknownFlag(ctx.commandId, ctx.module.name)
  );
}

/** A word is any token that is not a flag. A lone `-` is a word, as in common CLI convention. */
function isWord(token: string): boolean {
  return !token.startsWith('-') || token === '-';
}

function isFlagToken(token: string): boolean {
  return token.startsWith('-') && token !== '-';
}
