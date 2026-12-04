import { act, renderHook } from '@testing-library/react';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useReviewManagementFilters } from './useReviewManagementFilters';

import { resolveReviewReturnTo } from '@/modules/review/utils/reviewNavigation';
import type { Rotation } from '@/modules/rotations/types';

/** Shared mutable boundary for the Next navigation double. */
const nav = vi.hoisted(() => ({
  params: new URLSearchParams(),
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => nav.params,
}));

const ORIGIN = 'http://localhost';
const ROTATION_ID = 'r1' as Id<'rotations'>;

/** A typed rotation row for the identifier r1, linked to Rotation 2 of 2025. */
const ROTATION_R1: Rotation = {
  _id: ROTATION_ID,
  _creationTime: 0,
  rotationYear: 2025,
  rotationQuarter: 2,
  evaluationDate: 0,
  createdAt: 0,
  createdBy: 'u1' as Id<'users'>,
  participantCount: 1,
};

/** A loaded list that contains r1 and nothing else. */
const LOADED: readonly Rotation[] = [ROTATION_R1];

/** Returns the query of the most recent push as a plain object for literal comparison. */
function lastPushedQuery(): { pathname: string; query: Record<string, string> } {
  const href = nav.push.mock.lastCall?.[0] as string;
  const url = new URL(href, ORIGIN);
  return { pathname: url.pathname, query: Object.fromEntries(url.searchParams.entries()) };
}

function setUrl(query: string) {
  nav.params = new URLSearchParams(query);
}

type HookProps = { list: readonly Rotation[] | undefined };

/** Renders the filter hook with a route query and an explicit rotation list. `undefined` means loading. */
function renderFiltersWith(query: string, list: readonly Rotation[] | undefined) {
  setUrl(query);
  return renderHook(({ list: rotations }: HookProps) => useReviewManagementFilters(rotations), {
    initialProps: { list },
  });
}

/** Renders the filter hook with a route query and the loaded list that holds r1. */
function renderFilters(query: string) {
  return renderFiltersWith(query, LOADED);
}

const BROWSE_ARCHIVED = 'tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1';

