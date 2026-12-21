'use client';

import { api } from '@workspace/backend/convex/_generated/api';
import type {
  ContactOptionRefusal,
  TokenContactOptionsResult,
} from '@workspace/backend/convex/reviewForms';
import { useQuery } from 'convex/react';

import type { ContactFieldRole } from '../types';

import {
  PICKER_LIMIT,
  PICKER_MIN_LENGTH,
  hasExactNameMatch,
  type ContactPickerSearch,
} from '@/modules/directory/hooks/useContactPicker';
import { useDebouncedValue } from '@/modules/directory/hooks/useDebouncedValue';

export interface TokenContactPickerSearch extends ContactPickerSearch {
  refusal: ContactOptionRefusal | null;
}

interface TokenOptionsArgs {
  accessToken: string;
  role: ContactFieldRole;
  search: string;
}

const EMPTY_OPTIONS: TokenContactOptionsResult = { rows: [], refusal: null };

/** A null token or a term under two characters skips the query. */
function toQueryArgs(
  accessToken: string | null,
  role: ContactFieldRole,
  search: string,
  isTooShort: boolean
): TokenOptionsArgs | 'skip' {
  if (accessToken === null || isTooShort) return 'skip';
  return { accessToken, role, search };
}

function toSearchState(
  result: TokenContactOptionsResult | undefined,
  trimmed: string,
  isTooShort: boolean,
  canQuery: boolean
): TokenContactPickerSearch {
  const options = result ?? EMPTY_OPTIONS;
  const rows = options.rows.slice(0, PICKER_LIMIT);
  return {
    rows,
    isLoading: canQuery && result === undefined,
    isTooShort,
    settledTerm: trimmed,
    hasExactMatch: hasExactNameMatch(rows, trimmed, isTooShort),
    refusal: options.refusal,
  };
}

/**
 * Token-scoped picker search (PRD R8, R12). Sends the form token to the public options
 * endpoint and never sends a session query. A null token or a term under two characters
 * skips the query. An invalid token or a submitted form returns zero rows with a refusal.
 */
export function useTokenContactPicker(
  accessToken: string | null,
  role: ContactFieldRole,
  term: string
): TokenContactPickerSearch {
  const trimmed = useDebouncedValue(term, 250).trim();
  const isTooShort = trimmed.length < PICKER_MIN_LENGTH;
  const args = toQueryArgs(accessToken, role, trimmed, isTooShort);
  const result = useQuery(api.reviewForms.listContactOptionsByToken, args);
  return toSearchState(result, trimmed, isTooShort, args !== 'skip');
}
