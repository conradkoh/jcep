import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type * as ConvexReact from 'convex/react';
import { describe, expect, it, vi } from 'vitest';

import type { ContactOnlyParticipant, RosterApplicant } from '../types';
import { RotationRosterTable } from './RotationRosterTable';

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: () => undefined,
  useSessionMutation: () => vi.fn().mockResolvedValue({ participantId: 'p1' }),
}));

vi.mock('convex/react', async (importOriginal) => {
  const actual = await importOriginal<typeof ConvexReact>();
  return {
    ...actual,
    useQuery: () => ({
      ready: true,
      value: [
        { code: 'RK', reviewLabel: 'Ranger Kids', applicationDescription: 'Rangers Kids' },
        {
          code: 'DR',
          reviewLabel: 'Discovery Rangers',
          applicationDescription: 'Discovery Rangers',
        },
      ],
    }),
  };
});

const mocks = vi.hoisted(() => ({
  removeParticipant: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../hooks/useRotations', () => ({
  useSetRotationParticipantAgeGroup: () => vi.fn(),
  useRemoveParticipant: () => mocks.removeParticipant,
  useAddContactToRotation: () => vi.fn().mockResolvedValue({ participantId: 'p1' }),
}));

const AGE_GROUP_OPTIONS = [
  { code: 'RK' as const, reviewLabel: 'Ranger Kids', applicationDescription: 'Rangers Kids' },
  {
    code: 'DR' as const,
    reviewLabel: 'Discovery Rangers',
    applicationDescription: 'Discovery Rangers',
  },
];

const applicant: RosterApplicant = {
  applicationId: 'a1' as never,
  contactId: 'c1' as never,
  memberId: 'M00012',
  fullName: 'Alice Tan',
  contactNumber: '91234567',
  ageGroupChoice1: 'RK',
  submissionYear: 2026,
  submittedAt: 1000,
  placement: null,
};

const contactOnly: ContactOnlyParticipant = {
  participantId: 'p1' as never,
  contactId: 'c2' as never,
  memberId: 'M00034',
  fullName: 'Directory Contact',
  ageGroup: 'RK',
};

function renderTable(props: Partial<React.ComponentProps<typeof RotationRosterTable>> = {}) {
  return render(
    <RotationRosterTable
      currentRotationId={'r1' as never}
      applicants={props.applicants ?? [applicant]}
      contactOnlyParticipants={props.contactOnlyParticipants ?? []}
      ageGroupOptions={AGE_GROUP_OPTIONS}
    />
  );
}

describe('RotationRosterTable', () => {
  it('renders the applicant member ID and a masked phone', () => {
    renderTable();
    expect(screen.getAllByText('M00012').length).toBeGreaterThan(0);
    expect(screen.getAllByText('•••• 4567').length).toBeGreaterThan(0);
    expect(screen.queryByText('91234567')).not.toBeInTheDocument();
  });

  it('renders a contact-only row with a confirmation for Remove', async () => {
    renderTable({ applicants: [], contactOnlyParticipants: [contactOnly] });
    expect(screen.getAllByText('NO APPLICATION')).toHaveLength(2);
    expect(screen.getAllByText('Ranger Kids').length).toBeGreaterThan(0);
    expect(screen.getAllByText('M00034').length).toBeGreaterThan(0);

    await userEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
    expect(
      await screen.findByText('The assignment ends. The person record keeps the history.')
    ).toBeInTheDocument();
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Remove from rotation?')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(mocks.removeParticipant).toHaveBeenCalledWith({
      participantId: contactOnly.participantId,
    });
  });

  it('renders the age-group badge and Remove for a directory-placed applicant row', async () => {
    const placed: RosterApplicant = {
      ...applicant,
      fullName: 'Bernard Lim',
      placement: { participantId: 'p9' as never, ageGroup: 'DR', source: 'contact' },
    };
    renderTable({ applicants: [placed] });

    // No age-group control: the backend has no age-group write for a directory placement.
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getAllByText('Discovery Rangers').length).toBeGreaterThan(0);

    await userEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]);
    const dialog = screen.getByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(mocks.removeParticipant).toHaveBeenCalledWith({ participantId: 'p9' });
  });

  it('keeps the assignment select for an application-placed applicant row', () => {
    const placed: RosterApplicant = {
      ...applicant,
      placement: { participantId: 'p8' as never, ageGroup: 'RK', source: 'application' },
    };
    renderTable({ applicants: [placed] });

    expect(screen.getAllByRole('combobox').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });
});
