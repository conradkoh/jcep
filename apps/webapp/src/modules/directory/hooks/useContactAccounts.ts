'use client';

import { api } from '@workspace/backend/convex/_generated/api';
import { useSessionMutation, useSessionQuery } from 'convex-helpers/react/sessions';

import { useDebouncedValue } from './useDebouncedValue';

/** A search shorter than this sends no query. */
export const ACCOUNT_SEARCH_MIN_LENGTH = 2;

/**
 * Account search for linking. Returns the account name, the email, and the linked member ID.
 * Never returns roles, access level, or any other user field.
 */
export function useAccountSearch(term: string) {
  const trimmed = useDebouncedValue(term, 250).trim();
  const rows = useSessionQuery(
    api.directory.accounts.searchAccountsForLinking,
    trimmed.length < ACCOUNT_SEARCH_MIN_LENGTH ? 'skip' : { term: trimmed }
  );
  return {
    rows: rows ?? [],
    isLoading: trimmed.length >= ACCOUNT_SEARCH_MIN_LENGTH && rows === undefined,
    isTooShort: trimmed.length < ACCOUNT_SEARCH_MIN_LENGTH,
  };
}

export function useAccountLink() {
  const linkAccount = useSessionMutation(api.directory.accounts.linkAccount);
  const unlinkAccount = useSessionMutation(api.directory.accounts.unlinkAccount);
  return { linkAccount, unlinkAccount };
}
