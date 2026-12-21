/**
 * Application permission registry (keep in sync with services/backend/application/auth/permissions.ts).
 */
const permissions = {
  'system_admin:access': {
    description:
      'Access platform system administration UI (system administrators only — not business/org admin roles)',
  },
  'users:list': { description: 'List users' },
  'users:read': { description: 'View user details' },
  'users:write': { description: 'Create or update users' },
  'settings:read': { description: 'View application settings' },
  'settings:write': { description: 'Update application settings' },
  'invites:manage': { description: 'Create and manage invite codes' },
  'admin:access': { description: 'Access business administration UI' },
  'attendance:read': { description: 'View attendance records' },
  'attendance:manage': { description: 'Manage attendance records' },
  'presentation:read': { description: 'View presentations' },
  'reviews:manage': { description: 'Manage JCEP review forms (generate, list, configure)' },
  'rotations:manage': { description: 'Manage JCEP rotations and participants' },
  'applications:manage': { description: 'View and manage JCEP application submissions' },
  'directory:manage': { description: 'View and manage the JCEP contact directory' },
} as const;

export type Permission = keyof typeof permissions;

export const allPermissions = Object.keys(permissions) as Permission[];

/** Platform system administration UI — use for authorization checks, not the `system_admin` role name. */
export const SYSTEM_ADMIN_ACCESS_PERMISSION = 'system_admin:access' as const satisfies Permission;
export const REVIEWS_MANAGE_PERMISSION = 'reviews:manage' as const satisfies Permission;
export const ROTATIONS_MANAGE_PERMISSION = 'rotations:manage' as const satisfies Permission;
export const APPLICATIONS_MANAGE_PERMISSION = 'applications:manage' as const satisfies Permission;
export const DIRECTORY_MANAGE_PERMISSION = 'directory:manage' as const satisfies Permission;

/** Business administration UI. */
export const ADMIN_ACCESS_PERMISSION = 'admin:access' as const satisfies Permission;
