import type { CommandId, Deployment, Target, TargetLabel } from './types';
import type { Clock } from '../ports/Clock';
import type { CredentialStore } from '../ports/CredentialStore';
import type { JcepBackend } from '../ports/JcepBackend';
import type { TerminalPort } from '../ports/TerminalPort';

export interface FlagSpec {
  name: `--${string}`;
  value?: { placeholder: string };
  summary: string;
  helpLines?: readonly string[];
}

export interface PositionalSpec {
  name: string;
  /** Noun phrase used in the "Missing …" usage line, e.g. `application ID`. */
  label: string;
  /** Displayed in module help when it differs from `name`, e.g. `id`. */
  usageName?: string;
}

export interface CommandSpec {
  name: string;
  summary: string;
  helpLines?: readonly string[];
  positional?: PositionalSpec;
  flags?: readonly FlagSpec[];
  /** true ⇒ explicit target, confirmation, and `--yes` are allowed (enforced by run.ts). */
  changesData: boolean;
  /** Default true; `auth whoami` will set false. */
  targetBanner?: boolean;
  run(ctx: CommandContext, input: CommandInput): Promise<CommandResult>;
}

export interface ModuleSpec {
  name: string;
  summary: string;
  commands: readonly CommandSpec[];
  helpFooter: readonly string[];
}

/** Flag keys keep their leading `--`; boolean flags map to `true`. */
export interface CommandInput {
  positional: string | null;
  flags: ReadonlyMap<string, string | true>;
}

export interface CommandContext {
  command: CommandId;
  target: Target;
  targetLabel: TargetLabel;
  /** ` --dev` or `''`; interpolation helper for usage copy in later phases. */
  devFlag: '' | ' --dev';
  deployment: Deployment;
  backend: JcepBackend;
  credentials: CredentialStore;
  terminal: TerminalPort;
  clock: Clock;
  json: boolean;
  interactive: boolean;
  yes: boolean;
  /** Reads a bounded UTF-8 input file for a write command. Never echo the path or its content. */
  readInput(path: string): Promise<string>;
  /** stderr in human mode; no-op in JSON mode. */
  note(line: string): void;
  withProgress<T>(message: string, work: () => Promise<T>): Promise<T>;
}

export interface CommandResult {
  data: unknown;
  stdout: readonly string[];
}
