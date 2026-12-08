import type { Permission } from '@workspace/backend/application/auth/permissions';
import { MEMBER_ID_PATTERN } from '@workspace/backend/application/directory/contract';

import {
  internal,
  invalidInput,
  unavailable,
  usageBadFlagValue,
  usageFlagRequired,
  writeCancelledNotice,
  writeConfirmationPrompt,
} from '../core/copy';
import { CliFailure } from '../core/failure';
import type { CommandContext, CommandInput, CommandResult } from '../core/registry';
import { classifyBackendFailure, requireSession } from '../core/session';
import type { ActiveSession } from '../core/session';
import { sanitizeInline } from '../core/terminalSafe';
import type { AgeGroup, BackendFailureKind } from '../ports/JcepBackend';
import { BackendError } from '../ports/JcepBackend';

/**
 * Shared mechanics for the rotation and review form operator commands. Each function keeps one
 * rule: flags are read before anything else, a write is confirmed before any session check, every
 * operation checks its session once, and a failure becomes fixed copy with no server text.
 */

/** Fixed copy for the typed domain failures one command can meet. Missing keys use the defaults. */
export interface OperatorFailureCopy {
  /** NOT_FOUND. */
  notFound?: string;
  /** CONFLICT. */
  conflict?: string;
  /** REFERENCE_IN_USE. */
  inUse?: string;
}

const DEFAULT_NOT_FOUND =
  'Error: The record was not found on the target. Check the ID and the target.';
const DEFAULT_CONFLICT =
  'Error: The change clashes with the current state. Read the record, then retry.';
const DEFAULT_IN_USE = 'Error: The record is still in use. Remove the linked records first.';

const EVALUATION_DATE_FLAG = '--evaluation-date';
const YEAR_PATTERN = /^\d{4}$/;
const AGE_GROUPS: readonly AgeGroup[] = ['RK', 'DR', 'AR', 'ER'];
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Module name is the first word of the command id, e.g. `rotations` for `rotations.participants.list`. */
function moduleNameOf(ctx: CommandContext): string {
  return ctx.command.split('.')[0] ?? ctx.command;
}

/** Command words in the order a person types them, e.g. `rotations participants list`. */
function commandWordsOf(ctx: CommandContext): string {
  return ctx.command.split('.').join(' ');
}

interface FlagOptions {
  /** true ⇒ a missing flag is a usage failure. */
  required?: boolean;
  /** true ⇒ an empty value is accepted, e.g. `--label=` to clear a label. */
  allowEmpty?: boolean;
}

/**
 * Reads one value flag. A bare flag with no value is refused. The caller must read every flag
 * before confirmation, so a bad value never reaches a prompt or a session check.
 */
export function flagValue(
  ctx: CommandContext,
  input: CommandInput,
  name: string,
  options: FlagOptions & { required: true }
): string;
export function flagValue(
  ctx: CommandContext,
  input: CommandInput,
  name: string,
  options?: FlagOptions
): string | undefined;
export function flagValue(
  ctx: CommandContext,
  input: CommandInput,
  name: string,
  options: FlagOptions = {}
): string | undefined {
  const raw = input.flags.get(name);
  if (raw === undefined) {
    if (options.required === true) {
      throw new CliFailure(
        'USAGE_INVALID_ARGUMENT',
        usageFlagRequired(name, commandWordsOf(ctx), moduleNameOf(ctx))
      );
    }
    return undefined;
  }
  if (!isAcceptedValue(raw, options)) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue(name, `Give ${name} a value.`, moduleNameOf(ctx))
    );
  }
  return raw;
}

/** A bare flag, or a blank value, is accepted only when the flag allows an empty value. */
function isAcceptedValue(raw: string | true, options: FlagOptions): raw is string {
  if (typeof raw !== 'string') return false;
  return raw.trim() !== '' || options.allowEmpty === true;
}

/** Applies a reader to a value only when the flag is present. Keeps optional flags out of branches. */
export function mapOptional<T>(
  value: string | undefined,
  read: (text: string) => T
): T | undefined {
  return value === undefined ? undefined : read(value);
}

/** The required `--year` flag, a four-digit year. */
export function readYearFlag(ctx: CommandContext, input: CommandInput): number {
  const value = flagValue(ctx, input, '--year', { required: true });
  if (!YEAR_PATTERN.test(value)) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--year', 'Use a four-digit year, for example 2025.', moduleNameOf(ctx))
    );
  }
  return Number(value);
}