describe('useReviewManagementFilters', () => {
  beforeEach(() => {
    nav.push.mockReset();
    nav.replace.mockReset();
    setUrl('');
  });

  describe('reads route state', () => {
    it('reads Browse Archived state and its three filters from the URL', () => {
      const { result } = renderFilters(BROWSE_ARCHIVED);

      expect(result.current.tab).toBe('browse');
      expect(result.current.formStatus).toBe('archived');
      expect(result.current.selectedYear).toBe(2025);
      expect(result.current.selectedRotation).toBe('2');
      expect(result.current.selectedRotationId).toBe(ROTATION_ID);
      expect(result.current.shouldAutoSelectCurrentRotation).toBe(false);
    });

    it('reads Generate Forms and Active when the URL has no tab values', () => {
      const { result } = renderFilters('year=2025');

      expect(result.current.tab).toBe('generate');
      expect(result.current.formStatus).toBe('active');
    });

    it('allows current rotation selection on a bare route', () => {
      const { result } = renderFilters('');

      expect(result.current.shouldAutoSelectCurrentRotation).toBe(true);
      expect(result.current.selectedRotation).toBe('all');
      expect(result.current.selectedRotationId).toBeNull();
    });

    it('allows current rotation selection on Generate with only the status key', () => {
      const { result } = renderFilters('tab=generate&formStatus=archived');

      expect(result.current.shouldAutoSelectCurrentRotation).toBe(true);
    });

    it('prevents current rotation selection when the URL names a Browse state', () => {
      const { result } = renderFilters('tab=browse');

      expect(result.current.shouldAutoSelectCurrentRotation).toBe(false);
    });

    it('prevents current rotation selection when the URL has an explicit filter', () => {
      const { result } = renderFilters('tab=generate&year=2025');

      expect(result.current.shouldAutoSelectCurrentRotation).toBe(false);
    });

    it.each([
      ['an empty year', 'tab=generate&year='],
      ['an invalid year', 'tab=generate&year=abc'],
      ['an empty rotation', 'tab=generate&rotation='],
      ['an invalid rotation', 'tab=generate&rotation=5'],
      ['an empty identifier', 'tab=generate&rotationId='],
      ['an unknown identifier', 'tab=generate&rotationId=unknown'],
    ])('counts %s as a present rotation filter key', (_label, query) => {
      const { result } = renderFilters(query);

      expect(result.current.shouldAutoSelectCurrentRotation).toBe(false);
    });
  });

  describe('malformed and unresolved route filters', () => {
    it('uses the visible defaults for malformed scalars and an unknown identifier', () => {
      const { result } = renderFilters('tab=generate&year=abc&rotation=5&rotationId=unknown');

      expect(result.current.selectedYear).toBe(new Date().getFullYear());
      expect(result.current.selectedRotation).toBe('all');
      expect(result.current.selectedRotationId).toBeNull();
      expect(result.current.shouldAutoSelectCurrentRotation).toBe(false);
    });

    it('keeps an unknown identifier unresolved while the rotation list is loading', () => {
      const { result } = renderFiltersWith('tab=generate&rotationId=unknown', undefined);

      expect(result.current.selectedRotationId).toBeNull();
    });

    it('resolves a known identifier only after its rotation list arrives', () => {
      const { result, rerender } = renderFiltersWith(
        'tab=generate&year=2025&rotationId=r1',
        undefined
      );

      expect(result.current.selectedRotationId).toBeNull();

      rerender({ list: LOADED });

      expect(result.current.selectedRotationId).toBe(ROTATION_ID);
    });

    it('treats an identifier missing from the loaded list as no selected rotation', () => {
      const { result } = renderFilters('tab=generate&rotationId=unknown');

      expect(result.current.selectedRotationId).toBeNull();
    });

    it('treats an empty loaded list as no selected rotation', () => {
      const { result } = renderFiltersWith('tab=generate&rotationId=r1', []);

      expect(result.current.selectedRotationId).toBeNull();
    });

    it('keeps a valid explicit year that differs from the linked rotation year', () => {
      const { result } = renderFilters('tab=generate&year=2023&rotationId=r1');

      expect(result.current.selectedYear).toBe(2023);
      expect(result.current.selectedRotationId).toBe(ROTATION_ID);
    });

    it('keeps the linked rotation year when it lies outside the picker window', () => {
      const OLD_ROTATION: Rotation = {
        ...ROTATION_R1,
        _id: 'r2' as Id<'rotations'>,
        rotationYear: 2020,
      };
      const { result } = renderFiltersWith('tab=generate&year=2020&rotationId=r2', [
        ROTATION_R1,
        OLD_ROTATION,
      ]);

      expect(result.current.selectedYear).toBe(2020);
    });
  });

  describe('form Back round trip', () => {
    it.each([
      ['Browse Archived', 'tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1'],
      ['Generate Active', 'tab=generate&formStatus=active&year=2025&rotation=2&rotationId=r1'],
    ])('restores the same tabs, year, rotation, and identifier for %s', (_label, query) => {
      const { result, rerender } = renderFilters(query);

      const formHref = result.current.getFormHref('f9' as Id<'reviewForms'>);
      const formUrl = new URL(formHref, ORIGIN);
      const backHref = resolveReviewReturnTo(
        formUrl.searchParams.get('returnTo'),
        formUrl.searchParams
      );
      setUrl(new URL(backHref, ORIGIN).search.slice(1));
      rerender({ list: LOADED });

      expect(result.current.tab).toBe(new URLSearchParams(query).get('tab'));
      expect(result.current.formStatus).toBe(new URLSearchParams(query).get('formStatus'));
      expect(result.current.selectedYear).toBe(2025);
      expect(result.current.selectedRotation).toBe('2');
      expect(result.current.selectedRotationId).toBe(ROTATION_ID);
    });
  });

  describe('year, rotation, and identifier writes keep both tab keys', () => {
    it('changes only the year', () => {
      const { result } = renderFilters(BROWSE_ARCHIVED);

      act(() => result.current.handleYearChange('2024'));

      expect(lastPushedQuery()).toEqual({
        pathname: '/app/review-management',
        query: {
          tab: 'browse',
          formStatus: 'archived',
          year: '2024',
          rotation: '2',
          rotationId: 'r1',
        },
      });
    });

    it('sets the rotation and keeps the year and identifier', () => {
      const { result } = renderFilters(BROWSE_ARCHIVED);

      act(() => result.current.handleRotationChange('3'));

      expect(lastPushedQuery().query).toEqual({
        tab: 'browse',
        formStatus: 'archived',
        year: '2025',
        rotation: '3',
        rotationId: 'r1',
      });
    });

    it('omits the rotation key when the rotation is all', () => {
      const { result } = renderFilters(BROWSE_ARCHIVED);

      act(() => result.current.handleRotationChange('all'));

      expect(lastPushedQuery().query).toEqual({
        tab: 'browse',
        formStatus: 'archived',
        year: '2025',
        rotationId: 'r1',
      });
    });

    it('deletes the identifier key when the identifier is cleared', () => {
      const { result } = renderFilters(BROWSE_ARCHIVED);

      act(() => result.current.handleRotationIdChange(null));

      expect(lastPushedQuery().query).toEqual({
        tab: 'browse',
        formStatus: 'archived',
        year: '2025',
        rotation: '2',
      });
    });

    it('applies the synchronised year and rotation with a new identifier', () => {
      const { result } = renderFilters(BROWSE_ARCHIVED);

      act(() =>
        result.current.handleRotationIdChange('r2' as Id<'rotations'>, {
          year: 2026,
          rotationNumber: 3,
        })
      );

      expect(lastPushedQuery().query).toEqual({
        tab: 'browse',
        formStatus: 'archived',
        year: '2026',
        rotation: '3',
        rotationId: 'r2',
      });
    });

    it('keeps the current year and rotation when no synchronisation is given', () => {
      const { result } = renderFilters(BROWSE_ARCHIVED);

      act(() => result.current.handleRotationIdChange('r3' as Id<'rotations'>));

      expect(lastPushedQuery().query).toEqual({
        tab: 'browse',
        formStatus: 'archived',
        year: '2025',
        rotation: '2',
        rotationId: 'r3',
      });
    });

    it('views the current rotation and clears the identifier', () => {
      const { result } = renderFilters(BROWSE_ARCHIVED);

      act(() => result.current.handleViewCurrentRotation(2026, 4));

      expect(lastPushedQuery().query).toEqual({
        tab: 'browse',
        formStatus: 'archived',
        year: '2026',
        rotation: '4',
      });
    });
  });

  describe('tab writes keep the three filters', () => {
    it('switches to Generate Forms and keeps Archived and the filters', () => {
      const { result } = renderFilters(BROWSE_ARCHIVED);

      act(() => result.current.handleTabChange('generate'));

      expect(lastPushedQuery().query).toEqual({
        tab: 'generate',
        formStatus: 'archived',
        year: '2025',
        rotation: '2',
        rotationId: 'r1',
      });
      expect(nav.push.mock.lastCall?.[1]).toEqual({ scroll: false });
    });

    it('switches to Active and keeps Browse and the filters', () => {
      const { result } = renderFilters(BROWSE_ARCHIVED);

      act(() => result.current.handleFormStatusChange('active'));

      expect(lastPushedQuery().query).toEqual({
        tab: 'browse',
        formStatus: 'active',
        year: '2025',
        rotation: '2',
        rotationId: 'r1',
      });
      expect(nav.push.mock.lastCall?.[1]).toEqual({ scroll: false });
    });

    it('skips a write when the tab already matches', () => {
      const { result } = renderFilters(BROWSE_ARCHIVED);

      act(() => result.current.handleTabChange('browse'));
      act(() => result.current.handleFormStatusChange('archived'));

      expect(nav.push).not.toHaveBeenCalled();
    });

    it('ignores values that are not a valid tab or status', () => {
      const { result } = renderFilters(BROWSE_ARCHIVED);

      act(() => result.current.handleTabChange('constructor'));
      act(() => result.current.handleFormStatusChange({ toString: 'evil' }));

      expect(nav.push).not.toHaveBeenCalled();
    });
  });

  describe('automatic selection and explicit navigation', () => {
    const CHOSEN_ID = 'r7' as Id<'rotations'>;

    it('replaces the URL with the chosen rotation and keeps both tab keys', () => {
      const { result } = renderFilters('tab=generate&formStatus=archived');

      act(() => result.current.handleAutoSelectRotation(CHOSEN_ID, 2026, 4));

      expect(nav.push).not.toHaveBeenCalled();
      const url = new URL(nav.replace.mock.lastCall?.[0] as string, ORIGIN);
      expect(url.pathname).toBe('/app/review-management');
      expect(Object.fromEntries(url.searchParams.entries())).toEqual({
        tab: 'generate',
        formStatus: 'archived',
        year: '2026',
        rotation: '4',
        rotationId: 'r7',
      });
      expect(nav.replace.mock.lastCall?.[1]).toEqual({ scroll: false });
    });

    it('ignores an automatic replacement after an explicit push in the same mount', () => {
      const { result, rerender } = renderFilters('tab=generate');

      act(() => result.current.handleTabChange('browse'));
      rerender({ list: LOADED });
      act(() => result.current.handleAutoSelectRotation(CHOSEN_ID, 2026, 4));

      expect(nav.push).toHaveBeenCalledTimes(1);
      expect(nav.replace).not.toHaveBeenCalled();
    });

    it('keeps ignoring automatic replacement after a later explicit push on the same mount', () => {
      const { result } = renderFilters('tab=generate');

      act(() => result.current.handleYearChange('2024'));
      act(() => result.current.handleAutoSelectRotation(CHOSEN_ID, 2026, 4));

      expect(nav.replace).not.toHaveBeenCalled();
    });
  });

  describe('form links', () => {
    it('builds a form link that carries the current tabs and filters', () => {
      const { result } = renderFilters(BROWSE_ARCHIVED);

      expect(result.current.getFormHref('f9' as Id<'reviewForms'>)).toBe(
        '/app/review/f9?tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1&returnTo=review-management'
      );
    });
  });

  describe('rerendering with a changed route', () => {
    it('reflects a changed URL in the returned state', () => {
      const { result, rerender } = renderFilters(BROWSE_ARCHIVED);

      setUrl('tab=generate&year=2023');
      rerender({ list: LOADED });

      expect(result.current.tab).toBe('generate');
      expect(result.current.formStatus).toBe('active');
      expect(result.current.selectedYear).toBe(2023);
      expect(result.current.selectedRotation).toBe('all');
      expect(result.current.selectedRotationId).toBeNull();
    });
  });
});
