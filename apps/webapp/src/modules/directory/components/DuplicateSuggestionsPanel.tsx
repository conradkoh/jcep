'use client';

import { useState } from 'react';
import { toast } from 'sonner';

import { MemberId } from './DirectoryPrimitives';
import { useDismissDuplicateSuggestion, useDuplicateSuggestions } from '../hooks/useContactMerge';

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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export interface DuplicateSuggestionsPanelProps {
  onMerge: (pair: { leftMemberId: string; rightMemberId: string }) => void;
}

/** Open duplicate hints. Dismiss never changes a contact; merge is the only write on the pair. */
export function DuplicateSuggestionsPanel({ onMerge }: DuplicateSuggestionsPanelProps) {
  const { rows, isLoading, isLoadingMore, isDone, loadMore } = useDuplicateSuggestions();
  const dismiss = useDismissDuplicateSuggestion();
  const [target, setTarget] = useState<{ contact: string; matchedContact: string } | null>(null);

  const confirm = () => {
    if (target === null) return;
    const pair = target;
    setTarget(null);
    void dismiss(pair).then(() => toast.success('Duplicate hint dismissed'));
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold uppercase tracking-wider">
          Duplicate contacts
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">No duplicate hints.</p>
        ) : (
          rows.map((row) => (
            <div key={row.suggestionId} className="space-y-2 rounded-lg border border-border p-3">
              <p className="text-sm text-foreground">
                <MemberId memberId={row.contact.memberId} link />
                {` · ${row.contact.displayName} ↔ `}
                <MemberId memberId={row.matchedContact.memberId} link />
                {` · ${row.matchedContact.displayName}`}
              </p>
              <div className="flex flex-wrap gap-2">
                {row.reasons.map((reason) => (
                  <Badge key={reason} variant="outline">{`Same ${reason}`}</Badge>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    onMerge({
                      leftMemberId: row.contact.memberId,
                      rightMemberId: row.matchedContact.memberId,
                    })
                  }
                >
                  Compare and merge
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setTarget({
                      contact: row.contact.memberId,
                      matchedContact: row.matchedContact.memberId,
                    })
                  }
                >
                  Dismiss
                </Button>
              </div>
            </div>
          ))
        )}
        {!isDone && (
          <Button variant="outline" size="sm" onClick={() => loadMore()} disabled={isLoadingMore}>
            {isLoadingMore ? 'Loading…' : 'Load more'}
          </Button>
        )}
      </CardContent>
      <AlertDialog open={target !== null} onOpenChange={(open) => !open && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Dismiss duplicate hint?</AlertDialogTitle>
            <AlertDialogDescription>
              The contacts stay unchanged. This hint will not appear again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirm}>Dismiss</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
