import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type * as ConvexReact from 'convex/react';
import { getFunctionName } from 'convex/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ReviewManagementDashboard } from './ReviewManagementDashboard';

import type { AgeGroupOption } from '@/modules/jcep/types';
import { AdminReviewListingTable } from '@/modules/review/components/admin/AdminReviewListingTable';
import { getDefaultRotationNumber } from '@/modules/review/utils/rotationUtils';

/**
 * Shared fake data for the Convex and Next boundaries.
 * Each field is read at render time, so a test sets it before it renders.
 */
const fake = vi.hoisted(() => ({
  params: new URLSearchParams(),
  push: vi.fn(),
  replace: vi.fn(),
  rotations: [] as unknown[] | undefined,
  rotationRecord: null as unknown,
  rotationForms: [] as unknown[],
  activeForms: [] as unknown[],
  archivedForms: [] as unknown[],
  /** Records the arguments of each panel and Browse query that the page sends. */
  getRotationWithParticipants: vi.fn(),
  getReviewFormsByRotation: vi.fn(),
  getAllReviewFormsByYear: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: fake.push, replace: fake.replace }),
  useSearchParams: () => fake.params,
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    switch (getFunctionName(fn)) {
      case 'rotations:listRotations':
        return fake.rotations;
      case 'rotations:getRotationWithParticipants':
        fake.getRotationWithParticipants(args);
        return fake.rotationRecord;
      case 'reviewForms:getReviewFormsByRotation':
        fake.getReviewFormsByRotation(args);
        return fake.rotationForms;
      case 'reviewForms:getAllReviewFormsByYear':
        fake.getAllReviewFormsByYear(args);
        return (args as { includeArchived?: boolean }).includeArchived
          ? fake.archivedForms
          : fake.activeForms;
      default:
        return undefined;
    }
  },
  useSessionMutation: () => vi.fn(),
}));

const AGE_GROUP_OPTIONS = vi.hoisted<AgeGroupOption[]>(() => [
  { code: 'RK', reviewLabel: 'Ranger Kids', applicationDescription: 'Rangers Kids' },
  { code: 'ER', reviewLabel: 'Expedition Rangers', applicationDescription: 'Expedition Rangers' },
]);