/** A required value flag that must not be blank after trimming. */
export function requiredText(
  ctx: CommandContext,
  input: CommandInput,
  flag: string,
  label: string
): string {
  return requireText(flagValue(ctx, input, flag, { required: true }), label, moduleNameOf(ctx));
}

/** The required `--age-group` flag: RK, DR, AR or ER. */
export function requiredAgeGroup(ctx: CommandContext, input: CommandInput): AgeGroup {
  return parseAgeGroup(flagValue(ctx, input, '--age-group', { required: true }), moduleNameOf(ctx));
}

/**
 * Reads a calendar date as midnight UTC epoch milliseconds. The value must round-trip through ISO
 * text, so a date such as 2025-02-30 is refused.
 */
export function parseOperatorDate(value: string, moduleName: string): number {
  const refuse = (): CliFailure =>
    new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue(
        EVALUATION_DATE_FLAG,
        'Use a calendar date as yyyy-mm-dd, for example 2025-03-01.',
        moduleName
      )
    );
  const match = DATE_PATTERN.exec(value);
  if (match === null) throw refuse();
  const timestamp = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (new Date(timestamp).toISOString().slice(0, 10) !== value) throw refuse();
  return timestamp;
}

/** Reads an age group code. The caller handles `none` before it calls this. */
export function parseAgeGroup(value: string, moduleName: string): AgeGroup {
  const match = AGE_GROUPS.find((code) => code === value);
  if (match === undefined) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--age-group', 'Use one of RK, DR, AR or ER.', moduleName)
    );
  }
  return match;
}

/**
 * The longest Convex document ID the CLI prints or accepts. Table columns that hold an ID use this
 * width, so a full ID is never cut.
 */
export const CONVEX_ID_MAX_LENGTH = 37;
/** Lengths a Convex document ID can have, from the Convex ID encoder. */
const CONVEX_ID_LENGTHS = [31, 32, 34, 36, CONVEX_ID_MAX_LENGTH];
/** Lowercase Crockford Base32: digits and lowercase letters, without i, l, o or u. */
const CONVEX_ID_PATTERN = /^[0123456789abcdefghjkmnpqrstvwxyz]+$/;

/** Refuses a blank identifier or name. The value is trimmed before it is returned. */
export function requireText(value: string, label: string, moduleName: string): string {
  const trimmed = value.trim();
  if (trimmed === '') {
    throw new CliFailure('USAGE_INVALID_ARGUMENT', blankTextCopy(label, moduleName));
  }
  return trimmed;
}

function blankTextCopy(label: string, moduleName: string): string {
  return `Error: The ${label} must not be blank. Run: pnpm jcep ${moduleName} --help`;
}

/**
 * Reads one Convex document ID at the input boundary. It checks only the shape: the length and the
 * alphabet. Table membership and record presence stay with the server, so a well-formed ID that
 * matches no row still fails there.
 */
export function requireDocumentId(value: string, label: string, moduleName: string): string {
  const id = requireText(value, label, moduleName);
  if (!CONVEX_ID_LENGTHS.includes(id.length) || !CONVEX_ID_PATTERN.test(id)) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue(label, 'Use the full Convex document ID.', moduleName)
    );
  }
  return id;
}

/**
 * Reads one directory member ID at the input boundary, such as M00001.
 * The format is fixed by the directory contract; presence stays with the server.
 */
export function readMemberId(value: string, label: string, moduleName: string): string {
  const id = value.trim().toUpperCase();
  if (!MEMBER_ID_PATTERN.test(id)) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue(label, 'Use a member ID such as M00001.', moduleName)
    );
  }
  return id;
}

/**
 * Runs one read. The session is checked once, then the work runs with that session id. A failure
 * maps to fixed copy through the same rules as a write.
 */
export async function operatorRead<T>(
  ctx: CommandContext,
  permission: Permission,
  work: (sessionId: string) => Promise<T>,
  copy: OperatorFailureCopy = {}
): Promise<T> {
  const session = await requireSession(ctx);
  try {
    return await work(session.sessionId);
  } catch (error) {
    throw await operatorFailure(ctx, session, error, permission, copy, { write: null });
  }
}

export interface OperatorWriteOptions extends OperatorFailureCopy {
  /** The record the change touches, or `new` for a create. Shown in the prompt and in failures. */
  recordId: string;
  /** Read command to print when a write outcome is unknown, without a target flag. */
  readCommand?: string;
}

