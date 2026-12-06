'use client';

import { ArrowLeft, ArrowUpCircle, Pencil } from 'lucide-react';
import Link from 'next/link';

import type { ContactRecord } from '../types';
import { ContactActionsMenu } from './ContactActionsMenu';
import {
  ContactStageBadge,
  ContactStatusOverlay,
  DuplicateBadge,
  MemberId,
} from './DirectoryPrimitives';

import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export interface ContactIdentityHeaderProps {
  record: ContactRecord;
  onEdit: () => void;
  onPromote: () => void;
  onMerge: () => void;
  onArchive: () => void;
  onUnarchive: () => void;
  onLinkAccount: () => void;
  onUnlinkAccount: () => void;
}

export function ContactIdentityHeader({
  record,
  onEdit,
  onPromote,
  onMerge,
  onArchive,
  onUnarchive,
  onLinkAccount,
  onUnlinkAccount,
}: ContactIdentityHeaderProps) {
  const isMerged = record.status === 'merged';
  const canPromote = !isMerged && record.status === 'active' && record.stage !== 'commander';
  return (
    <Card className="p-4 lg:p-6">
      <Link href="/app/contacts" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
        <ArrowLeft className="size-4" />
        Contacts
      </Link>
      <h1 className="mt-2 break-words text-2xl font-bold text-foreground">{record.displayName}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <MemberId memberId={record.memberId} />
        <ContactStageBadge stage={record.stage} />
        <ContactStatusOverlay
          status={record.status}
          mergedIntoMemberId={record.mergedIntoMemberId}
        />
        {record.openDuplicates.length > 0 && <DuplicateBadge />}
      </div>
      {!isMerged && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="outline" onClick={onEdit}>
            <Pencil className="size-4" />
            Edit
          </Button>
          {canPromote && (
            <Button variant="outline" onClick={onPromote}>
              <ArrowUpCircle className="size-4" />
              Promote to Commander
            </Button>
          )}
          <ContactActionsMenu
            contact={{
              memberId: record.memberId,
              displayName: record.displayName,
              status: record.status,
              hasAccount: record.account !== null,
            }}
            onEdit={onEdit}
            onMerge={onMerge}
            onArchive={onArchive}
            onUnarchive={onUnarchive}
            onLinkAccount={onLinkAccount}
            onUnlinkAccount={onUnlinkAccount}
          />
        </div>
      )}
    </Card>
  );
}
