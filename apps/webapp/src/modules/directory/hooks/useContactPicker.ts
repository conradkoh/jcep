'use client';

import { api } from '@workspace/backend/convex/_generated/api';
import { useSessionQuery } from 'convex-helpers/react/sessions';
import { useMemo } from 'react';

import type { ContactFilters, ContactListRow, ContactPickerMode, ContactPickerRow } from '../types';
import { useDebouncedValue } from './useDebouncedValue';

/** A picker search shorter than two characters sends no query. */
export const PICKER_MIN_LENGTH = 2;
/** A picker shows at most this many rows. */
export const PICKER_LIMIT = 20;

function toPickerRow(row: ContactListRow): ContactPickerRow {
  return {
    contactId: row.contactId,
    memberId: row.memberId,
    displayName: row.displayName,
    stage: row.stage,
    phoneLast4: row.phoneLast4,
    birthYear: row.birthYear,
  };
}

/**
 * Picker search. `commander` mode returns active commander contacts only; `directory` mode
 * returns every active contact. Never returns a full phone number or an email address.
 */
export function useContactPicker(mode: ContactPickerMode, term: string) {
  const trimmed = useDebouncedValue(term, 250).trim();
  const isTooShort = trimmed.length < PICKER_MIN_LENGTH;
  const filters = useMemo<ContactFilters>(
    () => (mode === 'commander' ? { status: 'active', stage: 'commander' } : {}),
    [mode]
  );

  const result = useSessionQuery(
    api.directory.contacts.listContacts,
    isTooShort
      ? 'skip'
      : { search: trimmed, filters, paginationOpts: { numItems: PICKER_LIMIT, cursor: null } }
  );

  return {
    rows: (result?.items ?? []).map(toPickerRow),
    isLoading: !isTooShort && result === undefined,
    isTooShort,
  };
}