/**
 * Runs one confirmed write. The summary names the action. The prompt shows the target and the
 * record id. Returns null when the operator cancels, and the caller reports `changed: false`.
 */
export async function operatorWrite<T>(
  ctx: CommandContext,
  permission: Permission,
  summary: string,
  work: (sessionId: string) => Promise<T>,
  options: OperatorWriteOptions
): Promise<T | null> {
  if (!(await confirmOperatorWrite(ctx, summary, options.recordId))) return null;
  return ctx.withProgress(`Updating records on ${ctx.targetLabel}...`, async () => {
    const session = await requireSession(ctx);
    try {
      return await work(session.sessionId);
    } catch (error) {
      throw await operatorFailure(ctx, session, error, permission, options, {
        write: { recordId: options.recordId, readCommand: options.readCommand },
      });
    }
  });
}

/** The result a command returns when the operator declines a write. */
export function cancelledOperatorWrite(ctx: CommandContext): CommandResult {
  ctx.note(writeCancelledNotice());
  return { data: { changed: false }, stdout: [] };
}

async function confirmOperatorWrite(
  ctx: CommandContext,
  summary: string,
  recordId: string
): Promise<boolean> {
  if (ctx.yes) return true;
  ctx.note(`${summary} on ${ctx.targetLabel.toUpperCase()}?`);
  ctx.note(`  ${'ID'.padEnd(14)}  ${sanitizeInline(recordId)}`);
  const answer = (await ctx.terminal.readVisible(writeConfirmationPrompt())).trim().toLowerCase();
  return answer === 'y' || answer === 'yes';
}

interface WriteFailureContext {
  recordId: string;
  readCommand?: string;
}

/**
 * Maps a backend failure to one CLI failure. Transport failures during a write say the outcome is
 * unknown and name a read to run before a retry. Forbidden and stale sessions go to the shared
 * session classifier.
 */
async function operatorFailure(
  ctx: CommandContext,
  session: ActiveSession,
  error: unknown,
  permission: Permission,
  copy: OperatorFailureCopy,
  context: { write: WriteFailureContext | null }
): Promise<CliFailure> {
  if (error instanceof BackendError && error.kind === 'unreachable') {
    return unreachableFailure(ctx, context);
  }
  const decision = await classifyBackendFailure(ctx, session, error, { permission });
  if (decision !== 'still_authenticated') return decision;
  return domainFailure(error, copy);
}

type DomainFailureMaker = (copy: OperatorFailureCopy) => CliFailure;

/** One fixed failure per typed backend kind. A kind not listed here is an internal failure. */
const DOMAIN_FAILURES: Partial<Record<BackendFailureKind, DomainFailureMaker>> = {
  not_found: (copy) => new CliFailure('NOT_FOUND', copy.notFound ?? DEFAULT_NOT_FOUND),
  conflict: (copy) => new CliFailure('CONFLICT', copy.conflict ?? DEFAULT_CONFLICT),
  reference_in_use: (copy) => new CliFailure('REFERENCE_IN_USE', copy.inUse ?? DEFAULT_IN_USE),
  invalid_input: () => new CliFailure('INVALID_INPUT', invalidInput()),
};

function domainFailure(error: unknown, copy: OperatorFailureCopy): CliFailure {
  const make = error instanceof BackendError ? DOMAIN_FAILURES[error.kind] : undefined;
  return make === undefined ? new CliFailure('INTERNAL', internal()) : make(copy);
}

function unreachableFailure(
  ctx: CommandContext,
  context: { write: WriteFailureContext | null }
): CliFailure {
  if (context.write === null)
    return new CliFailure('TARGET_UNAVAILABLE', unavailable(ctx.targetLabel));
  return new CliFailure('TARGET_UNAVAILABLE', outcomeUnknownCopy(ctx, context.write), {
    details: { writeOutcomeUnknown: true },
  });
}

function outcomeUnknownCopy(ctx: CommandContext, write: WriteFailureContext): string {
  const read =
    write.readCommand === undefined
      ? ''
      : ` Run: pnpm jcep ${sanitizeInline(write.readCommand)}${ctx.devFlag}`;
  return `Error: Could not confirm the change on ${ctx.targetLabel}. It may or may not have been applied. Read the current state before you retry.${read}`;
}
