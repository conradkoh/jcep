'use client';

import { normalizeName } from '@workspace/backend/application/directory/contract';
import { api } from '@workspace/backend/convex/_generated/api';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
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

/** The fields the picker view needs from one search source (session or token). */
export interface ContactPickerSearch {
  rows: ContactPickerRow[];
  isLoading: boolean;
  isTooShort: boolean;
  settledTerm: string;
  hasExactMatch: boolean;
}

/** An exact match compares normalised display names, ignoring case and repeated spaces. */
export function hasExactNameMatch(
  rows: ContactPickerRow[],
  term: string,
  isTooShort: boolean
): boolean {
  if (isTooShort || term === '') return false;
  const key = normalizeName(term);
  return rows.some((row) => normalizeName(row.displayName) === key);
}

/**
 * Picker search. `rotation` mode searches the directory minus the contacts already on that
 * rotation; `commander` mode returns active commander contacts only; `directory` mode returns
 * every active contact. Never returns a full phone number or an email address.
 */
export function useContactPicker(
  mode: ContactPickerMode,
  term: string,
  rotationId?: Id<'rotations'> | null
): ContactPickerSearch {
  const trimmed = useDebouncedValue(term, 250).trim();
  const isTooShort = trimmed.length < PICKER_MIN_LENGTH;
  const filters = useMemo<ContactFilters>(
    () => (mode === 'commander' ? { status: 'active', stage: 'commander' } : {}),
    [mode]
  );

  const listResult = useSessionQuery(
    api.directory.contacts.listContacts,
    mode === 'rotation' || isTooShort
      ? 'skip'
      : { search: trimmed, filters, paginationOpts: { numItems: PICKER_LIMIT, cursor: null } }
  );
  const rotationResult = useSessionQuery(
    api.directory.contacts.searchContactsForRotation,
    mode === 'rotation' && !isTooShort && rotationId ? { rotationId, search: trimmed } : 'skip'
  );

  const matched =
    mode === 'rotation' ? (rotationResult ?? []) : (listResult?.items ?? []).map(toPickerRow);
  return {
    rows: matched.slice(0, PICKER_LIMIT),
    isLoading:
      mode === 'rotation'
        ? !isTooShort && rotationResult === undefined
        : !isTooShort && listResult === undefined,
    isTooShort,
    settledTerm: trimmed,
    hasExactMatch: hasExactNameMatch(matched, trimmed, isTooShort),
  };
}
