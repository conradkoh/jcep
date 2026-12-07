import type { Permission } from '@workspace/backend/application/auth/permissions';
import type {
  CreateMap,
  ListInput,
  ListRow,
  Resource,
  RowMap,
  UpdateMap,
  WritableResource,
  WriteInput,
  WriteResult,
} from '@workspace/backend/application/referenceOperatorContracts';

import {
  inputFileMalformed,
  inputFileUnreadable,
  internal,
  invalidInput,
  invalidPayloadField,
  referenceCursorHint,
  referenceListEmpty,
  referenceListHeading,
  referenceListProgress,
  referenceNotFound,
  referenceShowProgress,
  referenceWriteConfirmationLines,
  referenceWriteOutcomeUnknown,
  referenceWriteProgress,
  referenceWriteResult,
  unavailable,
  usageBadFlagValue,
  usageFlagRequired,
  writeCancelledNotice,
  writeConflict,
  writeConfirmationPrompt,
  writeDisabled,
  writeDisabledHint,
} from '../core/copy';
import { CliFailure } from '../core/failure';
import type {
  CommandContext,
  CommandInput,
  CommandResult,
  CommandSpec,
  FlagSpec,
  ModuleSpec,
} from '../core/registry';
import { classifyBackendFailure, requireSession } from '../core/session';
import type { ActiveSession } from '../core/session';
import { sanitizeInline } from '../core/terminalSafe';
import { BackendError } from '../ports/JcepBackend';

/** One operator resource. The factory owns every shared rule; the module supplies the rest. */
export interface ReferenceModuleConfig<K extends Resource> {
  resource: K;
  /** Module name, e.g. `programme-candidates`. */
  name: string;
  summary: string;
  /** Human title for headings, e.g. `Candidates`. */
  title: string;
  /** Lower-case singular, e.g. `candidate`. */
  noun: string;
  /** Lower-case plural, e.g. `candidates`. */
  nounPlural: string;
  readPermission: Permission;
  writePermission?: Permission;
  /** `true` ⇒ `update` accepts `--publish` and publishes a draft without reading a file. */
  publishable?: boolean;
  /** `true` ⇒ one complete read: no `--cursor`, no continuation hint, `nextCursor` is null. */
  bounded?: boolean;
  listFlags?: readonly FlagSpec[];
  listHelpLines?: readonly string[];
  /** `true` ⇒ the server allocates the row id: `create` takes no positional and no id is sent. */
  serverAllocatedId?: true;
  /** The success-line subject. Defaults to the row id passed on the command line. */
  labelWriteResult?(result: WriteResult<K & WritableResource>): string;
  /** Extra module-footer lines, printed after the shared write and paging lines. */
  extraHelpLines?: readonly string[];
  readListFilter?(input: CommandInput): Omit<ListInput<K>, 'cursor'>;
  parseCreate?(payload: unknown): CreateMap[K];
  parseUpdate?(payload: unknown): UpdateMap[K];
  formatList(rows: ListRow<K>[]): string[];
  formatDetail(row: RowMap[K]): string[];
}

const INPUT_FLAG: FlagSpec = {
  name: '--input',
  value: { placeholder: 'path' },
  summary: 'Read the record from this JSON file.',
};
const EXPECT_REVISION_FLAG: FlagSpec = {
  name: '--expect-revision',
  value: { placeholder: 'n' },
  summary: 'Required. The revision you read.',
};
const CURSOR_FLAG: FlagSpec = {
  name: '--cursor',
  value: { placeholder: 'token' },
  summary: 'Continue from the previous page.',
};
const PUBLISH_FLAG: FlagSpec = {
  name: '--publish',
  summary: 'Publish this draft revision. No --input needed.',
};
const PUBLISH_HELP = ['Publishing is one-way: published rows cannot change.'];

/** Builds the command surface every operator resource shares. */
// fallow-ignore-next-line complexity
export function referenceModule<K extends Resource>(config: ReferenceModuleConfig<K>): ModuleSpec {
  const commands: CommandSpec[] = [listCommand(config), showCommand(config)];
  if (config.writePermission !== undefined) {
    const permission = config.writePermission;
    commands.push(
      createCommand(config, permission),
      updateCommand(config, permission),
      deleteCommand(config, permission)
    );
  }
  const paged = config.bounded !== true;
  return {
    name: config.name,
    summary: config.summary,
    commands,
    helpFooter: [
      `Needs the ${config.readPermission} permission.`,
      ...(config.writePermission === undefined
        ? []
        : ['Writes ask for confirmation in a terminal. Without a terminal, add --yes.']),
      paged
        ? 'Every list prints one page of 50 rows. Continue with --cursor.'
        : 'The list returns every row at once; there is no --cursor.',
      ...(config.extraHelpLines ?? []),
    ],
  };
}

