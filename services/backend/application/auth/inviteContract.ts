import { v } from 'convex/values';

/** Server default expiry when the caller asks for a timed invite (design C11). */
export const DEFAULT_EXPIRY_DAYS = 30;

/** Display order; `_getInviteStatus` keeps its own precedence order. */
export const inviteStatuses = [
  { code: 'active', label: 'Active' },
  { code: 'disabled', label: 'Disabled' },
  { code: 'expired', label: 'Expired' },
  { code: 'used', label: 'Used' },
] as const;

export type InviteStatus = (typeof inviteStatuses)[number]['code'];

export const inviteStatusValidator = v.union(
  v.literal('active'),
  v.literal('disabled'),
  v.literal('expired'),
  v.literal('used')
);
