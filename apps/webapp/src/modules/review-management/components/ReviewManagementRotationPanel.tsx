'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { FilePlus } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import { CopyReviewFormLinkButton } from './CopyReviewFormLinkButton';
import { GenerateReviewFormDialog } from './GenerateReviewFormDialog';
import { ReviewManagementParticipantList } from './ReviewManagementParticipantList';

import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { MemberId, NotLinkedMark } from '@/modules/directory/components/DirectoryPrimitives';
import { getAgeGroupLabel, useAgeGroupOptions } from '@/modules/jcep/hooks/useAgeGroupOptions';
import type { AgeGroupOption } from '@/modules/jcep/types';
import {
  ReviewFormBuddyProgressBadge,
  ReviewFormJCProgressBadge,
} from '@/modules/review/components/ReviewFormProgressBadges';
import { ReviewFormVisibilityToggle } from '@/modules/review/components/ReviewFormVisibilityToggle';
import { useReviewFormsByRotation } from '@/modules/review/hooks/useReviewForm';
import type { ReviewForm } from '@/modules/review/types';
import type { ReviewFormHref } from '@/modules/review/utils/reviewNavigation';
import { formatRotationLabel } from '@/modules/review/utils/rotationUtils';
import { useRotationWithParticipants } from '@/modules/rotations/hooks/useRotations';
import type { Rotation, RotationParticipant } from '@/modules/rotations/types';

interface ReviewManagementRotationPanelProps {
  rotationId: Id<'rotations'>;
  /** Builds each View link so Back returns to this tab state. */
  getFormHref: ReviewFormHref;
}

function getRotationLabel(rotation: Rotation): string {
  return rotation.label || formatRotationLabel(rotation.rotationYear, rotation.rotationQuarter);
}

function findFormForParticipant(
  forms: ReviewForm[] | undefined,
  participantId: Id<'rotationParticipants'>
): ReviewForm | undefined {
  return forms?.find((form) => form.rotationParticipantId === participantId);
}

function ParticipantRow({
  participant,
  form,
  onGenerate,
  ageGroupOptions,
  getFormHref,
}: {
  participant: RotationParticipant;
  form: ReviewForm | undefined;
  onGenerate: (participant: RotationParticipant) => void;
  ageGroupOptions: readonly AgeGroupOption[];
  getFormHref: ReviewFormHref;
}) {
  return (
    <TableRow>
      <TableCell className="font-medium whitespace-normal align-top break-words">
        <span className="block">{participant.fullName}</span>
        {form?.juniorCommanderMemberId ? (
          <MemberId memberId={form.juniorCommanderMemberId} className="text-[10px]" link />
        ) : null}
      </TableCell>
      <TableCell className="whitespace-normal align-top break-words">
        {form ? (
          form.buddyContactId ? (
            <span className="flex flex-wrap items-center gap-2">
              <span>{form.buddyName}</span>
              {form.buddyMemberId && (
                <MemberId memberId={form.buddyMemberId} className="text-[10px]" />
              )}
            </span>
          ) : (
            <span className="flex flex-wrap items-center gap-2">
              <span>{form.buddyName}</span>
              <NotLinkedMark />
            </span>
          )
        ) : (
          <span className="text-muted-foreground">&mdash;</span>
        )}
      </TableCell>
      <TableCell className="whitespace-normal align-top">
        {getAgeGroupLabel(ageGroupOptions, participant.ageGroup)}
      </TableCell>
      <TableCell className="whitespace-normal align-top break-words">
        {form?.nextRotationPreference ? (
          getAgeGroupLabel(ageGroupOptions, form.nextRotationPreference)
        ) : (
          <span className="text-muted-foreground">{form ? 'Pending' : <>&mdash;</>}</span>
        )}
      </TableCell>
      <TableCell className="whitespace-normal align-top">
        {form ? (
          <Badge variant="outline" className="bg-green-50 dark:bg-green-950/20">
            Form created
          </Badge>
        ) : (
          <Badge variant="outline">No form</Badge>
        )}
      </TableCell>
      <TableCell className="whitespace-normal align-top">
        {form ? (
          <ReviewFormBuddyProgressBadge form={form} />
        ) : (
          <span className="text-muted-foreground">&mdash;</span>
        )}
      </TableCell>
      <TableCell className="whitespace-normal align-top">
        {form ? (
          <ReviewFormJCProgressBadge form={form} />
        ) : (
          <span className="text-muted-foreground">&mdash;</span>
        )}
      </TableCell>
      <TableCell className="whitespace-normal align-top text-center">
        {form ? (
          <ReviewFormVisibilityToggle form={form} />
        ) : (
          <span className="text-muted-foreground">&mdash;</span>
        )}
      </TableCell>
      <TableCell className="whitespace-normal align-top text-right">
        {form ? (
          <div className="flex flex-wrap justify-end gap-2">
            <CopyReviewFormLinkButton token={form.buddyAccessToken} label="Buddy" />
            <CopyReviewFormLinkButton token={form.jcAccessToken} label="JC" />
            <Link
              href={getFormHref(form._id)}
              className={buttonVariants({ variant: 'ghost', size: 'sm' })}
            >
              View
            </Link>
          </div>
        ) : (
          <Button
            size="sm"
            className="whitespace-normal h-auto"
            onClick={() => onGenerate(participant)}
          >
            <FilePlus className="h-4 w-4 mr-1" />
            Generate Review Form
          </Button>
        )}
      </TableCell>
    </TableRow>
  );
}