// ─── Commands ────────────────────────────────────────────────────────────────

function pagedFlags<K extends Resource>(config: ReferenceModuleConfig<K>): readonly FlagSpec[] {
  const own = config.listFlags ?? [];
  return config.bounded === true ? own : [CURSOR_FLAG, ...own];
}

function listCommand<K extends Resource>(config: ReferenceModuleConfig<K>): CommandSpec {
  return {
    name: 'list',
    summary: `List ${config.nounPlural}. One page per run.`,
    flags: pagedFlags(config),
    helpLines: config.listHelpLines,
    changesData: false,
    run: (ctx, input) => runList(ctx, input, config),
  };
}

function showCommand<K extends Resource>(config: ReferenceModuleConfig<K>): CommandSpec {
  return {
    name: 'show',
    summary: `Show one ${config.noun}.`,
    positional: { name: 'id', label: `${config.noun} ID`, usageName: 'id' },
    changesData: false,
    run: (ctx, input) => runShow(ctx, input, config),
  };
}

function createCommand<K extends Resource>(
  config: ReferenceModuleConfig<K>,
  permission: Permission
): CommandSpec {
  return {
    name: 'create',
    summary: `Create one ${config.noun} from --input.`,
    ...(config.serverAllocatedId === true
      ? {}
      : { positional: { name: 'id', label: `${config.noun} ID`, usageName: 'id' } }),
    flags: [INPUT_FLAG],
    changesData: true,
    run: (ctx, input) => runCreate(ctx, input, config, permission),
  };
}

function updateCommand<K extends Resource>(
  config: ReferenceModuleConfig<K>,
  permission: Permission
): CommandSpec {
  const publishable = config.publishable === true;
  return {
    name: 'update',
    summary: publishable
      ? `Update one ${config.noun} from --input, or publish.`
      : `Update one ${config.noun} from --input.`,
    positional: { name: 'id', label: `${config.noun} ID`, usageName: 'id' },
    flags: publishable
      ? [INPUT_FLAG, EXPECT_REVISION_FLAG, PUBLISH_FLAG]
      : [INPUT_FLAG, EXPECT_REVISION_FLAG],
    helpLines: publishable ? PUBLISH_HELP : undefined,
    changesData: true,
    run: (ctx, input) => runUpdate(ctx, input, config, permission),
  };
}

function deleteCommand<K extends Resource>(
  config: ReferenceModuleConfig<K>,
  permission: Permission
): CommandSpec {
  return {
    name: 'delete',
    summary: `Delete one ${config.noun}.`,
    positional: { name: 'id', label: `${config.noun} ID`, usageName: 'id' },
    flags: [EXPECT_REVISION_FLAG],
    changesData: true,
    run: (ctx, input) => runDelete(ctx, input, config, permission),
  };
}

// ─── Reads ───────────────────────────────────────────────────────────────────

// fallow-ignore-next-line complexity
async function runList<K extends Resource>(
  ctx: CommandContext,
  input: CommandInput,
  config: ReferenceModuleConfig<K>
): Promise<CommandResult> {
  const paged = config.bounded !== true;
  const cursor = paged ? readCursor(input, config) : null;
  const filter = config.readListFilter?.(input) ?? ({} as Omit<ListInput<K>, 'cursor'>);
  const page = await ctx.withProgress(
    referenceListProgress(config.nounPlural, ctx.targetLabel),
    async () => {
      const session = await requireSession(ctx);
      try {
        return await ctx.backend.listReference(session.sessionId, config.resource, {
          cursor,
          ...filter,
        });
      } catch (error) {
        throw await backendFailure(ctx, session, error, config.readPermission, {
          operation: 'read',
          config,
        });
      }
    }
  );
  const stdout =
    page.items.length === 0
      ? [referenceListEmpty(config.nounPlural, ctx.targetLabel)]
      : [
          referenceListHeading(config.title, page.items.length, ctx.targetLabel),
          '',
          ...config.formatList(page.items),
        ];
  if (paged && page.nextCursor !== null) {
    ctx.note(referenceCursorHint(config.name, page.nextCursor, ctx.devFlag));
  }
  return { data: page, stdout };
}

