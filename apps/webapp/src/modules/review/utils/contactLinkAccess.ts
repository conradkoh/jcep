import type { Id } from '@workspace/backend/convex/_generated/dataModel';

import type { ReviewFormStatus } from '../types';

export interface ContactLinkAccessInput {
  isTokenAccess: boolean;
  status: ReviewFormStatus | null;
  isAdmin: boolean;
  isCreator: boolean;
  hasDirectoryManage: boolean;
}

function isEditableStatus(status: ReviewFormStatus | null): boolean {
  return status !== null && status !== 'submitted';
}

function hasFormEditAuthority(input: ContactLinkAccessInput): boolean {
  return input.hasDirectoryManage && (input.isAdmin || input.isCreator);
}

/** R6: signed-in, form edit authority, directory:manage, and not submitted. */
export function resolveContactLinkAccess(input: ContactLinkAccessInput): boolean {
  if (input.isTokenAccess || !isEditableStatus(input.status)) return false;
  return hasFormEditAuthority(input);
}

/** R8: a valid, unexpired token on an unsubmitted form edits both contact fields. */
export function resolveTokenContactLinkAccess(status: ReviewFormStatus | null): boolean {
  return isEditableStatus(status);
}

/** True when the signed-in user created the form. A missing form or user is false. */
export function isFormCreator(
  form: { createdBy: Id<'users'> } | null | undefined,
  userId: Id<'users'> | undefined
): boolean {
  return form != null && userId !== undefined && form.createdBy === userId;
}
