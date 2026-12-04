import { describe, expect, it } from 'vitest';

import { resolveReviewReturnTo } from './reviewNavigation';

const ORIGIN = 'http://localhost';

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
