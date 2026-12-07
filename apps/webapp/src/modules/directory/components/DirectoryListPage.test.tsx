import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getFunctionName } from 'convex/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContactListRow } from '../types';
import { DirectoryListPage } from './DirectoryListPage';

const fake = vi.hoisted(() => ({
  page: undefined as
    { items: ContactListRow[]; nextCursor: string | null; truncated: boolean } | undefined,
  secondPage: undefined as
    { items: ContactListRow[]; nextCursor: string | null; truncated: boolean } | undefined,
  queries: [] as unknown[],
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
  push: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: fake.push }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    const name = getFunctionName(fn);
    if (name === 'directory/contacts:listContacts') {
      fake.queries.push(args);
      const cursor = (args as { paginationOpts: { cursor: string | null } }).paginationOpts.cursor;
      return cursor === null ? fake.page : (fake.secondPage ?? fake.page);
    }
    if (name === 'rotations:listRotations') return [];
    return undefined;
  },
  useSessionMutation: (fn: Parameters<typeof getFunctionName>[0]) => {
    const name = getFunctionName(fn);
    fake.mutations[name] = fake.mutations[name] ?? vi.fn();
    return fake.mutations[name];
  },
  useSessionPaginatedQuery: () => undefined,
  useSessionAction: () => vi.fn(),
}));

function row(index: number): ContactListRow {
  return {
    contactId: `c${index}` as ContactListRow['contactId'],
    memberId: `M${String(index).padStart(5, '0')}`,
    displayName: index === 12 ? 'Jane Tan' : `Person ${index}`,
    stage: 'applicant',
    status: 'active',
    phoneLast4: '1234',
    birthYear: 2001,
    hasAccount: true,
    possibleDuplicate: false,
  };
}

function page(items: ContactListRow[], nextCursor: string | null = null, truncated = false) {
  return { items, nextCursor, truncated };
}

