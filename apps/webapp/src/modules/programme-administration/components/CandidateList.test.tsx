import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CandidateList } from './CandidateList';

const dual = { id: 'cand-040', fullName: 'Joyce Tan', birthYear: 2008, batchYears: [2027, 2028] };
const single = { id: 'cand-041', fullName: 'Alice Tan', birthYear: 2009, batchYears: [2027] };

describe('CandidateList batch years', () => {
  it('renders one row per candidate across two selected years', () => {
    render(<CandidateList candidates={[dual, single]} />);
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  it('renders both selected years in ascending order in the column placement', () => {
    render(<CandidateList candidates={[dual]} />);
    const row = screen.getAllByRole('row')[1];
    if (!row) throw new Error('No data row');
    const group = row.querySelector('[data-slot="candidate-batch-years"][data-placement="column"]');
    if (!group) throw new Error('No column badge group');
    expect([...group.children].map((badge) => badge.textContent)).toEqual(['2027', '2028']);
  });

  it('labels the inline placement once per row and keeps it in the name cell', () => {
    render(<CandidateList candidates={[dual]} />);
    const row = screen.getAllByRole('row')[1];
    if (!row) throw new Error('No data row');
    expect(
      row.querySelector('[data-slot="candidate-batch-years"][data-placement="inline"]')
    ).not.toBeNull();
    expect(within(row).getByText('Batch years')).toBeInTheDocument();
  });

  it('keeps the empty state text', () => {
    render(<CandidateList candidates={[]} />);
    expect(
      screen.getByText('No candidates found for the selected batch years.')
    ).toBeInTheDocument();
  });
});
