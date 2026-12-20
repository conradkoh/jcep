'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';

import type { ContactListRow } from '../types';
import {
  AccountMark,
  BatchTagBadges,
  ContactStageBadge,
  DuplicateBadge,
  MaskedPhone,
  MemberId,
} from './DirectoryPrimitives';
import { visibleBatchYears } from '../utils/tags';

import { DataListItem } from '@/components/ui/data-list';

export function DirectoryListItem({
  row,
  selectedBatchYears,
}: {
  row: ContactListRow;
  selectedBatchYears: string[];
}) {
  const years = visibleBatchYears(row.tags, selectedBatchYears);
  return (
    <DataListItem className="group/item">
      <Link
        href={`/app/contacts/${row.memberId}`}
        className="block rounded-lg px-3 py-2 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 items-center justify-between gap-2">
          <span className="block min-w-0 flex-1 truncate text-sm font-semibold text-foreground underline-offset-4 group-hover/item:underline">
            {row.displayName}
          </span>
          <ContactStageBadge stage={row.stage} />
        </span>
        <span className="mt-1 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1">
          <MemberId memberId={row.memberId} />
          <MaskedPhone last4={row.phoneLast4} />
          <AccountMark hasAccount={row.hasAccount} />
          {years.length > 0 && <BatchTagBadges years={years} />}
          <ChevronRight className="ml-auto size-4 shrink-0 text-muted-foreground" aria-hidden />
        </span>
        {row.possibleDuplicate && (
          <span className="mt-1.5 flex">
            <DuplicateBadge />
          </span>
        )}
      </Link>
    </DataListItem>
  );
}