beforeEach(() => {
  fake.page = undefined;
  fake.secondPage = undefined;
  fake.queries = [];
  fake.mutations = {};
  fake.push.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('DirectoryListPage', () => {
  it('shows the skeleton while the list loads', () => {
    const { container } = render(<DirectoryListPage />);
    expect(container.querySelectorAll('.h-14')).toHaveLength(6);
    expect(container.querySelectorAll('.h-\\[173px\\]')).toHaveLength(3);
  });

  it('shows the create state for an empty directory', () => {
    fake.page = page([]);
    render(<DirectoryListPage />);
    expect(screen.getByText('No contacts yet')).toBeInTheDocument();
    expect(
      screen.getByText('Create the first contact to start the directory.')
    ).toBeInTheDocument();
  });

  it('shows the filtered empty state and clears filters', () => {
    fake.page = page([]);
    render(<DirectoryListPage />);
    fireEvent.change(screen.getByPlaceholderText('Search name, member ID, phone or email'), {
      target: { value: 'nobody' },
    });
    expect(screen.getByText('No contacts match these filters')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByPlaceholderText('Search name, member ID, phone or email')).toHaveValue('');
  });

  it('renders six rows with the table and hides the cards at md', () => {
    fake.page = page([12, 2, 3, 4, 5, 6].map(row));
    const { container } = render(<DirectoryListPage />);
    const table = container.querySelector('table');
    expect(table).not.toBeNull();
    expect(within(table as HTMLElement).getAllByRole('row')).toHaveLength(7);
    expect(screen.getAllByText('M00012').length).toBeGreaterThan(0);
    expect(container.querySelector('.md\\:hidden')).not.toBeNull();
  });

  it('shows the truncation alert', () => {
    fake.page = page([row(12)], null, true);
    render(<DirectoryListPage />);
    expect(screen.getByText('Too many matches to show them all.')).toBeInTheDocument();
  });

  it('appends the second page and reports the loaded count', async () => {
    fake.page = page(
      Array.from({ length: 12 }, (_, index) => row(index + 1)),
      'cursor2'
    );
    fake.secondPage = page([row(99)]);
    render(<DirectoryListPage />);
    expect(screen.getByText('12 contacts loaded')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => {
      const cursors = fake.queries.map(
        (args) => (args as { paginationOpts: { cursor: string | null } }).paginationOpts.cursor
      );
      expect(cursors).toContain('cursor2');
    });
    expect((await screen.findAllByText('M00099')).length).toBeGreaterThan(0);
  });

  it('renders a masked phone and no full phone or email in a row', () => {
    fake.page = page([row(12)]);
    const { container } = render(<DirectoryListPage />);
    expect(screen.getAllByText('M00012').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Jane Tan').length).toBeGreaterThan(0);
    expect(screen.getAllByText('APPLICANT').length).toBeGreaterThan(0);
    expect(screen.getAllByText('•••• 1234').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Linked').length).toBeGreaterThan(0);
    expect(container.textContent).not.toContain('9123 4567');
    expect(container.textContent).not.toContain('@');
  });

  it('sends one list query per settled search term', async () => {
    vi.useFakeTimers();
    fake.page = page([]);
    const { container } = render(<DirectoryListPage />);
    const input = screen.getByPlaceholderText('Search name, member ID, phone or email');
    fireEvent.change(input, { target: { value: 'Ja' } });
    fireEvent.change(input, { target: { value: 'Jane' } });
    await act(async () => {
      vi.advanceTimersByTime(250);
    });
    const searches = fake.queries.map((args) => (args as { search?: string }).search ?? '');
    expect(new Set(searches)).toEqual(new Set(['', 'Jane']));
    expect(searches).not.toContain('Ja');
    expect(container).toBeTruthy();
  });

  it('sends the stage, review status, and account filters', async () => {
    fake.page = page([row(12)]);
    render(<DirectoryListPage />);
    const moreFilters = screen.getAllByText('More filters').at(-1)?.closest('button');
    expect(moreFilters).not.toBeNull();
    await userEvent.click(moreFilters as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    const selects = within(dialog).getAllByRole('combobox');
    await userEvent.click(selects[0]);
    await userEvent.click(await screen.findByRole('option', { name: 'Applicant' }));
    await userEvent.click(selects[5]);
    await userEvent.click(await screen.findByRole('option', { name: 'Submitted' }));
    await userEvent.click(selects[6]);
    await userEvent.click(await screen.findByRole('option', { name: 'Linked' }));
    await waitFor(() => {
      const filters = fake.queries.map(
        (args) => (args as { filters: Record<string, unknown> }).filters
      );
      expect(filters.some((item) => item.stage === 'applicant')).toBe(true);
      expect(filters.some((item) => item.reviewStatus === 'submitted')).toBe(true);
      expect(filters.some((item) => item.hasAccount === true)).toBe(true);
    });
  });

  it('confirms an archive before calling the mutation', async () => {
    fake.page = page([row(12)]);
    render(<DirectoryListPage />);
    await userEvent.click(screen.getAllByRole('button', { name: 'Actions for Jane Tan' })[0]);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    const confirm = await screen.findByRole('alertdialog');
    await userEvent.click(within(confirm).getByRole('button', { name: 'Archive contact' }));
    await waitFor(() => {
      expect(fake.mutations['directory/contacts:archiveContact']).toHaveBeenCalledWith({
        contact: 'M00012',
      });
    });
  });

  it('opens the Backfill report entry from the directory list header', async () => {
    fake.page = page([row(12)]);
    render(<DirectoryListPage />);
    const header = document.querySelector('header') as HTMLElement;
    const trigger = within(header).getByRole('button', { name: 'Directory actions' });
    await userEvent.click(trigger);
    const entry = await screen.findByRole('menuitem', { name: 'Backfill report' });
    expect(entry).toHaveAttribute('href', '/app/admin/contacts/backfill');
  });

  it('opens the Backfill report entry with the keyboard', async () => {
    fake.page = page([row(12)]);
    render(<DirectoryListPage />);
    const header = document.querySelector('header') as HTMLElement;
    const trigger = within(header).getByRole('button', { name: 'Directory actions' });
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    const entry = await screen.findByRole('menuitem', { name: 'Backfill report' });
    expect(entry).toHaveAttribute('href', '/app/admin/contacts/backfill');
  });
});
