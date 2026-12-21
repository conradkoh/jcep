import { render, screen } from '@testing-library/react';
import type { Doc, Id } from '@workspace/backend/convex/_generated/dataModel';
import type { AuthState } from '@workspace/backend/modules/auth/types/AuthState';
import type { ComponentProps, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Navigation } from './Navigation';

import { useAuthState } from '@/modules/auth/AuthProvider';

// Mock the auth module
vi.mock('@/modules/auth/AuthProvider', () => ({
  useAuthState: vi.fn(),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: { href: string; children: ReactNode } & ComponentProps<'a'>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('@/components/UserMenu', () => ({
  UserMenu: () => <div data-testid="user-menu">User Menu</div>,
}));

vi.mock('@workspace/backend/config/featureFlags', () => ({
  featureFlags: {
    disableLogin: false,
  },
}));

/**
 * Creates a mock unauthenticated auth state for testing.
 */
function _createUnauthenticatedState(): AuthState {
  return {
    sessionId: 'test-session',
    state: 'unauthenticated',
    reason: 'not_authenticated',
  };
}

/**
 * Creates a mock authenticated auth state for testing.
 */
function _createAuthenticatedState(): AuthState {
  return {
    sessionId: 'test-session',
    state: 'authenticated',
    user: {
      _id: 'user_1' as Id<'users'>,
      _creationTime: Date.now(),
    } as Doc<'users'>,
    accessLevel: 'user',
    permissions: ['attendance:read', 'presentation:read'],
  };
}

describe('Navigation', () => {
  it('renders title link to "/" when user is not authenticated', () => {
    vi.mocked(useAuthState).mockReturnValue(_createUnauthenticatedState());

    render(<Navigation />);

    const titleLink = screen.getByRole('link', { name: /jcep/i });
    expect(titleLink).toBeInTheDocument();
    expect(titleLink).toHaveAttribute('href', '/');
  });

  it('renders title link to "/app" when user is authenticated', () => {
    vi.mocked(useAuthState).mockReturnValue(_createAuthenticatedState());

    render(<Navigation />);

    const titleLink = screen.getByRole('link', { name: /jcep/i });
    expect(titleLink).toBeInTheDocument();
    expect(titleLink).toHaveAttribute('href', '/app');
  });

  it('renders login button when user is not authenticated', () => {
    vi.mocked(useAuthState).mockReturnValue(_createUnauthenticatedState());

    render(<Navigation />);

    expect(screen.getByRole('link', { name: /login/i })).toBeInTheDocument();
  });

  it('renders user menu when user is authenticated', () => {
    vi.mocked(useAuthState).mockReturnValue(_createAuthenticatedState());

    render(<Navigation />);

    expect(screen.getByTestId('user-menu')).toBeInTheDocument();
  });

  it('renders nothing when auth state is loading', () => {
    vi.mocked(useAuthState).mockReturnValue(undefined);

    render(<Navigation />);

    expect(screen.queryByRole('link', { name: /login/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('user-menu')).not.toBeInTheDocument();
  });

  it('renders brand as non-link while auth state is loading', () => {
    vi.mocked(useAuthState).mockReturnValue(undefined);

    render(<Navigation />);

    expect(screen.getByText('Next Convex')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /next convex/i })).not.toBeInTheDocument();
  });

  it('links brand to / when user is unauthenticated', () => {
    vi.mocked(useAuthState).mockReturnValue({
      sessionId: 'test-session',
      state: 'unauthenticated',
      reason: 'test',
    });

    render(<Navigation />);

    const brandLink = screen.getByRole('link', { name: /next convex/i });
    expect(brandLink).toHaveAttribute('href', '/');
  });

  it('links brand to /app when user is authenticated', () => {
    vi.mocked(useAuthState).mockReturnValue({
      sessionId: 'test-session',
      state: 'authenticated',
      user: {
        _id: 'test-user-id' as Id<'users'>,
        _creationTime: Date.now(),
        type: 'anonymous',
        name: 'Test User',
      },
      accessLevel: 'user',
      permissions: ['attendance:read', 'presentation:read'],
    });

    render(<Navigation />);

    const brandLink = screen.getByRole('link', { name: /next convex/i });
    expect(brandLink).toHaveAttribute('href', '/app');
  });
});
