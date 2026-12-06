'use client';

import { GitMerge } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { useMergeContacts } from '../hooks/useContactMerge';
import { useContactRecord } from '../hooks/useDirectory';
import type { ContactPickerRow, ContactRecord } from '../types';
import { ContactPicker } from './ContactPicker';
import { ContactStageBadge, MemberId } from './DirectoryPrimitives';
import { buildMergeComparison, findMergeConflicts } from '../utils/merge';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import {
  FixedSizeDialog,
  FixedSizeDialogActions,
  FixedSizeDialogContent,
  FixedSizeDialogDescription,
  FixedSizeDialogTitle,
} from '@/components/ui/fixed-size-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';

export interface MergeContactsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The contact whose record or row started the merge. */
  contact: ContactRecord;
  /** The counterpart when it is already known, for example from a duplicate hint. */
  counterpartMemberId?: string | null;
  onMerged: (result: {
    mergeId: string;
    survivorMemberId: string;
    retiredMemberId: string;
  }) => void;
}

/**
 * Merge two contacts. The survivor keeps its member ID. Every check runs before the write, so
 * a refused merge changes nothing. The typed member ID is the confirmation.
 */
export function MergeContactsDialog({
  open,
  onOpenChange,
  contact,
  counterpartMemberId = null,
  onMerged,
}: MergeContactsDialogProps) {
  const [picked, setPicked] = useState<ContactPickerRow | null>(null);
  const [keepOriginal, setKeepOriginal] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [serverConflict, setServerConflict] = useState<string | null>(null);
  const [isMerging, setIsMerging] = useState(false);

  const counterpartId = counterpartMemberId ?? picked?.memberId ?? null;
  const { record: counterpart, isLoading } = useContactRecord(counterpartId);
  const merge = useMergeContacts();

  const pair = useMemo(() => {
    if (counterpart === null || counterpart === undefined) return null;
    const retired = keepOriginal ? counterpart : contact;
    const kept = keepOriginal ? contact : counterpart;
    return { retired, kept, conflicts: findMergeConflicts(retired, kept) };
  }, [contact, counterpart, keepOriginal]);

  const confirmValue = pair === null ? null : pair.retired.memberId;
  const canMerge =
    pair !== null && pair.conflicts.length === 0 && confirmation === confirmValue && !isMerging;

  const submit = async () => {
    if (pair === null || confirmValue === null) return;
    setIsMerging(true);
    setServerConflict(null);
    try {
      const result = await merge({ source: pair.retired.memberId, survivor: pair.kept.memberId });
      toast.success(`${result.retiredMemberId} merged into ${result.survivorMemberId}`);
      onMerged(result);
      onOpenChange(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      setServerConflict(message === '' ? 'The contacts were not merged. Try again.' : message);
    } finally {
      setIsMerging(false);
    }
  };

  const rows = pair === null ? [] : buildMergeComparison(pair.retired, pair.kept);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FixedSizeDialog>
        <FixedSizeDialogTitle>Merge contacts</FixedSizeDialogTitle>
        <FixedSizeDialogDescription>
          Merge two contacts. The survivor keeps its member ID. The retired ID is never reused.
        </FixedSizeDialogDescription>
        <FixedSizeDialogContent className="space-y-6">
          {pair !== null && pair.conflicts.length > 0 && (
            <Alert variant="destructive" id="merge-conflicts">
              <AlertTitle>Cannot merge</AlertTitle>
              <AlertDescription>
                <ul className="list-disc space-y-1 pl-4">
                  {pair.conflicts.map((conflict) => (
                    <li key={conflict}>{conflict}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          {counterpartId === null ? (
            <div className="space-y-2">
              <Label>Compare with</Label>
              <ContactPicker mode="directory" value={picked} onChange={setPicked} />
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Keep which contact?
              </p>
              <RadioGroup
                value={keepOriginal ? 'original' : 'counterpart'}
                onValueChange={(value) => setKeepOriginal(value === 'original')}
              >
                <label className="flex items-center gap-3 rounded-lg border border-border px-3 py-2">
                  <RadioGroupItem value="original" aria-label={`Keep ${contact.memberId}`} />
                  <span className="text-sm text-foreground">{contact.displayName}</span>
                  <MemberId memberId={contact.memberId} />
                  <ContactStageBadge stage={contact.stage} />
                </label>
                {isLoading ? (
                  <p className="text-xs text-muted-foreground">Loading the other record…</p>
                ) : counterpart ? (
                  <label className="flex items-center gap-3 rounded-lg border border-border px-3 py-2">
                    <RadioGroupItem
                      value="counterpart"
                      aria-label={`Keep ${counterpart.memberId}`}
                    />
                    <span className="text-sm text-foreground">{counterpart.displayName}</span>
                    <MemberId memberId={counterpart.memberId} />
                    <ContactStageBadge stage={counterpart.stage} />
                  </label>
                ) : (
                  <p className="text-xs text-destructive">The other contact was not found.</p>
                )}
              </RadioGroup>
            </div>
          )}

          {rows.length > 0 && (
            <>
              <div className="hidden md:block">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      <th className="w-[220px] py-2">Field</th>
                      <th className="py-2">Source</th>
                      <th className="py-2">Survivor</th>
                      <th className="w-[160px] py-2">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.label} className="border-b border-border last:border-0">
                        <td className="py-2 font-medium text-foreground">{row.label}</td>
                        <td className="py-2 text-muted-foreground">{row.source}</td>
                        <td className="py-2 text-muted-foreground">{row.survivor}</td>
                        <td className="py-2 text-foreground">{row.result}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="space-y-2 md:hidden">
                {rows.map((row) => (
                  <li key={row.label} className="rounded-lg border border-border p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      {row.label}
                    </p>
                    <div className="mt-1 grid grid-cols-2 gap-2 text-sm">
                      <span className="text-muted-foreground">{row.source}</span>
                      <span className="text-muted-foreground">{row.survivor}</span>
                    </div>
                    <p className="mt-1 text-xs text-foreground">{row.result}</p>
                  </li>
                ))}
              </ul>
            </>
          )}

          {serverConflict !== null && (
            <Alert variant="destructive">
              <AlertDescription>{serverConflict}</AlertDescription>
            </Alert>
          )}
        </FixedSizeDialogContent>
        <FixedSizeDialogActions>
          <div className="flex w-full flex-col gap-2">
            <Label htmlFor="merge-confirm">{`Type ${confirmValue ?? 'the retired ID'} to confirm`}</Label>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
              <Input
                id="merge-confirm"
                value={confirmation}
                placeholder={confirmValue ?? ''}
                onChange={(event) => setConfirmation(event.target.value.trim().toUpperCase())}
                aria-describedby={
                  pair !== null && pair.conflicts.length > 0 ? 'merge-conflicts' : undefined
                }
                className="sm:max-w-[200px]"
              />
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isMerging}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={submit} disabled={!canMerge}>
                <GitMerge className="size-4" />
                {isMerging ? 'Merging…' : 'Merge contacts'}
              </Button>
            </div>
          </div>
        </FixedSizeDialogActions>
      </FixedSizeDialog>
    </Dialog>
  );
}
