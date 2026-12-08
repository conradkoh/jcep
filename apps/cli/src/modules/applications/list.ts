import { APPLICATIONS_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { listProgress, usageBadYear } from './copy';
import { renderList } from './render';
import type { ApplicationListGroup, ApplicationsListView } from './render';
import { internal } from '../../core/copy';
import { CliFailure } from '../../core/failure';
import type { CommandContext, CommandInput, CommandResult, CommandSpec } from '../../core/registry';
import { classifyBackendFailure, requireSession } from '../../core/session';
import type { ApplicationRow } from '../../ports/JcepBackend';

const YEAR_PATTERN = /^\d{4}$/;

export const listCommand: CommandSpec = {
  name: 'list',
  summary: 'List applications, grouped by submission year.',
  flags: [
    { name: '--archived', summary: 'Show archived applications only. Default is active.' },
    { name: '--year', value: { placeholder: 'yyyy' }, summary: 'Show one submission year only.' },
  ],
  changesData: false,
  run: runList,
};

async function runList(ctx: CommandContext, input: CommandInput): Promise<CommandResult> {
  const year = readYear(input.flags.get('--year'));
  const archived = input.flags.get('--archived') === true;
  const result = await ctx.withProgress(listProgress(ctx.targetLabel), async () => {
    const session = await requireSession(ctx);
    try {
      return await ctx.backend.listApplications(session.sessionId, archived);
    } catch (error) {
      const decision = await classifyBackendFailure(ctx, session, error, {
        permission: APPLICATIONS_MANAGE_PERMISSION,
      });
      throw decision === 'still_authenticated' ? new CliFailure('INTERNAL', internal()) : decision;
    }
  });
  const groups = groupRows(result, year);
  const totalCount = groups.reduce((total, group) => total + group.applications.length, 0);
  const view: ApplicationsListView = {
    target: ctx.targetLabel,
    archived,
    year,
    totalCount,
    groups,
  };
  return { data: toListData(view), stdout: renderList(view) };
}

/** Reads `--year` before any dependency call, so a bad value never touches the backend. */
function readYear(flag: string | true | undefined): number | null {
  if (flag === undefined) return null;
  const value = typeof flag === 'string' ? flag : '';
  if (!YEAR_PATTERN.test(value))
    throw new CliFailure('USAGE_INVALID_ARGUMENT', usageBadYear(value));
  return Number(value);
}

function groupRows(
  result: Awaited<ReturnType<CommandContext['backend']['listApplications']>>,
  year: number | null
): ApplicationListGroup[] {
  return [...result.years]
    .sort((left, right) => right - left)
    .filter((candidate) => year === null || candidate === year)
    .map((submissionYear) => ({
      submissionYear,
      applications: result.groupedByYear[submissionYear] ?? [],
    }))
    .filter((group) => group.applications.length > 0);
}

function toListData(view: ApplicationsListView) {
  return {
    view: view.archived ? 'archived' : 'active',
    year: view.year,
    totalCount: view.totalCount,
    groups: view.groups.map((group) => ({
      submissionYear: group.submissionYear,
      count: group.applications.length,
      applications: group.applications.map((application: ApplicationRow) => ({
        applicationId: application._id,
        memberId: application.memberId,
        fullName: application.fullName,
        submittedAt: application.submittedAt,
        submissionYear: application.submissionYear,
        ageGroupChoice1: application.ageGroupChoice1,
        ageGroupChoice2: application.ageGroupChoice2,
        archivedAt: application.archivedAt,
      })),
    })),
  };
}
