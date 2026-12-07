import { render, screen } from '@testing-library/react';
import type * as ConvexReact from 'convex/react';
import { getFunctionName } from 'convex/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProgrammeAdministrationDashboard } from './ProgrammeAdministrationDashboard';

const fake = vi.hoisted(() => ({
  batches: [2028, 2027] as number[] | undefined,
  candidates: undefined as
    { id: string; fullName: string; birthYear: number; batchYears: number[] }[] | undefined,
  calls: [] as { fn: string; args: unknown }[],
  canManage: true,
}));

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    const fnName = getFunctionName(fn);
    fake.calls.push({ fn: fnName, args });
    if (args === 'skip') return undefined;
    return fnName === 'programmeAdministration:listCandidateBatches'
      ? fake.batches
      : fake.candidates;
  },
  useSessionMutation: () => vi.fn(),
}));

vi.mock('@/application/auth', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useHasPermission: () => fake.canManage };
});

vi.mock('convex/react', async (importOriginal) => {
  const actual = await importOriginal<typeof ConvexReact>();
  return { ...actual, useQuery: () => ({ ready: true, value: [] }) };
});

beforeEach(() => {
  fake.batches = [2028, 2027];
  fake.candidates = [
    { id: 'cand-040', fullName: 'Joyce Tan', birthYear: 2008, batchYears: [2027, 2028] },
  ];
  fake.calls = [];
  fake.canManage = true;
});

describe('ProgrammeAdministrationDashboard', () => {
  it('queries the first known batch year and renders the candidate once', () => {
    render(<ProgrammeAdministrationDashboard />);
    const resultCalls = fake.calls.filter(
      (call) => call.fn === 'programmeAdministration:listCandidatesByBatch'
    );
    expect(resultCalls.at(-1)?.args).toEqual({ jcepBatchYears: [2028] });
    expect(screen.getAllByRole('row')).toHaveLength(2);
  });

  it('shows the page skeleton while the batches load', () => {
    fake.batches = undefined;
    const { container } = render(<ProgrammeAdministrationDashboard />);
    expect(screen.queryByRole('heading', { name: 'Programme Candidates' })).toBeNull();
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
  });

  it('shows the empty text when the query returns no rows', () => {
    fake.candidates = [];
    render(<ProgrammeAdministrationDashboard />);
    expect(
      screen.getByText('No candidates found for the selected batch years.')
    ).toBeInTheDocument();
  });
});
