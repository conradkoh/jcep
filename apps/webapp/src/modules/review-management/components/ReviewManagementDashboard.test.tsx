import { render, screen, within } from '@testing-library/react';
import type * as ConvexReact from 'convex/react';
import { getFunctionName } from 'convex/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ReviewManagementDashboard } from './ReviewManagementDashboard';

import { getDefaultRotationNumber } from '@/modules/review/utils/rotationUtils';

/**
 * Shared fake data for the Convex and Next boundaries.
 * Each field is read at render time, so a test sets it before it renders.
 */
const fake = vi.hoisted(() => ({
  params: new URLSearchParams(),
  push: vi.fn(),
  rotations: [] as unknown[],
  rotationRecord: null as unknown,
  rotationForms: [] as unknown[],
  activeForms: [] as unknown[],
  archivedForms: [] as unknown[],
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: fake.push }),
  useSearchParams: () => fake.params,
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    switch (getFunctionName(fn)) {
      case 'rotations:listRotations':
        return fake.rotations;
      case 'rotations:getRotationWithParticipants':
        return fake.rotationRecord;
      case 'reviewForms:getReviewFormsByRotation':
        return fake.rotationForms;
      case 'reviewForms:getAllReviewFormsByYear':
        return (args as { includeArchived?: boolean }).includeArchived
          ? fake.archivedForms
          : fake.activeForms;
      default:
        return undefined;
    }
  },
  useSessionMutation: () => vi.fn(),
}));

vi.mock('convex/react', async (importOriginal) => {
  const actual = await importOriginal<typeof ConvexReact>();
  return {
    ...actual,
    useQuery: () => ({
      ready: true,
      value: [
        {
          code: 'RK',
          reviewLabel: 'Ranger Kids',
          applicationDescription: 'Rangers Kids',
        },
        {
          code: 'ER',
          reviewLabel: 'Expedition Rangers',
          applicationDescription: 'Expedition Rangers',
        },
      ],
    }),
  };
});

const ROTATION_2025 = {
  _id: 'r1',
  rotationYear: 2025,
  rotationQuarter: 2,
  label: null,
  participantCount: 1,
};

function reviewForm(overrides: Record<string, unknown>) {
  return {
    _id: 'f1',
    rotationYear: 2025,
    rotationNumber: 2,
    buddyName: 'Buddy Smith',
    juniorCommanderName: 'JC Doe',
    ageGroup: 'ER',
    nextRotationPreference: null,
    status: 'not_started',
    buddyEvaluation: null,
    jcReflection: null,
    jcFeedback: null,
    buddyAccessToken: 'btoken',
    jcAccessToken: 'jtoken',
    buddyResponsesVisibleToJC: false,
    jcResponsesVisibleToBuddy: false,
    rotationParticipantId: 'p1',
    ...overrides,
  };
}

function renderDashboard(query: string) {
  fake.params = new URLSearchParams(query);
  return render(<ReviewManagementDashboard />);
}

/** Returns the tab panel that a tab controls, so assertions stay inside the visible panel. */
function panelOf(tab: HTMLElement): HTMLElement {
  const id = tab.getAttribute('aria-controls');
  if (!id) throw new Error('Tab has no aria-controls');
  const panel = document.getElementById(id);
  if (!panel) throw new Error(`No panel for tab ${id}`);
  return panel;
}

describe('ReviewManagementDashboard', () => {
  beforeEach(() => {
    fake.push.mockReset();
    fake.rotations = [ROTATION_2025];
    fake.rotationRecord = null;
    fake.rotationForms = [];
    fake.activeForms = [reviewForm({ _id: 'f1', juniorCommanderName: 'Active JC' })];
    fake.archivedForms = [
      reviewForm({ _id: 'f2', juniorCommanderName: 'Archived JC', buddyName: 'Archived Buddy' }),
    ];
  });

  describe('restores tab state from the URL', () => {
    it('selects Browse All Forms and Archived for a direct link and shows the archived fixture', () => {
      renderDashboard('tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1');

      const browse = screen.getByRole('tab', { name: /Browse All Forms/ });
      const generate = screen.getByRole('tab', { name: /Generate Forms/ });
      const archived = screen.getByRole('tab', { name: /Archived/ });
      const active = screen.getByRole('tab', { name: /Active/ });

      expect(browse).toHaveAttribute('aria-selected', 'true');
      expect(generate).toHaveAttribute('aria-selected', 'false');
      expect(archived).toHaveAttribute('aria-selected', 'true');
      expect(active).toHaveAttribute('aria-selected', 'false');

      const panel = panelOf(archived);
      expect(within(panel).getAllByText('Archived JC').length).toBeGreaterThan(0);
      expect(within(panel).queryByText('Active JC')).not.toBeInTheDocument();
    });

    it('selects Generate Forms when the URL has no tab values', () => {
      renderDashboard('');

      expect(screen.getByRole('tab', { name: /Generate Forms/ })).toHaveAttribute(
        'aria-selected',
        'true'
      );
      expect(screen.getByRole('tab', { name: /Browse All Forms/ })).toHaveAttribute(
        'aria-selected',
        'false'
      );
    });

    it('selects Active inside Browse All Forms when only the Browse tab is in the URL', () => {
      const { rerender } = renderDashboard('');

      fake.params = new URLSearchParams('tab=browse');
      rerender(<ReviewManagementDashboard />);

      expect(screen.getByRole('tab', { name: /Browse All Forms/ })).toHaveAttribute(
        'aria-selected',
        'true'
      );
      expect(screen.getByRole('tab', { name: /Active/ })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: /Archived/ })).toHaveAttribute(
        'aria-selected',
        'false'
      );
    });
  });

  describe('automatic rotation selection', () => {
    it('selects the current rotation on a bare route', () => {
      fake.rotations = [
        {
          ...ROTATION_2025,
          _id: 'current',
          rotationYear: new Date().getFullYear(),
          rotationQuarter: getDefaultRotationNumber(),
        },
      ];

      renderDashboard('');

      expect(fake.push).toHaveBeenCalledTimes(1);
      expect(fake.push.mock.calls[0]?.[0]).toContain('rotationId=current');
    });

    it('does not replace an explicit Browse URL with an automatic rotation', () => {
      fake.rotations = [
        {
          ...ROTATION_2025,
          _id: 'current',
          rotationYear: new Date().getFullYear(),
          rotationQuarter: getDefaultRotationNumber(),
        },
      ];

      renderDashboard('tab=browse&year=2025&rotation=2');

      expect(fake.push).not.toHaveBeenCalled();
    });

    it('does not replace explicit Generate filters without a rotation identifier', () => {
      fake.rotations = [
        {
          ...ROTATION_2025,
          _id: 'current',
          rotationYear: new Date().getFullYear(),
          rotationQuarter: getDefaultRotationNumber(),
        },
      ];

      renderDashboard('tab=generate&year=2025&rotation=2');

      expect(fake.push).not.toHaveBeenCalled();
    });
  });
});
