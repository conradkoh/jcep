'use client';

import { api } from '@workspace/backend/convex/_generated/api';
import {
  useSessionMutation,
  useSessionPaginatedQuery,
  useSessionQuery,
} from 'convex-helpers/react/sessions';
import { useCallback, useEffect, useState } from 'react';

import type { AuditEntryView, ContactFilters, ContactListRow, DirectoryPage } from '../types';

/** One page of the directory list, and one page of the audit trail. */
export const LIST_PAGE_SIZE = 25;
export const AUDIT_PAGE_SIZE = 20;

const FIRST_PAGE = 'first';

function cursorKey(cursor: string | null): string {
  return cursor ?? FIRST_PAGE;
}

/** The pages the user asked for, and the pages the server returned for them. */
interface PageStack {
  /** The settled search term and filters this stack belongs to. */
  key: string;
  cursors: (string | null)[];
  pages: Record<string, DirectoryPage<ContactListRow>>;
}

function emptyStack(key: string): PageStack {
  return { key, cursors: [null], pages: {} };
}

/** Store one page under its cursor. A page for an earlier search is dropped. */
function recordPage(
  stack: PageStack,
  key: string,
  cursor: string | null,
  page: DirectoryPage<ContactListRow>
): PageStack {
  const base = stack.key === key ? stack : emptyStack(key);
  const slot = cursorKey(cursor);
  if (base.pages[slot] === page) return stack;
  return { ...base, pages: { ...base.pages, [slot]: page } };
}

export interface ContactListQuery {
  rows: ContactListRow[];
  isLoading: boolean;
  isLoadingMore: boolean;
  nextCursor: string | null;
  truncated: boolean;
  loadMore: () => void;
}

/**
 * The directory list. Subscribes to the newest requested cursor and keeps every earlier page,
 * so `Load more` appends without losing the rows above it. The search term must already be
 * debounced by the caller and `filters` must be memoized by the caller.
 */
export function useContactList(input: {
  search: string;
  filters: ContactFilters;
}): ContactListQuery {
  const term = input.search.trim();
  const key = `${term}\u0000${JSON.stringify(input.filters)}`;
  const [stack, setStack] = useState<PageStack>(() => emptyStack(key));

  const active = stack.key === key ? stack : emptyStack(key);
  const cursor = active.cursors[active.cursors.length - 1];

  const page = useSessionQuery(api.directory.contacts.listContacts, {
    search: term === '' ? undefined : term,
    filters: input.filters,
    paginationOpts: { numItems: LIST_PAGE_SIZE, cursor },
  });

  useEffect(() => {
    if (page === undefined) return;
    setStack((previous) => recordPage(previous, key, cursor, page));
  }, [page, key, cursor]);

  const loadMore = useCallback(() => {
    setStack((previous) => {
      const current = previous.key === key ? previous : emptyStack(key);
      const newest = current.cursors[current.cursors.length - 1];
      const newestPage = current.pages[cursorKey(newest)];
      const next = newestPage?.nextCursor ?? null;
      if (next === null || current.cursors.includes(next)) return previous;
      return { ...current, cursors: [...current.cursors, next] };
    });
  }, [key]);

  const loaded = active.cursors.filter((item) => active.pages[cursorKey(item)] !== undefined);
  const rows = loaded.flatMap((item) => active.pages[cursorKey(item)].items);
  const lastLoaded =
    loaded.length > 0 ? active.pages[cursorKey(loaded[loaded.length - 1])] : undefined;

  return {
    rows,
    isLoading: page === undefined && rows.length === 0,
    isLoadingMore: loaded.length > 0 && loaded.length < active.cursors.length,
    nextCursor: lastLoaded?.nextCursor ?? null,
    truncated: loaded.some((item) => active.pages[cursorKey(item)].truncated),
    loadMore,
  };
}

/** One contact record. `null` member ID skips the query. */
export function useContactRecord(memberId: string | null) {
  const record = useSessionQuery(
    api.directory.contacts.getContactRecord,
    memberId === null ? 'skip' : { contact: memberId }
  );
  return { record, isLoading: memberId !== null && record === undefined };
}

/** The audit trail, 20 entries per page. `null` member ID skips the query. */
export function useContactAudit(memberId: string | null) {
  const result = useSessionPaginatedQuery(
    api.directory.contacts.listContactAudit,
    memberId === null ? 'skip' : { contact: memberId },
    { initialNumItems: AUDIT_PAGE_SIZE }
  );
  return {
    entries: (result?.results ?? []) as AuditEntryView[],
    isLoading: memberId !== null && (result === undefined || result.status === 'LoadingFirstPage'),
    isLoadingMore: result?.status === 'LoadingMore',
    isDone: result?.status === 'Exhausted',
    loadMore: () => result?.loadMore(AUDIT_PAGE_SIZE),
  };
}

/** The signed-in person's own record. Any signed-in user may read their own contact. */
export function useContactSelfRecord() {
  const record = useSessionQuery(api.directory.accounts.getMyContactRecord, {});
  return { record, isLoading: record === undefined };
}

/** Every directory write, bound to the session. */
export function useContactWrites() {
  const createContact = useSessionMutation(api.directory.contacts.createContact);
  const updateContact = useSessionMutation(api.directory.contacts.updateContact);
  const archiveContact = useSessionMutation(api.directory.contacts.archiveContact);
  const unarchiveContact = useSessionMutation(api.directory.contacts.unarchiveContact);
  const promoteContact = useSessionMutation(api.directory.contacts.promoteContact);
  return { createContact, updateContact, archiveContact, unarchiveContact, promoteContact };
}

/** Tag writes. Both require `directory:manage`; the server validates the tag and audits it. */
export function useContactTagWrites() {
  const addContactTag = useSessionMutation(api.directory.tags.addContactTag);
  const removeContactTag = useSessionMutation(api.directory.tags.removeContactTag);
  return { addContactTag, removeContactTag };
}
