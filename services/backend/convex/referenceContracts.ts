import { v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import { effectiveRoleKeys, userTypeKeys } from '../application/auth/directoryContract';
import { DEFAULT_EXPIRY_DAYS, inviteStatuses } from '../application/auth/inviteContract';
import { SETTINGS_READ_PERMISSION, permissionDefinitions } from '../application/auth/permissions';
import { roleDefinitions } from '../application/auth/roles';
import { candidateBatchYearOffset } from '../application/programme/candidateBatches';
import type {
  Contract,
  ContractId,
  ContractSummary,
} from '../application/referenceOperatorContracts';
import {
  CURRENT_REVIEW_SCHEMA_VERSION,
  SUPPORTED_REVIEW_SCHEMA_VERSIONS,
  reviewSections,
  reviewStatuses,
} from '../application/review/contract';
import {
  REVIEW_YEAR_DEFAULT_COUNT,
  getDefaultRotationNumber,
  getReviewYearOptions,
  rotationOptions,
} from '../application/review/rotationPolicy';
import { brand, type Brand } from '../config/branding';
import { SIGNUP_METHODS } from '../config/signupMethods';
import { query } from './_generated/server';
import { requireReferenceRead } from './utils/referenceWrites';

/** Fixed order and titles: the documented inspection surface. */
const CONTRACT_TITLES: Record<ContractId, string> = {
  'candidate-batch': 'Candidate batch year rule',
  'rotation-calendar': 'Rotation calendar defaults',
  'rotation-slots': 'Rotation slots',
  'review-statuses': 'Review form statuses',
  'review-sections': 'Review form sections',
  'review-schema': 'Review form schema versions',
  roles: 'Role grants',
  permissions: 'Permission keys',
  'user-role-presets': 'Role presets and user types',
  'invite-statuses': 'Invite statuses',
  'invite-expiry': 'Invite expiry default',
  'review-years': 'Review year window',
  branding: 'Deployment branding',
  'signup-methods': 'Signup methods',
};

export const list = query({
  args: { ...SessionIdArg },
  handler: async (ctx, args): Promise<ContractSummary[]> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    return (Object.keys(CONTRACT_TITLES) as ContractId[]).map((id) => ({
      id,
      title: CONTRACT_TITLES[id],
    }));
  },
});

export const show = query({
  args: { ...SessionIdArg, id: v.string() },
  handler: async (ctx, args): Promise<Contract | null> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    return readContract(args.id, Date.now());
  },
});

type ContractReader = (now: number) => Contract;

/** Projections of the shipped contracts. No authority is changed by reading them. */
const CONTRACT_READERS: Record<ContractId, ContractReader> = {
  'candidate-batch': () => ({
    id: 'candidate-batch',
    title: CONTRACT_TITLES['candidate-batch'],
    value: { offset: candidateBatchYearOffset },
  }),
  'rotation-calendar': () => ({
    id: 'rotation-calendar',
    title: CONTRACT_TITLES['rotation-calendar'],
    value: {
      monthDefaults: Array.from({ length: 12 }, (_, index) =>
        getDefaultRotationNumber(new Date(2025, index, 15))
      ),
    },
  }),
  'rotation-slots': () => ({
    id: 'rotation-slots',
    title: CONTRACT_TITLES['rotation-slots'],
    value: { options: rotationOptions.map((option) => ({ ...option })) },
  }),
  'review-statuses': () => ({
    id: 'review-statuses',
    title: CONTRACT_TITLES['review-statuses'],
    value: { statuses: reviewStatuses.map((status) => ({ ...status })) },
  }),
  'review-sections': () => ({
    id: 'review-sections',
    title: CONTRACT_TITLES['review-sections'],
    value: { sections: reviewSections.map((section) => ({ ...section })) },
  }),
  'review-schema': () => ({
    id: 'review-schema',
    title: CONTRACT_TITLES['review-schema'],
    value: {
      current: CURRENT_REVIEW_SCHEMA_VERSION,
      supported: [...SUPPORTED_REVIEW_SCHEMA_VERSIONS],
    },
  }),
  roles: () => ({
    id: 'roles',
    title: CONTRACT_TITLES.roles,
    value: {
      roles: roleDefinitions.map((definition) => ({
        role: definition.role,
        permissions: [...definition.permissions],
      })),
    },
  }),
  permissions: () => ({
    id: 'permissions',
    title: CONTRACT_TITLES.permissions,
    value: { permissions: permissionDefinitions.map((definition) => ({ ...definition })) },
  }),
  'user-role-presets': () => ({
    id: 'user-role-presets',
    title: CONTRACT_TITLES['user-role-presets'],
    value: { effectiveRoles: [...effectiveRoleKeys], userTypes: [...userTypeKeys] },
  }),
  'invite-statuses': () => ({
    id: 'invite-statuses',
    title: CONTRACT_TITLES['invite-statuses'],
    value: { statuses: inviteStatuses.map((status) => ({ ...status })) },
  }),
  'invite-expiry': () => ({
    id: 'invite-expiry',
    title: CONTRACT_TITLES['invite-expiry'],
    value: { days: DEFAULT_EXPIRY_DAYS },
  }),
  'review-years': (now) => ({
    id: 'review-years',
    title: CONTRACT_TITLES['review-years'],
    value: {
      defaultCount: REVIEW_YEAR_DEFAULT_COUNT,
      years: getReviewYearOptions(new Date(now).getFullYear()),
    },
  }),
  branding: () => {
    const value: Brand = brand;
    return { id: 'branding', title: CONTRACT_TITLES.branding, value: { ...value } };
  },
  'signup-methods': () => ({
    id: 'signup-methods',
    title: CONTRACT_TITLES['signup-methods'],
    value: { supported: [...SIGNUP_METHODS] },
  }),
};

function readContract(id: string, now: number): Contract | null {
  if (!(id in CONTRACT_READERS)) return null;
  return CONTRACT_READERS[id as ContractId](now);
}
