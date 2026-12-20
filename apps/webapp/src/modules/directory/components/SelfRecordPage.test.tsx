import { render, screen } from '@testing-library/react';
import type * as ConvexReact from 'convex/react';
import { getFunctionName } from 'convex/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SelfRecordPage } from './SelfRecordPage';

const AGE_GROUPS = vi.hoisted(() => [
  { code: 'ER', reviewLabel: 'Expedition Rangers', applicationDescription: 'Expedition Rangers' },
]);

const fake = vi.hoisted(() => ({ record: null as unknown }));

vi.mock('convex/react', async (importOriginal) => {
  const actual = await importOriginal<typeof ConvexReact>();
  return { ...actual, useQuery: () => ({ ready: true, value: AGE_GROUPS }) };
});

vi.mock('convex-helpers/react/sessions', () => ({
  useSessionQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
    if (args === 'skip') return undefined;
    return getFunctionName(fn) === 'directory/accounts:getMyContactRecord'
      ? fake.record
      : undefined;
  },
  useSessionMutation: () => vi.fn(),
  useSessionPaginatedQuery: () => undefined,
  useSessionAction: () => vi.fn(),
}));

const RECORD = {
  memberId: 'M00012',
  displayName: 'Jane Tan',
  stage: 'junior_commander',
  roles: [
    { role: 'junior_commander', startedAt: 1, endedAt: null },
    { role: 'applicant', startedAt: 0, endedAt: 1 },
  ],
  rotations: [{ rotationYear: 2026, rotationSlot: 1, ageGroup: 'ER', startedAt: 1, endedAt: null }],
  reviewForms: [
    { formId: 'f1', rotationYear: 2026, rotationNumber: 1, status: 'in_progress', role: 'jc' },
  ],
};

beforeEach(() => {
  fake.record = RECORD;
});

describe('SelfRecordPage', () => {
  it('renders the three cards, stage badge, roles, and exact review label', () => {
    const { container } = render(<SelfRecordPage />);
    expect(screen.getByText('Stage and roles')).toBeInTheDocument();
    expect(screen.getByText('Rotations')).toBeInTheDocument();
    expect(screen.getByText('Review forms')).toBeInTheDocument();
    expect(screen.getAllByText('JUNIOR COMMANDER').length).toBeGreaterThan(0);
    expect(screen.getByText('APPLICANT')).toBeInTheDocument();
    expect(screen.getByText('In Progress')).toBeInTheDocument();
    expect(container.textContent).not.toContain('@');
    expect(container.textContent).not.toContain('••••');
  });

  it('shows the unlinked state with no action', () => {
    fake.record = null;
    const { container } = render(<SelfRecordPage />);
    expect(screen.getByText('No record linked')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Your account is not linked to a JCEP contact yet. Ask a programme administrator to link it.'
      )
    ).toBeInTheDocument();
    expect(container.querySelector('button')).toBeNull();
  });
});
