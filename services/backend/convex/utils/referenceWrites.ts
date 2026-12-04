import { ConvexError } from 'convex/values';
import type { SessionId } from 'convex-helpers/server/sessions';

import { requireAuthenticatedPermission } from '../../application/auth';
import type { Permission } from '../../application/auth';
import { featureFlags } from '../../config/featureFlags';
import { getAuthUser } from '../../modules/auth/session';
import type { MutationCtx, QueryCtx } from '../_generated/server';

const REFERENCE_WRITES_ENV = 'JCEP_REFERENCE_WRITES_ENABLED';
const WRITE_DISABLED_MESSAGE = 'Reference data writes are disabled';

/** Off unless the deployment sets the exact string `true`. No client-side override. */
export function isReferenceWriteEnabled(): boolean {
  const raw = process.env[REFERENCE_WRITES_ENV];
  if (raw === undefined) return featureFlags.referenceDataWritesDefault;
  return raw === 'true';
}

/**
 * Authentication and permission are checked first, so an unauthenticated caller can never learn
 * the gate state. The gate is checked before any read or write in the calling mutation.
 */
export async function requireReferenceWrite(
  ctx: MutationCtx,
  args: { sessionId: SessionId },
  permission: Permission
): Promise<void> {
  const user = await getAuthUser(ctx, args);
  requireAuthenticatedPermission(user, permission);
  if (!isReferenceWriteEnabled()) {
    throw new ConvexError({ code: 'WRITE_DISABLED', message: WRITE_DISABLED_MESSAGE });
  }
}

/** Read-side twin of `requireReferenceWrite`: authentication and permission, no write gate. */
export async function requireReferenceRead(
  ctx: QueryCtx | MutationCtx,
  args: { sessionId: SessionId },
  permission: Permission
): Promise<void> {
  const user = await getAuthUser(ctx, args);
  requireAuthenticatedPermission(user, permission);
}

export function invalidReferenceInput(
  message: string
): ConvexError<{ code: string; message: string }> {
  return new ConvexError({ code: 'INVALID_INPUT', message });
}

export function referenceInUse(message: string): ConvexError<{ code: string; message: string }> {
  return new ConvexError({ code: 'REFERENCE_IN_USE', message });
}

export function referenceRowNotFound(
  message = 'Reference row not found'
): ConvexError<{ code: string; message: string }> {
  return new ConvexError({ code: 'NOT_FOUND', message });
}

/** A write that clashes with the current state of other rows. The operator maps it to CONFLICT. */
export function referenceConflict(message: string): ConvexError<{ code: string; message: string }> {
  return new ConvexError({ code: 'CONFLICT', message });
}

/** Trim a name and refuse a blank result. The trimmed value is the one to store. */
export function requireNonblankName(value: string, label: string): string {
  const trimmed = value.trim();
  if (trimmed === '') throw invalidReferenceInput(`${label} must not be blank`);
  return trimmed;
}

/** Typed CAS failure; the domain owns the record lookup, comparison and atomic mutation. */
export function requireExpectedRevision(current: number, expected: number): void {
  if (current === expected) return;
  throw new ConvexError({
    code: 'CONFLICT',
    message: 'Revision mismatch',
    expectedRevision: expected,
    currentRevision: current,
  });
}
