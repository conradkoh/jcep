/**
 * Canonical directory keys for the operator label catalogue (design A7).
 *
 * Effective-role presets and user types are protocol keys with a fixed order; the human
 * labels live in the database (`userDirectoryLabels`) from the additive rollout onward.
 */
import { v } from 'convex/values';

/** Ordered presets (design A7/B8). Exported for the `user-role-presets` operator contract. */
export const effectiveRoleKeys = ['standard_user', 'jcep_admin', 'system_admin'] as const;
export type EffectiveRole = (typeof effectiveRoleKeys)[number];

export const userTypeKeys = ['full', 'anonymous'] as const;
export type UserType = (typeof userTypeKeys)[number];

/** Presets first, then user types — the order every catalogue reader returns. */
export const directoryLabelKeys = [...effectiveRoleKeys, ...userTypeKeys] as const;
export type DirectoryLabelKey = (typeof directoryLabelKeys)[number];

export const directoryLabelKeyValidator = v.union(
  v.literal('standard_user'),
  v.literal('jcep_admin'),
  v.literal('system_admin'),
  v.literal('full'),
  v.literal('anonymous')
);

export function isDirectoryLabelKey(value: string): value is DirectoryLabelKey {
  return (directoryLabelKeys as readonly string[]).includes(value);
}
