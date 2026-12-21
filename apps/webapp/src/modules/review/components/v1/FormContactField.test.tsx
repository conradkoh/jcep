import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getFunctionName } from 'convex/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FormContactField, type FormContactFieldProps } from './FormContactField';

import type { ContactPickerRow } from '@/modules/directory/types';

const fake = vi.hoisted(() => ({
  rows: [] as ContactPickerRow[],
  mutate: vi.fn(),
  sessionQueries: [] as unknown[],
  tokenQueries: [] as { name: string; args: unknown }[],
  tokenResult: undefined as unknown,
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    if (getFunctionName(fn) === 'directory/contacts:listContacts') {
      fake.sessionQueries.push(args);
      return { items: fake.rows, nextCursor: null, truncated: false };
    }
    return undefined;
  },
  useSessionMutation: () => fake.mutate,
  useSessionPaginatedQuery: () => undefined,
  useSessionAction: () => vi.fn(),
}));

vi.mock('convex/react', () => ({
  useQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    fake.tokenQueries.push({ name: getFunctionName(fn), args });
    return fake.tokenResult;
  },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    className,
  }: {
    children: React.ReactNode;
    href: string;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const ROW: ContactPickerRow = {
  contactId: 'c2' as ContactPickerRow['contactId'],
  memberId: 'M00042',
  displayName: 'Alex Tan',
  stage: 'commander',
  phoneLast4: '7788',
  birthYear: 2001,
};

const onSave = vi.fn();
const onNotice = vi.fn();

function renderField(overrides: Partial<FormContactFieldProps> = {}) {
  return render(
    <FormContactField
      role="buddy"
      label="Buddy"
      name="Alex Tan"
      contactId={'c1' as FormContactFieldProps['contactId']}
      memberId="M00042"
      canEdit
      canLinkMemberId
      onSave={onSave}
      onNotice={onNotice}
      {...overrides}
    />
  );
}

beforeEach(() => {
  fake.rows = [ROW];
  fake.mutate.mockReset();
  fake.sessionQueries = [];
  fake.tokenQueries = [];
  fake.tokenResult = undefined;
  onSave.mockReset();
  onSave.mockResolvedValue({ contactId: 'c2', memberId: 'M00042', duplicateMemberIds: [] });
  onNotice.mockReset();
});

describe('FormContactField', () => {
  it('renders the name, linked member ID link, and the Edit Buddy pencil', () => {
    renderField();
    expect(screen.getByText('Buddy')).toBeInTheDocument();
    expect(screen.getByText('Alex Tan')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'M00042' });
    expect(link).toHaveAttribute('href', '/app/contacts/M00042');
    expect(screen.getByRole('button', { name: 'Edit Buddy' })).toBeInTheDocument();
  });

  it('renders the member ID as plain text without directory:manage', () => {
    renderField({ canLinkMemberId: false });
    expect(screen.getByText('M00042').tagName).toBe('SPAN');
    expect(screen.queryByRole('link', { name: 'M00042' })).not.toBeInTheDocument();
  });

  it('renders Not linked when the contact link is absent', () => {
    renderField({ contactId: null, memberId: null });
    expect(screen.getByText('Not linked')).toBeInTheDocument();
  });

  it('renders the token member ID as a plain span and keeps the Edit Buddy pencil', () => {
    renderField({ accessToken: 'token-1', canLinkMemberId: false });
    expect(screen.getByText('M00042').tagName).toBe('SPAN');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Buddy' })).toBeInTheDocument();
  });

  it('renders Not linked for a token legacy form with null links', () => {
    renderField({
      accessToken: 'token-1',
      contactId: null,
      memberId: null,
      canLinkMemberId: false,
    });
    expect(screen.getByText('Not linked')).toBeInTheDocument();
    expect(screen.queryByText(/M\d{5}/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Buddy' })).toBeInTheDocument();
  });

  it('calls the token options endpoint and not listContacts when the token field opens', async () => {
    fake.tokenResult = { rows: [{ ...ROW, displayName: 'Alexa Tan' }], refusal: null };
    renderField({ accessToken: 'token-1', canLinkMemberId: false });
    await userEvent.click(screen.getByRole('button', { name: 'Edit Buddy' }));
    await userEvent.type(
      await screen.findByPlaceholderText('Search by name, member ID, phone or email'),
      'Al'
    );

    expect(await screen.findByText('Alexa Tan')).toBeInTheDocument();
    expect(fake.tokenQueries.length).toBeGreaterThan(0);
    expect(fake.tokenQueries[0]).toEqual({
      name: 'reviewForms:listContactOptionsByToken',
      args: { accessToken: 'token-1', role: 'buddy', search: 'Al' },
    });
    expect(fake.sessionQueries).toHaveLength(0);
  });

  it('hides the pencil when editing is not allowed', () => {
    renderField({ canEdit: false });
    expect(screen.queryByRole('button', { name: 'Edit Buddy' })).not.toBeInTheDocument();
    expect(screen.getByText('Alex Tan')).toBeInTheDocument();
  });

  it('captures the link the field saw and saves the selected contact', async () => {
    renderField();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Buddy' }));
    await userEvent.type(
      await screen.findByPlaceholderText('Search by name, member ID, phone or email'),
      'Alex'
    );
    await userEvent.click(await screen.findByRole('button', { name: /Alex Tan/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      role: 'buddy',
      expectedContactId: 'c1',
      save: { contactId: 'c2' },
    });
  });

  it('captures a null link on a legacy unlinked field', async () => {
    renderField({ contactId: null, memberId: null });
    await userEvent.click(screen.getByRole('button', { name: 'Edit Buddy' }));
    await userEvent.type(
      await screen.findByPlaceholderText('Search by name, member ID, phone or email'),
      'Alex'
    );
    await userEvent.click(await screen.findByRole('button', { name: /Alex Tan/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        role: 'buddy',
        expectedContactId: null,
        save: { contactId: 'c2' },
      })
    );
  });

  it('reports duplicate hints from a create to the parent', async () => {
    fake.rows = [];
    onSave.mockResolvedValueOnce({
      contactId: 'c9',
      memberId: 'M00099',
      duplicateMemberIds: ['M00012', 'M00013'],
    });
    renderField();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Buddy' }));
    await userEvent.type(
      await screen.findByPlaceholderText('Search by name, member ID, phone or email'),
      'New Buddy'
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Create commander contact “New Buddy”' })
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create and link' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      role: 'buddy',
      expectedContactId: 'c1',
      save: { create: { displayName: 'New Buddy' } },
    });
    expect(onNotice).toHaveBeenCalledWith({
      role: 'buddy',
      createdMemberId: 'M00099',
      duplicateMemberIds: ['M00012', 'M00013'],
    });
  });

  it('does not report a notice when the create has no duplicate hints', async () => {
    fake.rows = [];
    onSave.mockResolvedValueOnce({
      contactId: 'c9',
      memberId: 'M00099',
      duplicateMemberIds: [],
    });
    renderField();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Buddy' }));
    await userEvent.type(
      await screen.findByPlaceholderText('Search by name, member ID, phone or email'),
      'New Buddy'
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Create commander contact “New Buddy”' })
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create and link' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    // The only notice is the null clear when the dialog opened; no duplicate hint follows.
    expect(onNotice).toHaveBeenCalledTimes(1);
    expect(onNotice).toHaveBeenCalledWith(null);
  });

  it('clears the notice when the dialog opens again', async () => {
    renderField();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Buddy' }));
    expect(onNotice).toHaveBeenCalledWith(null);
  });

  it('returns focus to the pencil after close', async () => {
    renderField();
    const pencil = screen.getByRole('button', { name: 'Edit Buddy' });
    await userEvent.click(pencil);
    await screen.findByRole('dialog');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(pencil).toHaveFocus());
  });
});
