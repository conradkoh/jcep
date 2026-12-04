'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback } from 'react';

import {
  buildReviewManagementFormHref,
  REVIEW_MANAGEMENT_PATH,
  type ReviewFormHref,
  type ReviewManagementFormStatus,
  type ReviewManagementTab,
  readReviewManagementTabs,
} from '@/modules/review/utils/reviewNavigation';

type ManagementUrlKey = 'tab' | 'formStatus' | 'year' | 'rotation' | 'rotationId';
/** A `null` value deletes the key from the URL. A missing key keeps its current value. */
type ManagementUrlChange = Partial<Record<ManagementUrlKey, string | null>>;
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

/** Reads the year. A missing or empty year defaults to the current year. */
function readYear(params: RouteParams): number {
  return Number.parseInt(params.get('year') || String(new Date().getFullYear()));
}

/** Reads the rotation identifier. An empty value means no identifier. */
function readRotationId(params: RouteParams): Id<'rotations'> | null {
  const value = params.get('rotationId');
  return value ? (value as Id<'rotations'>) : null;
}

/** Reads the route state. Automatic rotation selection runs only on a bare Generate route. */
function readRouteFilters(params: RouteParams) {
  const { tab, formStatus } = readReviewManagementTabs(params);
  return {
    selectedYear: readYear(params),
    selectedRotation: params.get('rotation') || 'all',
    selectedRotationId: readRotationId(params),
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
 */
export function useReviewManagementFilters() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const route = readRouteFilters(searchParams);
  const { selectedYear, selectedRotation, tab, formStatus } = route;

  /** Form links from this page return here with the same tabs and filters. */
  const getFormHref: ReviewFormHref = useCallback(
    (formId) => buildReviewManagementFormHref(formId, searchParams),
    [searchParams]
  );

  const writeUrl = useCallback(
    (changes: ManagementUrlChange, options?: { scroll: false }) => {
      router.push(buildManagementUrl(searchParams, { tab, formStatus }, changes), options);
    },
    [router, searchParams, tab, formStatus]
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
    handleViewCurrentRotation,
    handleTabChange,
    handleFormStatusChange,
  };
}