vi.mock('convex/react', async (importOriginal) => {
  const actual = await importOriginal<typeof ConvexReact>();
  return {
    ...actual,
    useQuery: () => ({ ready: true, value: AGE_GROUP_OPTIONS }),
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

const PARTICIPANT = {
  _id: 'p1',
  rotationId: 'r1',
  applicationId: 'a1',
  fullName: 'Alice Tan',
  ageGroup: 'ER',
  addedAt: 1000,
  addedBy: 'u1',
};

/** Finds the table row or mobile list item that holds one fixture, by its JC name. */
function findRow(role: 'row' | 'listitem', name: string): HTMLElement {
  const match = screen.getAllByRole(role).find((row) => within(row).queryByText(name));
  if (!match) throw new Error(`No ${role} contains ${name}`);
  return match;
}

/** Opens one row's action menu and returns the View Form anchor from it. */
async function openViewFormLink(
  user: ReturnType<typeof userEvent.setup>,
  scope: HTMLElement,
  trigger: string
): Promise<HTMLAnchorElement> {
  await user.click(within(scope).getByRole('button', { name: trigger }));
  // Base UI opens the menu after the click settles, so wait for the item.
  const anchor = (await screen.findByRole('menuitem', { name: 'View Form' })).closest('a');
  if (!anchor) throw new Error('View Form is not inside a link');
  return anchor;
}

describe('ReviewManagementDashboard', () => {
  beforeEach(() => {
    fake.push.mockReset();
    fake.replace.mockReset();
    fake.getRotationWithParticipants.mockClear();
    fake.getReviewFormsByRotation.mockClear();
    fake.getAllReviewFormsByYear.mockClear();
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

  describe('malformed and unresolved route filters', () => {
    const CURRENT_YEAR = new Date().getFullYear();

    it('shows the current year and All Rotations for a malformed Browse URL', () => {
      renderDashboard('tab=browse&year=abc&rotation=5&rotationId=not-a-rotation-id');

      expect(screen.getByRole('combobox', { name: 'Year' })).toHaveTextContent(
        String(CURRENT_YEAR)
      );
      expect(screen.getByRole('combobox', { name: 'Rotation' })).toHaveTextContent('All Rotations');
    });

    it('queries both Browse lists with the current year and no rotation number', () => {
      renderDashboard('tab=browse&year=abc&rotation=5');

      const calls = fake.getAllReviewFormsByYear.mock.calls.map(
        ([args]) => args as Record<string, unknown>
      );
      expect(calls.length).toBeGreaterThan(0);
      for (const args of calls) {
        expect(args.year).toBe(CURRENT_YEAR);
        expect(args.rotationNumber).toBeUndefined();
      }
    });

    it('makes no panel query and shows No rotation selected for an unknown identifier', () => {
      renderDashboard('tab=generate&year=2025&rotation=2&rotationId=unknown');

      expect(screen.getByText('No rotation selected')).toBeInTheDocument();
      expect(fake.getRotationWithParticipants).not.toHaveBeenCalled();
      expect(fake.getReviewFormsByRotation).not.toHaveBeenCalled();
    });

    it('keeps the unknown identifier unresolved before and after the rotation list loads', () => {
      fake.rotations = undefined;
      const { rerender } = renderDashboard('tab=generate&rotationId=unknown');

      expect(screen.getByText('No rotation selected')).toBeInTheDocument();
      expect(fake.getRotationWithParticipants).not.toHaveBeenCalled();

      fake.rotations = [ROTATION_2025];
      rerender(<ReviewManagementDashboard />);

      expect(screen.getByText('No rotation selected')).toBeInTheDocument();
      expect(fake.getRotationWithParticipants).not.toHaveBeenCalled();
      expect(fake.getReviewFormsByRotation).not.toHaveBeenCalled();
    });

    it('sends both panel queries for the known identifier once the rotation list resolves it', () => {
      fake.rotations = undefined;
      fake.rotationRecord = { rotation: ROTATION_2025, participants: [PARTICIPANT] };
      const { rerender } = renderDashboard('tab=generate&year=2025&rotation=2&rotationId=r1');

      expect(fake.getRotationWithParticipants).not.toHaveBeenCalled();
      expect(fake.getReviewFormsByRotation).not.toHaveBeenCalled();

      fake.rotations = [ROTATION_2025];
      rerender(<ReviewManagementDashboard />);

      expect(fake.getRotationWithParticipants).toHaveBeenCalledWith({ rotationId: 'r1' });
      expect(fake.getReviewFormsByRotation).toHaveBeenCalledWith({ rotationId: 'r1' });
      expect(screen.queryByText('No rotation selected')).not.toBeInTheDocument();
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

  describe('form detail links from Review Management', () => {
    it('links a Browse Archived row back to Browse Archived on desktop', async () => {
      const user = userEvent.setup();
      renderDashboard('tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1');

      const anchor = await openViewFormLink(user, findRow('row', 'Archived JC'), 'Open menu');

      expect(anchor).toHaveAttribute(
        'href',
        '/app/review/f2?tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1&returnTo=review-management'
      );
    });

    it('links a Browse Archived list item back to Browse Archived on mobile', async () => {
      const user = userEvent.setup();
      renderDashboard('tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1');

      const anchor = await openViewFormLink(user, findRow('listitem', 'Archived JC'), 'Actions');

      expect(anchor).toHaveAttribute(
        'href',
        '/app/review/f2?tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1&returnTo=review-management'
      );
    });

    it('links both Generate View anchors back to Generate with the same filters', async () => {
      fake.rotationRecord = {
        rotation: { ...ROTATION_2025, label: null },
        participants: [PARTICIPANT],
      };
      fake.rotationForms = [reviewForm({ _id: 'f1', rotationParticipantId: 'p1' })];
      renderDashboard('tab=generate&formStatus=archived&year=2025&rotation=2&rotationId=r1');

      const views = screen.getAllByRole('link', { name: 'View' });

      expect(views).toHaveLength(2);
      for (const view of views) {
        expect(view).toHaveAttribute(
          'href',
          '/app/review/f1?tab=generate&formStatus=archived&year=2025&rotation=2&rotationId=r1&returnTo=review-management'
        );
      }
    });
  });

  describe('shared admin listing without a form link function', () => {
    const FORM = reviewForm({ _id: 'f1', juniorCommanderName: 'Plain JC' }) as never;

    it('keeps the plain form destination on desktop', async () => {
      const user = userEvent.setup();
      render(
        <AdminReviewListingTable
          forms={[FORM]}
          ageGroupOptions={AGE_GROUP_OPTIONS}
          showArchiveAction
        />
      );

      const anchor = await openViewFormLink(user, findRow('row', 'Plain JC'), 'Open menu');

      expect(anchor).toHaveAttribute('href', '/app/review/f1');
    });

    it('keeps the plain form destination on mobile', async () => {
      const user = userEvent.setup();
      render(
        <AdminReviewListingTable
          forms={[FORM]}
          ageGroupOptions={AGE_GROUP_OPTIONS}
          showArchiveAction
        />
      );

      const anchor = await openViewFormLink(user, findRow('listitem', 'Plain JC'), 'Actions');

      expect(anchor).toHaveAttribute('href', '/app/review/f1');
    });
  });
});
