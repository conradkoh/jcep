import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { describe, expect, it } from 'vitest';

import {
  buildReviewManagementFormHref,
  readReviewManagementTabs,
  resolveReviewReturnTo,
} from './reviewNavigation';

const ORIGIN = 'http://localhost';
const FORM_ID = 'f1' as Id<'reviewForms'>;

/** Parses a returned destination so the test compares pathname and query separately. */
function parseDestination(href: string) {
  const url = new URL(href, ORIGIN);
  return { pathname: url.pathname, query: Object.fromEntries(url.searchParams.entries()) };
}

describe('resolveReviewReturnTo', () => {
  it('returns the Review Management path without state when no state is given', () => {
    expect(resolveReviewReturnTo('review-management')).toBe('/app/review-management');
  });

  it('returns the Review Management path with only the permitted state keys', () => {
    const source = new URLSearchParams(
      'tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1&next=/evil&hash=%23x'
    );

    const destination = parseDestination(resolveReviewReturnTo('review-management', source));

    expect(destination).toEqual({
      pathname: '/app/review-management',
      query: {
        tab: 'browse',
        formStatus: 'archived',
        year: '2025',
        rotation: '2',
        rotationId: 'r1',
      },
    });
  });

  it('returns Review Forms for a missing return key', () => {
    expect(resolveReviewReturnTo(null, new URLSearchParams('tab=browse'))).toBe('/app/review');
  });

  it.each(['constructor', 'unknown', '//evil.com', 'https://evil.com', '/app/admin/reviews'])(
    'returns Review Forms for the unknown return key %s',
    (key) => {
      expect(resolveReviewReturnTo(key, new URLSearchParams('tab=browse'))).toBe('/app/review');
    }
  );

  it('keeps a filter value that contains ampersand and hash under its single key', () => {
    const source = new URLSearchParams();
    source.set('year', '2025&tab=evil#frag');

    const destination = parseDestination(resolveReviewReturnTo('review-management', source));

    expect(destination.pathname).toBe('/app/review-management');
    expect(destination.query).toEqual({ year: '2025&tab=evil#frag' });
  });
});

describe('buildReviewManagementFormHref', () => {
  it('builds a Browse link that returns with its tabs and filters', () => {
    const source = new URLSearchParams(
      'tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1'
    );

    expect(buildReviewManagementFormHref(FORM_ID, source)).toBe(
      '/app/review/f1?tab=browse&formStatus=archived&year=2025&rotation=2&rotationId=r1&returnTo=review-management'
    );
  });

  it('defaults the tabs to Generate Forms and Active when the source has no tab values', () => {
    expect(buildReviewManagementFormHref(FORM_ID, new URLSearchParams('year=2025'))).toBe(
      '/app/review/f1?tab=generate&formStatus=active&year=2025&returnTo=review-management'
    );
  });
});

describe('readReviewManagementTabs', () => {
  it('reads the literal Browse and Archived values', () => {
    expect(readReviewManagementTabs(new URLSearchParams('tab=browse&formStatus=archived'))).toEqual(
      { tab: 'browse', formStatus: 'archived' }
    );
  });

  it('defaults unknown tab values to Generate Forms and Active', () => {
    expect(readReviewManagementTabs(new URLSearchParams('tab=bogus&formStatus=bogus'))).toEqual({
      tab: 'generate',
      formStatus: 'active',
    });
  });
});
