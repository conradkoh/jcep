'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { ArchiveContactDialog } from './ArchiveContactDialog';
import { AuditTimelineCard } from './AuditTimelineCard';
import { ContactIdentityHeader } from './ContactIdentityHeader';
import {
  ContactAccountCard,
  ContactApplicationsCard,
  ContactDetailsCard,
  ContactRotationsCard,
  DuplicateHintsCard,
  MergeHistoryCard,
  NextRotationPreferenceCard,
  RoleHistoryCard,
} from './ContactRecordCards';
import { ContactRecordDialogs } from './ContactRecordDialogs';
import { ContactTagsEditor } from './ContactTagsEditor';
import { DirectoryNotFoundCard } from './DirectoryStateCards';
import { LinkAccountDialog } from './LinkAccountDialog';
import { MergeContactsDialog } from './MergeContactsDialog';
import { ReviewFormsCard } from './ReviewFormsCard';
import { useAccountLink } from '../hooks/useContactAccounts';
import { useDismissDuplicateSuggestion, useUnmergeContacts } from '../hooks/useContactMerge';
import { useContactAudit, useContactRecord, useContactWrites } from '../hooks/useDirectory';
import { formatDate } from '../utils/format';

import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCurrentUser } from '@/modules/auth/AuthProvider';
import { useAgeGroupOptions } from '@/modules/jcep/hooks/useAgeGroupOptions';

export interface ContactRecordPageProps {
  memberId: string;
  mergeMemberId?: string | null;
}

