'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { Search, UserPlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { useRemoveParticipant, useSetRotationParticipantAgeGroup } from '../hooks/useRotations';
import {
  UNASSIGNED_AGE_GROUP,
  type AgeGroup,
  type ContactOnlyParticipant,
  type RemovalTarget,
  type RosterApplicant,
} from '../types';
import { AddContactToRotationDialog } from './AddContactToRotationDialog';
import { RotationRosterListItem } from './RotationRosterListItem';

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
import { Card } from '@/components/ui/card';
import { DataList } from '@/components/ui/data-list';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { MemberId, MaskedPhone } from '@/modules/directory/components/DirectoryPrimitives';
import { phoneLast4 } from '@/modules/directory/utils/format';
import { getAgeGroupLabel } from '@/modules/jcep/hooks/useAgeGroupOptions';
import type { AgeGroupOption } from '@/modules/jcep/types';

interface RotationRosterTableProps {
  currentRotationId: Id<'rotations'>;
  applicants: RosterApplicant[];
  contactOnlyParticipants: ContactOnlyParticipant[];
  ageGroupOptions: readonly AgeGroupOption[];
}

/** The applicant roster and every contact placed without an application, in one table. */
export function RotationRosterTable({
  currentRotationId,
  applicants,
  contactOnlyParticipants,
  ageGroupOptions,
}: RotationRosterTableProps) {
  const [filterTerm, setFilterTerm] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<RemovalTarget | null>(null);
  const setParticipantAgeGroup = useSetRotationParticipantAgeGroup();
  const removeParticipant = useRemoveParticipant();

  const { filteredApplicants, filteredContactOnly } = useMemo(() => {
    const term = filterTerm.trim().toLowerCase();
    if (!term)
      return { filteredApplicants: applicants, filteredContactOnly: contactOnlyParticipants };
    return {
      filteredApplicants: applicants.filter((a) => a.fullName.toLowerCase().includes(term)),
      filteredContactOnly: contactOnlyParticipants.filter((p) =>
        p.fullName.toLowerCase().includes(term)
      ),
    };
  }, [applicants, contactOnlyParticipants, filterTerm]);

  // Built once: the catalogue is the same for every row's assignment control.
  const ageGroupItems = ageGroupOptions.map((option) => (
    <SelectItem key={option.code} value={option.code}>
      {option.reviewLabel}
    </SelectItem>
  ));

  const handleAgeGroupChange = async (applicant: RosterApplicant, value: string) => {
    setUpdatingId(applicant.applicationId);
    try {
      const ageGroup = value === UNASSIGNED_AGE_GROUP ? null : (value as AgeGroup);
      await setParticipantAgeGroup({
        rotationId: currentRotationId,
        applicationId: applicant.applicationId,
        ageGroup,
      });
      toast.success(ageGroup ? 'Assigned to rotation' : 'Removed from rotation');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update assignment');
    } finally {
      setUpdatingId(null);
    }
  };

  const confirmRemove = async () => {
    if (removeTarget === null) return;
    try {
      await removeParticipant({ participantId: removeTarget.participantId });
      toast.success('Removed from the rotation');
      setRemoveTarget(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to remove participant');
    }
  };

  if (applicants.length === 0 && contactOnlyParticipants.length === 0) {
    return (
      <Card className="p-8">
        <div className="space-y-3 text-center">
          <p className="text-muted-foreground">No participants on this rotation.</p>
          <Button variant="outline" onClick={() => setAddOpen(true)}>
            <UserPlus className="size-4" />
            Add contact
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Filter by name..."
            value={filterTerm}
            onChange={(e) => setFilterTerm(e.target.value)}
            className="pl-10"
          />
        </div>
        <Button variant="outline" onClick={() => setAddOpen(true)}>
          <UserPlus className="size-4" />
          Add contact
        </Button>
      </div>

      <Card>
        {/* Desktop table — one row per applicant, then one per contact-only placement. */}
        <div className="hidden md:block overflow-hidden [&_[data-slot=table-container]]:overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>MEMBER</TableHead>
                <TableHead>NAME</TableHead>
                <TableHead>CONTACT</TableHead>
                <TableHead>APP PREFERENCE</TableHead>
                <TableHead>AGE GROUP / ASSIGNMENT</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredApplicants.map((applicant) => {
                const placement = applicant.placement;
                const contactPlacement =
                  placement !== null && placement.source === 'contact' ? placement : null;
                const isAssigned = placement !== null;
                const isUpdating = updatingId === applicant.applicationId;

                return (
                  <TableRow
                    key={applicant.applicationId}
                    className={isAssigned ? 'bg-primary/5' : undefined}
                  >
                    <TableCell>
                      {applicant.memberId ? <MemberId memberId={applicant.memberId} link /> : '—'}
                    </TableCell>
                    <TableCell className="font-medium">{applicant.fullName}</TableCell>
                    <TableCell className="text-muted-foreground">
                      <MaskedPhone last4={phoneLast4(applicant.contactNumber)} />
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">
                        {getAgeGroupLabel(ageGroupOptions, applicant.ageGroupChoice1)}
                      </Badge>
                    </TableCell>
                    <TableCell className="w-[220px]">
                      {contactPlacement ? (
                        <div className="flex items-center gap-2">
                          <Badge variant="outline">
                            {getAgeGroupLabel(ageGroupOptions, contactPlacement.ageGroup)}
                          </Badge>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setRemoveTarget({ participantId: contactPlacement.participantId })
                            }
                          >
                            Remove
                          </Button>
                        </div>
                      ) : (
                        <Select
                          value={placement?.ageGroup ?? UNASSIGNED_AGE_GROUP}
                          onValueChange={(value) =>
                            value !== null && handleAgeGroupChange(applicant, value)
                          }
                          disabled={isUpdating}
                        >
                          <SelectTrigger className="w-[200px]">
                            <SelectValue placeholder="Unassigned" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={UNASSIGNED_AGE_GROUP}>Unassigned</SelectItem>
                            {ageGroupItems}
                          </SelectContent>
                        </Select>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              {filteredContactOnly.map((participant) => (
                <TableRow key={participant.participantId}>
                  <TableCell>
                    {participant.memberId ? <MemberId memberId={participant.memberId} link /> : '—'}
                  </TableCell>
                  <TableCell className="font-medium">
                    <span className="flex flex-wrap items-center gap-2">
                      {participant.fullName}
                      <Badge
                        variant="outline"
                        className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
                      >
                        NO APPLICATION
                      </Badge>
                    </span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">—</TableCell>
                  <TableCell className="text-muted-foreground">—</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">
                        {getAgeGroupLabel(ageGroupOptions, participant.ageGroup)}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setRemoveTarget({ participantId: participant.participantId })
                        }
                      >
                        Remove
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {/* Mobile list — the same two row kinds, one component. */}
        <div className="md:hidden p-3">
          <DataList>
            {filteredApplicants.map((applicant) => (
              <RotationRosterListItem
                key={applicant.applicationId}
                applicant={applicant}
                selectValue={applicant.placement?.ageGroup ?? UNASSIGNED_AGE_GROUP}
                isUpdating={updatingId === applicant.applicationId}
                onAgeGroupChange={handleAgeGroupChange}
                onRemove={setRemoveTarget}
                ageGroupOptions={ageGroupOptions}
              />
            ))}
            {filteredContactOnly.map((participant) => (
              <RotationRosterListItem
                key={participant.participantId}
                contactOnly={participant}
                onRemove={setRemoveTarget}
                ageGroupOptions={ageGroupOptions}
              />
            ))}
          </DataList>
        </div>
      </Card>

      {filteredApplicants.length === 0 && filteredContactOnly.length === 0 && filterTerm && (
        <p className="text-sm text-muted-foreground text-center">
          No participants match &quot;{filterTerm}&quot;
        </p>
      )}

      <AlertDialog
        open={removeTarget !== null}
        onOpenChange={(open) => !open && setRemoveTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove from rotation?</AlertDialogTitle>
            <AlertDialogDescription>
              The assignment ends. The person record keeps the history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void confirmRemove()}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AddContactToRotationDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        rotationId={currentRotationId}
      />
    </div>
  );
}
