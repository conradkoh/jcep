import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getFunctionName } from 'convex/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContactPickerRow } from '../types';
import { ContactPicker } from './ContactPicker';

const fake = vi.hoisted(() => ({
  rows: [] as ContactPickerRow[],
  queries: [] as unknown[],
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    if (getFunctionName(fn) === 'directory/contacts:listContacts') {
      fake.queries.push(args);
      return { items: fake.rows, nextCursor: null, truncated: false };
    }
    if (getFunctionName(fn) === 'directory/contacts:searchContactsForRotation') {
      fake.queries.push(args);
      return [{ ...ROW, memberId: 'M00012' }];
    }
    return undefined;
  },
  useSessionMutation: () => vi.fn(),
  useSessionPaginatedQuery: () => undefined,
  useSessionAction: () => vi.fn(),
}));

const ROW: ContactPickerRow = {
  contactId: 'c1' as ContactPickerRow['contactId'],
  memberId: 'M00042',
  displayName: 'Jane Tan',
  stage: 'commander',
  phoneLast4: '7788',
  birthYear: 2001,
};

beforeEach(() => {
  fake.rows = [ROW];
  fake.queries = [];
});

describe('ContactPicker', () => {
  it('asks for two characters before sending a query', () => {
    const onChange = vi.fn();
    const { container } = render(
      <ContactPicker mode="directory" value={null} onChange={onChange} />
    );
    expect(screen.getByText('Type at least 2 characters.')).toBeInTheDocument();
    expect(fake.queries).toHaveLength(0);
    expect(container.textContent).not.toContain('9123 4567');
  });

  it('renders the name, member ID, masked phone, and birth year', async () => {
    render(<ContactPicker mode="directory" value={null} onChange={vi.fn()} />);
    await userEvent.type(
      screen.getByPlaceholderText('Search name, member ID, phone or email'),
      'ja'
    );
    expect(await screen.findByText('Jane Tan')).toBeInTheDocument();
    expect(screen.getByText('M00042')).toBeInTheDocument();
    expect(screen.getByText('•••• 7788')).toBeInTheDocument();
    expect(screen.getByText('Born 2001')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('@');
  });

  it('replaces the list with a chip on selection and clears it', async () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <ContactPicker mode="directory" value={null} onChange={onChange} />
    );
    await userEvent.type(
      screen.getByPlaceholderText('Search name, member ID, phone or email'),
      'ja'
    );
    await userEvent.click(await screen.findByRole('button', { name: /Jane Tan/ }));
    expect(onChange).toHaveBeenCalledWith(ROW);
    rerender(<ContactPicker mode="directory" value={ROW} onChange={onChange} />);
    expect(
      screen.queryByPlaceholderText('Search name, member ID, phone or email')
    ).not.toBeInTheDocument();
    expect(screen.getByText('Jane Tan')).toBeInTheDocument();
  });

  it('clears the selected chip', () => {
    const onChange = vi.fn();
    render(<ContactPicker mode="directory" value={ROW} onChange={onChange} />);
    expect(screen.getByText('Jane Tan')).toBeInTheDocument();
    expect(screen.getByText('M00042')).toBeInTheDocument();
    expect(screen.queryByText('•••• 7788')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('@');
    expect(
      screen.queryByPlaceholderText('Search name, member ID, phone or email')
    ).not.toBeInTheDocument();
  });

  it('calls onChange(null) from the clear button', async () => {
    const onChange = vi.fn();
    render(<ContactPicker mode="directory" value={ROW} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('reads rotation search results from the rotation query', async () => {
    render(
      <ContactPicker mode="rotation" rotationId={'r1' as never} value={null} onChange={vi.fn()} />
    );
    await userEvent.type(
      screen.getByPlaceholderText('Search by name, member ID, phone or email'),
      'ja'
    );
    expect(await screen.findByText('M00012')).toBeInTheDocument();
    expect(fake.queries.some((args) => (args as { rotationId?: string }).rotationId === 'r1')).toBe(
      true
    );
  });

  it('offers the commander create action only when allowed', () => {
    const { rerender } = render(<ContactPicker mode="commander" value={null} onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Create commander contact' })).toBeNull();
    rerender(
      <ContactPicker
        mode="commander"
        value={null}
        onChange={vi.fn()}
        allowCreateCommander
        onCreateCommander={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Create commander contact' })).toBeInTheDocument();
  });

  it('sends commander filters in commander mode', async () => {
    render(<ContactPicker mode="commander" value={null} onChange={vi.fn()} />);
    await userEvent.type(
      screen.getByPlaceholderText('Search by name, member ID, phone or email'),
      'ja'
    );
    await waitFor(() => {
      expect(
        fake.queries.some((args) => {
          const filters = (args as { filters: Record<string, string> }).filters;
          return filters.stage === 'commander' && filters.status === 'active';
        })
      ).toBe(true);
    });
  });
});
