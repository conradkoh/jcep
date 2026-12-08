import { DIRECTORY_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { renderCandidateList } from './render';
import { usageBadFlagValue } from '../../core/copy';
import { CliFailure } from '../../core/failure';
import type { CommandResult, CommandSpec } from '../../core/registry';
import { moreRowsHint, truncatedNotice } from '../contacts/copy';
import { flagValue, mapOptional, operatorRead } from '../operatorCommands';

const MODULE = 'programme-candidates';
const BATCH_YEAR_PATTERN = /^\d{4}$/;

function readBatchYearFlag(value: string): number {
  if (!BATCH_YEAR_PATTERN.test(value)) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--batch', 'Use a four-digit year, for example 2027.', MODULE)
    );
  }
  return Number(value);
}

export const listCommand: CommandSpec = {
  name: 'list',
  summary: 'List candidates. One page per run.',
  flags: [
    {
      name: '--batch',
      value: { placeholder: 'yyyy' },
      summary: 'Show one JCEP batch year only.',
    },
    {
      name: '--cursor',
      value: { placeholder: 'token' },
      summary: 'Continue from the previous page.',
    },
  ],
  helpLines: ['Rows show member, name, birth year and batch years.'],
  changesData: false,
  run: async (ctx, input): Promise<CommandResult> => {
    const batchYear = mapOptional(flagValue(ctx, input, '--batch'), readBatchYearFlag);
    const cursor = flagValue(ctx, input, '--cursor') ?? null;
    const page = await ctx.withProgress(`Loading candidates from ${ctx.targetLabel}...`, () =>
      operatorRead(ctx, DIRECTORY_MANAGE_PERMISSION, (sessionId) =>
        ctx.backend.listCandidates(sessionId, { batchYear, cursor })
      )
    );
    if (page.nextCursor !== null) ctx.note(moreRowsHint(page.nextCursor, ctx.devFlag));
    if (page.truncated) ctx.note(truncatedNotice());
    return { data: page, stdout: renderCandidateList(page.items, ctx.targetLabel) };
  },
};
