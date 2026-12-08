'use client';

import {
  Archive,
  ArchiveRestore,
  ExternalLink,
  GitMerge,
  MoreVertical,
  Pencil,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';

import type { ContactListRow } from '../types';

import { buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

export interface ContactActionsMenuProps {
  contact: Pick<ContactListRow, 'memberId' | 'displayName' | 'status' | 'hasAccount'>;
  onEdit?: () => void;
  onArchive?: () => void;
  onUnarchive?: () => void;
  onMerge?: () => void;
  onLinkAccount?: () => void;
  onUnlinkAccount?: () => void;
}

/** Reads one row: a contact that is already merged offers only `Open record`. */
export function ContactActionsMenu({
  contact,
  onEdit,
  onArchive,
  onUnarchive,
  onMerge,
  onLinkAccount,
  onUnlinkAccount,
}: ContactActionsMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }))}
        aria-label={`Actions for ${contact.displayName}`}
      >
        <MoreVertical className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <Link href={`/app/contacts/${contact.memberId}`}>
          <DropdownMenuItem className="cursor-pointer">
            <ExternalLink className="size-4" />
            Open record
          </DropdownMenuItem>
        </Link>
        {contact.status !== 'merged' && (
          <>
            <DropdownMenuItem className="cursor-pointer" onClick={onEdit}>
              <Pencil className="size-4" />
              Edit
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {contact.hasAccount ? (
              <DropdownMenuItem className="cursor-pointer" onClick={onUnlinkAccount}>
                <UserMinus className="size-4" />
                Unlink account
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem className="cursor-pointer" onClick={onLinkAccount}>
                <UserPlus className="size-4" />
                Link account
              </DropdownMenuItem>
            )}
            <DropdownMenuItem className="cursor-pointer" onClick={onMerge}>
              <GitMerge className="size-4" />
              Merge contacts
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {contact.status === 'archived' ? (
              <DropdownMenuItem className="cursor-pointer" onClick={onUnarchive}>
                <ArchiveRestore className="size-4" />
                Unarchive
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem className="cursor-pointer" onClick={onArchive}>
                <Archive className="size-4" />
                Archive
              </DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
