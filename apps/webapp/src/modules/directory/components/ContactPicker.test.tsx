import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getFunctionName } from 'convex/server';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContactPickerSearch } from '../hooks/useContactPicker';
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

  it('shows no create action or exact-match line without onCreateFromTerm', async () => {
    render(<ContactPicker mode="directory" value={null} onChange={vi.fn()} />);
    await userEvent.type(
      screen.getByPlaceholderText('Search name, member ID, phone or email'),
      'jane tan'
    );
    expect(await screen.findByText('Jane Tan')).toBeInTheDocument();
    expect(
      screen.queryByText('A contact with this name already exists. Select one below.')
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
  });

  it('offers the typed create action with the trimmed settled term in directory mode', async () => {
    const onCreateFromTerm = vi.fn();
    fake.rows = [{ ...ROW, displayName: 'Alexa Tan' }];
    render(
      <ContactPicker
        mode="directory"
        value={null}
        onChange={vi.fn()}
        onCreateFromTerm={onCreateFromTerm}
      />
    );
    await userEvent.type(
      screen.getByPlaceholderText('Search name, member ID, phone or email'),
      '  ja  '
    );
    const button = await screen.findByRole('button', { name: 'Create contact “ja”' });
    await userEvent.click(button);
    expect(onCreateFromTerm).toHaveBeenCalledWith('ja');
    expect(
      screen.queryByText('A contact with this name already exists. Select one below.')
    ).not.toBeInTheDocument();
  });

  it('offers the commander create label in commander mode', async () => {
    const onCreateFromTerm = vi.fn();
    fake.rows = [];
    render(
      <ContactPicker
        mode="commander"
        value={null}
        onChange={vi.fn()}
        onCreateFromTerm={onCreateFromTerm}
      />
    );
    await userEvent.type(
      screen.getByPlaceholderText('Search by name, member ID, phone or email'),
      'al'
    );
    expect(
      await screen.findByRole('button', { name: 'Create commander contact “al”' })
    ).toBeInTheDocument();
  });

  it('shows the exact-match line and no create action for an exact normalised match', async () => {
    const onCreateFromTerm = vi.fn();
    fake.rows = [ROW, { ...ROW, contactId: 'c2' as ContactPickerRow['contactId'] }];
    render(
      <ContactPicker
        mode="directory"
        value={null}
        onChange={vi.fn()}
        onCreateFromTerm={onCreateFromTerm}
      />
    );
    await userEvent.type(
      screen.getByPlaceholderText('Search name, member ID, phone or email'),
      '  jane   TAN '
    );
    expect(
      await screen.findByText('A contact with this name already exists. Select one below.')
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Jane Tan/ })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
  });

  it('keeps the controlled term across a search and clear', async () => {
    function Controlled() {
      const [term, setTerm] = useState('');
      return (
        <ContactPicker
          mode="commander"
          value={null}
          onChange={vi.fn()}
          term={term}
          onTermChange={setTerm}
        />
      );
    }
    render(<Controlled />);
    const input = screen.getByPlaceholderText('Search by name, member ID, phone or email');
    await userEvent.type(input, 'ja');
    expect(input).toHaveValue('ja');
  });

  it('wraps the row detail span so a long stage badge never overflows', async () => {
    fake.rows = [{ ...ROW, displayName: 'Tan Ah Kow', stage: 'junior_commander' }];
    render(
      <ContactPicker mode="directory" value={null} onChange={vi.fn()} onCreateFromTerm={vi.fn()} />
    );
    await userEvent.type(
      screen.getByPlaceholderText('Search name, member ID, phone or email'),
      'tan'
    );
    expect(await screen.findByText('Tan Ah Kow')).toBeInTheDocument();
    const detail = screen.getByText('M00042').closest('span.flex-wrap');
    expect(detail).not.toBeNull();
    expect(detail).toHaveClass('flex-wrap', 'items-center', 'gap-x-2', 'gap-y-1');
  });
});

describe('ContactPicker injected search', () => {
  function tokenSearch(overrides: Partial<ContactPickerSearch> = {}): ContactPickerSearch {
    return {
      rows: [],
      isLoading: false,
      isTooShort: false,
      settledTerm: 'Jane',
      hasExactMatch: false,
      ...overrides,
    };
  }

  it('uses the injected search rows without sending a listContacts query', () => {
    render(
      <ContactPicker
        mode="commander"
        value={null}
        onChange={vi.fn()}
        search={tokenSearch({ rows: [ROW] })}
        noMatchMessage={(term) => `No contact matches “${term}”.`}
      />
    );
    expect(screen.getByText('Jane Tan')).toBeInTheDocument();
    expect(screen.getByText('M00042')).toBeInTheDocument();
    expect(fake.queries).toHaveLength(0);
  });

  it('shows the no-match message for zero rows and no create button', () => {
    const noMatchMessage = vi.fn((term: string) => `No contact matches “${term}”.`);
    render(
      <ContactPicker
        mode="commander"
        value={null}
        onChange={vi.fn()}
        search={tokenSearch({ settledTerm: 'Nobody' })}
        noMatchMessage={noMatchMessage}
      />
    );
    expect(screen.getByText('No contact matches “Nobody”.')).toBeInTheDocument();
    expect(noMatchMessage).toHaveBeenCalledWith('Nobody');
    expect(screen.queryByText('No commander contacts match “Nobody”.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
  });

  it('shows the injected rows and the no-match message below the list', () => {
    render(
      <ContactPicker
        mode="commander"
        value={null}
        onChange={vi.fn()}
        search={tokenSearch({ rows: [ROW], settledTerm: 'Ja' })}
        noMatchMessage={(term) => `No contact matches “${term}”.`}
      />
    );
    const list = screen.getByRole('list');
    const message = screen.getByText('No contact matches “Ja”.');
    expect(list.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Jane Tan')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
  });

  it('shows the exact-match line and no no-match message for an exact match', () => {
    render(
      <ContactPicker
        mode="commander"
        value={null}
        onChange={vi.fn()}
        search={tokenSearch({ rows: [ROW], settledTerm: 'Jane Tan', hasExactMatch: true })}
        noMatchMessage={(term) => `No contact matches “${term}”.`}
      />
    );
    expect(
      screen.getByText('A contact with this name already exists. Select one below.')
    ).toBeInTheDocument();
    expect(screen.getByText('Jane Tan')).toBeInTheDocument();
    expect(screen.queryByText(/No contact matches/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Create/ })).not.toBeInTheDocument();
  });
});