async function runShow<K extends Resource>(
  ctx: CommandContext,
  input: CommandInput,
  config: ReferenceModuleConfig<K>
): Promise<CommandResult> {
  const id = input.positional ?? '';
  const row = await ctx.withProgress(
    referenceShowProgress(config.noun, ctx.targetLabel),
    async () => {
      const session = await requireSession(ctx);
      try {
        return await ctx.backend.getReference(session.sessionId, config.resource, id);
      } catch (error) {
        throw await backendFailure(ctx, session, error, config.readPermission, {
          operation: 'read',
          id,
          config,
        });
      }
    }
  );
  if (row === null) throw notFound(config, id, ctx);
  return { data: row, stdout: config.formatDetail(row) };
}

// ─── Writes ──────────────────────────────────────────────────────────────────

// fallow-ignore-next-line complexity
async function runCreate<K extends Resource>(
  ctx: CommandContext,
  input: CommandInput,
  config: ReferenceModuleConfig<K>,
  permission: Permission
): Promise<CommandResult> {
  const serverAllocated = config.serverAllocatedId === true;
  const id = serverAllocated ? '' : (input.positional ?? '');
  const payload = await readPayload(ctx, input, config, 'create');
  const value = parseCreateValue(config, payload);
  const confirmationId = serverAllocated
    ? sanitizeInline((value as { fullName?: string }).fullName ?? '')
    : id;
  if (
    !(await confirmWrite(
      ctx,
      config,
      'Create',
      confirmationId,
      null,
      serverAllocated ? 'Name' : undefined
    ))
  ) {
    return cancelledWrite(ctx, id);
  }
  const createInput = serverAllocated
    ? ({ operation: 'create', value } as WriteInput<WritableResource>)
    : ({ operation: 'create', id, value } as WriteInput<WritableResource>);
  return finishWrite(ctx, config, permission, id, 'Created', createInput);
}

async function runUpdate<K extends Resource>(
  ctx: CommandContext,
  input: CommandInput,
  config: ReferenceModuleConfig<K>,
  permission: Permission
): Promise<CommandResult> {
  const id = input.positional ?? '';
  const expectedRevision = readExpectedRevision(input, config, 'update');
  if (input.flags.get('--publish') === true) {
    return await runPublishUpdate(ctx, input, config, permission, id, expectedRevision);
  }
  return await runInputUpdate(ctx, input, config, permission, id, expectedRevision);
}

async function runPublishUpdate<K extends Resource>(
  ctx: CommandContext,
  input: CommandInput,
  config: ReferenceModuleConfig<K>,
  permission: Permission,
  id: string,
  expectedRevision: number
): Promise<CommandResult> {
  if (input.flags.has('--input')) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--publish', 'Do not pass --input when publishing.', config.name)
    );
  }
  if (!(await confirmWrite(ctx, config, 'Publish', id, expectedRevision))) {
    return cancelledWrite(ctx, id);
  }
  return finishWrite(ctx, config, permission, id, 'Published', {
    operation: 'publish',
    id,
    expectedRevision,
  } as WriteInput<WritableResource>);
}

async function runInputUpdate<K extends Resource>(
  ctx: CommandContext,
  input: CommandInput,
  config: ReferenceModuleConfig<K>,
  permission: Permission,
  id: string,
  expectedRevision: number
): Promise<CommandResult> {
  const payload = await readPayload(ctx, input, config, 'update');
  const value = parseUpdateValue(config, payload);
  if (!(await confirmWrite(ctx, config, 'Update', id, expectedRevision))) {
    return cancelledWrite(ctx, id);
  }
  return finishWrite(ctx, config, permission, id, 'Updated', {
    operation: 'update',
    id,
    expectedRevision,
    value,
  });
}

async function runDelete<K extends Resource>(
  ctx: CommandContext,
  input: CommandInput,
  config: ReferenceModuleConfig<K>,
  permission: Permission
): Promise<CommandResult> {
  const id = input.positional ?? '';
  const expectedRevision = readExpectedRevision(input, config, 'delete');
  if (!(await confirmWrite(ctx, config, 'Delete', id, expectedRevision))) {
    return cancelledWrite(ctx, id);
  }
  return finishWrite(ctx, config, permission, id, 'Deleted', {
    operation: 'delete',
    id,
    expectedRevision,
  });
}

