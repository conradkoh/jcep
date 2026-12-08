'use client';

import { ChevronDown } from 'lucide-react';
import * as React from 'react';

import { useTagValues } from '../hooks/useTagValues';

import { buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export const ALL_BATCHES = 'All';

/** `All`, `2027`, `2027, 2028`, `4 batches`. */
export function formatBatchSelection(selected: readonly string[]): string {
  if (selected.length === 0) return ALL_BATCHES;
  if (selected.length <= 3) {
    return [...selected].sort((left, right) => Number(left) - Number(right)).join(', ');
  }
  return `${selected.length} batches`;
}

interface DirectoryBatchFilterProps {
  selected: string[];
  onSelectedChange: (years: string[]) => void;
}

/** The toolbar quick filter. A values failure removes the control, never the list. */
export function DirectoryBatchFilter(props: DirectoryBatchFilterProps) {
  return (
    <BatchFilterBoundary>
      <BatchFilterControl {...props} />
    </BatchFilterBoundary>
  );
}

function BatchFilterControl({ selected, onSelectedChange }: DirectoryBatchFilterProps) {
  const { values, isLoading } = useTagValues();

  if (isLoading) {
    return (
      <div className="flex flex-wrap items-center gap-2 pt-3">
        <Skeleton className="h-9 w-full sm:w-[200px]" />
      </div>
    );
  }
  if (!values || values.length === 0) return null;

  const toggle = (year: string) => {
    const next = selected.includes(year)
      ? selected.filter((item) => item !== year)
      : [...selected, year].sort((left, right) => Number(right) - Number(left));
    onSelectedChange(next);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 pt-3">
      <Label
        htmlFor="batch-filter"
        className="whitespace-nowrap text-sm font-medium text-foreground"
      >
        JCEP batch
      </Label>
      <Popover>
        <PopoverTrigger
          id="batch-filter"
          className={cn(
            buttonVariants({ variant: 'outline' }),
            'min-w-0 flex-1 justify-between sm:w-[200px] sm:flex-none'
          )}
        >
          {formatBatchSelection(selected)}
          <ChevronDown className="ml-2 size-4 shrink-0 opacity-50" />
        </PopoverTrigger>
        <PopoverContent className="w-[220px] p-2" align="start">
          <div className="flex max-h-80 flex-col gap-1 overflow-y-auto">
            <label className="flex cursor-pointer items-center gap-2 rounded-sm border-b border-border px-2 py-1.5 hover:bg-accent">
              <Checkbox
                checked={selected.length === 0}
                onCheckedChange={() => onSelectedChange([])}
              />
              <span className="text-sm">{ALL_BATCHES}</span>
            </label>
            {values.map((year) => (
              <label
                key={year}
                className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-accent"
              >
                <Checkbox checked={selected.includes(year)} onCheckedChange={() => toggle(year)} />
                <span className="text-sm tabular-nums">{year}</span>
              </label>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** A batch-values failure hides the control and leaves the list untouched. */
class BatchFilterBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}
