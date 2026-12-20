import { DIRECTORY_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { listHeading, listProgress, moreRowsHint, truncatedNotice } from './copy';
import { readStage, readStatus } from './flags';
import { renderList } from './render';
import { usageBadFlagValue } from '../../core/copy';
import { CliFailure } from '../../core/failure';
import type { CommandResult, CommandSpec } from '../../core/registry';
import { flagValue, mapOptional, operatorRead, requireText } from '../operatorCommands';

const MODULE = 'contacts';

/** Split a repeated or comma-joined tag flag. Blank entries are refused. */
function readTags(value: string): string[] {
  const tags = value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
  if (tags.length === 0) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--tag', 'Use a tag such as jcep_batch:2027.', MODULE)
    );
  }
  return tags;
}

export const listCommand: CommandSpec = {
  name: 'list',
  summary: 'List directory contacts. One page per run.',
  flags: [
    {
      name: '--search',
      value: { placeholder: 'text' },
      summary: 'Name word, member ID, phone number or email address.',
    },
    {
      name: '--stage',
      value: { placeholder: 'stage' },
      summary: 'One contact stage.',
      helpLines: ['contact_only, applicant, candidate,', 'junior_commander or commander.'],
    },
    {
      name: '--status',
      value: { placeholder: 'active|archived|merged' },
      summary: 'Status filter. The default is active.',
    },
    {
      name: '--tag',
      value: { placeholder: 'ns:value' },
      summary: 'One active tag. Repeat, or join with commas.',
      helpLines: ['Several tags combine with OR.', 'Example: jcep_batch:2027.'],
      repeatable: true,
    },
    {
      name: '--cursor',
      value: { placeholder: 'token' },
      summary: 'Continue from the previous page.',
    },
  ],
  helpLines: ['List rows show the last four phone digits and no email.'],
  changesData: false,
  // fallow-ignore-next-line complexity
  run: async (ctx, input): Promise<CommandResult> => {
    const search = mapOptional(flagValue(ctx, input, '--search'), (value) =>
      requireText(value, 'search text', MODULE)
    );
    const stage = mapOptional(flagValue(ctx, input, '--stage'), readStage);
    const status = mapOptional(flagValue(ctx, input, '--status'), readStatus);
    const tags = mapOptional(flagValue(ctx, input, '--tag'), readTags);
    const cursor = flagValue(ctx, input, '--cursor') ?? null;
    const page = await ctx.withProgress(listProgress(ctx.targetLabel), () =>
      operatorRead(ctx, DIRECTORY_MANAGE_PERMISSION, (sessionId) =>
        ctx.backend.listContacts(sessionId, { search, stage, status, tags, cursor })
      )
    );
    if (page.nextCursor !== null) ctx.note(moreRowsHint(page.nextCursor, ctx.devFlag));
    if (page.truncated) ctx.note(truncatedNotice());
    const table = renderList(page.items, ctx.targetLabel);
    return {
      data: page,
      stdout: page.items.length === 0 ? table : [listHeading(page.items.length), '', ...table],
    };
  },
};