async function finishWrite<K extends Resource>(
  ctx: CommandContext,
  config: ReferenceModuleConfig<K>,
  permission: Permission,
  id: string,
  verb: string,
  input: WriteInput<WritableResource>
): Promise<CommandResult> {
  const result = await executeWrite(ctx, config, permission, id, (session) =>
    ctx.backend.writeReference(session.sessionId, config.resource as WritableResource, input)
  );
  const label = config.labelWriteResult?.(result as WriteResult<K & WritableResource>) ?? id;
  return {
    data: result,
    stdout: [referenceWriteResult(ctx.targetLabel, verb, config.noun, label)],
  };
}

async function executeWrite<K extends Resource, T>(
  ctx: CommandContext,
  config: ReferenceModuleConfig<K>,
  permission: Permission,
  id: string,
  work: (session: ActiveSession) => Promise<T>
): Promise<T> {
  return ctx.withProgress(referenceWriteProgress(config.noun, ctx.targetLabel), async () => {
    const session = await requireSession(ctx);
    try {
      return await work(session);
    } catch (error) {
      throw await backendFailure(ctx, session, error, permission, {
        operation: 'write',
        id,
        config,
      });
    }
  });
}

function parseCreateValue<K extends Resource>(
  config: ReferenceModuleConfig<K>,
  payload: unknown
): CreateMap[K] {
  if (config.parseCreate === undefined) throw new CliFailure('INTERNAL', internal());
  return config.parseCreate(payload);
}

function parseUpdateValue<K extends Resource>(
  config: ReferenceModuleConfig<K>,
  payload: unknown
): UpdateMap[K] {
  if (config.parseUpdate === undefined) throw new CliFailure('INTERNAL', internal());
  return config.parseUpdate(payload);
}

// ─── Argument and payload reading ────────────────────────────────────────────

function readCursor<K extends Resource>(
  input: CommandInput,
  config: ReferenceModuleConfig<K>
): string | null {
  const flag = input.flags.get('--cursor');
  if (flag === undefined) return null;
  if (typeof flag !== 'string' || flag === '') {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--cursor', 'Use the token printed by the previous list.', config.name)
    );
  }
  return flag;
}

// fallow-ignore-next-line complexity
function readExpectedRevision<K extends Resource>(
  input: CommandInput,
  config: ReferenceModuleConfig<K>,
  command: 'update' | 'delete'
): number {
  const flag = input.flags.get('--expect-revision');
  if (flag === undefined) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageFlagRequired('--expect-revision', `${config.name} ${command}`, config.name)
    );
  }
  const value = typeof flag === 'string' ? flag : '';
  if (!/^\d+$/.test(value)) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--expect-revision', 'Use a whole number of 1 or more.', config.name)
    );
  }
  const revision = Number(value);
  if (!Number.isSafeInteger(revision) || revision < 1) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--expect-revision', 'Use a whole number of 1 or more.', config.name)
    );
  }
  return revision;
}

// fallow-ignore-next-line complexity
async function readPayload<K extends Resource>(
  ctx: CommandContext,
  input: CommandInput,
  config: ReferenceModuleConfig<K>,
  command: 'create' | 'update'
): Promise<unknown> {
  const flag = input.flags.get('--input');
  if (flag === undefined || (typeof flag === 'string' && flag.trim() === '')) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageFlagRequired('--input', `${config.name} ${command}`, config.name)
    );
  }
  const path = typeof flag === 'string' ? flag : '';
  let text: string;
  try {
    text = await ctx.readInput(path);
  } catch {
    throw new CliFailure('INVALID_INPUT', inputFileUnreadable());
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new CliFailure('INVALID_INPUT', inputFileMalformed());
  }
}

// ─── Confirmation and output ─────────────────────────────────────────────────

// fallow-ignore-next-line complexity
async function confirmWrite<K extends Resource>(
  ctx: CommandContext,
  config: ReferenceModuleConfig<K>,
  verb: string,
  id: string,
  expectedRevision: number | null,
  idLabel?: string
): Promise<boolean> {
  if (ctx.yes) return true;
  for (const line of referenceWriteConfirmationLines({
    verb,
    noun: config.noun,
    targetLabel: ctx.targetLabel,
    ...(idLabel === undefined ? {} : { idLabel }),
    id,
    expectedRevision,
  })) {
    ctx.note(line);
  }
  const answer = (await ctx.terminal.readVisible(writeConfirmationPrompt())).trim().toLowerCase();
  return answer === 'y' || answer === 'yes';
}

