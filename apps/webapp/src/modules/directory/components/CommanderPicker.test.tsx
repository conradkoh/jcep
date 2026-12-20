import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CommanderPicker } from './CommanderPicker';

const fake = vi.hoisted(() => ({
  createContact: vi.fn(),
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionMutation: () => fake.createContact,
  useSessionQuery: () => undefined,
}));

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
  fake.createContact.mockReset();
  fake.createContact.mockResolvedValue({
    contactId: 'c9',
    memberId: 'M00099',
    possibleDuplicates: [],
  });
});

describe('CommanderPicker', () => {
  it('creates a commander in place and selects the new contact', async () => {
    const onChange = vi.fn();
    render(<CommanderPicker value={null} onChange={onChange} />);

    await userEvent.click(screen.getByRole('button', { name: 'Create commander contact' }));
    expect(screen.getByRole('button', { name: 'Create and select' })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Display name'), 'New Buddy');
    await userEvent.click(screen.getByRole('button', { name: 'Create and select' }));

    expect(fake.createContact).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: 'New Buddy', asCommander: true })
    );
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ contactId: 'c9', memberId: 'M00099', stage: 'commander' })
    );
  });

  it('keeps the create view and shows the field error when creation fails', async () => {
    fake.createContact.mockRejectedValueOnce(new Error('WRITE_DISABLED'));
    render(<CommanderPicker value={null} onChange={vi.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Create commander contact' }));
    await userEvent.type(screen.getByLabelText('Display name'), 'Failed Buddy');
    await userEvent.click(screen.getByRole('button', { name: 'Create and select' }));

    expect(await screen.findByText('The contact was not saved. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create and select' })).toBeInTheDocument();
  });
});
