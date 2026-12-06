'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { useState } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { CommanderPicker } from '@/modules/directory/components/CommanderPicker';
import type { ContactPickerRow } from '@/modules/directory/types';
import { getAgeGroupLabel } from '@/modules/jcep/hooks/useAgeGroupOptions';
import type { AgeGroupOption } from '@/modules/jcep/types';
import { useCreateReviewForm } from '@/modules/review/hooks/useReviewForm';
import type { AgeGroup } from '@/modules/review/types';
import type { Rotation } from '@/modules/rotations/types';

export interface GenerateReviewFormParticipant {
  participantId: Id<'rotationParticipants'>;
  fullName: string;
  ageGroup: AgeGroup;
}

interface GenerateReviewFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rotation: Rotation;
  participant: GenerateReviewFormParticipant | null;
  onCreated?: () => void;
  ageGroupOptions: readonly AgeGroupOption[];
}

/**
 * Dialog to generate a review form for a rotation participant.
 */
// fallow-ignore-next-line complexity
export function GenerateReviewFormDialog({
  open,
  onOpenChange,
  rotation,
  participant,
  onCreated,
  ageGroupOptions,
}: GenerateReviewFormDialogProps) {
  const createForm = useCreateReviewForm();
  const [buddy, setBuddy] = useState<ContactPickerRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setBuddy(null);
      setError(null);
      setIsCreating(false);
    }
    onOpenChange(nextOpen);
  };

  // fallow-ignore-next-line complexity
  const handleGenerate = async () => {
    if (!participant) return;
    if (buddy === null) {
      setError('Choose the buddy commander.');
      return;
    }
    setIsCreating(true);
    setError(null);
    try {
      await createForm({
        rotationYear: rotation.rotationYear,
        rotationNumber: rotation.rotationQuarter,
        buddyUserId: null,
        buddyContactId: buddy.contactId,
        buddyName: buddy.displayName,
        juniorCommanderUserId: null,
        juniorCommanderName: participant.fullName,
        ageGroup: participant.ageGroup,
        evaluationDate: rotation.evaluationDate,
        rotationId: rotation._id,
        rotationParticipantId: participant.participantId,
      });
      toast.success(`Review form created for ${participant.fullName}`);
      handleOpenChange(false);
      onCreated?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to create review form');
      setIsCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Generate Review Form</DialogTitle>
          <DialogDescription>
            Choose the commander who is the buddy for{' '}
            {participant?.fullName ?? 'this junior commander'}.
          </DialogDescription>
        </DialogHeader>
        {participant && (
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm space-y-2">
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Junior Commander</span>
                <span className="font-medium text-foreground">{participant.fullName}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Age Group</span>
                <span className="font-medium text-foreground">
                  {getAgeGroupLabel(ageGroupOptions, participant.ageGroup)}
                </span>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Buddy</Label>
              <CommanderPicker value={buddy} onChange={setBuddy} />
            </div>
          </div>
        )}
        {error !== null && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={isCreating}>
            Cancel
          </Button>
          <Button onClick={handleGenerate} disabled={isCreating || buddy === null}>
            {isCreating ? 'Generating…' : 'Generate Form'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
