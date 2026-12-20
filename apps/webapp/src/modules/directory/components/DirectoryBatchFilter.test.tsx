import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DirectoryBatchFilter, formatBatchSelection } from './DirectoryBatchFilter';

const fake = vi.hoisted(() => ({
  values: undefined as string[] | undefined,
  failed: false,
}));

vi.mock('../hooks/useTagValues', () => ({
  useTagValues: () => {
    if (fake.failed) throw new Error('values failed');
    return { values: fake.values, isLoading: fake.values === undefined };
  },
}));

beforeEach(() => {
  fake.values = ['2028', '2027', '2026'];
  fake.failed = false;
});

describe('formatBatchSelection', () => {
  it('summarises the selection', () => {
    expect(formatBatchSelection([])).toBe('All');
    expect(formatBatchSelection(['2027'])).toBe('2027');
    expect(formatBatchSelection(['2028', '2027'])).toBe('2027, 2028');
    expect(formatBatchSelection(['2028', '2027', '2026', '2025'])).toBe('4 batches');
  });
});

describe('DirectoryBatchFilter', () => {
  it('renders a skeleton while the values load', () => {
    fake.values = undefined;
    const { container } = render(<DirectoryBatchFilter selected={[]} onSelectedChange={vi.fn()} />);
    expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(container.querySelector('#batch-filter')).toBeNull();
  });

  it('renders nothing when no batch tag exists', () => {
    fake.values = [];
    const { container } = render(<DirectoryBatchFilter selected={[]} onSelectedChange={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when the values query fails', () => {
    fake.failed = true;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<DirectoryBatchFilter selected={[]} onSelectedChange={vi.fn()} />);
    expect(container.firstChild).toBeNull();
    spy.mockRestore();
  });

  it('adds a year and keeps the newest-first order', async () => {
    const onSelectedChange = vi.fn();
    render(<DirectoryBatchFilter selected={['2028']} onSelectedChange={onSelectedChange} />);
    await userEvent.click(document.getElementById('batch-filter') as HTMLElement);
    await userEvent.click(await screen.findByRole('checkbox', { name: '2027' }));
    expect(onSelectedChange).toHaveBeenCalledWith(['2028', '2027']);
  });

  it('removes a year and clears through All', async () => {
    const onSelectedChange = vi.fn();
    render(
      <DirectoryBatchFilter selected={['2028', '2027']} onSelectedChange={onSelectedChange} />
    );
    await userEvent.click(document.getElementById('batch-filter') as HTMLElement);
    await userEvent.click(await screen.findByRole('checkbox', { name: '2027' }));
    expect(onSelectedChange).toHaveBeenCalledWith(['2028']);
    await userEvent.click(screen.getByRole('checkbox', { name: 'All' }));
    expect(onSelectedChange).toHaveBeenCalledWith([]);
  });
});
