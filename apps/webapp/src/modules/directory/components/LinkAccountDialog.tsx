'use client';

import { Search } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { useAccountLink, useAccountSearch } from '../hooks/useContactAccounts';
import type { AccountLookupRow, ContactRecord } from '../types';

import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export interface LinkAccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: ContactRecord;
  onLinked: () => void;
}

/** Copy for a conflict; the backend names the member ID that holds the account. */
function conflictMessage(message: string): string {
  return message;
}

export function LinkAccountDialog({
  open,
  onOpenChange,
  contact,
  onLinked,
}: LinkAccountDialogProps) {
  const [term, setTerm] = useState('');
  const [selected, setSelected] = useState<AccountLookupRow | null>(null);
  const [isLinking, setIsLinking] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const { rows, isLoading, isTooShort } = useAccountSearch(term);
  const { linkAccount } = useAccountLink();

  const close = () => {
    setTerm('');
    setSelected(null);
    setConflict(null);
    onOpenChange(false);
  };

  const link = async () => {
    if (selected === null) return;
    setIsLinking(true);
    setConflict(null);
    try {
      await linkAccount({ contact: contact.memberId, userId: selected.userId });
      toast.success(`Account linked to ${contact.memberId}`);
      onLinked();
      close();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The account was not linked.';
      const memberId = message.match(/M\d{5,}/)?.[0];
      setConflict(
        memberId ? `Account is linked to ${memberId}.` : 'The account was not linked. Try again.'
      );
    } finally {
      setIsLinking(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{`Link account to ${contact.memberId}`}</DialogTitle>
          <DialogDescription>
            Search by name or email. Only the account name and email are shown.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search name or email"
              value={term}
              onChange={(event) => {
                setTerm(event.target.value);
                setSelected(null);
              }}
              className="pl-9"
            />
          </div>
          {isTooShort ? (
            <p className="text-xs text-muted-foreground">Type at least 2 characters.</p>
          ) : isLoading ? (
            <p className="text-xs text-muted-foreground">Searching…</p>
          ) : rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">No accounts match.</p>
          ) : (
            <ul className="max-h-64 space-y-2 overflow-y-auto">
              {rows.map((row) => (
                <li key={row.userId}>
                  <button
                    type="button"
                    disabled={row.linkedMemberId !== null || isLinking}
                    onClick={() => setSelected(row)}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left disabled:opacity-60',
                      selected?.userId === row.userId
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:bg-muted/50'
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">
                        {row.name}
                      </span>
                      <span className="block truncate font-mono text-xs text-muted-foreground">
                        {row.email}
                      </span>
                    </span>
                    {row.linkedMemberId !== null && (
                      <Badge variant="outline">{`Linked to ${row.linkedMemberId}`}</Badge>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {conflict !== null && (
            <Alert variant="destructive">
              <AlertDescription>{conflictMessage(conflict)}</AlertDescription>
            </Alert>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={isLinking}>
            Cancel
          </Button>
          <Button onClick={link} disabled={selected === null || isLinking}>
            {isLinking ? 'Linking…' : 'Link account'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
