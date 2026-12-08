import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getFunctionName } from 'convex/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReviewFormQueueItem } from '../types';
import { ReviewFormQueuePanel } from './ReviewFormQueuePanel';

const fake = vi.hoisted(() => ({
  queue: undefined as { items: ReviewFormQueueItem[]; truncated: boolean } | undefined,
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    const name = getFunctionName(fn);
    if (name === 'directory/reviewLinks:listReviewFormContactQueue') return fake.queue;
    if (name === 'directory/contacts:listContacts')
      return { items: [], nextCursor: null, truncated: false };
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

function item(index: number): ReviewFormQueueItem {
  return {
    formId: `f${index}` as ReviewFormQueueItem['formId'],
    year: 2026,
    rotationNumber: index,
    juniorCommanderName: `JC ${index}`,
    buddyName: `Buddy ${index}`,
    juniorCommanderContactId: null,
    buddyContactId: null,
    juniorCommanderMemberId: null,
    buddyMemberId: null,
    juniorCommanderSuggestions: [],
    buddySuggestions: [],
  };
}

beforeEach(() => {
  fake.queue = { items: [1, 2, 3, 4, 5, 6, 7, 8].map(item), truncated: false };
  fake.mutations = {};
  fake.mutations['directory/contacts:createContact'] = vi.fn().mockResolvedValue({
    contactId: 'c9',
    memberId: 'M00009',
    possibleDuplicates: [],
  });
  fake.mutations['directory/reviewLinks:linkReviewFormContact'] = vi
    .fn()
    .mockResolvedValue({ formId: 'f1' });
});

function renderPanel() {
  return render(
    <ReviewFormQueuePanel
      year={2026}
      onYearChange={vi.fn()}
      yearOptions={[2026, 2025]}
      onLinked={vi.fn()}
    />
  );
}

describe('ReviewFormQueuePanel', () => {
  it('renders eight form cards with recorded names and Not linked', () => {
    renderPanel();
    expect(screen.getByText('JC 1')).toBeInTheDocument();
    expect(screen.getByText('Buddy 1')).toBeInTheDocument();
    expect(screen.getAllByText('Not linked').length).toBe(16);
    const cards = screen.getAllByText('Not linked')[0].closest('[data-slot="card"]');
    expect(cards).not.toBeNull();
  });

  it('opens the link dialog from Link', async () => {
    renderPanel();
    await userEvent.click(screen.getAllByRole('button', { name: 'Link' })[0]);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Link Junior Commander')).toBeInTheDocument();
  });

  it('opens the create dialog prefilled for a buddy', async () => {
    renderPanel();
    const firstCard = screen.getByText('JC 1').closest('[data-slot="card"]') as HTMLElement;
    await userEvent.click(within(firstCard).getAllByRole('button', { name: 'Create' })[1]);
    const createDialog = await screen.findByRole('dialog');
    expect(within(createDialog).getAllByText('Create Contact').length).toBeGreaterThan(0);
    expect(within(createDialog).getByLabelText('Display name')).toHaveValue('Buddy 1');
  });

  it('leaves a form for now without writing', async () => {
    renderPanel();
    await userEvent.click(screen.getAllByRole('button', { name: 'Leave for now' })[0]);
    expect(screen.getAllByText('Stays in the queue until linked.').length).toBe(1);
    Object.values(fake.mutations).forEach((mutation) => expect(mutation).not.toHaveBeenCalled());
  });

  it('shows the truncation notice', () => {
    fake.queue = { items: [item(1)], truncated: true };
    renderPanel();
    expect(screen.getByText('Showing the first 500 forms. Narrow by year.')).toBeInTheDocument();
  });

  it('shows the empty message', () => {
    fake.queue = { items: [], truncated: false };
    renderPanel();
    expect(screen.getByText('Every review form has a person link for 2026.')).toBeInTheDocument();
  });

  it('renders the projected member ID and never the contact document id', () => {
    const linked = {
      ...item(1),
      juniorCommanderContactId: 'c1' as ReviewFormQueueItem['juniorCommanderContactId'],
      juniorCommanderMemberId: 'M00012',
    };
    fake.queue = { items: [linked], truncated: false };
    renderPanel();
    expect(screen.getByText('M00012')).toBeInTheDocument();
    expect(screen.queryByText('c1')).not.toBeInTheDocument();
  });

  it('renders exactly two Not linked markers for an item with no links', () => {
    fake.queue = { items: [item(1)], truncated: false };
    renderPanel();
    expect(screen.getAllByText('Not linked')).toHaveLength(2);
  });
});
