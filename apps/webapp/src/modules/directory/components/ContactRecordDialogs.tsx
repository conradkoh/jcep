'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';

import { UnlinkAccountDialog } from './UnlinkAccountDialog';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export interface RecordConfirmation {
  open: boolean;
  isWorking: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

export interface DismissConfirmation extends RecordConfirmation {
  memberId: string;
}

export interface UnmergeConfirmation extends RecordConfirmation {
  mergeId: Id<'contactMerges'>;
  retiredMemberId: string;
}

export interface UnlinkConfirmation extends RecordConfirmation {
  accountName: string | null;
}

export interface ContactRecordDialogsProps {
  dismiss: DismissConfirmation;
  unmerge: UnmergeConfirmation | null;
  unlink: UnlinkConfirmation;
}

/** The three confirmations on the record. Each names the record it changes before the write. */
export function ContactRecordDialogs({ dismiss, unmerge, unlink }: ContactRecordDialogsProps) {
  return (
    <>
      <AlertDialog open={dismiss.open} onOpenChange={dismiss.onOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Dismiss duplicate hint?</AlertDialogTitle>
            <AlertDialogDescription>
              The contacts stay unchanged. This hint will not appear again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={dismiss.isWorking}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={dismiss.isWorking} onClick={dismiss.onConfirm}>
              {dismiss.isWorking ? 'Dismissing…' : 'Dismiss'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {unmerge && (
        <AlertDialog open={unmerge.open} onOpenChange={unmerge.onOpenChange}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{`Undo merge of ${unmerge.retiredMemberId}?`}</AlertDialogTitle>
              <AlertDialogDescription>
                The retired contact becomes active again. Links and history return to it.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={unmerge.isWorking}>Cancel</AlertDialogCancel>
              <AlertDialogAction disabled={unmerge.isWorking} onClick={unmerge.onConfirm}>
                {unmerge.isWorking ? 'Undoing…' : 'Undo merge'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      <UnlinkAccountDialog
        open={unlink.open}
        onOpenChange={unlink.onOpenChange}
        accountName={unlink.accountName}
        isWorking={unlink.isWorking}
        onConfirm={unlink.onConfirm}
      />
    </>
  );
}
