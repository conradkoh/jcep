import { ConvexError } from 'convex/values';
import { describe, expect, it } from 'vitest';

import { APPLICATIONS_MANAGE_PERMISSION, SYSTEM_ADMIN_ACCESS_PERMISSION } from './permissions';
import { requireAuthenticatedPermission, requirePermissionForUser } from './requirePermission';

describe('requirePermissionForUser', () => {
  it('throws FORBIDDEN when permission is missing', () => {
    expect(() =>
      requirePermissionForUser({ accessLevel: 'user' }, APPLICATIONS_MANAGE_PERMISSION)
    ).toThrow(ConvexError);
    try {
      requirePermissionForUser({ accessLevel: 'user' }, APPLICATIONS_MANAGE_PERMISSION);
    } catch (error) {
      expect(error).toMatchObject({
        data: {
          code: 'FORBIDDEN',
          message: 'You do not have permission to perform this action',
          details: { permission: 'applications:manage' },
        },
      });
    }
  });

  it('allows jcep_admin via roleNames', () => {
    expect(() =>
      requirePermissionForUser(
        { accessLevel: 'user', roleNames: ['jcep_admin'] },
        APPLICATIONS_MANAGE_PERMISSION
      )
    ).not.toThrow();
  });

  it('denies jcep_admin system-admin permissions', () => {
    expect(() =>
      requirePermissionForUser(
        { accessLevel: 'user', roleNames: ['jcep_admin'] },
        SYSTEM_ADMIN_ACCESS_PERMISSION
      )
    ).toThrow(ConvexError);
  });
});

describe('requireAuthenticatedPermission', () => {
  it('throws NOT_AUTHENTICATED when user is null', () => {
    expect(() => requireAuthenticatedPermission(null, APPLICATIONS_MANAGE_PERMISSION)).toThrow(
      ConvexError
    );
    try {
      requireAuthenticatedPermission(null, APPLICATIONS_MANAGE_PERMISSION);
    } catch (error) {
      expect(error).toMatchObject({ data: { code: 'NOT_AUTHENTICATED' } });
    }
  });

  it('allows system_admin', () => {
    expect(() =>
      requireAuthenticatedPermission(
        { accessLevel: 'system_admin' },
        SYSTEM_ADMIN_ACCESS_PERMISSION
      )
    ).not.toThrow();
  });
});
