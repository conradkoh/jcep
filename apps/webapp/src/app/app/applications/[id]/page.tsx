'use client';

import { api } from '@workspace/backend/convex/_generated/api';
import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { useQuery } from 'convex/react';
import { useSessionQuery } from 'convex-helpers/react/sessions';
import { ArrowLeft, Calendar, Phone, User, UserCheck, UserX } from 'lucide-react';
import Link from 'next/link';
import { use, useState } from 'react';

import { APPLICATIONS_MANAGE_PERMISSION, useHasPermission } from '@/application/auth';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { RequireLogin } from '@/modules/auth/RequireLogin';
import { DuplicateBadge, MemberId } from '@/modules/directory/components/DirectoryPrimitives';
import {
  ApplicationAccessDenied,
  ApplicationLoadingCard,
  ApplicationNotFoundCard,
} from '@/modules/jcep/components/ApplicationStateCards';
import {
  PROGRAMME_CONTENT_UNAVAILABLE,
  ProgrammeApplicationCopy,
} from '@/modules/jcep/components/ProgrammeApplicationCopy';
import { getAgeGroupLabel, useAgeGroupOptions } from '@/modules/jcep/hooks/useAgeGroupOptions';

function ApplicationViewContent({ applicationId }: { applicationId: Id<'jcepApplications'> }) {
  const isAdmin = useHasPermission(APPLICATIONS_MANAGE_PERMISSION);
  const ageGroups = useAgeGroupOptions(isAdmin);
  const [isContentOpen, setIsContentOpen] = useState(false);

  const application = useSessionQuery(
    api.jcepApplications.getApplication,
    isAdmin ? { applicationId } : 'skip'
  );
  const generation = application?.programmeContentGeneration ?? 1;
  const content = useQuery(
    api.programmeApplicationContent.getPublished,
    isContentOpen ? { generation } : 'skip'
  );

  // Non-admin users see access denied
  if (!isAdmin) {
    return <ApplicationAccessDenied action="view" />;
  }

  if (application === undefined) {
    return <ApplicationLoadingCard />;
  }

  if (application === null) {
    return <ApplicationNotFoundCard />;
  }

  const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const choice1Label = getAgeGroupLabel(
    ageGroups.options,
    application.ageGroupChoice1,
    'application'
  );
  const choice2Label =
    application.ageGroupChoice2 === null
      ? null
      : getAgeGroupLabel(ageGroups.options, application.ageGroupChoice2, 'application');

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="max-w-4xl mx-auto">
        <div className="mb-6">
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-4">
              <Link
                href="/app/applications"
                className={buttonVariants({ variant: 'ghost', size: 'sm' })}
              >
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back
              </Link>
              <div>
                <h1 className="text-3xl font-bold text-foreground">Application Details</h1>
                <p className="text-muted-foreground mt-1">
                  Submitted on {formatDate(application.submittedAt)}
                </p>
              </div>
            </div>
            <Link href={`/app/applications/${applicationId}/edit`} className={buttonVariants()}>
              Edit Application
            </Link>
          </div>
        </div>

        <div className="space-y-6">
          {/* Status Badge */}
          {application.archivedAt && (
            <Card className="p-4 bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800">
              <p className="text-sm text-yellow-800 dark:text-yellow-300">
                This application was archived on {formatDate(application.archivedAt)}
              </p>
            </Card>
          )}

          {application.contact ? (
            <Card className="p-4">
              <div className="flex flex-wrap items-center gap-3">
                <MemberId memberId={application.contact.memberId} link />
                <Link
                  href={`/app/contacts/${application.contact.memberId}`}
                  className="text-sm underline underline-offset-4"
                >
                  Open person record
                </Link>
                <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  {application.contact.hasAccount ? (
                    <>
                      <UserCheck className="size-3" aria-hidden />
                      Account linked
                    </>
                  ) : (
                    <>
                      <UserX className="size-3" aria-hidden />
                      No account
                    </>
                  )}
                </span>
                {application.contact.possibleDuplicate && (
                  <span className="flex flex-wrap items-center gap-2">
                    <DuplicateBadge />
                    <Link
                      href={`/app/contacts/${application.contact.memberId}#duplicates`}
                      className="text-xs underline underline-offset-4"
                    >
                      Resolve
                    </Link>
                  </span>
                )}
              </div>
            </Card>
          ) : (
            <p className="text-xs text-muted-foreground">No person record linked</p>
          )}

          {/* Personal Information */}
          <Card className="p-6">
            <h2 className="text-xl font-semibold text-foreground mb-4 flex items-center gap-2">
              <User className="h-5 w-5" />
              Personal Information
            </h2>
            <dl className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:justify-between">
                <dt className="text-muted-foreground">Full Name</dt>
                <dd className="font-medium text-foreground">{application.fullName}</dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between">
                <dt className="text-muted-foreground flex items-center gap-1">
                  <Phone className="h-4 w-4" />
                  Contact Number
                </dt>
                <dd className="font-medium text-foreground">{application.contactNumber}</dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between">
                <dt className="text-muted-foreground flex items-center gap-1">
                  <Calendar className="h-4 w-4" />
                  Submission Year
                </dt>
                <dd className="font-medium text-foreground">{application.submissionYear}</dd>
              </div>
            </dl>
          </Card>

          {/* Serving Preferences */}
          <Card className="p-6">
            <h2 className="text-xl font-semibold text-foreground mb-4">Serving Preferences</h2>

            <div className="space-y-6">
              {/* Choice 1 */}
              <div className="p-4 bg-accent/40 rounded-md">
                <div className="flex items-center gap-2 mb-2">
                  <Badge>{application.ageGroupChoice1}</Badge>
                  {choice1Label !== '' && (
                    <span className="text-sm text-muted-foreground">{choice1Label}</span>
                  )}
                </div>
                <h3 className="font-medium text-foreground mb-2">Choice 1 - Reason</h3>
                <p className="text-muted-foreground whitespace-pre-wrap">
                  {application.reasonForChoice1}
                </p>
              </div>

              {/* Choice 2 */}
              {application.ageGroupChoice2 && (
                <div className="p-4 bg-accent/40 rounded-md">
                  <div className="flex items-center gap-2 mb-2">
                    <Badge variant="secondary">{application.ageGroupChoice2}</Badge>
                    {choice2Label !== null && choice2Label !== '' && (
                      <span className="text-sm text-muted-foreground">{choice2Label}</span>
                    )}
                  </div>
                  <h3 className="font-medium text-foreground mb-2">Choice 2 - Reason</h3>
                  <p className="text-muted-foreground whitespace-pre-wrap">
                    {application.reasonForChoice2}
                  </p>
                </div>
              )}
            </div>
          </Card>

          {/* Acknowledgement */}
          <Card className="p-6">
            <h2 className="text-xl font-semibold text-foreground mb-4">Acknowledgement</h2>

            <div className="flex items-start space-x-3">
              <Checkbox
                id="acknowledgement-view"
                checked={application.acknowledgedMottoAndPledge}
                disabled
                className="mt-0.5"
              />
              <div className="grid gap-1.5 leading-none">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="acknowledgement-view"
                    className="text-sm font-medium leading-none"
                  >
                    Royal Rangers Motto, Pledge, and Code
                  </label>
                  <Dialog open={isContentOpen} onOpenChange={setIsContentOpen}>
                    <DialogTrigger
                      className={cn(
                        buttonVariants({ variant: 'link', size: 'sm' }),
                        'h-auto p-0 text-xs'
                      )}
                    >
                      View Details
                    </DialogTrigger>
                    <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
                      <DialogHeader>
                        <DialogTitle>Royal Rangers Motto, Pledge, and Code</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4 mt-4">
                        <p className="text-xs text-muted-foreground">
                          Programme content revision {generation}
                        </p>
                        {content === undefined ? (
                          <p className="text-sm text-muted-foreground">
                            Loading programme content...
                          </p>
                        ) : content.ready === false ? (
                          <p className="text-sm text-muted-foreground">
                            {PROGRAMME_CONTENT_UNAVAILABLE}
                          </p>
                        ) : (
                          <ProgrammeApplicationCopy content={content.value} showAcknowledgement />
                        )}
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
                <p className="text-sm text-muted-foreground">
                  {application.acknowledgedMottoAndPledge
                    ? 'Applicant has acknowledged the Motto, Pledge, and Code.'
                    : 'Applicant has not acknowledged the Motto, Pledge, and Code.'}
                </p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function ApplicationViewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);

  return (
    <RequireLogin>
      <ApplicationViewContent applicationId={id as Id<'jcepApplications'>} />
    </RequireLogin>
  );
}
