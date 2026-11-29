import { APPLICATIONS_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import {
  writeCancelled,
  writeConfirmationLines,
  writeNoop,
  writeOutcomeUnknown,
  writeProgress,
  writePromptInput,
  writeResult,
} from './copy';
import type { WriteAction } from './copy';
import { loadApplication } from './show';
import { internal } from '../../core/copy';
import { CliFailure } from '../../core/failure';
import type { CommandContext, CommandInput, CommandResult, CommandSpec } from '../../core/registry';
import { classifyBackendFailure, requireSession } from '../../core/session';
import type { ActiveSession } from '../../core/session';
import { BackendError } from '../../ports/JcepBackend';
import type { ApplicationRecord } from '../../ports/JcepBackend';

export const archiveCommand = createWriteCommand('archive');
export const unarchiveCommand = createWriteCommand('unarchive');

function createWriteCommand(action: WriteAction): CommandSpec {
  return {
    name: action,
    summary:
      action === 'archive'
        ? 'Archive an application. Needs --prod or --dev.'
        : 'Restore an archived application. Needs --prod or --dev.',
    positional: { name: 'applicationId', label: 'application ID', usageName: 'id' },
    changesData: true,
    run: (ctx, input) => runWrite(ctx, input, action),
  };
}

interface PreparedWrite {
  session: ActiveSession;
  record: ApplicationRecord;
}

/**
 * The single write path for archive and unarchive. Target, target-conflict and `--yes` policy is
 * enforced by the dispatcher before a backend exists; this function only checks state and confirms.
 */
async function runWrite(
  ctx: CommandContext,
  input: CommandInput,
  action: WriteAction
): Promise<CommandResult> {
  const applicationId = input.positional ?? '';
  const { session, record } = await ctx.withProgress(
    writeProgress(ctx.targetLabel),
    async (): Promise<PreparedWrite> => {
      const active = await requireSession(ctx);
      const found = await loadApplication(ctx, active, applicationId);
      return { session: active, record: found };
    }
  );
  const archived = record.archivedAt !== null;
  if (isNoOp(action, archived)) return noOpResult(ctx, applicationId, record, archived);
  if (!(await shouldWrite(ctx, action, record)))
    return cancelledResult(ctx, applicationId, archived);
  await mutate(ctx, session, action, applicationId);
  return {
    data: { applicationId, archived: action === 'archive', changed: true },
    stdout: [writeResult(ctx.targetLabel, action, applicationId, record.fullName)],
  };
}

function isNoOp(action: WriteAction, archived: boolean): boolean {
  return action === 'archive' ? archived : !archived;
}

/** `--yes` never prompts; everything else asks before the mutation. */
async function shouldWrite(
  ctx: CommandContext,
  action: WriteAction,
  record: ApplicationRecord
): Promise<boolean> {
  if (ctx.yes) return true;
  return confirmWrite(ctx, action, record);
}

function cancelledResult(
  ctx: CommandContext,
  applicationId: string,
  archived: boolean
): CommandResult {
  ctx.note(writeCancelled());
  return { data: { applicationId, archived, changed: false }, stdout: [] };
}

function noOpResult(
  ctx: CommandContext,
  applicationId: string,
  record: ApplicationRecord,
  archived: boolean
): CommandResult {
  return {
    data: { applicationId, archived, changed: false },
    stdout: [writeNoop(ctx.targetLabel, archived, applicationId, record.fullName)],
  };
}

async function confirmWrite(
  ctx: CommandContext,
  action: WriteAction,
  record: ApplicationRecord
): Promise<boolean> {
  for (const line of writeConfirmationLines({
    action,
    targetLabel: ctx.targetLabel,
    applicationId: record._id,
    fullName: record.fullName,
  })) {
    ctx.note(line);
  }
  const answer = (await ctx.terminal.readVisible(writePromptInput())).trim().toLowerCase();
  return answer === 'y' || answer === 'yes';
}

// fallow-ignore-next-line complexity
async function mutate(
  ctx: CommandContext,
  session: ActiveSession,
  action: WriteAction,
  applicationId: string
): Promise<void> {
  try {
    if (action === 'archive') {
      await ctx.backend.archiveApplication(session.sessionId, applicationId);
    } else {
      await ctx.backend.unarchiveApplication(session.sessionId, applicationId);
    }
  } catch (error) {
    if (error instanceof BackendError && error.kind === 'unreachable') {
      throw new CliFailure(
        'TARGET_UNAVAILABLE',
        writeOutcomeUnknown(ctx.targetLabel, applicationId, ctx.devFlag)
      );
    }
    const decision = await classifyBackendFailure(ctx, session, error, {
      permission: APPLICATIONS_MANAGE_PERMISSION,
    });
    throw decision === 'still_authenticated' ? new CliFailure('INTERNAL', internal()) : decision;
  }
}
