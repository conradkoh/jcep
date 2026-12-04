import { act, renderHook } from '@testing-library/react';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useReviewManagementFilters } from './useReviewManagementFilters';

/** Shared mutable boundary for the Next navigation double. */
const nav = vi.hoisted(() => ({
  params: new URLSearchParams(),
  push: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push }),
  useSearchParams: () => nav.params,
}));

const ROTATION_ID = 'r1' as Id<'rotations'>;

/** Returns the query of the most recent push as a plain object for literal comparison. */
function lastPushedQuery(): { pathname: string; query: Record<string, string> } {
  const href = nav.push.mock.lastCall?.[0] as string;
  const url = new URL(href, 'http://localhost');
  return { pathname: url.pathname, query: Object.fromEntries(url.searchParams.entries()) };
}

function setUrl(query: string) {
  nav.params = new URLSearchParams(query);
}

function renderFilters(query: string) {
  setUrl(query);
  return renderHook(() => useReviewManagementFilters());
}

const BROWSE_ARCHIVED = 'tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1';

describe('useReviewManagementFilters', () => {
  beforeEach(() => {
    nav.push.mockReset();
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

    it('prevents current rotation selection when the URL names a Browse state', () => {
      const { result } = renderFilters('tab=browse');

      expect(result.current.shouldAutoSelectCurrentRotation).toBe(false);
    });

    it('prevents current rotation selection when the URL has an explicit filter', () => {
      const { result } = renderFilters('tab=generate&year=2025');

      expect(result.current.shouldAutoSelectCurrentRotation).toBe(false);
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
      rerender();

      expect(result.current.tab).toBe('generate');
      expect(result.current.formStatus).toBe('active');
      expect(result.current.selectedYear).toBe(2023);
      expect(result.current.selectedRotation).toBe('all');
      expect(result.current.selectedRotationId).toBeNull();
    });
  });
});
