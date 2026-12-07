'use client';

import type { ProgrammeCandidate } from '../types';

import { Badge } from '@/components/ui/badge';
import { TableCell, TableRow } from '@/components/ui/table';

interface CandidateListItemProps {
  candidate: ProgrammeCandidate;
}

function CandidateBatchYears({
  batchYears,
  placement,
}: {
  batchYears: number[];
  placement: 'inline' | 'column';
}) {
  return (
    <span
      data-slot="candidate-batch-years"
      data-placement={placement}
      className="flex min-w-0 flex-wrap items-center gap-1"
    >
      {batchYears.map((year) => (
        <Badge key={year} variant="outline" className="tabular-nums">
          {year}
        </Badge>
      ))}
    </span>
  );
}

export function CandidateListItem({ candidate }: CandidateListItemProps) {
  return (
    <TableRow>
      <TableCell className="font-medium whitespace-normal break-words">
        <div className="flex flex-col gap-1">
          <span data-slot="candidate-name">{candidate.fullName}</span>
          {candidate.batchYears.length > 0 && (
            <span className="flex items-center gap-2 md:hidden">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Batch years
              </span>
              <CandidateBatchYears batchYears={candidate.batchYears} placement="inline" />
            </span>
          )}
        </div>
      </TableCell>
      <TableCell className="tabular-nums">{candidate.birthYear}</TableCell>
      <TableCell className="hidden md:table-cell">
        <CandidateBatchYears batchYears={candidate.batchYears} placement="column" />
      </TableCell>
    </TableRow>
  );
}
