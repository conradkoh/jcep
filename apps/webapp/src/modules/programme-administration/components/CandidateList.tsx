'use client';

import { CandidateListItem } from './CandidateListItem';
import type { ProgrammeCandidate } from '../types';

import { Card } from '@/components/ui/card';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface CandidateListProps {
  candidates: ProgrammeCandidate[];
}

export function CandidateList({ candidates }: CandidateListProps) {
  if (candidates.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No candidates found for the selected batch years.
      </p>
    );
  }

  return (
    <Card>
      <div className="overflow-hidden [&_[data-slot=table-container]]:overflow-hidden">
        <Table className="table-fixed w-full">
          <TableHeader className="sticky top-0 bg-card z-10">
            <TableRow>
              <TableHead className="w-[70%] md:w-[45%]">Name</TableHead>
              <TableHead className="w-[30%] md:w-[20%]">Year born</TableHead>
              <TableHead className="hidden md:table-cell md:w-[35%]">Batch years</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {candidates.map((candidate) => (
              <CandidateListItem key={candidate.id} candidate={candidate} />
            ))}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}
