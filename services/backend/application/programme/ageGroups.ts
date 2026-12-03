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

/** Presentation projection: the review label plus the context-specific application description. */
export interface AgeGroupPresentation {
  code: AgeGroup;
  reviewLabel: string;
  applicationDescription: string;
}
