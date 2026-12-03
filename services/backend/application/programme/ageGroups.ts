/**
 * The canonical age-group protocol (design A4/A5, C1).
 *
 * Codes and their order are protocol. Displayed labels live in the database
 * (`ageGroupOptions`) from the additive rollout onward; nothing here is a label.
 */
import { v } from 'convex/values';

export const ageGroupCodes = ['RK', 'DR', 'AR', 'ER'] as const;

export type AgeGroup = (typeof ageGroupCodes)[number];

export const ageGroupValidator = v.union(
  v.literal('RK'),
  v.literal('DR'),
  v.literal('AR'),
  v.literal('ER')
);

export function isAgeGroup(value: string): value is AgeGroup {
  return (ageGroupCodes as readonly string[]).includes(value);
}

/** A resolved age-group option: the review label plus the application-facing description. */
export interface AgeGroupOption {
  code: AgeGroup;
  reviewLabel: string;
  /** The operator override when set, otherwise the review label (design C1). */
  applicationDescription: string;
}

/** `applicationDescriptionOverride: null`/absent means "use the review label in both contexts". */
export function resolveAgeGroupOption(row: {
  code: AgeGroup;
  reviewLabel: string;
  applicationDescriptionOverride?: string | null;
}): AgeGroupOption {
  return {
    code: row.code,
    reviewLabel: row.reviewLabel,
    applicationDescription: row.applicationDescriptionOverride ?? row.reviewLabel,
  };
}
