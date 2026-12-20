'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { FormContactPickerDialog } from './FormContactPickerDialog';
import type {
  ContactFieldCreate,
  ContactFieldRole,
  ContactFieldSave,
  ContactFieldSaveResult,
} from '../../types';

import { Button } from '@/components/ui/button';
import { MemberId, NotLinkedMark } from '@/modules/directory/components/DirectoryPrimitives';

export interface ContactNotice {
  role: ContactFieldRole;
  createdMemberId: string;
  duplicateMemberIds: string[];
}

export interface FormContactFieldProps {
  role: ContactFieldRole;
  label: 'Buddy' | 'Junior Commander';
  name: string;
  contactId: Id<'contacts'> | null;
  memberId: string | null;
  /** Signed-in route: show the member ID or Not linked under the name. Token route: false. */
  showLinkState: boolean;
  canEdit: boolean;
  canLinkMemberId: boolean;
  onSave: (input: {
    role: ContactFieldRole;
    expectedContactId: Id<'contacts'> | null;
    save: ContactFieldSave;
  }) => Promise<ContactFieldSaveResult>;
  onNotice: (notice: ContactNotice | null) => void;
}

function ContactLinkState({
  showLinkState,
  contactId,
  memberId,
  canLinkMemberId,
}: {
  showLinkState: boolean;
  contactId: Id<'contacts'> | null;
  memberId: string | null;
  canLinkMemberId: boolean;
}) {
  if (!showLinkState) return null;
  return (
    <div className="mt-0.5">
      {contactId !== null && memberId !== null ? (
        <MemberId memberId={memberId} link={canLinkMemberId} className="text-[10px]" />
      ) : (
        <NotLinkedMark />
      )}
    </div>
  );
}

function noticeForResult(
  role: ContactFieldRole,
  result: ContactFieldSaveResult
): ContactNotice | null {
  if (result.duplicateMemberIds.length === 0) return null;
  return {
    role,
    createdMemberId: result.memberId,
    duplicateMemberIds: result.duplicateMemberIds,
  };
}

export function FormContactField({
  role,
  label,
  name,
  contactId,
  memberId,
  showLinkState,
  canEdit,
  canLinkMemberId,
  onSave,
  onNotice,
}: FormContactFieldProps) {
  const [open, setOpen] = useState(false);
  const [openedLink, setOpenedLink] = useState<Id<'contacts'> | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cellRef = useRef<HTMLDivElement>(null);
  const hadOpenedRef = useRef(false);

  const openDialog = () => {
    setOpenedLink(contactId);
    onNotice(null);
    setOpen(true);
  };

  useEffect(() => {
    if (open) {
      hadOpenedRef.current = true;
      return;
    }
    if (!hadOpenedRef.current) return;
    hadOpenedRef.current = false;
    (triggerRef.current ?? cellRef.current)?.focus();
  }, [open]);

  return (
    <div ref={cellRef} tabIndex={-1} className="flex items-start justify-between gap-2">
      <div className="flex-1 min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="break-words font-medium text-foreground">{name}</p>
        <ContactLinkState
          showLinkState={showLinkState}
          contactId={contactId}
          memberId={memberId}
          canLinkMemberId={canLinkMemberId}
        />
      </div>
      {canEdit && (
        <Button
          ref={triggerRef}
          variant="ghost"
          size="sm"
          className="h-4 w-4 p-0 text-muted-foreground hover:text-foreground self-center"
          aria-label={`Edit ${label}`}
          onClick={openDialog}
        >
          <Pencil className="h-2.5 w-2.5" />
        </Button>
      )}
      <FormContactPickerDialog
        open={open}
        onOpenChange={setOpen}
        role={role}
        currentName={name}
        currentLinked={contactId !== null}
        onLink={async (selectedContactId) => {
          await onSave({
            role,
            expectedContactId: openedLink,
            save: { contactId: selectedContactId },
          });
        }}
        onCreateAndLink={async (draft: ContactFieldCreate) =>
          await onSave({ role, expectedContactId: openedLink, save: { create: draft } })
        }
        onCreated={(result) => {
          const notice = noticeForResult(role, result);
          if (notice !== null) onNotice(notice);
        }}
      />
    </div>
  );
}
