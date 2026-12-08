import { DIRECTORY_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { missingContact, showProgress } from './copy';
import { renderDetail } from './render';
import { CliFailure } from '../../core/failure';
import type { CommandResult, CommandSpec } from '../../core/registry';
import { operatorRead, readMemberId } from '../operatorCommands';

const MODULE = 'contacts';

export const showCommand: CommandSpec = {
  name: 'show',
  summary: 'Show one contact, including personal data.',
  positional: { name: 'memberId', label: 'member ID', usageName: 'memberId' },
  helpLines: ['Shows personal data. Do not paste it into shared logs.'],
  changesData: false,
  run: async (ctx, input): Promise<CommandResult> => {
    const memberId = readMemberId(input.positional ?? '', 'member ID', MODULE);
    const detail = await ctx.withProgress(showProgress(ctx.targetLabel), () =>
      operatorRead(ctx, DIRECTORY_MANAGE_PERMISSION, (sessionId) =>
        ctx.backend.getContact(sessionId, memberId)
      )
    );
    if (detail === null) {
      throw new CliFailure('NOT_FOUND', missingContact(memberId, ctx.targetLabel));
    }
    return { data: detail, stdout: renderDetail(detail) };
  },
};
