'use client';

import Link from 'next/link';

import type { ContactListRow } from '../types';
import {
  BatchTagBadges,
  ContactStageBadge,
  DuplicateBadge,
  MaskedPhone,
  MemberId,
} from './DirectoryPrimitives';
import { visibleBatchYears } from '../utils/tags';

import { buttonVariants } from '@/components/ui/button';
import {
  DataListField,
  DataListItem,
  DataListItemFooter,
  DataListItemHeader,
} from '@/components/ui/data-list';

export function DirectoryListItem({
  row,
  selectedBatchYears,
}: {
  row: ContactListRow;
  selectedBatchYears: string[];
}) {
  const years = visibleBatchYears(row.tags, selectedBatchYears);
  return (
    <DataListItem>
      <DataListItemHeader
        title={
          <Link
            href={`/app/contacts/${row.memberId}`}
            className="truncate underline-offset-4 hover:underline"
          >
            {row.displayName}
          </Link>
        }
      >
        <ContactStageBadge stage={row.stage} />
      </DataListItemHeader>
      <DataListField label="Member">
        <MemberId memberId={row.memberId} link />
      </DataListField>
      {years.length > 0 && (
        <DataListField label="JCEP batch">
          <BatchTagBadges years={years} className="justify-end" />
        </DataListField>
      )}
      <DataListField label="Phone">
        <MaskedPhone last4={row.phoneLast4} />
      </DataListField>
      <DataListField label="Account">
        <span
          className={row.hasAccount ? 'text-xs text-foreground' : 'text-xs text-muted-foreground'}
        >
          {row.hasAccount ? 'Linked' : 'No account'}
        </span>
      </DataListField>
      {row.possibleDuplicate && (
        <div className="px-4 pb-2">
          <DuplicateBadge />
        </div>
      )}
      <DataListItemFooter>
        <Link
          href={`/app/contacts/${row.memberId}`}
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          Open record
        </Link>
      </DataListItemFooter>
    </DataListItem>
  );
}
