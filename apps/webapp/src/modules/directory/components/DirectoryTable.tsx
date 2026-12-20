'use client';

import { UserCheck } from 'lucide-react';
import Link from 'next/link';

import type { ContactListRow } from '../types';
import { ContactActionsMenu } from './ContactActionsMenu';
import {
  BatchTagBadges,
  ContactStageBadge,
  DuplicateBadge,
  MaskedPhone,
  MemberId,
} from './DirectoryPrimitives';
import { visibleBatchYears } from '../utils/tags';

import { Card } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const HEADER_CLASS = 'text-[10px] font-bold uppercase tracking-wider text-muted-foreground';

function BatchRow({ tags, selected }: { tags: string[]; selected: string[] }) {
  const years = visibleBatchYears(tags, selected);
  if (years.length === 0) return null;
  return (
    <span className="flex flex-wrap items-center gap-1">
      <span className={HEADER_CLASS}>JCEP batch</span>
      <BatchTagBadges years={years} />
    </span>
  );
}

export interface DirectoryTableProps {
  rows: ContactListRow[];
  selectedBatchYears: string[];
  onEdit: (row: ContactListRow) => void;
  onArchive: (row: ContactListRow) => void;
  onUnarchive: (row: ContactListRow) => void;
  onMerge: (row: ContactListRow) => void;
  onLinkAccount: (row: ContactListRow) => void;
  onUnlinkAccount: (row: ContactListRow) => void;
}

export function DirectoryTable({
  rows,
  selectedBatchYears,
  onEdit,
  onArchive,
  onUnarchive,
  onMerge,
  onLinkAccount,
  onUnlinkAccount,
}: DirectoryTableProps) {
  return (
    <Card className="overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className={`w-[110px] ${HEADER_CLASS}`}>Member</TableHead>
            <TableHead className={`w-[36%] ${HEADER_CLASS}`}>Name</TableHead>
            <TableHead className={`w-[190px] ${HEADER_CLASS}`}>Stage</TableHead>
            <TableHead className={`w-[120px] ${HEADER_CLASS}`}>Phone</TableHead>
            <TableHead className={`w-[120px] ${HEADER_CLASS}`}>Account</TableHead>
            <TableHead className="w-[56px]">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.contactId} className="hover:bg-muted/40">
              <TableCell>
                <MemberId memberId={row.memberId} link />
              </TableCell>
              <TableCell>
                <div className="min-w-0 space-y-1">
                  <Link
                    href={`/app/contacts/${row.memberId}`}
                    className="block truncate text-sm font-medium text-foreground underline-offset-4 hover:underline"
                  >
                    {row.displayName}
                  </Link>
                  <BatchRow tags={row.tags} selected={selectedBatchYears} />
                  {row.possibleDuplicate && <DuplicateBadge />}
                </div>
              </TableCell>
              <TableCell>
                <ContactStageBadge stage={row.stage} />
              </TableCell>
              <TableCell>
                <MaskedPhone last4={row.phoneLast4} />
              </TableCell>
              <TableCell>
                {row.hasAccount ? (
                  <span className="inline-flex items-center gap-1 text-xs text-foreground">
                    <UserCheck className="size-3 text-green-600 dark:text-green-400" aria-hidden />
                    Linked
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">No account</span>
                )}
              </TableCell>
              <TableCell className="text-right">
                <ContactActionsMenu
                  contact={row}
                  onEdit={() => onEdit(row)}
                  onArchive={() => onArchive(row)}
                  onUnarchive={() => onUnarchive(row)}
                  onMerge={() => onMerge(row)}
                  onLinkAccount={() => onLinkAccount(row)}
                  onUnlinkAccount={() => onUnlinkAccount(row)}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
