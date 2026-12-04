'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useRef } from 'react';

import {
  buildReviewManagementFormHref,
  REVIEW_MANAGEMENT_PATH,
  type ReviewFormHref,
  type ReviewManagementFormStatus,
  type ReviewManagementStateKey,
  type ReviewManagementTab,
  readReviewManagementRotation,
  readReviewManagementTabs,
  readReviewManagementYear,
} from '@/modules/review/utils/reviewNavigation';
import type { Rotation } from '@/modules/rotations/types';

/** A `null` value deletes the key from the URL. A missing key keeps its current value. */
type ManagementUrlChange = Partial<Record<ReviewManagementStateKey, string | null>>;
type RouteParams = Pick<URLSearchParams, 'get' | 'has'>;

function isReviewManagementTab(value: unknown): value is ReviewManagementTab {
  return value === 'generate' || value === 'browse';
}

function isReviewManagementFormStatus(value: unknown): value is ReviewManagementFormStatus {
  return value === 'active' || value === 'archived';
}

/** The URL omits the rotation key for All Rotations. */
function rotationParam(rotation: string): string | null {
  return rotation === 'all' ? null : rotation;
}

/** True when the URL names no year, rotation, or rotation identifier. */
function hasNoRotationFilter(params: RouteParams): boolean {
  return !params.has('year') && !params.has('rotation') && !params.has('rotationId');
}

/** Reads route state. Generate can auto-select when the URL has no rotation filter keys. */
// fallow-ignore-next-line complexity
function readRouteFilters(params: RouteParams, rotations: readonly Rotation[] | undefined) {
  const { tab, formStatus } = readReviewManagementTabs(params);
  const rotationId = params.get('rotationId');
  const selectedRotationMeta = rotations?.find((rotation) => rotation._id === rotationId);
  return {
    selectedYear: readReviewManagementYear(
      params.get('year'),
      new Date().getFullYear(),
      selectedRotationMeta?.rotationYear
    ),
    selectedRotation: readReviewManagementRotation(params.get('rotation')),
    selectedRotationId: selectedRotationMeta?._id ?? null,
    selectedRotationMeta,
    tab,
    formStatus,
    shouldAutoSelectCurrentRotation: tab === 'generate' && hasNoRotationFilter(params),
  };
}

/**
 * Builds the next Review Management URL.
 * The current search string is cloned and the canonical tabs are seeded.
 * The requested keys then win over the seeded values.
 */
function buildManagementUrl(
  current: URLSearchParams,
  tabs: { tab: ReviewManagementTab; formStatus: ReviewManagementFormStatus },
  changes: ManagementUrlChange
): string {
  const params = new URLSearchParams(current.toString());
  params.set('tab', tabs.tab);
  params.set('formStatus', tabs.formStatus);
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  return `${REVIEW_MANAGEMENT_PATH}?${params.toString()}`;
}

/**
 * Owns the Review Management route state.
 * The URL is the only source of truth for the tabs, the year, the rotation, and the rotation identifier.
 * Every write keeps both tab keys in the URL.
 *
 * @param rotations - The loaded rotation list, used to resolve the rotation identifier
 */
export function useReviewManagementFilters(rotations: readonly Rotation[] | undefined) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const route = readRouteFilters(searchParams, rotations);
  const { selectedYear, selectedRotation, tab, formStatus } = route;

  /** Form links from this page return here with the same tabs and filters. */
  const getFormHref: ReviewFormHref = useCallback(
    (formId) => buildReviewManagementFormHref(formId, searchParams),
    [searchParams]
  );

  /**
   * Set synchronously before every explicit push, and kept for this mount.
   * A delayed automatic replacement then cannot overwrite a user's navigation.
   */
  const hasExplicitNavigation = useRef(false);

  const writeUrl = useCallback(
    (
      changes: ManagementUrlChange,
      options?: { scroll: false },
      method: 'push' | 'replace' = 'push'
    ) => {
      if (method === 'replace' && hasExplicitNavigation.current) return;
      const href = buildManagementUrl(searchParams, { tab, formStatus }, changes);
      if (method === 'replace') {
        router.replace(href, options);
        return;
      }
      hasExplicitNavigation.current = true;
      router.push(href, options);
    },
    [router, searchParams, tab, formStatus]
  );

  /** Writes the automatic selection without a history entry. */
  const handleAutoSelectRotation = useCallback(
    (rotationId: Id<'rotations'>, year: number, rotationNumber: number) => {
      writeUrl(
        { year: String(year), rotation: String(rotationNumber), rotationId },
        { scroll: false },
        'replace'
      );
    },
    [writeUrl]
  );

  const handleYearChange = useCallback((year: string) => writeUrl({ year }), [writeUrl]);

  const handleRotationChange = useCallback(
    (rotation: string) =>
      writeUrl({ year: String(selectedYear), rotation: rotationParam(rotation) }),
    [writeUrl, selectedYear]
  );

  const handleRotationIdChange = useCallback(
    (rotationId: Id<'rotations'> | null, sync?: { year: number; rotationNumber: number }) => {
      writeUrl({
        year: String(sync?.year ?? selectedYear),
        rotation: rotationParam(sync ? String(sync.rotationNumber) : selectedRotation),
        rotationId,
      });
    },
    [writeUrl, selectedYear, selectedRotation]
  );

  const handleViewCurrentRotation = useCallback(
    (currentYear: number, currentRotation: number) => {
      writeUrl({
        year: String(currentYear),
        rotation: String(currentRotation),
        rotationId: null,
      });
    },
    [writeUrl]
  );

  const handleTabChange = useCallback(
    (value: unknown) => {
      if (!isReviewManagementTab(value) || value === tab) return;
      writeUrl({ tab: value }, { scroll: false });
    },
    [writeUrl, tab]
  );

  const handleFormStatusChange = useCallback(
    (value: unknown) => {
      if (!isReviewManagementFormStatus(value) || value === formStatus) return;
      writeUrl({ formStatus: value }, { scroll: false });
    },
    [writeUrl, formStatus]
  );

  return {
    ...route,
    getFormHref,
    handleYearChange,
    handleRotationChange,
    handleRotationIdChange,
    handleAutoSelectRotation,
    handleViewCurrentRotation,
    handleTabChange,
    handleFormStatusChange,
  };
}
