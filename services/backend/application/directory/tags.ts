/**
 * Contact tag vocabulary: the one registry of tag namespaces and their value rules.
 *
 * A tag is `namespace:value`. Only registered namespaces are accepted, so a typo cannot
 * create a filter value. Values inside a namespace are compared lexicographically by the
 * `contactTags` index, so a namespace with numeric values uses fixed-width values.
 * This module has no Convex context and no database access.
 */
export interface ParsedTag {
  namespace: string;
  value: string;
}

/** The one namespace this release ships. `JCEP batch` is the product label. */
export const BATCH_NAMESPACE = 'jcep_batch';
export const BATCH_NAMESPACE_LABEL = 'JCEP batch';
export const MIN_BATCH_YEAR = 1000;
export const MAX_BATCH_YEAR = 9999;

const NAMESPACE_PATTERN = /^[a-z][a-z0-9_]*$/;
const BATCH_VALUE_PATTERN = /^\d{4}$/;

interface NamespaceRule {
  label: string;
  /** The stored value, or null when the raw value is invalid for this namespace. */
  parseValue(raw: string): string | null;
}

const NAMESPACES: Readonly<Record<string, NamespaceRule>> = {
  [BATCH_NAMESPACE]: {
    label: BATCH_NAMESPACE_LABEL,
    parseValue: (raw) =>
      BATCH_VALUE_PATTERN.test(raw) && Number(raw) >= MIN_BATCH_YEAR ? raw : null,
  },
};

export function isRegisteredNamespace(namespace: string): boolean {
  return Object.prototype.hasOwnProperty.call(NAMESPACES, namespace);
}

export function labelOfNamespace(namespace: string): string {
  return NAMESPACES[namespace]?.label ?? namespace;
}

/** Parse `namespace:value`. Throws `RangeError` for a malformed, unknown or invalid tag. */
export function parseTag(input: string): ParsedTag {
  const separator = input.indexOf(':');
  if (separator <= 0 || separator === input.length - 1) throw new RangeError('Invalid tag');
  const namespace = input.slice(0, separator);
  if (!NAMESPACE_PATTERN.test(namespace) || !isRegisteredNamespace(namespace)) {
    throw new RangeError('Invalid tag');
  }
  const value = NAMESPACES[namespace]?.parseValue(input.slice(separator + 1));
  if (value === null || value === undefined) throw new RangeError('Invalid tag');
  return { namespace, value };
}

export function formatTag(tag: ParsedTag): string {
  return `${tag.namespace}:${tag.value}`;
}

/** `jcep_batch:2027`. Throws `RangeError` outside 1000..9999 or for a non-integer. */
export function batchTag(year: number): string {
  if (!Number.isInteger(year) || year < MIN_BATCH_YEAR || year > MAX_BATCH_YEAR) {
    throw new RangeError('Invalid batch year');
  }
  return `${BATCH_NAMESPACE}:${year}`;
}

/**
 * Tag strings for a set of batch years, ascending, without duplicates.
 * An empty input yields no tags: a candidate may hold the role with no batch.
 * Throws `RangeError` for an invalid year.
 */
export function normalizeBatchYearTags(years: readonly number[]): string[] {
  if (years.length === 0) return [];
  return [...new Set(years)].sort((left, right) => left - right).map(batchTag);
}

/** Batch years held in a tag list, ascending, ignoring every other namespace and malformed value. */
export function batchYearsOf(tags: readonly string[]): number[] {
  const prefix = `${BATCH_NAMESPACE}:`;
  const years = new Set<number>();
  for (const tag of tags) {
    if (!tag.startsWith(prefix)) continue;
    const raw = tag.slice(prefix.length);
    const year = Number(raw);
    if (BATCH_VALUE_PATTERN.test(raw) && year >= MIN_BATCH_YEAR) years.add(year);
  }
  return [...years].sort((left, right) => left - right);
}
