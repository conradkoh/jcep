import { APPLICATIONS_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { notFound, showProgress } from './copy';
import { renderDetail } from './render';
import { CliFailure } from '../../core/failure';
import type { CommandContext, CommandInput, CommandResult, CommandSpec } from '../../core/registry';
import { classifyBackendFailure, requireSession } from '../../core/session';
import type { ActiveSession } from '../../core/session';
import type { ApplicationRecord } from '../../ports/JcepBackend';

export const showCommand: CommandSpec = {
  name: 'show',
  summary: 'Show every field of one application.',
  helpLines: ['Shows applicant personal data. Do not paste it', 'into shared logs.'],
  positional: { name: 'applicationId', label: 'application ID' },
  changesData: false,
  run: runShow,
};

async function runShow(ctx: CommandContext, input: CommandInput): Promise<CommandResult> {
  const applicationId = input.positional ?? '';
  const record = await ctx.withProgress(showProgress(ctx.targetLabel), async () => {
    const session = await requireSession(ctx);
    return loadApplication(ctx, session, applicationId);
  });
  return { data: toShowData(record), stdout: renderDetail(record) };
}

/**
 * Reads one application, mapping a null record and any still-authenticated failure (including a
 * malformed Convex id) to the not-found contract. Shared with the write path's pre-check.
 */
export async function loadApplication(
  ctx: CommandContext,
  session: ActiveSession,
  applicationId: string
): Promise<ApplicationRecord> {
  let record: ApplicationRecord | null;
  try {
    record = await ctx.backend.getApplication(session.sessionId, applicationId);
  } catch (error) {
    const decision = await classifyBackendFailure(ctx, session, error, {
      permission: APPLICATIONS_MANAGE_PERMISSION,
    });
    if (decision === 'still_authenticated') throw notFoundFailure(ctx, applicationId);
    throw decision;
  }
  if (record === null) throw notFoundFailure(ctx, applicationId);
  return record;
}

function notFoundFailure(ctx: CommandContext, applicationId: string): CliFailure {
  return new CliFailure('NOT_FOUND', notFound(ctx.targetLabel, applicationId));
}

/** Raw values only; the renderer sanitises what it prints. */
function toShowData(record: ApplicationRecord) {
  return {
    applicationId: record._id,
    memberId: record.memberId,
    fullName: record.fullName,
    contactNumber: record.contactNumber,
    submittedAt: record.submittedAt,
    submissionYear: record.submissionYear,
    ageGroupChoice1: record.ageGroupChoice1,
    reasonForChoice1: record.reasonForChoice1,
    ageGroupChoice2: record.ageGroupChoice2,
    reasonForChoice2: record.reasonForChoice2,
    acknowledgedMottoAndPledge: record.acknowledgedMottoAndPledge,
    archived: record.archivedAt !== null,
    archivedAt: record.archivedAt,
    archivedBy: record.archivedBy,
    userId: record.userId,
  };
}
