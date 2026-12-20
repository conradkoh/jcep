/**
 * Contact directory contract: pure vocabulary and normalisation rules.
 *
 * This module has no Convex context and no database access. Callers use it for
 * stage projection, member-id formatting, and search-term classification, so the
 * rules stay identical across the backend, tests, and later packages.
 */
import { v } from 'convex/values';

export const CONTACT_STAGES = [
  'contact_only',
  'applicant',
  'candidate',
  'junior_commander',
  'commander',
] as const;
export type ContactStage = (typeof CONTACT_STAGES)[number];

export const CONTACT_ROLES = ['applicant', 'candidate', 'junior_commander', 'commander'] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number];

export const CONTACT_STATUSES = ['active', 'archived', 'merged'] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export const contactStageValidator = v.union(
  v.literal('contact_only'),
  v.literal('applicant'),
  v.literal('candidate'),
  v.literal('junior_commander'),
  v.literal('commander')
);

export const contactRoleValidator = v.union(
  v.literal('applicant'),
  v.literal('candidate'),
  v.literal('junior_commander'),
  v.literal('commander')
);

export const contactStatusValidator = v.union(
  v.literal('active'),
  v.literal('archived'),
  v.literal('merged')
);

/** Member IDs are `M` followed by at least five digits; they widen after `M99999`. */
export const MEMBER_ID_PATTERN = /^M\d{5,}$/;

export const MAX_DISPLAY_NAME_LENGTH = 160;

/** Position of a stage in the lifecycle order; higher ranks are more advanced. */
export function stageRank(stage: ContactStage): number {
  return CONTACT_STAGES.indexOf(stage);
}

/**
 * Project the highest role onto the stage scale. An empty role list has no
 * lifecycle evidence, so the contact is `contact_only`.
 */
export function stageFromRoles(roles: readonly ContactRole[]): ContactStage {
  let highest = 0;
  for (const role of roles) {
    const rank = stageRank(role);
    if (rank > highest) highest = rank;
  }
  return CONTACT_STAGES[highest];
}

/** `M00001`, `M99999`, then `M100000`. */
export function formatMemberId(n: number): string {
  return `M${String(n).padStart(5, '0')}`;
}

export function normalizeName(s: string): string {
  return s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Keep digits only. A Singapore mobile number written with its country code has
 * ten digits and starts with `65`; drop that prefix. This rule affects search
 * and duplicate hints only. Identity is always the member ID.
 */
export function normalizePhone(s: string): string | null {
  const digits = s.replace(/\D/g, '');
  if (digits === '') return null;
  if (digits.length === 10 && digits.startsWith('65')) return digits.slice(2);
  return digits;
}

export function phoneLast4(normalized: string | null): string | null {
  if (normalized === null || normalized.length < 4) return null;
  return normalized.slice(-4);
}

export function normalizeEmail(s: string): string | null {
  const trimmed = s.trim().toLowerCase();
  return trimmed === '' ? null : trimmed;
}

export type SearchKind = 'member_id' | 'phone_last4' | 'phone' | 'email' | 'name';

/**
 * Decide how a free-text search term should be looked up. The order matters:
 * member IDs win over email, email wins over phone, and names are the fallback.
 */
// fallow-ignore-next-line complexity
export function classifySearchTerm(term: string): { kind: SearchKind; value: string } {
  const trimmed = term.trim();
  if (MEMBER_ID_PATTERN.test(trimmed.toUpperCase())) {
    return { kind: 'member_id', value: trimmed.toUpperCase() };
  }
  if (trimmed.includes('@')) {
    return { kind: 'email', value: normalizeEmail(trimmed) ?? '' };
  }
  const hasLetters = /[a-zA-Z]/.test(trimmed);
  if (!hasLetters) {
    const normalized = normalizePhone(trimmed);
    if (normalized !== null && normalized.length === 4) {
      return { kind: 'phone_last4', value: normalized };
    }
    if (normalized !== null && normalized.length >= 7) {
      return { kind: 'phone', value: normalized };
    }
  }
  return { kind: 'name', value: trimmed };
}
