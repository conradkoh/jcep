import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getFunctionName } from 'convex/server';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { directoryRecord } from '../test-utils';
import { LinkAccountDialog } from './LinkAccountDialog';

const fake = vi.hoisted(() => ({
  rows: [] as {
    userId: string;
    name: string;
    email: string;
    linkedMemberId: string | null;
  }[],
  link: vi.fn(),
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    return getFunctionName(fn) === 'directory/accounts:searchAccountsForLinking'
      ? fake.rows
      : undefined;
  },
  useSessionMutation: () => fake.link,
  useSessionPaginatedQuery: () => undefined,
  useSessionAction: () => vi.fn(),
}));

beforeEach(() => {
  fake.rows = [
    { userId: 'u1', name: 'Jane Tan', email: 'jane@example.com', linkedMemberId: null },
    { userId: 'u2', name: 'Dan Lim', email: 'dan@example.com', linkedMemberId: 'M00004' },
  ];
  fake.link = vi.fn().mockResolvedValue({ contactId: 'c1', userId: 'u1' });
  vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
});

function renderDialog() {
  return render(
    <LinkAccountDialog open onOpenChange={vi.fn()} contact={directoryRecord()} onLinked={vi.fn()} />
  );
}

describe('LinkAccountDialog', () => {
  it('renders the account name, email, and existing link', async () => {
    renderDialog();
    await userEvent.type(screen.getByPlaceholderText('Search name or email'), 'ja');
    expect(await screen.findByText('jane@example.com')).toBeInTheDocument();
    expect(screen.getByText('Jane Tan')).toBeInTheDocument();
    expect(screen.getByText('Linked to M00004')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Dan Lim/ })).toBeDisabled();
  });

  it('disables Link account without a selection', () => {
    renderDialog();
    expect(screen.getByRole('button', { name: 'Link account' })).toBeDisabled();
    expect(screen.getByText('Type at least 2 characters.')).toBeInTheDocument();
  });

  it('shows the member ID that holds the account on conflict', async () => {
    fake.link = vi.fn().mockRejectedValue(new Error('CONFLICT Account linked to M00004'));
    renderDialog();
    await userEvent.type(screen.getByPlaceholderText('Search name or email'), 'ja');
    await userEvent.click(await screen.findByRole('button', { name: /Jane Tan/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Link account' }));
    expect(await screen.findByText('Account is linked to M00004.')).toBeInTheDocument();
  });

  it('links the selected account and fires one toast', async () => {
    renderDialog();
    await userEvent.type(screen.getByPlaceholderText('Search name or email'), 'ja');
    await userEvent.click(await screen.findByRole('button', { name: /Jane Tan/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Link account' }));
    await waitFor(() => {
      expect(fake.link).toHaveBeenCalledWith({ contact: 'M00012', userId: 'u1' });
    });
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('Account linked to M00012');
  });
});
