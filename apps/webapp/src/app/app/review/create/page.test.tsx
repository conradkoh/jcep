import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ReviewCreatePage from './page';

const fake = vi.hoisted(() => ({
  authState: undefined as unknown,
}));

vi.mock('@/modules/auth/AuthProvider', () => ({ useAuthState: () => fake.authState }));
vi.mock('@/modules/review/components/v1/ReviewFormCreate', () => ({
  ReviewFormCreate: () => <p>Create form body</p>,
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));

function authState(permissions: string[]) {
  return { state: 'authenticated', user: { _id: 'u1' }, permissions };
}

beforeEach(() => {
  fake.authState = authState([]);
});

describe('Review create page', () => {
  it('denies a user without reviews:manage', () => {
    fake.authState = authState(['applications:manage']);
    render(<ReviewCreatePage />);
    expect(screen.queryByText('Create form body')).toBeNull();
    expect(screen.getByText(/You do not have permission/)).toBeInTheDocument();
  });

  it('renders the create form for reviews:manage', () => {
    fake.authState = authState(['reviews:manage']);
    render(<ReviewCreatePage />);
    expect(screen.getByText('Create form body')).toBeInTheDocument();
  });
});
