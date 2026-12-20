'use client';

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

export interface ArchiveContactDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  memberId: string | null;
  isWorking: boolean;
  onConfirm: () => void;
}

/** Archive is the only removal. Nothing is deleted, so the copy says what stays. */
export function ArchiveContactDialog({
  open,
  onOpenChange,
  memberId,
  isWorking,
  onConfirm,
}: ArchiveContactDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{`Archive ${memberId ?? 'this contact'}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            New assignments are blocked and pickers hide the contact. The record, its history, and
            its links stay.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isWorking}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={isWorking}
            onClick={onConfirm}
          >
            {isWorking ? 'Archiving…' : 'Archive contact'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