function cancelledWrite(ctx: CommandContext, id: string): CommandResult {
  ctx.note(writeCancelledNotice());
  return { data: { id, changed: false }, stdout: [] };
}

function notFound<K extends Resource>(
  config: ReferenceModuleConfig<K>,
  id: string,
  ctx: CommandContext
): CliFailure {
  return new CliFailure('NOT_FOUND', referenceNotFound(config.noun, id, ctx.targetLabel));
}

// ─── Backend failure mapping ─────────────────────────────────────────────────

interface FailureContext<K extends Resource> {
  operation: 'read' | 'write';
  id?: string;
  config: ReferenceModuleConfig<K>;
}

// fallow-ignore-next-line complexity
async function backendFailure<K extends Resource>(
  ctx: CommandContext,
  session: ActiveSession,
  error: unknown,
  permission: Permission,
  options: FailureContext<K>
): Promise<CliFailure> {
  if (error instanceof BackendError && error.kind === 'unreachable') {
    return options.operation === 'write'
      ? new CliFailure(
          'TARGET_UNAVAILABLE',
          referenceWriteOutcomeUnknown({
            targetLabel: ctx.targetLabel,
            moduleName: options.config.name,
            id: options.id ?? null,
            devFlag: ctx.devFlag,
          }),
          { details: { writeOutcomeUnknown: true } }
        )
      : new CliFailure('TARGET_UNAVAILABLE', unavailable(ctx.targetLabel));
  }
  const decision = await classifyBackendFailure(ctx, session, error, { permission });
  if (decision !== 'still_authenticated') return decision;
  if (!(error instanceof BackendError)) return new CliFailure('INTERNAL', internal());
  switch (error.kind) {
    case 'write_disabled':
      return new CliFailure('WRITE_DISABLED', writeDisabled(ctx.targetLabel), {
        followUp: [writeDisabledHint(ctx.targetLabel)],
      });
    case 'conflict':
      return conflictFailure(error);
    case 'not_found':
      return notFound(options.config, options.id ?? '', ctx);
    case 'invalid_input':
    case 'reference_in_use':
      return new CliFailure(
        error.kind === 'reference_in_use' ? 'REFERENCE_IN_USE' : 'INVALID_INPUT',
        invalidInput()
      );
    default:
      return new CliFailure('INTERNAL', internal());
  }
}

// fallow-ignore-next-line complexity
function conflictFailure(error: BackendError): CliFailure {
  const expected = error.details?.expectedRevision;
  const current = error.details?.currentRevision;
  const details =
    expected === undefined && current === undefined
      ? {}
      : {
          details: {
            ...(expected === undefined ? {} : { expectedRevision: expected }),
            ...(current === undefined ? {} : { currentRevision: current }),
          },
        };
  if (expected !== undefined && current !== undefined) {
    return new CliFailure('CONFLICT', writeConflict(expected, current), details);
  }
  // A taken id has no expected revision; the target still rejected the write, not the session.
  return new CliFailure('CONFLICT', invalidInput(), details);
}

// ─── Payload validators shared by every resource ─────────────────────────────

/** Payload validators shared by every resource; throw CliFailure INVALID_INPUT, never echo values. */
export function readPayloadObject(payload: unknown): Record<string, unknown> {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw invalidPayload('the top-level value');
  }
  return payload as Record<string, unknown>;
}

export function readPayloadString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string') throw invalidPayload(key);
  return value;
}

export function readPayloadInteger(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isInteger(value)) throw invalidPayload(key);
  return value;
}

/** `null` and a missing key both mean "no value"; any other type is invalid. */
export function readPayloadNullableString(
  record: Record<string, unknown>,
  key: string
): string | null {
  const value = record[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw invalidPayload(key);
  return value;
}

export function rejectUnknownPayloadKeys(
  record: Record<string, unknown>,
  allowed: readonly string[]
): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) throw invalidPayload(key);
  }
}

export function invalidPayload(field: string): CliFailure {
  return new CliFailure('INVALID_INPUT', invalidPayloadField(field));
}
