'use client';

import { UNASSIGNED_AGE_GROUP, type ContactOnlyParticipant, type RosterApplicant } from '../types';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DataListField,
  DataListItem,
  DataListItemFooter,
  DataListItemHeader,
} from '@/components/ui/data-list';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { MemberId, MaskedPhone } from '@/modules/directory/components/DirectoryPrimitives';
import { phoneLast4 } from '@/modules/directory/utils/format';
import { getAgeGroupLabel } from '@/modules/jcep/hooks/useAgeGroupOptions';
import type { AgeGroupOption } from '@/modules/jcep/types';

interface RotationRosterListItemProps {
  applicant?: RosterApplicant;
  contactOnly?: ContactOnlyParticipant;
  selectValue?: string;
  isUpdating?: boolean;
  onAgeGroupChange?: (applicant: RosterApplicant, value: string) => void;
  onRemove?: (participant: ContactOnlyParticipant) => void;
  ageGroupOptions: readonly AgeGroupOption[];
}

/** One mobile row for both applicant and contact-only placements. */
export function RotationRosterListItem({
  applicant,
  contactOnly,
  selectValue,
  isUpdating,
  onAgeGroupChange,
  onRemove,
  ageGroupOptions,
}: RotationRosterListItemProps) {
  const memberId = applicant?.memberId ?? contactOnly?.memberId ?? null;
  const isAssigned =
    applicant?.ageGroupOnRotation !== null && applicant?.ageGroupOnRotation !== undefined;

  return (
    <DataListItem className={isAssigned ? 'bg-primary/5' : undefined}>
      <DataListItemHeader title={applicant?.fullName ?? contactOnly?.fullName}>
        {contactOnly && (
          <Badge
            variant="outline"
            className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
          >
            NO APPLICATION
          </Badge>
        )}
      </DataListItemHeader>
      <DataListField label="Member">
        {memberId ? <MemberId memberId={memberId} /> : '—'}
      </DataListField>
      <DataListField label="Contact">
        {applicant ? <MaskedPhone last4={phoneLast4(applicant.contactNumber)} /> : '—'}
      </DataListField>
      {applicant && (
        <>
          <DataListField label="App Preference">
            <Badge variant="outline">
              {getAgeGroupLabel(ageGroupOptions, applicant.ageGroupChoice1)}
            </Badge>
          </DataListField>
          <DataListField
            label="Assignment"
            className="flex-col items-stretch gap-2 sm:flex-row sm:items-center"
          >
            <Select
              value={selectValue ?? UNASSIGNED_AGE_GROUP}
              onValueChange={(value) => value !== null && onAgeGroupChange?.(applicant, value)}
              disabled={isUpdating}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Unassigned" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNASSIGNED_AGE_GROUP}>Unassigned</SelectItem>
                {ageGroupOptions.map((option) => (
                  <SelectItem key={option.code} value={option.code}>
                    {option.reviewLabel}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </DataListField>
        </>
      )}
      {contactOnly && (
        <>
          <DataListField label="App Preference">—</DataListField>
          <DataListField label="Assignment">
            <Badge variant="outline">
              {getAgeGroupLabel(ageGroupOptions, contactOnly.ageGroup)}
            </Badge>
          </DataListField>
          <DataListItemFooter>
            <Button variant="ghost" size="sm" onClick={() => onRemove?.(contactOnly)}>
              Remove
            </Button>
          </DataListItemFooter>
        </>
      )}
    </DataListItem>
  );
}
