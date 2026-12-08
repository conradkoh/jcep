'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { useAddContactToRotation } from '../hooks/useRotations';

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ContactPicker } from '@/modules/directory/components/ContactPicker';
import type { ContactPickerRow } from '@/modules/directory/types';
import { useAgeGroupOptions } from '@/modules/jcep/hooks/useAgeGroupOptions';
import type { AgeGroup } from '@/modules/jcep/types';

/** The server message is the source of truth. Only a rotation clash gets shorter design copy. */
function refusalMessage(cause: unknown, fallback: string): string {
  const data = (cause as { data?: { code?: string; message?: string } } | null)?.data;
  if (data?.code === 'CONFLICT') return 'Contact is already on this rotation.';
  return data?.message ?? (cause instanceof Error ? cause.message : fallback);
}

/**
 * Place a directory contact that has no application on the current rotation.
 * The roster query is reactive, so a successful write needs no local refresh.
 */
export function AddContactToRotationDialog({
  open,
  onOpenChange,
  rotationId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rotationId: Id<'rotations'>;
}) {
  const { options } = useAgeGroupOptions();
  const addContactToRotation = useAddContactToRotation();
  const [selectedAgeGroup, setSelectedAgeGroup] = useState<string>('');
  const [contact, setContact] = useState<ContactPickerRow | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) return;
    setSelectedAgeGroup('');
    setContact(null);
    setIsSaving(false);
    setError(null);
  }, [open]);

  const submit = async () => {
    if (contact === null || selectedAgeGroup === '') return;
    setIsSaving(true);
    setError(null);
    try {
      await addContactToRotation({
        rotationId,
        contact: contact.memberId,
        ageGroup: selectedAgeGroup as AgeGroup,
      });
      toast.success(`${contact.memberId} added to the rotation`);
      onOpenChange(false);
    } catch (cause) {
      setError(refusalMessage(cause, 'Failed to add to rotation'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add contact to rotation</DialogTitle>
          <DialogDescription>
            Search the directory for the person to place on this rotation.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Age group</Label>
            <Select
              value={selectedAgeGroup}
              onValueChange={(value) => setSelectedAgeGroup(value ?? '')}
            >
              <SelectTrigger aria-label="Age group" className="w-full">
                <SelectValue placeholder="Choose an age group" />
              </SelectTrigger>
              <SelectContent>
                {options.map((option) => (
                  <SelectItem key={option.code} value={option.code}>
                    {option.reviewLabel}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Contact</Label>
            <ContactPicker
              mode="rotation"
              rotationId={rotationId}
              value={contact}
              onChange={setContact}
            />
          </div>
        </div>
        {error !== null && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            onClick={() => void submit()}
            disabled={isSaving || contact === null || selectedAgeGroup === ''}
          >
            {isSaving ? 'Adding…' : 'Add to rotation'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
