import { describe, expect, it } from 'vitest';

import { resolveContactLinkAccess, resolveTokenContactLinkAccess } from './contactLinkAccess';

const base = {
  isTokenAccess: false,
  status: 'not_started' as const,
  isAdmin: false,
  isCreator: false,
  hasDirectoryManage: false,
};

describe('resolveContactLinkAccess', () => {
  it('is false on token access even with every signed-in permission', () => {
    expect(
      resolveContactLinkAccess({
        ...base,
        isTokenAccess: true,
        isAdmin: true,
        isCreator: true,
        hasDirectoryManage: true,
      })
    ).toBe(false);
  });

  it('is false when the form is submitted', () => {
    expect(
      resolveContactLinkAccess({
        ...base,
        status: 'submitted',
        isAdmin: true,
        hasDirectoryManage: true,
      })
    ).toBe(false);
  });

  it('is false when the form status is unknown', () => {
    expect(
      resolveContactLinkAccess({
        ...base,
        status: null,
        isAdmin: true,
        hasDirectoryManage: true,
      })
    ).toBe(false);
  });

  it('is false without directory:manage', () => {
    expect(resolveContactLinkAccess({ ...base, isAdmin: true })).toBe(false);
  });

  it('is true for an admin with directory:manage on an unsubmitted form', () => {
    expect(resolveContactLinkAccess({ ...base, isAdmin: true, hasDirectoryManage: true })).toBe(
      true
    );
  });

  it('is true for the form creator with directory:manage on an unsubmitted form', () => {
    expect(resolveContactLinkAccess({ ...base, isCreator: true, hasDirectoryManage: true })).toBe(
      true
    );
  });

  it('is false for a signed-in viewer without form edit authority', () => {
    expect(resolveContactLinkAccess({ ...base, hasDirectoryManage: true })).toBe(false);
  });
});

describe('resolveTokenContactLinkAccess', () => {
  it.each(['not_started', 'in_progress', 'complete'] as const)(
    'is true for an unsubmitted form status %s',
    (status) => {
      expect(resolveTokenContactLinkAccess(status)).toBe(true);
    }
  );

  it('is false when the form is submitted', () => {
    expect(resolveTokenContactLinkAccess('submitted')).toBe(false);
  });

  it('is false when the form status is unknown', () => {
    expect(resolveTokenContactLinkAccess(null)).toBe(false);
  });
});
