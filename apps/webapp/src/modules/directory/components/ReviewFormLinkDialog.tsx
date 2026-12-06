'use client';

import { api } from '@workspace/backend/convex/_generated/api';
import { useSessionMutation } from 'convex-helpers/react/sessions';
import { useState } from 'react';
import { toast } from 'sonner';

import type { ContactPickerRow, ReviewFormQueueItem } from '../types';
import { ContactPicker } from './ContactPicker';
import { ContactStageBadge, MemberId } from './DirectoryPrimitives';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface ReviewFormLinkDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: ReviewFormQueueItem;
  role: 'jc' | 'buddy';
  onLinked: () => void;
}

/**
 * Link one role of one form. `expectedContactId` is the value the queue saw, so a concurrent
 * link returns `CONFLICT Form link changed` instead of overwriting it.
 */
export function ReviewFormLinkDialog({
  open,
  onOpenChange,
  item,
  role,
  onLinked,
}: ReviewFormLinkDialogProps) {
  const linkContact = useSessionMutation(api.directory.reviewLinks.linkReviewFormContact);
  const [selected, setSelected] = useState<ContactPickerRow | null>(null);
  const [isLinking, setIsLinking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recordedName = role === 'jc' ? item.juniorCommanderName : item.buddyName;
  const expectedContactId = role === 'jc' ? item.juniorCommanderContactId : item.buddyContactId;
  const suggestions = role === 'jc' ? item.juniorCommanderSuggestions : item.buddySuggestions;

  const link = async (row: { memberId: string }) => {
    setIsLinking(true);
    setError(null);
    try {
      await linkContact({ formId: item.formId, role, contact: row.memberId, expectedContactId });
      toast.success(`${role === 'jc' ? 'Junior Commander' : 'Buddy'} linked to ${row.memberId}`);
      onLinked();
      onOpenChange(false);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      setError(message === '' ? 'The link was not saved. Try again.' : message);
    } finally {
      setIsLinking(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{role === 'jc' ? 'Link Junior Commander' : 'Link Buddy'}</DialogTitle>
          <DialogDescription>{`${item.year} · Rotation ${item.rotationNumber} · recorded name ${recordedName}`}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {suggestions.length > 0 && (
            <ul className="space-y-2">
              {suggestions.map((suggestion) => (
                <li
                  key={suggestion.contactId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2"
                >
                  <span className="flex items-center gap-2">
                    <MemberId memberId={suggestion.memberId} />
                    <span className="text-sm text-foreground">{suggestion.displayName}</span>
                    <ContactStageBadge stage={suggestion.stage} />
                    {suggestion.onRotation && <Badge variant="secondary">On this rotation</Badge>}
                  </span>
                  <Button size="sm" disabled={isLinking} onClick={() => link(suggestion)}>
                    Link
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Or search the directory
            </p>
            <ContactPicker
              mode={role === 'jc' ? 'directory' : 'commander'}
              value={selected}
              onChange={setSelected}
            />
            {selected !== null && (
              <Button size="sm" disabled={isLinking} onClick={() => link(selected)}>
                {`Link ${selected.memberId}`}
              </Button>
            )}
          </div>
          {error !== null && <p className="text-xs text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isLinking}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
