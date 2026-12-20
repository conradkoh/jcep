/**
 * Signed-in review-form access.
 *
 * One resolver replaces the inline user-ID checks in `reviewForms.ts`. A signed-in viewer is
 * allowed when they hold `reviews:manage`, match a user-ID field, or match a contact link.
 * Token (bearer link) paths never call this: link access is unchanged.
 * See docs/application/review-form-link-access.md.
 */
import { getContactForUser } from './store';
import { hasPermission, REVIEWS_MANAGE_PERMISSION } from '../../application/auth';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';

export interface ReviewViewerAccess {
  isAdmin: boolean;
  isBuddy: boolean;
  isJC: boolean;
}

/**
 * Resolve what a signed-in user may do on a form: by permission, by user ID, or by contact link.
 * Token (bearer link) paths never call this. See docs/application/review-form-link-access.md.
 */
// fallow-ignore-next-line complexity
export async function resolveReviewViewer(
  ctx: QueryCtx | MutationCtx,
  form: Doc<'reviewForms'>,
  user: Doc<'users'>,
  viewerContactId?: Id<'contacts'> | null
): Promise<ReviewViewerAccess> {
  const isAdmin = hasPermission(user, REVIEWS_MANAGE_PERMISSION);
  const contactId = viewerContactId ?? (await getContactForUser(ctx, user._id))?._id ?? null;
  return {
    isAdmin,
    isBuddy:
      form.buddyUserId === user._id || (contactId !== null && form.buddyContactId === contactId),
    isJC:
      form.juniorCommanderUserId === user._id ||
      (contactId !== null && form.juniorCommanderContactId === contactId),
  };
}
