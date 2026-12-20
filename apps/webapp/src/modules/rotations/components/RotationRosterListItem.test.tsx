import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { ContactOnlyParticipant, RosterApplicant } from '../types';
import { RotationRosterListItem } from './RotationRosterListItem';

vi.mock('@/components/ui/select', () => ({
  Select: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({
    children,
    className,
    value,
  }: {
    children: React.ReactNode;
    className?: string;
    value: string;
  }) => (
    <div data-slot="select-item" data-value={value} className={className}>
      {children}
    </div>
  ),
  SelectTrigger: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div data-testid="select-trigger" className={className}>
      {children}
    </div>
  ),
  SelectValue: () => null,
}));

/** Deliberately suffixed: assertions fail if the component stops reading the projection. */
const AGE_GROUP_OPTIONS = [
  {
    code: 'RK' as const,
    reviewLabel: 'Ranger Kids (catalogue)',
    applicationDescription: 'Rangers Kids',
  },
  {
    code: 'DR' as const,
    reviewLabel: 'Discovery Rangers (catalogue)',
    applicationDescription: 'Discovery Rangers',
  },
  {
    code: 'AR' as const,
    reviewLabel: 'Adventure Rangers (catalogue)',
    applicationDescription: 'Adventure Rangers',
  },
  {
    code: 'ER' as const,
    reviewLabel: 'Expedition Rangers (catalogue)',
    applicationDescription: 'Expedition Rangers',
  },
];

const mockApplicant: RosterApplicant = {
  applicationId: 'a1' as never,
  contactId: 'c1' as never,
  memberId: 'M00012',
  fullName: 'Alice Tan',
  contactNumber: '91234567',
  ageGroupChoice1: 'ER',
  submissionYear: 2025,
  submittedAt: 1000,
  placement: null,
};

describe('RotationRosterListItem', () => {
  it('renders applicant details, field labels, and assignment options', () => {
    render(
      <RotationRosterListItem
        applicant={mockApplicant}
        selectValue="__unassigned__"
        isUpdating={false}
        onAgeGroupChange={vi.fn()}
        ageGroupOptions={AGE_GROUP_OPTIONS}
      />
    );

    expect(screen.getByText('Alice Tan')).toBeInTheDocument();
    expect(screen.getByText('Member')).toBeInTheDocument();
    expect(screen.getByText('M00012')).toBeInTheDocument();
    expect(screen.getByText('•••• 4567')).toBeInTheDocument();
    expect(screen.queryByText('91234567')).not.toBeInTheDocument();
    expect(screen.getByText('Contact')).toBeInTheDocument();
    expect(screen.getByText('App Preference')).toBeInTheDocument();
    expect(screen.getByText('Assignment')).toBeInTheDocument();
    expect(screen.getByText('Unassigned')).toBeInTheDocument();
    expect(screen.getAllByText('Expedition Rangers (catalogue)').length).toBeGreaterThan(0);
    expect(screen.getByText('Ranger Kids (catalogue)')).toBeInTheDocument();
  });

  it('uses a full-width select trigger', () => {
    render(
      <RotationRosterListItem
        applicant={mockApplicant}
        selectValue="__unassigned__"
        isUpdating={false}
        onAgeGroupChange={vi.fn()}
        ageGroupOptions={AGE_GROUP_OPTIONS}
      />
    );

    expect(screen.getByTestId('select-trigger')).toHaveClass('w-full');
  });

  it('highlights the list item with bg-primary/5 when assigned', () => {
    const assignedApplicant: RosterApplicant = {
      ...mockApplicant,
      placement: { participantId: 'p1' as never, ageGroup: 'RK', source: 'application' },
    };

    render(
      <RotationRosterListItem
        applicant={assignedApplicant}
        selectValue="RK"
        isUpdating={false}
        onAgeGroupChange={vi.fn()}
        ageGroupOptions={AGE_GROUP_OPTIONS}
      />
    );

    const listItem = screen.getByText('Alice Tan').closest('[data-slot="data-list-item"]');
    expect(listItem).toHaveClass('bg-primary/5');
  });

  it('renders a contact-only row without an assignment select', () => {
    const contactOnly: ContactOnlyParticipant = {
      participantId: 'p1' as never,
      contactId: 'c1' as never,
      memberId: 'M00012',
      fullName: 'Directory Contact',
      ageGroup: 'DR',
    };
    render(
      <RotationRosterListItem
        contactOnly={contactOnly}
        onRemove={vi.fn()}
        ageGroupOptions={AGE_GROUP_OPTIONS}
      />
    );

    expect(screen.getByText('Directory Contact')).toBeInTheDocument();
    expect(screen.getByText('NO APPLICATION')).toBeInTheDocument();
    expect(screen.getByText('M00012')).toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.queryByTestId('select-trigger')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
  });

  it('renders a directory-placed applicant row with a badge and Remove, not a select', () => {
    const placed: RosterApplicant = {
      ...mockApplicant,
      placement: { participantId: 'p2' as never, ageGroup: 'DR', source: 'contact' },
    };
    render(
      <RotationRosterListItem
        applicant={placed}
        isUpdating={false}
        onAgeGroupChange={vi.fn()}
        onRemove={vi.fn()}
        ageGroupOptions={AGE_GROUP_OPTIONS}
      />
    );

    expect(screen.queryByTestId('select-trigger')).not.toBeInTheDocument();
    expect(screen.getByText('Discovery Rangers (catalogue)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
  });
});
