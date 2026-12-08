/**
 * E2E test-data vocabulary shared by the backend purge, Playwright support files and specs.
 *
 * This module has no Convex context and no database access. Every test row carries the
 * `E2E ` name prefix; the purge identifies residue by that prefix, by the `jcep_batch:2099`
 * tag value and by contact edges. The epoch guard keeps a real row that predates the e2e
 * window even when its name starts with the prefix.
 */

/** Display-name prefix on every e2e contact and orphan form. */
// Playwright specs import the prefix through the shared contract.
// fallow-ignore-next-line unused-export
export const E2E_CONTACT_PREFIX = 'E2E ';

/** `normalizeName` output for `E2E ` — the lower bound of the contact name-key range. */
export const E2E_NAME_KEY_PREFIX = 'e2e ';

/** Exclusive upper bound of the contact name-key range: the character after the space. */
export const E2E_NAME_KEY_UPPER = 'e2e!';

/** Batch year the tag spec uses to prove the free-text path. */
export const E2E_BATCH_YEAR = '2099';

/** Full tag string the tag spec writes and the purge removes. */
export const E2E_TAG = `jcep_batch:${E2E_BATCH_YEAR}`;

/**
 * First e2e run that wrote to the dev deployment. A row created before this instant is real
 * even when its normalized name starts with the e2e prefix.
 */
export const E2E_DATA_EPOCH_MS = Date.parse('2026-12-06T00:00:00.000Z');

/**
 * First form that the e2e window may own.
 *
 * The known name-only form residue is from 2026-12-03 and 2026-12-04, before the contact
 * epoch. One day earlier covers the whole 2026-12-03 day in every timezone the suite ran in.
 * A form created before this instant is real even when its name starts with the prefix.
 */
export const E2E_FORM_EPOCH_MS = Date.parse('2026-12-02T00:00:00.000Z');

/** A fresh e2e contact name: `E2E <label> <stamp>`. */
// Playwright support code imports the helper outside the analyzer's graph.
// fallow-ignore-next-line unused-export
export function e2eContactName(label: string, stamp: number = Date.now()): string {
  return `${E2E_CONTACT_PREFIX}${label} ${stamp}`;
}

/** True when a normalized name (`normalizeName` output) carries the e2e prefix. */
export function isE2eNameKey(nameKey: string): boolean {
  return nameKey.startsWith(E2E_NAME_KEY_PREFIX);
}

/** Rows the purge may delete, one counter per table. */
export type PurgeCounts = {
  contacts: number;
  contactRoles: number;
  contactTags: number;
  contactAuditEntries: number;
  contactDuplicateSuggestions: number;
  contactMerges: number;
  contactRotationHistory: number;
  rotationParticipants: number;
  jcepApplications: number;
  reviewForms: number;
  programmeCandidates: number;
  programmeCandidateMemberships: number;
};

/** Every counter, in report order. */
const PURGE_COUNT_KEYS = [
  'contacts',
  'contactRoles',
  'contactTags',
  'contactAuditEntries',
  'contactDuplicateSuggestions',
  'contactMerges',
  'contactRotationHistory',
  'rotationParticipants',
  'jcepApplications',
  'reviewForms',
  'programmeCandidates',
  'programmeCandidateMemberships',
] as const satisfies readonly (keyof PurgeCounts)[];

/** A fresh zeroed counter set. */
export function emptyPurgeCounts(): PurgeCounts {
  return {
    contacts: 0,
    contactRoles: 0,
    contactTags: 0,
    contactAuditEntries: 0,
    contactDuplicateSuggestions: 0,
    contactMerges: 0,
    contactRotationHistory: 0,
    rotationParticipants: 0,
    jcepApplications: 0,
    reviewForms: 0,
    programmeCandidates: 0,
    programmeCandidateMemberships: 0,
  };
}

/** Add one page of counts onto an accumulator. */
export function addPurgeCounts(total: PurgeCounts, page: PurgeCounts): void {
  for (const key of PURGE_COUNT_KEYS) total[key] += page[key];
}

/** One number for a whole counter set. */
export function sumPurgeCounts(counts: PurgeCounts): number {
  let total = 0;
  for (const key of PURGE_COUNT_KEYS) total += counts[key];
  return total;
}

/** Why the purge kept a contact row. */
export type ContactBlockReason = 'linked_user' | 'merged' | 'mixed_merge';

/** Why the purge kept a review form. */
export type FormBlockReason = 'linked_real_contact';

/**
 * One row the purge refused to delete, with the rule that stopped it.
 *
 * The table and the reason are paired in one union: a form block can never carry a contact
 * reason, and a contact block can never carry the form reason.
 */
export type PurgeBlock =
  | { table: 'contacts'; id: string; label: string; reason: ContactBlockReason }
  | { table: 'reviewForms'; id: string; label: string; reason: FormBlockReason };

/** The action result: what it deleted or would delete, and what it refused. */
export interface PurgeE2eResult {
  dryRun: boolean;
  batches: number;
  counts: PurgeCounts;
  blocked: PurgeBlock[];
}
