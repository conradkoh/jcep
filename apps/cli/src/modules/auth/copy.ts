import { notLoggedInPhrase } from '../../core/copy';
import type { NotLoggedInReason } from '../../core/copy';
import { sanitizeInline } from '../../core/terminalSafe';
import type { TargetLabel } from '../../core/types';

type AccessLevel = 'user' | 'system_admin';

function account(name: string, accessLevel: AccessLevel): string {
  return `${sanitizeInline(name)} (${accessLevel})`;
}

export function loginGuide(): string {
  return 'Generate a code from your Profile settings on your logged-in device ("Generate Login Code").';
}

export function loginValidity(): string {
  return 'Codes are case-insensitive and valid for 1 minute.';
}

export function loginPrompt(): string {
  return 'Login code (8 characters, dash optional): ';
}

export function loginProgress(targetLabel: TargetLabel): string {
  return `Verifying login code with ${targetLabel}...`;
}

export function checkingLogin(targetLabel: TargetLabel): string {
  return `Checking login on ${targetLabel}...`;
}

export function signingOut(targetLabel: TargetLabel): string {
  return `Signing out of ${targetLabel}...`;
}

export function loginAlready(
  targetLabel: TargetLabel,
  name: string,
  accessLevel: AccessLevel
): string {
  return `Already logged in to ${targetLabel} as ${account(name, accessLevel)}. Use --force to log in again.`;
}

export function loginStaleStored(targetLabel: TargetLabel, reason: NotLoggedInReason): string {
  return `Stored login for ${targetLabel} is no longer valid (${notLoggedInPhrase(reason)}). Logging in again.`;
}

export function loginForceSigningOut(targetLabel: TargetLabel): string {
  return `Signing out the existing ${targetLabel} login first.`;
}

export function loginForceFailed(targetLabel: TargetLabel): string {
  return `Warning: could not sign out the previous ${targetLabel} login. It may still be active.`;
}

export function loginSuccess(
  targetLabel: TargetLabel,
  name: string,
  accessLevel: AccessLevel
): string {
  return `Logged in to ${targetLabel} as ${account(name, accessLevel)}.`;
}

export function loginNoPermission(): string {
  return 'Warning: this account does not have applications:manage. Application commands will return forbidden.';
}

export function loginInvalidCode(): string {
  return 'Error: Invalid login code. Generate a new code and try again.';
}

export function loginExpired(): string {
  return 'Error: This login code has expired. Generate a new code and try again.';
}

export function loginRateLimited(seconds: number): string {
  return `Error: Too many failed login attempts. Try again in ${seconds} seconds.`;
}

export function loginUserMissing(): string {
  return 'Error: The account for this login code no longer exists.';
}

export function loginDisabled(targetLabel: TargetLabel): string {
  return `Error: Login is disabled on ${targetLabel}. Your login code was not used.`;
}

export function loginUnreachable(targetLabel: TargetLabel): string {
  return `Error: Could not reach ${targetLabel}. No login was saved.`;
}

export function loginSavedIdentityFailed(targetLabel: TargetLabel, devFlag: string): string {
  return `Error: Login saved for ${targetLabel}, but the account check failed. Run: pnpm jcep auth whoami${devFlag}`;
}

export function loginSaveFailed(targetLabel: TargetLabel, serverSessionRevoked: boolean): string {
  return serverSessionRevoked
    ? `Error: Could not save the login for ${targetLabel} on this machine. The server session was signed out, so no login is stored.`
    : `Error: Could not save the login for ${targetLabel} on this machine. The server session may still be active. Ask the project owner to revoke it.`;
}

export function logoutSuccess(targetLabel: TargetLabel): string {
  return `Logged out of ${targetLabel}.`;
}

export function logoutNone(targetLabel: TargetLabel): string {
  return `Not logged in to ${targetLabel}.`;
}

export function logoutUnreachable(targetLabel: TargetLabel): string {
  return `Error: Could not reach ${targetLabel}. The stored login for ${targetLabel} was removed from this machine.`;
}

export function logoutUnreachableHint(): string {
  return 'The server session may still be active. Ask the project owner to revoke it.';
}

export function usageCodeRequired(): string {
  return 'Error: A login code is required. Run in a terminal to be asked for it, or pass --code <code>.';
}

export function usageCodeEmpty(): string {
  return 'Error: No login code entered. Nothing was stored.';
}
