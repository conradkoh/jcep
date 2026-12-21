import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ContactListRow } from '../types';
import { DirectoryListItem } from './DirectoryListItem';

const BASE: ContactListRow = {
  contactId: 'c1' as ContactListRow['contactId'],
  memberId: 'M00012',
  displayName: 'Alexandria Montgomery-Fitzgerald O’Connor',
  stage: 'candidate',
  status: 'active',
  phoneLast4: '1234',
  birthYear: 2001,
  hasAccount: true,
  possibleDuplicate: false,
  tags: [],
};

function renderCard(overrides: Partial<ContactListRow> = {}, selectedBatchYears: string[] = []) {
  return render(
    <ul>
      <DirectoryListItem row={{ ...BASE, ...overrides }} selectedBatchYears={selectedBatchYears} />
    </ul>
  );
}

describe('DirectoryListItem', () => {
  it('renders one link that carries the whole card and no other control', () => {
    const { container } = renderCard();
    expect(container.querySelector('[data-slot="data-list-item"]')).not.toBeNull();
    expect(container.querySelectorAll('a, button')).toHaveLength(1);

    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/app/contacts/M00012');
    expect(link).toHaveTextContent('Alexandria Montgomery-Fitzgerald O’Connor');
    expect(link).toHaveTextContent('CANDIDATE');
    expect(link).toHaveTextContent('M00012');
    expect(link).toHaveTextContent('•••• 1234');
    expect(link).toHaveTextContent('Linked');
    expect(link.querySelectorAll('a, button')).toHaveLength(0);
  });

  it('truncates the name on one line inside a shrinkable flex item', () => {
    renderCard();
    const name = screen.getByText(BASE.displayName);
    expect(name).toHaveClass('truncate');
    expect(name).toHaveClass('min-w-0');
    expect(name).toHaveClass('flex-1');
    expect(name.parentElement).toHaveClass('min-w-0');
  });

  it('puts the meta line in one wrapping row with a trailing chevron', () => {
    renderCard();
    const meta = screen.getByText('M00012').parentElement;
    expect(meta).not.toBeNull();
    expect(meta).toHaveClass(
      'mt-1',
      'flex',
      'min-h-5',
      'flex-wrap',
      'items-center',
      'gap-x-2',
      'gap-y-1'
    );

    const chevron = meta?.lastElementChild;
    expect(chevron?.tagName).toBe('svg');
    expect(chevron).toHaveClass('ml-auto', 'size-4', 'shrink-0', 'text-muted-foreground');
    expect(chevron).toHaveAttribute('aria-hidden', 'true');
  });

  it('drops the field labels and the Open record button', () => {
    const { container } = renderCard();
    expect(screen.queryByText('Open record')).toBeNull();
    expect(screen.queryByText('JCEP batch')).toBeNull();
    expect(screen.queryByText('Phone')).toBeNull();
    expect(screen.queryByText('Account')).toBeNull();
    expect(screen.queryByText('Member')).toBeNull();
    expect(container.querySelector('[data-slot="data-list-field"]')).toBeNull();
    expect(container.querySelector('[data-slot="data-list-item-footer"]')).toBeNull();
  });

  it('shows the duplicate badge inside the card link only for a flagged row', () => {
    const clean = renderCard();
    expect(screen.queryByText('POSSIBLE DUPLICATE')).toBeNull();
    clean.unmount();

    renderCard({ possibleDuplicate: true });
    const link = screen.getByRole('link');
    expect(link).toHaveTextContent('POSSIBLE DUPLICATE');
    expect(link.querySelectorAll('a, button')).toHaveLength(0);
  });

  it('shows batch badges only for the selected years', () => {
    const plain = renderCard();
    expect(plain.container.querySelector('[data-slot="batch-tag-badges"]')).toBeNull();
    plain.unmount();

    renderCard({ tags: ['jcep_batch:2026', 'jcep_batch:2027'] }, ['2027']);
    expect(screen.getByText('2027')).toBeInTheDocument();
    expect(screen.queryByText('2026')).toBeNull();
  });

  it('shows the placeholder marks when the row has no phone or account', () => {
    renderCard({ phoneLast4: null, hasAccount: false });
    const link = screen.getByRole('link');
    expect(link).toHaveTextContent('—');
    expect(link).toHaveTextContent('No account');
    expect(link).not.toHaveTextContent('Linked');
  });
});
