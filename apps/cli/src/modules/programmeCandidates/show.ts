import { DIRECTORY_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { CliFailure } from '../../core/failure';
import type { CommandResult, CommandSpec } from '../../core/registry';
import { missingCandidate, notACandidate } from '../contacts/copy';
import { renderDetail } from '../contacts/render';
import { operatorRead, readMemberId } from '../operatorCommands';

const MODULE = 'programme-candidates';

export const showCommand: CommandSpec = {
  name: 'show',
  summary: 'Show one candidate through its contact record.',
  positional: { name: 'memberId', label: 'member ID', usageName: 'memberId' },
  helpLines: ['Shows personal data. Do not paste it into shared logs.'],
  changesData: false,
  run: async (ctx, input): Promise<CommandResult> => {
    const memberId = readMemberId(input.positional ?? '', 'member ID', MODULE);
    const detail = await ctx.withProgress(`Loading candidate from ${ctx.targetLabel}...`, () =>
      operatorRead(ctx, DIRECTORY_MANAGE_PERMISSION, (sessionId) =>
        ctx.backend.getContact(sessionId, memberId)
      )
    );
    if (detail === null) {
      throw new CliFailure('NOT_FOUND', missingCandidate(memberId, ctx.targetLabel));
    }
    if (!detail.roles.some((role) => role.role === 'candidate')) {
      throw new CliFailure('NOT_FOUND', notACandidate(memberId, ctx.targetLabel));
    }
    return { data: detail, stdout: renderDetail(detail) };
  },
};
