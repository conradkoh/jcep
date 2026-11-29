import {
  authNotLoggedIn,
  authRemoved,
  authUnreachableKept,
  forbidden,
  internal,
  unavailable,
} from './copy';
import type { NotLoggedInReason } from './copy';
import { CliFailure } from './failure';
import type { CommandContext } from './registry';
import { CredentialStoreError } from '../ports/CredentialStore';
import type { StoredCredential } from '../ports/CredentialStore';
import { BackendError } from '../ports/JcepBackend';
import type { AuthState, AuthenticatedIdentity } from '../ports/JcepBackend';

export type CredentialLoad =
  | { status: 'none' }
  | { status: 'unusable'; reason: 'stored_login_unusable' | 'stored_login_other_deployment' }
  | { status: 'ok'; credential: StoredCredential };

export interface ActiveSession {
  sessionId: string;
  identity: AuthenticatedIdentity;
}

type StoredRead = { kind: 'ok'; credential: StoredCredential | null } | { kind: 'unusable' };

/**
 * Reads the local credential for the current target without contacting it. A corrupt, insecure or
 * foreign-deployment credential is `unusable`; the caller chooses to discard or overwrite it.
 */
export async function loadCredential(ctx: CommandContext): Promise<CredentialLoad> {
  const read = await readStored(ctx);
  if (read.kind === 'unusable') return { status: 'unusable', reason: 'stored_login_unusable' };
  const credential = read.credential;
  if (credential === null) return { status: 'none' };
  if (credential.deploymentUrl !== ctx.deployment.url) {
    return { status: 'unusable', reason: 'stored_login_other_deployment' };
  }
  return { status: 'ok', credential };
}

async function readStored(ctx: CommandContext): Promise<StoredRead> {
  try {
    return { kind: 'ok', credential: await ctx.credentials.read(ctx.target) };
  } catch (error) {
    if (error instanceof CredentialStoreError) return { kind: 'unusable' };
    throw error;
  }
}

/** Preflight for every command that needs a live session. No data call is made on a stale one. */
export async function requireSession(ctx: CommandContext): Promise<ActiveSession> {
  const credential = requireLoadedCredential(ctx, await loadCredential(ctx));
  const state = await stateOrFailure(ctx, credential.sessionId);
  if (state.state === 'authenticated') {
    return { sessionId: credential.sessionId, identity: state };
  }
  throw await staleSessionFailure(ctx, credential.sessionId, state.reason);
}

function requireLoadedCredential(ctx: CommandContext, loaded: CredentialLoad): StoredCredential {
  if (loaded.status === 'ok') return loaded.credential;
  throw notLoggedIn(ctx, loaded.status === 'none' ? 'no_stored_login' : loaded.reason, false);
}

async function stateOrFailure(ctx: CommandContext, sessionId: string): Promise<AuthState> {
  try {
    return await ctx.backend.getState(sessionId);
  } catch (error) {
    throw sessionFailure(ctx, error);
  }
}

/**
 * Removes a credential the server has already rejected. The compare-and-delete is best-effort, not
 * atomic: the file is read, then unlinked in a separate step. If a concurrent login replaces the
 * file in that window, its fresh credential is deleted and the user must log in again. A mismatched
 * `onlyIfSessionId` never deletes. Shared with login's after-save identity check.
 */
export async function staleSessionFailure(
  ctx: CommandContext,
  sessionId: string,
  reason: 'session_not_found' | 'session_deauthorized' | 'user_not_found'
): Promise<CliFailure> {
  let removed = true;
  try {
    await ctx.credentials.remove(ctx.target, { onlyIfSessionId: sessionId });
  } catch {
    removed = false;
  }
  return new CliFailure('NOT_LOGGED_IN', authNotLoggedIn(ctx.targetLabel, reason, ctx.devFlag), {
    details: { reason, localCredentialRemoved: removed },
    followUp: removed ? [authRemoved(ctx.targetLabel)] : [],
  });
}

export type BackendFailureDecision = CliFailure | 'still_authenticated';

type Recheck = { kind: 'state'; state: AuthState } | { kind: 'failure'; failure: CliFailure };

/**
 * Policy for a data-call failure after requireSession: unreachable and forbidden map directly,
 * anything else re-checks the session and either becomes a stale-login failure or reports that the
 * caller should decide (`still_authenticated`).
 */
export async function classifyBackendFailure(
  ctx: CommandContext,
  session: ActiveSession,
  error: unknown,
  options: { permission: string }
): Promise<BackendFailureDecision> {
  if (isUnreachable(error))
    return new CliFailure('TARGET_UNAVAILABLE', unavailable(ctx.targetLabel));
  if (isForbidden(error)) return forbiddenFailure(ctx, options.permission);
  return classifyByRecheck(ctx, session);
}

async function classifyByRecheck(
  ctx: CommandContext,
  session: ActiveSession
): Promise<BackendFailureDecision> {
  const recheck = await recheckState(ctx, session.sessionId);
  if (recheck.kind === 'failure') return recheck.failure;
  if (recheck.state.state === 'authenticated') return 'still_authenticated';
  return staleSessionFailure(ctx, session.sessionId, recheck.state.reason);
}

async function recheckState(ctx: CommandContext, sessionId: string): Promise<Recheck> {
  try {
    return { kind: 'state', state: await ctx.backend.getState(sessionId) };
  } catch (error) {
    return { kind: 'failure', failure: recheckFailure(ctx, error) };
  }
}

function recheckFailure(ctx: CommandContext, error: unknown): CliFailure {
  if (isUnreachable(error))
    return new CliFailure('TARGET_UNAVAILABLE', unavailable(ctx.targetLabel));
  return new CliFailure('INTERNAL', internal());
}

function forbiddenFailure(ctx: CommandContext, permission: string): CliFailure {
  return new CliFailure('FORBIDDEN', forbidden(ctx.targetLabel, permission, ctx.devFlag), {
    details: { permission },
  });
}

function isUnreachable(error: unknown): boolean {
  return error instanceof BackendError && error.kind === 'unreachable';
}

function isForbidden(error: unknown): boolean {
  return error instanceof BackendError && error.kind === 'forbidden';
}

function notLoggedIn(
  ctx: CommandContext,
  reason: NotLoggedInReason,
  localCredentialRemoved: boolean
): CliFailure {
  return new CliFailure('NOT_LOGGED_IN', authNotLoggedIn(ctx.targetLabel, reason, ctx.devFlag), {
    details: { reason, localCredentialRemoved },
  });
}

function sessionFailure(ctx: CommandContext, error: unknown): CliFailure {
  if (isUnreachable(error)) {
    return new CliFailure('TARGET_UNAVAILABLE', authUnreachableKept(ctx.targetLabel));
  }
  return new CliFailure('INTERNAL', internal());
}
