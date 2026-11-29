import { APPLICATIONS_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { summaryProgress } from './copy';
import { renderSummary } from './render';
import type { ApplicationsSummaryView } from './render';
import { internal } from '../../core/copy';
import { CliFailure } from '../../core/failure';
import type { CommandContext, CommandResult, CommandSpec } from '../../core/registry';
import { classifyBackendFailure, requireSession } from '../../core/session';

export const summaryCommand: CommandSpec = {
  name: 'summary',
  summary: 'Show total applications and counts per year.',
  changesData: false,
  run: runSummary,
};

async function runSummary(ctx: CommandContext): Promise<CommandResult> {
  const result = await ctx.withProgress(summaryProgress(ctx.targetLabel), async () => {
    const session = await requireSession(ctx);
    try {
      return await ctx.backend.getApplicationsCountByYear(session.sessionId);
    } catch (error) {
      const decision = await classifyBackendFailure(ctx, session, error, {
        permission: APPLICATIONS_MANAGE_PERMISSION,
      });
      throw decision === 'still_authenticated' ? new CliFailure('INTERNAL', internal()) : decision;
    }
  });
  const years = [...result.years]
    .sort((left, right) => right - left)
    .map((submissionYear) => ({ submissionYear, count: result.countByYear[submissionYear] ?? 0 }));
  const view: ApplicationsSummaryView = {
    target: ctx.targetLabel,
    totalCount: result.totalCount,
    years,
  };
  return {
    data: { scope: 'active_and_archived', totalCount: result.totalCount, years },
    stdout: renderSummary(view),
  };
}
