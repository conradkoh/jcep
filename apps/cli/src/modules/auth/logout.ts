import {
  logoutNone,
  logoutSuccess,
  logoutUnreachable,
  logoutUnreachableHint,
  signingOut,
} from './copy';
import { internal } from '../../core/copy';
import { CliFailure } from '../../core/failure';
import type { CommandContext, CommandResult, CommandSpec } from '../../core/registry';
import { loadCredential } from '../../core/session';
import { BackendError } from '../../ports/JcepBackend';

export const logoutCommand: CommandSpec = {
  name: 'logout',
  summary: 'Sign out and remove the stored login.',
  changesData: false,
  run: runLogout,
};

async function runLogout(ctx: CommandContext): Promise<CommandResult> {
  const loaded = await loadCredential(ctx);
  if (loaded.status !== 'ok') {
    if (loaded.status === 'unusable') await removeCredential(ctx, undefined);
    return { data: { status: 'not_logged_in' }, stdout: [logoutNone(ctx.targetLabel)] };
  }

  const { credential } = loaded;
  const failure = await signOut(ctx, credential.sessionId);
  await removeCredential(ctx, credential.sessionId);

  if (failure === null) {
    return { data: { status: 'logged_out' }, stdout: [logoutSuccess(ctx.targetLabel)] };
  }
  throw logoutFailure(ctx, failure);
}

async function signOut(ctx: CommandContext, sessionId: string): Promise<BackendError | null> {
  try {
    await ctx.withProgress(signingOut(ctx.targetLabel), () => ctx.backend.logout(sessionId));
    return null;
  } catch (error) {
    return error instanceof BackendError
      ? error
      : new BackendError('function_error', { cause: error });
  }
}

async function removeCredential(ctx: CommandContext, sessionId: string | undefined): Promise<void> {
  try {
    await ctx.credentials.remove(
      ctx.target,
      sessionId === undefined ? undefined : { onlyIfSessionId: sessionId }
    );
  } catch {
    throw new CliFailure('INTERNAL', internal());
  }
}

function logoutFailure(ctx: CommandContext, failure: BackendError): CliFailure {
  const details = { serverSessionMayBeActive: true };
  const followUp = [logoutUnreachableHint()];
  if (failure.kind === 'unreachable') {
    return new CliFailure('TARGET_UNAVAILABLE', logoutUnreachable(ctx.targetLabel), {
      details,
      followUp,
    });
  }
  return new CliFailure('INTERNAL', internal(), { details, followUp });
}