/**
 * Rotation-centric participant list with generate/copy actions.
 */
// fallow-ignore-next-line complexity
export function ReviewManagementRotationPanel({
  rotationId,
  getFormHref,
}: ReviewManagementRotationPanelProps) {
  const { data: rotationData, isLoading: isLoadingRotation } = useRotationWithParticipants(
    rotationId,
    true
  );
  const { forms, isLoading: isLoadingForms } = useReviewFormsByRotation(rotationId);
  const ageGroups = useAgeGroupOptions();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedParticipant, setSelectedParticipant] = useState<RotationParticipant | null>(null);

  const participants = useMemo(
    () => rotationData?.participants ?? [],
    [rotationData?.participants]
  );

  const formsCreatedCount = useMemo(
    () => participants.filter((p) => findFormForParticipant(forms, p._id)).length,
    [participants, forms]
  );

  const handleGenerate = useCallback((participant: RotationParticipant) => {
    setSelectedParticipant(participant);
    setDialogOpen(true);
  }, []);

  if (isLoadingRotation || isLoadingForms || ageGroups.isLoading) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-72" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-40 w-full" />
        </CardContent>
      </Card>
    );
  }

  if (ageGroups.error !== null) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-muted-foreground">
          {ageGroups.error}
        </CardContent>
      </Card>
    );
  }

  if (!rotationData) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-muted-foreground">
          Rotation not found.
        </CardContent>
      </Card>
    );
  }

  const { rotation } = rotationData;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{getRotationLabel(rotation)}</CardTitle>
          <CardDescription>
            {formsCreatedCount} of {participants.length} review forms created. Generate a form for
            each junior commander, then copy the Buddy and JC links to send out.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {participants.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">
              No junior commanders assigned to this rotation yet. Assign participants in{' '}
              <Link href={`/app/rotations/${rotationId}`} className="text-primary underline">
                Rotation Management
              </Link>
              .
            </p>
          ) : (
            <>
              <div className="hidden md:block overflow-hidden [&_[data-slot=table-container]]:overflow-hidden">
                <Table className="table-fixed w-full">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[13%] whitespace-normal">Junior Commander</TableHead>
                      <TableHead className="w-[11%] whitespace-normal">Buddy</TableHead>
                      <TableHead className="w-[7%] whitespace-normal">Age Group</TableHead>
                      <TableHead className="w-[10%] whitespace-normal">
                        Next Rotation Preference
                      </TableHead>
                      <TableHead className="w-[10%] whitespace-normal">Form</TableHead>
                      <TableHead className="w-[9%] whitespace-normal">Buddy Sections</TableHead>
                      <TableHead className="w-[9%] whitespace-normal">JC Sections</TableHead>
                      <TableHead className="w-[7%] whitespace-normal text-center">
                        Visibility
                      </TableHead>
                      <TableHead className="w-[24%] whitespace-normal text-right">
                        Actions
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {participants.map((participant) => (
                      <ParticipantRow
                        key={participant._id}
                        participant={participant}
                        form={findFormForParticipant(forms, participant._id)}
                        onGenerate={handleGenerate}
                        ageGroupOptions={ageGroups.options}
                        getFormHref={getFormHref}
                      />
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="md:hidden">
                <ReviewManagementParticipantList
                  participants={participants}
                  forms={forms}
                  onGenerate={handleGenerate}
                  ageGroupOptions={ageGroups.options}
                  getFormHref={getFormHref}
                />
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <GenerateReviewFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        rotation={rotation}
        ageGroupOptions={ageGroups.options}
        participant={
          selectedParticipant
            ? {
                participantId: selectedParticipant._id,
                fullName: selectedParticipant.fullName,
                ageGroup: selectedParticipant.ageGroup,
              }
            : null
        }
      />
    </>
  );
}
