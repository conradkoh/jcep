'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { useState } from 'react';
import { toast } from 'sonner';

import { useAddContactToRotation, useLinkReviewFormToParticipant } from '../hooks/useRotations';
import type { UnmatchedReviewForm } from '../types';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ContactPicker } from '@/modules/directory/components/ContactPicker';
import type { ContactPickerRow } from '@/modules/directory/types';
import { getAgeGroupLabel } from '@/modules/jcep/hooks/useAgeGroupOptions';
import type { AgeGroupOption } from '@/modules/jcep/types';

interface AddToRotationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: UnmatchedReviewForm;
  rotationId: Id<'rotations'>;
  ageGroupOptions: readonly AgeGroupOption[];
}

/**
 * Place a directory contact on the matching rotation, then link the unmatched review form.
 * A contact without an application is a valid roster row. Success is claimed only after both
 * writes complete; a failure keeps the dialog open with the server message.
 */
export function AddToRotationDialog({
  open,
  onOpenChange,
  form,
  rotationId,
  ageGroupOptions,
}: AddToRotationDialogProps) {
  const [contact, setContact] = useState<ContactPickerRow | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const addContactToRotation = useAddContactToRotation();
  const linkForm = useLinkReviewFormToParticipant();

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setContact(null);
      setIsSubmitting(false);
    }
    onOpenChange(nextOpen);
  };

  const handleAdd = async () => {
    if (!contact) return;
    setIsSubmitting(true);
    try {
      const { participantId } = await addContactToRotation({
        rotationId,
        contact: contact.memberId,
        ageGroup: form.ageGroup,
      });
      await linkForm({ formId: form.formId, participantId });
      toast.success(`${contact.memberId} added to rotation`);
      handleOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to add to rotation');
      setIsSubmitting(false);
    }
  };

  const ageGroupLabel = getAgeGroupLabel(ageGroupOptions, form.ageGroup);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add to Rotation</DialogTitle>
          <DialogDescription>
            Add a junior commander to Rotation {form.rotationNumber} and link{' '}
            {form.juniorCommanderName}&apos;s review form ({ageGroupLabel}).
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm space-y-2">
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Junior Commander</span>
              <span className="font-medium text-foreground">{form.juniorCommanderName}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">Age Group</span>
              <span className="font-medium text-foreground">{ageGroupLabel}</span>
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">Contact</span>
            <ContactPicker
              mode="rotation"
              rotationId={rotationId}
              value={contact}
              onChange={setContact}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button onClick={() => void handleAdd()} disabled={isSubmitting || contact === null}>
            {isSubmitting ? 'Adding…' : 'Add to Rotation'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
