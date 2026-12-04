import type { PaginationOptions, PaginationResult } from 'convex/server';

import { invalidReferenceInput } from './referenceWrites';

/** Every reference list is capped at 100 rows per page; the CLI asks for 50. */
export const REFERENCE_PAGE_MAX = 100;

/** One bound for every operator list; a page outside 1…100 is typed INVALID_INPUT. */
export function requirePageSize(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > REFERENCE_PAGE_MAX) {
    throw invalidReferenceInput('Invalid page size');
  }
  return value;
}

/** The only part of a Convex query this guard needs; `Query` and `OrderedQuery` both fit. */
type Paginatable<TRow> = {
  paginate(options: PaginationOptions): Promise<PaginationResult<TRow>>;
};

/**
 * Validate the page size, then page. Convex throws on an unknown or stale cursor, which operators
 * see as one coded input error instead of an internal one.
 */
export async function paginateReferencePage<TRow>(
  rows: Paginatable<TRow>,
  paginationOpts: PaginationOptions
): Promise<PaginationResult<TRow>> {
  const numItems = requirePageSize(paginationOpts.numItems);
  try {
    return await rows.paginate({ numItems, cursor: paginationOpts.cursor });
  } catch {
    throw invalidReferenceInput('Invalid page cursor');
  }
}
