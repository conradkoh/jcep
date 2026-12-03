'use client';

import type { AgeGroup, AgeGroupOption } from '@workspace/backend/application/programme/ageGroups';
import { api } from '@workspace/backend/convex/_generated/api';
import { useQuery } from 'convex/react';

/** Fixed copy: a configuration failure never surfaces a backend message. */
const AGE_GROUP_OPTIONS_UNAVAILABLE =
  'Age group options are unavailable. Refresh the page to try again.';

export interface AgeGroupOptionsState {
  /** Ready options in protocol order; empty while loading or unavailable. */
  options: readonly AgeGroupOption[];
  isLoading: boolean;
  isReady: boolean;
  /** Fixed message when the catalogue is incomplete, otherwise `null`. */
  error: string | null;
}

interface AgeGroupOptionsResult {
  ready: boolean;
  value?: AgeGroupOption[];
}

function toOptionsState(result: AgeGroupOptionsResult | undefined): AgeGroupOptionsState {
  if (result === undefined) {
    return { options: [], isLoading: true, isReady: false, error: null };
  }
  if (result.ready === false) {
    return {
      options: [],
      isLoading: false,
      isReady: false,
      error: AGE_GROUP_OPTIONS_UNAVAILABLE,
    };
  }
  return {
    options: result.value ?? [],
    isLoading: false,
    isReady: true,
    error: null,
  };
}

/**
 * Reads the public option catalogue once per consumer. The query is reactive, so a repaired
 * catalogue recovers without a manual refetch; consumer gates must wait for `isReady`.
 */
export function useAgeGroupOptions(enabled = true): AgeGroupOptionsState {
  const result = useQuery(api.ageGroups.getOptions, enabled ? {} : 'skip');
  return toOptionsState(result);
}

/**
 * Pure projection: review surfaces read the review label, application surfaces read the
 * description (the operator override when set). An unknown code yields an empty label so the
 * caller can omit the needle instead of printing a code twice.
 */
export function getAgeGroupLabel(
  options: readonly AgeGroupOption[],
  code: AgeGroup,
  context: 'review' | 'application' = 'review'
): string {
  const option = options.find((candidate) => candidate.code === code);
  if (option === undefined) return '';
  return context === 'review' ? option.reviewLabel : option.applicationDescription;
}
