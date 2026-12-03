import { v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import { SETTINGS_READ_PERMISSION } from '../application/auth/permissions';
import { candidateBatchYearOffset } from '../application/programme/candidateBatches';
import type {
  Contract,
  ContractId,
  ContractSummary,
} from '../application/referenceOperatorContracts';
import { query } from './_generated/server';
import { requireReferenceRead } from './utils/referenceWrites';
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

/** Fixed order and titles: the documented inspection surface. */
const CONTRACT_TITLES: Record<ContractId, string> = {
  'candidate-batch': 'Candidate batch year rule',
  'rotation-calendar': 'Rotation calendar defaults',
  'rotation-slots': 'Rotation slots',
  'review-statuses': 'Review form statuses',
  'review-sections': 'Review form sections',
  'review-schema': 'Review form schema versions',
  'review-years': 'Review year window',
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
  'review-years': (now) => ({
    id: 'review-years',
    title: CONTRACT_TITLES['review-years'],
    value: {
      defaultCount: REVIEW_YEAR_DEFAULT_COUNT,
      years: getReviewYearOptions(new Date(now).getFullYear()),
    },
  }),
};

function readContract(id: string, now: number): Contract | null {
  if (!(id in CONTRACT_READERS)) return null;
  return CONTRACT_READERS[id as ContractId](now);
}
