import { ConvexError, v } from 'convex/values';
import { SessionIdArg } from 'convex-helpers/server/sessions';

import {
  SETTINGS_READ_PERMISSION,
  SETTINGS_WRITE_PERMISSION,
} from '../application/auth/permissions';
import {
  ageGroupCodes,
  isAgeGroup,
  resolveAgeGroupOption,
  type AgeGroupOption,
} from '../application/programme/ageGroups';
import type { Ready } from '../application/ready';
import type { AgeOption } from '../application/referenceOperatorContracts';
import type { Doc } from './_generated/dataModel';
import type { MutationCtx, QueryCtx } from './_generated/server';
import { mutation, query } from './_generated/server';
import {
  invalidReferenceInput,
  referenceInUse,
  referenceRowNotFound,
  requireExpectedRevision,
  requireReferenceRead,
  requireReferenceWrite,
} from './utils/referenceWrites';

const MAX_CONFIG_ROWS = 16;
const MAX_LABEL_LENGTH = 128;

/** Complete catalogue read: four rows in protocol order, bounded. */
export const list = query({
  args: { ...SessionIdArg },
  handler: async (ctx, args): Promise<AgeOption[]> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    const rows = await ctx.db.query('ageGroupOptions').take(MAX_CONFIG_ROWS);
    return rows
      .sort((left, right) => codeOrder(left.code) - codeOrder(right.code))
      .map(toAgeOption);
  },
});

export const show = query({
  args: { ...SessionIdArg, code: v.string() },
  handler: async (ctx, args): Promise<AgeOption | null> => {
    await requireReferenceRead(ctx, args, SETTINGS_READ_PERMISSION);
    const row = await findOption(ctx, args.code);
    return row === null ? null : toAgeOption(row);
  },
});

/**
 * Public catalogue read (design A4/A5): four indexed rows in protocol order, no session.
 * An incomplete catalogue is a typed readiness failure, never a partial list and never a
 * fallback to compiled labels.
 */
export const getOptions = query({
  args: {},
  handler: async (ctx): Promise<Ready<AgeGroupOption[]>> => {
    const options: AgeGroupOption[] = [];
    for (const code of ageGroupCodes) {
      const row = await ctx.db
        .query('ageGroupOptions')
        .withIndex('by_code', (q) => q.eq('code', code))
        .first();
      if (row === null) return { ready: false, code: 'CONFIG_NOT_READY' };
      options.push(resolveAgeGroupOption(row));
    }
    return { ready: true, value: options };
  },
});

export const create = mutation({
  args: {
    ...SessionIdArg,
    code: v.string(),
    reviewLabel: v.string(),
    applicationDescriptionOverride: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args): Promise<AgeOption> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    const code = requireCode(args.code);
    const reviewLabel = validateLabel(args.reviewLabel, 'Review label');
    const override = validateOverride(args.applicationDescriptionOverride);
    const existing = await findOption(ctx, code);
    if (existing !== null) {
      if (sameOption(existing, reviewLabel, override)) {
        return toAgeOption(existing); // idempotent repeat: same result, no revision bump
      }
      throw conflict(existing.revision);
    }
    await ctx.db.insert('ageGroupOptions', {
      code,
      reviewLabel,
      applicationDescriptionOverride: override ?? undefined,
      revision: 1,
    });
    return { id: code, reviewLabel, applicationDescriptionOverride: override, revision: 1 };
  },
});

export const update = mutation({
  args: {
    ...SessionIdArg,
    code: v.string(),
    expectedRevision: v.number(),
    reviewLabel: v.optional(v.string()),
    /** Omitted = keep the current override. `null` = remove the override. */
    applicationDescriptionOverride: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args): Promise<AgeOption> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    const code = requireCode(args.code);
    const existing = await findOption(ctx, code);
    if (existing === null) throw referenceRowNotFound('Age group not found');
    requireExpectedRevision(existing.revision, args.expectedRevision);
    const next = resolveOptionPatch(
      existing,
      args.reviewLabel,
      args.applicationDescriptionOverride
    );
    if (sameOption(existing, next.reviewLabel, next.applicationDescriptionOverride)) {
      return toAgeOption(existing); // same payload at the expected revision: no bump
    }
    const revision = existing.revision + 1;
    await ctx.db.patch('ageGroupOptions', existing._id, {
      reviewLabel: next.reviewLabel,
      applicationDescriptionOverride: next.applicationDescriptionOverride ?? undefined,
      revision,
    });
    return {
      id: existing.code,
      reviewLabel: next.reviewLabel,
      applicationDescriptionOverride: next.applicationDescriptionOverride,
      revision,
    };
  },
});

/** Every protocol code is required, so no age-group row can be deleted. */
export const deleteAgeGroup = mutation({
  args: { ...SessionIdArg, code: v.string(), expectedRevision: v.number() },
  handler: async (ctx, args): Promise<never> => {
    await requireReferenceWrite(ctx, args, SETTINGS_WRITE_PERMISSION);
    requireCode(args.code);
    throw referenceInUse('Age group options are required');
  },
});

function codeOrder(code: AgeOption['id']): number {
  return ageGroupCodes.indexOf(code);
}

function requireCode(value: string): AgeOption['id'] {
  if (!isAgeGroup(value)) throw invalidReferenceInput('Unknown age-group code');
  return value;
}

function validateLabel(value: string, field: string): string {
  const label = value.trim();
  if (label === '' || Array.from(label).length > MAX_LABEL_LENGTH) {
    throw invalidReferenceInput(`Invalid ${field.toLowerCase()}`);
  }
  return label;
}

/** `null` (or an empty string) means "no override": the review label is used in both contexts. */
function validateOverride(value: string | null): string | null {
  if (value === null) return null;
  const override = value.trim();
  if (override === '') return null;
  if (Array.from(override).length > MAX_LABEL_LENGTH) {
    throw invalidReferenceInput('Invalid application description');
  }
  return override;
}

function conflict(currentRevision: number) {
  return new ConvexError({
    code: 'CONFLICT',
    message: 'Age group already exists',
    currentRevision,
  });
}

/** The review label and override are unchanged, so the write is an idempotent repeat. */
function sameOption(
  doc: Doc<'ageGroupOptions'>,
  reviewLabel: string,
  override: string | null
): boolean {
  return (
    doc.reviewLabel === reviewLabel && (doc.applicationDescriptionOverride ?? null) === override
  );
}

/** Omitted fields keep the current value; `applicationDescriptionOverride: null` clears it. */
function resolveOptionPatch(
  existing: Doc<'ageGroupOptions'>,
  reviewLabel: string | undefined,
  override: string | null | undefined
): { reviewLabel: string; applicationDescriptionOverride: string | null } {
  return {
    reviewLabel:
      reviewLabel === undefined ? existing.reviewLabel : validateLabel(reviewLabel, 'Review label'),
    applicationDescriptionOverride:
      override === undefined
        ? (existing.applicationDescriptionOverride ?? null)
        : validateOverride(override),
  };
}

async function findOption(
  ctx: QueryCtx | MutationCtx,
  code: string
): Promise<Doc<'ageGroupOptions'> | null> {
  return await ctx.db
    .query('ageGroupOptions')
    .withIndex('by_code', (q) => q.eq('code', code as AgeOption['id']))
    .first();
}

function toAgeOption(doc: Doc<'ageGroupOptions'>): AgeOption {
  return {
    id: doc.code,
    reviewLabel: doc.reviewLabel,
    applicationDescriptionOverride: doc.applicationDescriptionOverride ?? null,
    revision: doc.revision,
  };
}
