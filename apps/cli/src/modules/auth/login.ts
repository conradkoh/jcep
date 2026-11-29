import { randomUUID } from 'node:crypto';

import { APPLICATIONS_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import {
  checkingLogin,
  loginAlready,
  loginDisabled,
  loginExpired,
  loginForceFailed,
  loginForceSigningOut,
  loginGuide,
  loginInvalidCode,
  loginNoPermission,
  loginPrompt,
  loginProgress,
  loginRateLimited,
  loginSaveFailed,
  loginSavedIdentityFailed,
  loginStaleStored,
  loginSuccess,
  loginUnreachable,
  loginUserMissing,
  loginValidity,
  usageCodeEmpty,
  usageCodeRequired,
} from './copy';
import { authUnreachableKept, internal } from '../../core/copy';
import { CliFailure } from '../../core/failure';
import type { CommandContext, CommandInput, CommandResult, CommandSpec } from '../../core/registry';
import { loadCredential, staleSessionFailure } from '../../core/session';
import type { CliErrorDetails } from '../../core/types';
import type { StoredCredential } from '../../ports/CredentialStore';
import { BackendError } from '../../ports/JcepBackend';
import type {
  AuthState,
  AuthenticatedIdentity,
  VerifyLoginCodeResult,
} from '../../ports/JcepBackend';

export const loginCommand: CommandSpec = {
  name: 'login',
  summary: 'Log in with a login code from the webapp.',
  flags: [
    {
      name: '--code',
      value: { placeholder: 'code' },
      summary: 'Use this code instead of the prompt.',
      helpLines: ['Visible in shell history. Prefer the prompt.'],
    },
    { name: '--force', summary: 'Sign out the stored login first, then log in.' },
  ],
  changesData: false,
  run: runLogin,
};

type RejectedResult = Extract<VerifyLoginCodeResult, { success: false }>;

interface PreparedLogin {
  result: CommandResult | null;
  replacedExistingLogin: boolean;
}

async function runLogin(ctx: CommandContext, input: CommandInput): Promise<CommandResult> {
  const existing = await loadCredential(ctx);
  const prepared = await prepareForLogin(ctx, existing, input.flags.get('--force') === true);
  if (prepared.result !== null) return prepared.result;

  const code = await resolveCode(ctx, requestedCodeFrom(input));
  const sessionId = randomUUID();
  await verifyCode(ctx, code, sessionId);
  await saveCredential(ctx, sessionId);
  return finishLogin(ctx, sessionId, prepared.replacedExistingLogin);
}

function requestedCodeFrom(input: CommandInput): string | undefined {
  const flag = input.flags.get('--code');
  return typeof flag === 'string' ? flag.trim() : undefined;
}

/** An existing login either short-circuits the command or is discarded before a fresh login. */
async function prepareForLogin(
  ctx: CommandContext,
  existing: Awaited<ReturnType<typeof loadCredential>>,
  force: boolean
): Promise<PreparedLogin> {
  if (existing.status !== 'ok') return { result: null, replacedExistingLogin: false };
  if (!force) {
    return {
      result: await probeStoredLogin(ctx, existing.credential),
      replacedExistingLogin: false,
    };
  }
  await signOutStoredLogin(ctx, existing.credential);
  return { result: null, replacedExistingLogin: true };
}

async function probeStoredLogin(
  ctx: CommandContext,
  credential: StoredCredential
): Promise<CommandResult | null> {
  const probe = await ctx.withProgress(checkingLogin(ctx.targetLabel), () =>
    probeGetState(ctx, credential.sessionId)
  );
  if (probe instanceof BackendError) {
    if (probe.kind === 'unreachable') {
      throw new CliFailure('TARGET_UNAVAILABLE', authUnreachableKept(ctx.targetLabel));
    }
    throw new CliFailure('INTERNAL', internal());
  }
  if (probe.state === 'authenticated') return alreadyLoggedIn(ctx, probe);
  const reason = probe.reason;
  await removeStoredCredential(ctx, credential.sessionId);
  ctx.note(loginStaleStored(ctx.targetLabel, reason));
  return null;
}

async function probeGetState(
  ctx: CommandContext,
  sessionId: string
): Promise<AuthState | BackendError> {
  try {
    return await ctx.backend.getState(sessionId);
  } catch (error) {
    return error instanceof BackendError
      ? error
      : new BackendError('function_error', { cause: error });
  }
}

function alreadyLoggedIn(ctx: CommandContext, identity: AuthenticatedIdentity): CommandResult {
  return {
    data: {
      status: 'already_logged_in',
      name: identity.name,
      accessLevel: identity.accessLevel,
      canManageApplications: canManage(identity),
      replacedExistingLogin: false,
    },
    stdout: [loginAlready(ctx.targetLabel, identity.name, identity.accessLevel)],
  };
}

async function signOutStoredLogin(
  ctx: CommandContext,
  credential: StoredCredential
): Promise<void> {
  ctx.note(loginForceSigningOut(ctx.targetLabel));
  try {
    await ctx.backend.logout(credential.sessionId);
  } catch {
    ctx.note(loginForceFailed(ctx.targetLabel));
  }
  await removeStoredCredential(ctx, credential.sessionId);
}

async function removeStoredCredential(ctx: CommandContext, sessionId: string): Promise<void> {
  try {
    await ctx.credentials.remove(ctx.target, { onlyIfSessionId: sessionId });
  } catch {
    // A later login overwrites the file; cleanup must never block the new login.
  }
}

async function resolveCode(
  ctx: CommandContext,
  requestedCode: string | undefined
): Promise<string> {
  if (requestedCode !== undefined) return requireCode(requestedCode);
  return promptForCode(ctx);
}

function requireCode(code: string): string {
  if (code === '') throw new CliFailure('USAGE_CODE_REQUIRED', usageCodeRequired());
  return code;
}

async function promptForCode(ctx: CommandContext): Promise<string> {
  if (!ctx.interactive) throw new CliFailure('USAGE_CODE_REQUIRED', usageCodeRequired());
  ctx.note(loginGuide());
  ctx.note(loginValidity());
  return requireEnteredCode((await ctx.terminal.readHidden(loginPrompt())).trim());
}

function requireEnteredCode(entered: string): string {
  if (entered === '') throw new CliFailure('USAGE_CODE_REQUIRED', usageCodeEmpty());
  return entered;
}

async function verifyCode(ctx: CommandContext, code: string, sessionId: string): Promise<void> {
  const result = await verifyWithProgress(ctx, code, sessionId);
  if (result.success) return;
  throw rejection(ctx, result);
}

async function verifyWithProgress(
  ctx: CommandContext,
  code: string,
  sessionId: string
): Promise<VerifyLoginCodeResult> {
  try {
    return await ctx.withProgress(loginProgress(ctx.targetLabel), () =>
      ctx.backend.verifyLoginCode({ code, sessionId })
    );
  } catch (error) {
    if (error instanceof BackendError && error.kind === 'unreachable') {
      throw new CliFailure('TARGET_UNAVAILABLE', loginUnreachable(ctx.targetLabel));
    }
    throw new CliFailure('INTERNAL', internal());
  }
}

const REJECTED_LINE: Record<
  RejectedResult['reason'],
  (ctx: CommandContext, result: RejectedResult) => string
> = {
  invalid_code: () => loginInvalidCode(),
  code_expired: () => loginExpired(),
  rate_limited: (_ctx, result) => loginRateLimited(result.retryAfterSeconds ?? 60),
  user_not_found: () => loginUserMissing(),
  feature_disabled: (ctx) => loginDisabled(ctx.targetLabel),
};

function rejection(ctx: CommandContext, result: RejectedResult): CliFailure {
  return new CliFailure(rejectionCode(result.reason), REJECTED_LINE[result.reason](ctx, result), {
    details: rejectionDetails(result),
  });
}

function rejectionCode(reason: RejectedResult['reason']): 'LOGIN_DISABLED' | 'LOGIN_CODE_REJECTED' {
  return reason === 'feature_disabled' ? 'LOGIN_DISABLED' : 'LOGIN_CODE_REJECTED';
}

function rejectionDetails(result: RejectedResult): CliErrorDetails {
  if (result.reason !== 'rate_limited') return { reason: result.reason };
  return { reason: result.reason, retryAfterSeconds: result.retryAfterSeconds ?? 60 };
}

async function saveCredential(ctx: CommandContext, sessionId: string): Promise<void> {
  try {
    await ctx.credentials.write(ctx.target, {
      sessionId,
      deploymentUrl: ctx.deployment.url,
      savedAt: ctx.clock.now(),
    });
  } catch {
    const revoked = await bestEffortLogout(ctx, sessionId);
    throw new CliFailure('INTERNAL', loginSaveFailed(ctx.targetLabel, revoked));
  }
}

/** Returns true when the server session is gone, so the copy can say so. */
async function bestEffortLogout(ctx: CommandContext, sessionId: string): Promise<boolean> {
  try {
    await ctx.backend.logout(sessionId);
    return true;
  } catch {
    return false;
  }
}

async function finishLogin(
  ctx: CommandContext,
  sessionId: string,
  replacedExistingLogin: boolean
): Promise<CommandResult> {
  const identity = await checkSavedLogin(ctx, sessionId);
  if (!canManage(identity)) ctx.note(loginNoPermission());
  return {
    data: {
      status: 'logged_in',
      name: identity.name,
      accessLevel: identity.accessLevel,
      canManageApplications: canManage(identity),
      replacedExistingLogin,
    },
    stdout: [loginSuccess(ctx.targetLabel, identity.name, identity.accessLevel)],
  };
}

async function checkSavedLogin(
  ctx: CommandContext,
  sessionId: string
): Promise<AuthenticatedIdentity> {
  const state = await readSavedState(ctx, sessionId);
  if (state.state === 'authenticated') return state;
  throw await staleSessionFailure(ctx, sessionId, state.reason);
}

async function readSavedState(ctx: CommandContext, sessionId: string): Promise<AuthState> {
  try {
    return await ctx.backend.getState(sessionId);
  } catch (error) {
    if (error instanceof BackendError && error.kind === 'unreachable') {
      throw new CliFailure(
        'TARGET_UNAVAILABLE',
        loginSavedIdentityFailed(ctx.targetLabel, ctx.devFlag),
        { details: { reason: 'identity_check_unreachable' } }
      );
    }
    throw new CliFailure('INTERNAL', internal());
  }
}

function canManage(identity: AuthenticatedIdentity): boolean {
  return identity.permissions.includes(APPLICATIONS_MANAGE_PERMISSION);
}
