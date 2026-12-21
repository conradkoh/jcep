import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getFunctionName } from 'convex/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContactFilters, ContactListRow } from '../types';
import { DirectoryListPage } from './DirectoryListPage';

/** Base UI Select opens through timers, so the dialog tests get a narrow CI margin. */
const FILTER_DIALOG_TIMEOUT_MS = 15_000;
const FIND_TIMEOUT = { timeout: 5_000 };

const fake = vi.hoisted(() => ({
  page: undefined as
    { items: ContactListRow[]; nextCursor: string | null; truncated: boolean } | undefined,
  secondPage: undefined as
    { items: ContactListRow[]; nextCursor: string | null; truncated: boolean } | undefined,
  queries: [] as unknown[],
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
  push: vi.fn(),
  batchValues: ['2028', '2027'] as string[] | undefined,
  batchValuesFails: false,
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
    if (name === 'directory/tags:listTagValues') {
      if (fake.batchValuesFails) throw new Error('values failed');
      return fake.batchValues;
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
    tags: [],
  };
}

function page(items: ContactListRow[], nextCursor: string | null = null, truncated = false) {
  return { items, nextCursor, truncated };
}

function sentFilters(): ContactFilters[] {
  return fake.queries.map((args) => (args as { filters: ContactFilters }).filters);
}

/** Opens the Filters dialog, selects one option, and applies the draft filters. */
async function applyDialogFilter(
  user: ReturnType<typeof userEvent.setup>,
  control: string,
  option: string
): Promise<void> {
  await user.click(screen.getByText('More filters').closest('button') as HTMLElement);
  const dialog = await screen.findByRole('dialog', {}, FIND_TIMEOUT);
  await user.click(within(dialog).getByRole('combobox', { name: control }));
  await user.click(await screen.findByRole('option', { name: option }, FIND_TIMEOUT));
  await user.click(within(dialog).getByRole('button', { name: 'Apply' }));
}

beforeEach(() => {
  fake.page = undefined;
  fake.secondPage = undefined;
  fake.queries = [];
  fake.mutations = {};
  fake.push.mockClear();
  fake.batchValues = ['2028', '2027'];
  fake.batchValuesFails = false;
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

  it(
    'sends the stage filter chosen in the Filters dialog',
    async () => {
      const user = userEvent.setup({ delay: null });
      fake.page = page([]);
      render(<DirectoryListPage />);
      await applyDialogFilter(user, 'Stage', 'Applicant');
      await waitFor(() => {
        expect(sentFilters().some((filters) => filters.stage === 'applicant')).toBe(true);
      });
    },
    FILTER_DIALOG_TIMEOUT_MS
  );

  it(
    'sends the review status filter chosen in the Filters dialog',
    async () => {
      const user = userEvent.setup({ delay: null });
      fake.page = page([]);
      render(<DirectoryListPage />);
      await applyDialogFilter(user, 'Review status', 'Submitted');
      await waitFor(() => {
        expect(sentFilters().some((filters) => filters.reviewStatus === 'submitted')).toBe(true);
      });
    },
    FILTER_DIALOG_TIMEOUT_MS
  );

  it(
    'sends the account link filter chosen in the Filters dialog',
    async () => {
      const user = userEvent.setup({ delay: null });
      fake.page = page([]);
      render(<DirectoryListPage />);
      await applyDialogFilter(user, 'Account link', 'Linked');
      await waitFor(() => {
        expect(sentFilters().some((filters) => filters.hasAccount === true)).toBe(true);
      });
    },
    FILTER_DIALOG_TIMEOUT_MS
  );

  it('renders one advanced filter entry point inside the toolbar card', () => {
    fake.page = page([row(12)]);
    const { container } = render(<DirectoryListPage />);
    const input = screen.getByPlaceholderText('Search name, member ID, phone or email');
    const card = input.closest('[data-slot="card"]') as HTMLElement;
    expect(card).not.toBeNull();
    expect(
      within(card).getAllByPlaceholderText('Search name, member ID, phone or email')
    ).toHaveLength(1);
    expect(card.contains(document.getElementById('batch-filter'))).toBe(true);
    expect(card.contains(screen.getByText('More filters'))).toBe(true);
    expect(screen.queryAllByText('More filters')).toHaveLength(1);
    expect(container.querySelectorAll('#batch-filter')).toHaveLength(1);
    expect(container.querySelector('.hidden.lg\\:block')).toBeNull();
  });

  it(
    'shows the chips row with Clear all and resets every filter',
    async () => {
      const user = userEvent.setup({ delay: null });
      fake.page = page([row(12)]);
      render(<DirectoryListPage />);
      const input = screen.getByPlaceholderText('Search name, member ID, phone or email');
      fireEvent.change(input, { target: { value: 'Jane' } });

      await user.click(screen.getByText('More filters').closest('button') as HTMLElement);
      const dialog = await screen.findByRole('dialog', {}, FIND_TIMEOUT);
      await user.click(within(dialog).getByRole('combobox', { name: 'Role' }));
      await user.click(await screen.findByRole('option', { name: 'Candidate' }, FIND_TIMEOUT));
      await user.click(within(dialog).getByRole('button', { name: 'Apply' }));
      const chip = await screen.findByText('Role: Candidate', {}, FIND_TIMEOUT);

      await user.click(document.getElementById('batch-filter') as HTMLElement);
      await user.click(await screen.findByRole('checkbox', { name: '2028' }, FIND_TIMEOUT));
      await user.keyboard('{Escape}');
      expect(document.getElementById('batch-filter')).toHaveTextContent('2028');

      const chipsRow = chip.closest('div') as HTMLElement;
      await user.click(within(chipsRow).getByRole('button', { name: 'Clear all' }));
      expect(screen.queryByText('Role: Candidate')).toBeNull();
      expect(document.getElementById('batch-filter')).toHaveTextContent('All');
      expect(input).toHaveValue('');
    },
    FILTER_DIALOG_TIMEOUT_MS
  );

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

  describe('JCEP batch quick filter', () => {
    it('hides the quick filter when no batch tag exists', () => {
      fake.page = page([12, 2, 3, 4, 5, 6].map(row));
      fake.batchValues = [];
      const { container } = render(<DirectoryListPage />);
      expect(container.querySelector('#batch-filter')).toBeNull();
      expect(container.querySelectorAll('tbody tr')).toHaveLength(6);
    });

    it('renders the quick filter while the values load', () => {
      fake.page = page([]);
      fake.batchValues = undefined;
      const { container } = render(<DirectoryListPage />);
      expect(container.querySelector('.h-9')).not.toBeNull();
    });

    it('sends the selected batch years as tags', async () => {
      fake.page = page([row(12)]);
      render(<DirectoryListPage />);
      await userEvent.click(document.getElementById('batch-filter') as HTMLElement);
      await userEvent.click(await screen.findByRole('checkbox', { name: '2028' }));
      await userEvent.click(await screen.findByRole('checkbox', { name: '2027' }));
      await waitFor(() => {
        expect(
          fake.queries.some((query) => {
            const filters = (query as { filters?: { tags?: string[] } }).filters;
            return (
              filters?.tags !== undefined &&
              filters.tags.includes('jcep_batch:2028') &&
              filters.tags.includes('jcep_batch:2027')
            );
          })
        ).toBe(true);
      });
    });

    it('shows only the matched year on a filtered row', async () => {
      fake.page = page([{ ...row(12), tags: ['jcep_batch:2026', 'jcep_batch:2027'] }]);
      render(<DirectoryListPage />);
      await userEvent.click(document.getElementById('batch-filter') as HTMLElement);
      await userEvent.click(await screen.findByRole('checkbox', { name: '2027' }));
      expect(screen.getAllByText('2027').length).toBeGreaterThan(0);
      expect(screen.queryByText('2026')).toBeNull();
    });

    it('clears the batch selection with Clear filters', async () => {
      fake.page = page([]);
      render(<DirectoryListPage />);
      await userEvent.click(document.getElementById('batch-filter') as HTMLElement);
      await userEvent.click(await screen.findByRole('checkbox', { name: '2028' }));
      fireEvent.change(screen.getByPlaceholderText('Search name, member ID, phone or email'), {
        target: { value: 'nobody' },
      });
      await screen.findByText('No contacts match these filters');
      fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
      expect(document.getElementById('batch-filter')).toHaveTextContent('All');
      expect(screen.getByPlaceholderText('Search name, member ID, phone or email')).toHaveValue('');
    });

    it('keeps the list when the values query fails', () => {
      fake.page = page([12, 2, 3, 4, 5, 6].map(row));
      fake.batchValuesFails = true;
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { container } = render(<DirectoryListPage />);
      expect(container.querySelector('#batch-filter')).toBeNull();
      expect(container.querySelectorAll('tbody tr')).toHaveLength(6);
      spy.mockRestore();
    });
  });
});
