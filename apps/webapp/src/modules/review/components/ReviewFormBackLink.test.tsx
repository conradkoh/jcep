import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ReviewFormBackLink } from './ReviewFormBackLink';

/** Shared mutable boundary for the Next navigation double. */
const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => nav.params,
}));

function renderWithQuery(query: string) {
  nav.params = new URLSearchParams(query);
  return render(<ReviewFormBackLink />);
}

describe('ReviewFormBackLink', () => {
  beforeEach(() => {
    nav.params = new URLSearchParams();
  });

  it('links Generate Forms state back to Review Management', () => {
    renderWithQuery(
      'returnTo=review-management&tab=generate&formStatus=active&year=2025&rotation=2&rotationId=r1'
    );

    const link = screen.getByRole('link', { name: 'Back to Review Management' });
    expect(link).toHaveAttribute(
      'href',
      '/app/review-management?tab=generate&formStatus=active&year=2025&rotation=2&rotationId=r1'
    );
  });

  it('links Browse Active state back to Browse All Forms', () => {
    renderWithQuery(
      'returnTo=review-management&tab=browse&formStatus=active&year=2025&rotation=2&rotationId=r1'
    );

    expect(screen.getByRole('link', { name: 'Back to Review Management' })).toHaveAttribute(
      'href',
      '/app/review-management?tab=browse&formStatus=active&year=2025&rotation=2&rotationId=r1'
    );
  });

  it('links Browse Archived state back to Browse All Forms', () => {
    renderWithQuery(
      'returnTo=review-management&tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1'
    );

    expect(screen.getByRole('link', { name: 'Back to Review Management' })).toHaveAttribute(
      'href',
      '/app/review-management?tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1'
    );
  });

  it('falls back to Review Forms when the source is missing', () => {
    renderWithQuery('');

    expect(screen.getByRole('link', { name: 'Back to Review Forms' })).toHaveAttribute(
      'href',
      '/app/review'
    );
  });

  it('falls back to Review Forms when the source is unknown', () => {
    renderWithQuery('returnTo=unknown&tab=browse&year=2025');

    expect(screen.getByRole('link', { name: 'Back to Review Forms' })).toHaveAttribute(
      'href',
      '/app/review'
    );
  });

  it('falls back to Review Forms when the source is an external URL', () => {
    renderWithQuery('returnTo=https://evil.com&tab=browse&year=2025');

    expect(screen.getByRole('link', { name: 'Back to Review Forms' })).toHaveAttribute(
      'href',
      '/app/review'
    );
  });
});
