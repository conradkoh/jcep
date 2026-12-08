'use client';

import { batchTag } from '@workspace/backend/application/directory/tags';
import { Check, Plus } from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';

import { useContactTagWrites } from '../hooks/useDirectory';
import { useTagValues } from '../hooks/useTagValues';
import { isValidBatchYear, tagErrorMessage } from '../utils/tags';

import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

const FIELD_LABEL = 'text-[10px] font-bold uppercase tracking-wider text-muted-foreground';

export interface AddContactTagDialogProps {
  memberId: string;
  /** Active values the contact already holds: hidden in the picker and refused in the field. */
  heldValues: string[];
  /** True for archived and merged contacts. */
  disabled: boolean;
  /** Focus returns here after a successful add. */
  triggerRef?: React.Ref<HTMLButtonElement>;
}

export function AddContactTagDialog({
  memberId,
  heldValues,
  disabled,
  triggerRef,
}: AddContactTagDialogProps) {
  const [open, setOpen] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        ref={triggerRef}
        disabled={disabled}
        className={buttonVariants({ variant: 'outline', size: 'sm' })}
      >
        <Plus className="size-3.5" aria-hidden />
        Add tag
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <AddTagForm memberId={memberId} heldValues={heldValues} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function AddTagForm({
  memberId,
  heldValues,
  onDone,
}: {
  memberId: string;
  heldValues: string[];
  onDone: () => void;
}) {
  const { addContactTag } = useContactTagWrites();
  const [picked, setPicked] = React.useState<string | null>(null);
  const [typed, setTyped] = React.useState('');
  const [isAdding, setIsAdding] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const year = typed.trim();
  const typedInvalid = year.length === 4 && !isValidBatchYear(year);
  const alreadyHeld = year !== '' && isValidBatchYear(year) && heldValues.includes(year);
  const chosen = year === '' ? picked : year;
  const canSubmit =
    !isAdding && chosen !== null && (year === '' || isValidBatchYear(year)) && !alreadyHeld;

  const add = async () => {
    if (!canSubmit || chosen === null) return;
    setIsAdding(true);
    setError(null);
    try {
      await addContactTag({ contact: memberId, tag: batchTag(Number(chosen)) });
      toast.success(`JCEP batch ${chosen} added`);
      onDone();
    } catch (cause) {
      setError(tagErrorMessage(cause, `JCEP batch ${chosen} was not added.`));
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Add tag</DialogTitle>
        <DialogDescription>Pick an active JCEP batch year or enter a new one.</DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <div className="space-y-2">
          <p className={FIELD_LABEL}>Active batch years</p>
          <TagValuesBoundary
            fallback={
              <p className="text-xs text-muted-foreground">
                Batch years did not load. Enter a year below.
              </p>
            }
          >
            <BatchValuePicker
              heldValues={heldValues}
              picked={picked}
              onPick={(value) => {
                setPicked(value);
                setTyped('');
                setError(null);
              }}
            />
          </TagValuesBoundary>
        </div>

        <div className="space-y-2">
          <Label htmlFor="new-batch-year">New batch year</Label>
          <Input
            id="new-batch-year"
            inputMode="numeric"
            maxLength={4}
            placeholder="2029"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value.replace(/\D/g, ''));
              setPicked(null);
              setError(null);
            }}
            className="font-mono tabular-nums"
          />
          <p className="text-xs text-muted-foreground">Four digits, 1000 to 9999.</p>
          {typedInvalid ? (
            <p className="text-xs text-destructive">Enter a four-digit year from 1000 to 9999.</p>
          ) : null}
          {alreadyHeld ? (
            <p className="text-xs text-destructive">{`This contact already holds ${year}.`}</p>
          ) : null}
        </div>

        {error === null ? null : <p className="text-xs text-destructive">{error}</p>}
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onDone} disabled={isAdding}>
          Cancel
        </Button>
        <Button onClick={add} disabled={!canSubmit}>
          {isAdding ? 'Adding…' : 'Add tag'}
        </Button>
      </DialogFooter>
    </>
  );
}

function BatchValuePicker({
  heldValues,
  picked,
  onPick,
}: {
  heldValues: string[];
  picked: string | null;
  onPick: (value: string) => void;
}) {
  const { values, isLoading } = useTagValues();
  if (isLoading) return <p className="text-xs text-muted-foreground">Loading batch years…</p>;
  const available = (values ?? []).filter((value) => !heldValues.includes(value));
  if (available.length === 0) {
    return <p className="text-xs text-muted-foreground">No other batch years.</p>;
  }
  return (
    <ul className="max-h-64 space-y-2 overflow-y-auto">
      {available.map((value) => (
        <li key={value}>
          <button
            type="button"
            onClick={() => onPick(value)}
            className={cn(
              'flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left',
              picked === value ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'
            )}
          >
            <span className="font-mono text-sm tabular-nums text-foreground">{value}</span>
            {picked === value ? <Check className="size-4 text-primary" aria-hidden /> : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** A failed values query keeps the year field usable and the dialog open. */
class TagValuesBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