/** The person record. One set of cards serves both the 390 tabs and the 1024 grid. */
export function ContactRecordPage({ memberId, mergeMemberId = null }: ContactRecordPageProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { record, isLoading } = useContactRecord(memberId);
  const ageGroups = useAgeGroupOptions();
  // `listContactAudit` throws NOT_FOUND for an unknown ref, so it must not start before
  // `getContactRecord` finds the contact. `record` is `undefined` while loading and `null`
  // when the ref is unknown; both skip the audit, and the guard below renders not-found.
  const {
    entries,
    isLoading: isAuditLoading,
    isDone,
    loadMore,
  } = useContactAudit(record ? memberId : null);
  const { archiveContact, unarchiveContact, promoteContact } = useContactWrites();
  const { unlinkAccount } = useAccountLink();
  const dismiss = useDismissDuplicateSuggestion();
  const unmerge = useUnmergeContacts();
  const currentUser = useCurrentUser();

  const [isWorking, setIsWorking] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [mergeTarget, setMergeTarget] = useState<{
    memberId: string;
    counterpartMemberId: string | null;
  } | null>(null);
  const [dismissTarget, setDismissTarget] = useState<string | null>(null);
  const [unmergeTarget, setUnmergeTarget] = useState<{
    mergeId: Id<'contactMerges'>;
    retiredMemberId: string;
  } | null>(null);

  const queryMerge = mergeMemberId ?? searchParams.get('merge');
  useEffect(() => {
    if (queryMerge !== null) setMergeTarget({ memberId, counterpartMemberId: queryMerge });
  }, [queryMerge, memberId]);

  if (isLoading) {
    return (
      <div className="container mx-auto max-w-7xl space-y-6 px-4 py-6 lg:p-6">
        <Skeleton className="h-40 w-full" />
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }
  if (record === null || record === undefined) return <DirectoryNotFoundCard memberId={memberId} />;

  const options = ageGroups.options;
  const isMerged = record.status === 'merged';
  const disabled = isMerged || isWorking;
  const archiveEntry = entries.find((entry) => entry.action === 'archive');

  const runWrite = async (action: () => Promise<unknown>, message: string) => {
    setIsWorking(true);
    try {
      await action();
      toast.success(message);
    } finally {
      setIsWorking(false);
    }
  };

  const detailsCard = <ContactDetailsCard record={record} />;
  const rolesCard = <RoleHistoryCard roles={record.roles} />;
  const applicationsCard = (
    <ContactApplicationsCard applications={record.applications} ageGroupOptions={options} />
  );
  const accountCard = (
    <ContactAccountCard
      account={record.account}
      onLink={() => setLinkOpen(true)}
      onUnlink={() => setUnlinkOpen(true)}
      disabled={disabled}
    />
  );
  const tagsCard = (
    <ContactTagsEditor
      memberId={memberId}
      tags={record.tags}
      legacyCandidateId={record.legacyCandidateId}
      status={record.status}
    />
  );
  const preferenceCard = (
    <NextRotationPreferenceCard
      preference={record.latestNextRotationPreference}
      ageGroupOptions={options}
    />
  );
  const duplicatesCard = (
    <DuplicateHintsCard
      duplicates={record.openDuplicates}
      onCompare={(matched) => setMergeTarget({ memberId, counterpartMemberId: matched })}
      onDismiss={setDismissTarget}
      disabled={disabled}
    />
  );
  const mergeHistoryCard = (
    <MergeHistoryCard
      merges={record.merges}
      onUndo={(id, retired) => setUnmergeTarget({ mergeId: id, retiredMemberId: retired })}
      disabled={disabled}
    />
  );
  const rotationsCard = (
    <ContactRotationsCard rotations={record.rotations} ageGroupOptions={options} />
  );
  const reviewsCard = <ReviewFormsCard forms={record.reviewForms} />;
  const historyCard = (
    <AuditTimelineCard
      entries={entries}
      isLoading={isAuditLoading}
      isDone={isDone}
      currentUserId={currentUser?._id ?? null}
      onLoadMore={() => loadMore()}
    />
  );

  const details = (
    <>
      {detailsCard}
      {rolesCard}
      {applicationsCard}
      {accountCard}
      {tagsCard}
      {preferenceCard}
      {duplicatesCard}
      {mergeHistoryCard}
    </>
  );

  return (
    <div className="container mx-auto max-w-7xl space-y-6 px-4 py-6 lg:p-6">
      <ContactIdentityHeader
        record={record}
        onEdit={() => router.push(`/app/contacts/${memberId}/edit`)}
        onPromote={() =>
          void runWrite(() => promoteContact({ contact: memberId }), 'Commander role added')
        }
        onMerge={() => setMergeTarget({ memberId, counterpartMemberId: null })}
        onArchive={() => setArchiveOpen(true)}
        onUnarchive={() =>
          void runWrite(
            () => unarchiveContact({ contact: memberId }),
            `Contact ${memberId} restored`
          )
        }
        onLinkAccount={() => setLinkOpen(true)}
        onUnlinkAccount={() => setUnlinkOpen(true)}
      />

      {record.status === 'archived' && (
        <Alert className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-200">
          <TriangleAlert className="size-4" />
          <AlertTitle>
            {archiveEntry ? `Archived on ${formatDate(archiveEntry.at)}` : 'Archived'}
          </AlertTitle>
          <AlertDescription>New assignments are blocked.</AlertDescription>
          <AlertAction>
            <button
              type="button"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
              disabled={isWorking}
              onClick={() =>
                void runWrite(
                  () => unarchiveContact({ contact: memberId }),
                  `Contact ${memberId} restored`
                )
              }
            >
              Unarchive
            </button>
          </AlertAction>
        </Alert>
      )}

      {isMerged && record.mergedIntoMemberId !== null && (
        <Alert>
          <AlertTitle>{`Merged into ${record.mergedIntoMemberId}`}</AlertTitle>
          <AlertDescription>This contact is closed.</AlertDescription>
          <AlertAction>
            <Link
              href={`/app/contacts/${record.mergedIntoMemberId}`}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {`Open ${record.mergedIntoMemberId}`}
            </Link>
          </AlertAction>
        </Alert>
      )}

      <div className="lg:hidden">
        <Tabs defaultValue="details">
          {/* <main> is the scroll container, so sticky top-0 is the header bottom. */}
          <TabsList className="sticky top-0 z-10 grid w-full grid-cols-4 bg-background">
            <TabsTrigger value="details">Details</TabsTrigger>
            <TabsTrigger value="rotations">Rotations</TabsTrigger>
            <TabsTrigger value="reviews">Reviews</TabsTrigger>
            <TabsTrigger value="history">History</TabsTrigger>
          </TabsList>
          <TabsContent value="details" className="space-y-6 pt-4">
            {details}
          </TabsContent>
          <TabsContent value="rotations" className="space-y-6 pt-4">
            {rotationsCard}
          </TabsContent>
          <TabsContent value="reviews" className="space-y-6 pt-4">
            {reviewsCard}
          </TabsContent>
          <TabsContent value="history" className="space-y-6 pt-4">
            {historyCard}
          </TabsContent>
        </Tabs>
      </div>

      <div className="hidden gap-6 lg:grid lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          {detailsCard}
          {rolesCard}
          {rotationsCard}
          {applicationsCard}
          {reviewsCard}
        </div>
        <div className="space-y-6 lg:col-span-4">
          {accountCard}
          {tagsCard}
          {preferenceCard}
          {duplicatesCard}
          {mergeHistoryCard}
          {historyCard}
        </div>
      </div>

      <ArchiveContactDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        memberId={memberId}
        isWorking={isWorking}
        onConfirm={() =>
          void runWrite(
            () => archiveContact({ contact: memberId }),
            `Contact ${memberId} archived`
          ).then(() => setArchiveOpen(false))
        }
      />
      {linkOpen && (
        <LinkAccountDialog
          open
          onOpenChange={setLinkOpen}
          contact={record}
          onLinked={() => setLinkOpen(false)}
        />
      )}
      {mergeTarget && (
        <MergeContactsDialog
          open
          onOpenChange={(open) => !open && setMergeTarget(null)}
          contact={record}
          counterpartMemberId={mergeTarget.counterpartMemberId}
          onMerged={(result) => {
            setMergeTarget(null);
            router.push(`/app/contacts/${result.survivorMemberId}`);
          }}
        />
      )}
      <ContactRecordDialogs
        dismiss={{
          open: dismissTarget !== null,
          isWorking,
          onOpenChange: (open) => !open && setDismissTarget(null),
          onConfirm: () => {
            if (dismissTarget === null) return;
            const matched = dismissTarget;
            void runWrite(
              () => dismiss({ contact: memberId, matchedContact: matched }),
              'Duplicate hint dismissed'
            ).then(() => setDismissTarget(null));
          },
          memberId: dismissTarget ?? memberId,
        }}
        unmerge={
          unmergeTarget === null
            ? null
            : {
                open: true,
                isWorking,
                onOpenChange: (open) => !open && setUnmergeTarget(null),
                onConfirm: () => {
                  const { mergeId, retiredMemberId } = unmergeTarget;
                  void runWrite(
                    () => unmerge({ mergeId }),
                    `Merge undone. ${retiredMemberId} restored.`
                  ).then(() => setUnmergeTarget(null));
                },
                mergeId: unmergeTarget.mergeId,
                retiredMemberId: unmergeTarget.retiredMemberId,
              }
        }
        unlink={{
          open: unlinkOpen,
          isWorking,
          onOpenChange: setUnlinkOpen,
          onConfirm: () =>
            void runWrite(() => unlinkAccount({ contact: memberId }), 'Account unlinked').then(() =>
              setUnlinkOpen(false)
            ),
          accountName: record.account?.name ?? null,
        }}
      />
    </div>
  );
}
