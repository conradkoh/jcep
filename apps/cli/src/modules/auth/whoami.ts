import { APPLICATIONS_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { checkingLogin } from './copy';
import { renderWhoami } from './render';
import type { CommandContext, CommandResult, CommandSpec } from '../../core/registry';
import { requireSession } from '../../core/session';

export const whoamiCommand: CommandSpec = {
  name: 'whoami',
  summary: 'Show who you are on the target.',
  changesData: false,
  targetBanner: false,
  run: runWhoami,
};

async function runWhoami(ctx: CommandContext): Promise<CommandResult> {
  const session = await ctx.withProgress(checkingLogin(ctx.targetLabel), () => requireSession(ctx));
  const canManageApplications = session.identity.permissions.includes(
    APPLICATIONS_MANAGE_PERMISSION
  );
  const view = {
    target: ctx.targetLabel,
    name: session.identity.name,
    accessLevel: session.identity.accessLevel,
    authMethod: session.identity.authMethod,
    canManageApplications,
  };
  return {
    data: {
      name: view.name,
      accessLevel: view.accessLevel,
      authMethod: view.authMethod,
      canManageApplications,
    },
    stdout: renderWhoami(view),
  };
}
