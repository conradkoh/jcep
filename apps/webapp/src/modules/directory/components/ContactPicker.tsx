'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { Plus, Search, X } from 'lucide-react';
import { useState } from 'react';

import { useContactPicker } from '../hooks/useContactPicker';
import type { ContactPickerMode, ContactPickerRow } from '../types';
import { ContactStageBadge, MaskedPhone, MemberId } from './DirectoryPrimitives';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export interface ContactPickerProps {
  mode: ContactPickerMode;
  rotationId?: Id<'rotations'> | null;
  value: ContactPickerRow | null;
  onChange: (row: ContactPickerRow | null) => void;
  placeholder?: string;
  allowCreateCommander?: boolean;
  onCreateCommander?: () => void;
  autoFocus?: boolean;
  className?: string;
  /** Controlled search term; the caller keeps it across the search/create switch. */
  term?: string;
  onTermChange?: (term: string) => void;
  /** Typed-value create. Shown only for a settled term of 2+ characters with no exact match. */
  onCreateFromTerm?: (term: string) => void;
}

/** The one contact picker. Consumers pass a mode; nothing else differs. */
// fallow-ignore-next-line complexity
export function ContactPicker({
  mode,
  rotationId,
  value,
  onChange,
  placeholder,
  allowCreateCommander,
  onCreateCommander,
  autoFocus,
  className,
  term,
  onTermChange,
  onCreateFromTerm,
}: ContactPickerProps) {
  const [innerTerm, setInnerTerm] = useState('');
  const searchTerm = term ?? innerTerm;
  const setSearchTerm = onTermChange ?? setInnerTerm;
  const { rows, isLoading, isTooShort, settledTerm, hasExactMatch } = useContactPicker(
    mode,
    searchTerm,
    rotationId ?? null
  );
  const canCreateFromTerm =
    onCreateFromTerm !== undefined && !isTooShort && !isLoading && !hasExactMatch;

  if (value !== null) {
    return (
      <div className={cn('flex items-center gap-2', className)}>
        <Badge variant="secondary" className="gap-2 py-1.5">
          <span className="text-foreground">{value.displayName}</span>
          <span className="text-muted-foreground">·</span>
          <MemberId memberId={value.memberId} />
          <button
            type="button"
            aria-label="Clear selection"
            className="rounded-sm p-0.5 hover:bg-muted"
            onClick={() => {
              setSearchTerm('');
              onChange(null);
            }}
          >
            <X className="size-3" />
          </button>
        </Badge>
      </div>
    );
  }

  return (
    <div className={cn('space-y-2', className)}>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder={
            placeholder ??
            (mode === 'directory'
              ? 'Search name, member ID, phone or email'
              : 'Search by name, member ID, phone or email')
          }
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          className="pl-9"
          autoFocus={autoFocus}
        />
      </div>
      {onCreateFromTerm !== undefined && !isTooShort && !isLoading && hasExactMatch && (
        <p className="text-xs text-muted-foreground">
          A contact with this name already exists. Select one below.
        </p>
      )}
      {isTooShort ? (
        <p className="text-xs text-muted-foreground">Type at least 2 characters.</p>
      ) : isLoading ? (
        <p className="text-xs text-muted-foreground">Searching…</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {mode === 'commander'
            ? `No commander contacts match “${searchTerm.trim()}”.`
            : `No contacts match “${searchTerm.trim()}”.`}
        </p>
      ) : (
        <ul className="max-h-56 space-y-2 overflow-y-auto">
          {rows.map((row) => (
            <li key={row.contactId}>
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  onChange(row);
                }}
                className="flex w-full items-start justify-between gap-3 rounded-lg border border-border px-3 py-2 text-left hover:bg-muted/50"
              >
                <span className="min-w-0 space-y-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {row.displayName}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <MemberId memberId={row.memberId} />
                    <MaskedPhone last4={row.phoneLast4} />
                    {row.birthYear !== null && (
                      <span className="text-xs text-muted-foreground">{`Born ${row.birthYear}`}</span>
                    )}
                  </span>
                </span>
                <ContactStageBadge stage={row.stage} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {canCreateFromTerm && (
        <Button
          variant="outline"
          size="sm"
          className="w-full min-w-0 justify-start"
          onClick={() => onCreateFromTerm(settledTerm)}
        >
          <Plus className="size-4 shrink-0" />
          <span className="min-w-0 truncate">
            {mode === 'commander'
              ? `Create commander contact “${settledTerm}”`
              : `Create contact “${settledTerm}”`}
          </span>
        </Button>
      )}
      {mode === 'commander' && allowCreateCommander && (
        <Button variant="outline" size="sm" onClick={onCreateCommander}>
          <Plus className="size-4" />
          Create commander contact
        </Button>
      )}
    </div>
  );
}
