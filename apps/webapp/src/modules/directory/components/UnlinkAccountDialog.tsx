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

export interface UnlinkAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accountName: string | null;
  isWorking: boolean;
  onConfirm: () => void;
}

/** Unlinking keeps every record on the contact; the account still exists. */
export function UnlinkAccountDialog({
  open,
  onOpenChange,
  accountName,
  isWorking,
  onConfirm,
}: UnlinkAccountDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Unlink account?</AlertDialogTitle>
          <AlertDialogDescription>
            {`${accountName ?? 'The person'} keeps their account. Applications, rotations and review forms stay on the contact.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isWorking}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={isWorking}
            onClick={onConfirm}
          >
            {isWorking ? 'Unlinking…' : 'Unlink account'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
