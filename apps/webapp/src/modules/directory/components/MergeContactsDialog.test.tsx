import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getFunctionName } from 'convex/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { directoryRecord } from '../test-utils';
import { MergeContactsDialog } from './MergeContactsDialog';

const fake = vi.hoisted(() => ({
  counterpart: null as ReturnType<typeof directoryRecord> | null,
  merge: vi.fn(),
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    return getFunctionName(fn) === 'directory/contacts:getContactRecord'
      ? fake.counterpart
      : undefined;
  },
  useSessionMutation: () => fake.merge,
  useSessionPaginatedQuery: () => undefined,
  useSessionAction: () => vi.fn(),
}));

const onMerged = vi.fn();

beforeEach(() => {
  fake.merge = vi.fn().mockResolvedValue({
    mergeId: 'm1',
    survivorMemberId: 'M00023',
    retiredMemberId: 'M00012',
  });
  fake.counterpart = directoryRecord({ memberId: 'M00023', displayName: 'John Tan' });
  onMerged.mockClear();
});

function renderDialog() {
  return render(
    <MergeContactsDialog
      open
      onOpenChange={vi.fn()}
      contact={directoryRecord({
        account: { userId: 'u1' as never, name: 'Jane Tan', email: 'jane@example.com' },
        applications: [
          {
            applicationId: 'a1' as never,
            submissionYear: 2025,
            submittedAt: 1,
            ageGroupChoice1: 'ER',
            archived: false,
          },
        ],
      })}
      counterpartMemberId="M00023"
      onMerged={onMerged}
    />
  );
}

describe('MergeContactsDialog', () => {
  it('disables merge until the retired member ID is typed', async () => {
    renderDialog();
    const button = screen.getByRole('button', { name: 'Merge contacts' });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Type M00012 to confirm'), 'M00012');
    expect(button).toBeEnabled();
  });

  it('shows conflicts and keeps merge disabled', async () => {
    fake.counterpart = directoryRecord({
      memberId: 'M00023',
      account: { userId: 'u2' as never, name: 'Other', email: 'other@example.com' },
    });
    renderDialog();
    const page = document.body;
    expect(within(page).getByText('Cannot merge')).toBeInTheDocument();
    expect(
      within(page).getByText('Both contacts have different linked accounts.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Merge contacts' })).toBeDisabled();
    expect(screen.getByLabelText('Type M00012 to confirm')).toHaveAttribute(
      'aria-describedby',
      'merge-conflicts'
    );
  });

  it('calls mergeContacts with source and survivor', async () => {
    renderDialog();
    await userEvent.type(screen.getByLabelText('Type M00012 to confirm'), 'M00012');
    await userEvent.click(screen.getByRole('button', { name: 'Merge contacts' }));
    await waitFor(() => {
      expect(fake.merge).toHaveBeenCalledWith({ source: 'M00012', survivor: 'M00023' });
    });
    expect(onMerged).toHaveBeenCalled();
  });

  it('keeps the dialog open and shows a server conflict', async () => {
    fake.merge = vi.fn().mockRejectedValue(new Error('CONFLICT Contact changed'));
    renderDialog();
    await userEvent.type(screen.getByLabelText('Type M00012 to confirm'), 'M00012');
    await userEvent.click(screen.getByRole('button', { name: 'Merge contacts' }));
    expect(await screen.findByText('CONFLICT Contact changed')).toBeInTheDocument();
    expect(screen.getByLabelText('Type M00012 to confirm')).toBeInTheDocument();
  });

  it('renders moved counts in the comparison', () => {
    renderDialog();
    expect(screen.getAllByText('1 moved').length).toBeGreaterThan(0);
    expect(screen.getAllByText('0 moved').length).toBeGreaterThan(0);
  });
});
