import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ReviewListPage from './page';

import type * as AuthModule from '@/application/auth';

const fake = vi.hoisted(() => ({ canManageReviews: false }));

vi.mock('@/application/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof AuthModule>();
  return { ...actual, useHasPermission: () => fake.canManageReviews };
});
vi.mock('@/modules/auth/RequireLogin', () => ({
  RequireLogin: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/modules/review/components/ReviewFormList', () => ({ ReviewFormList: () => null }));
vi.mock('@/modules/review/components/ReviewYearSelect', () => ({ ReviewYearSelect: () => null }));
vi.mock('@/modules/review/components/ReviewRotationSelect', () => ({
  ReviewRotationSelect: () => null,
}));

beforeEach(() => {
  fake.canManageReviews = false;
});

describe('Review list page', () => {
  it('hides the create entry from a user without reviews:manage', () => {
    render(<ReviewListPage />);
    expect(screen.queryByRole('link', { name: 'Create a new review form' })).toBeNull();
  });

  it('shows the create entry to a reviews manager', () => {
    fake.canManageReviews = true;
    render(<ReviewListPage />);
    expect(screen.getByRole('link', { name: 'Create a new review form' })).toHaveAttribute(
      'href',
      '/app/review/create'
    );
  });
});
