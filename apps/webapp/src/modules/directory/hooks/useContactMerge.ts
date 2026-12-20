'use client';

import { api } from '@workspace/backend/convex/_generated/api';
import { useSessionMutation, useSessionPaginatedQuery } from 'convex-helpers/react/sessions';

/** One page of duplicate hints. */
export const DUPLICATE_PAGE_SIZE = 20;

export function useMergeContacts() {
  return useSessionMutation(api.directory.merges.mergeContacts);
}

export function useUnmergeContacts() {
  return useSessionMutation(api.directory.merges.unmergeContacts);
}

/** Open duplicate hints, 20 per page. */
export function useDuplicateSuggestions() {
  const result = useSessionPaginatedQuery(
    api.directory.merges.listDuplicateSuggestions,
    {},
    { initialNumItems: DUPLICATE_PAGE_SIZE }
  );
  return {
    rows: result?.results ?? [],
    isLoading: result === undefined || result.status === 'LoadingFirstPage',
    isLoadingMore: result?.status === 'LoadingMore',
    isDone: result?.status === 'Exhausted',
    loadMore: () => result?.loadMore(DUPLICATE_PAGE_SIZE),
  };
}

export function useDismissDuplicateSuggestion() {
  return useSessionMutation(api.directory.merges.dismissDuplicateSuggestion);
}
