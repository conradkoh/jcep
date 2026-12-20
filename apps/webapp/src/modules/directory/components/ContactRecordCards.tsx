'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import Link from 'next/link';
import type { ReactNode, Ref } from 'react';

import type { ContactMergeRow, ContactRecord } from '../types';
import { FullPhone, MemberId } from './DirectoryPrimitives';
import { formatDate, formatRole } from '../utils/format';
import { formatTagNamespace, groupTagsByNamespace, type TagView } from '../utils/tags';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { getAgeGroupLabel } from '@/modules/jcep/hooks/useAgeGroupOptions';
import type { AgeGroupOption } from '@/modules/jcep/types';

const FIELD_LABEL = 'text-[10px] font-bold uppercase tracking-wider text-muted-foreground';
const FIELD_VALUE = 'text-sm text-foreground';

function CardShell({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  /** A header control at the card's top right. No other card passes one. */
  action?: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold uppercase tracking-wider">{title}</CardTitle>
        {action === undefined ? null : <CardAction>{action}</CardAction>}
      </CardHeader>
      <CardContent className="space-y-2 pt-0">{children}</CardContent>
    </Card>
  );
}

/** The only card that renders a full phone number. */
export function ContactDetailsCard({ record }: { record: ContactRecord }) {
  return (
    <CardShell title="Contact details">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <p className={FIELD_LABEL}>Phone</p>
          <FullPhone phone={record.phoneDisplay} />
        </div>
        <div>
          <p className={FIELD_LABEL}>Email</p>
          <p className={FIELD_VALUE}>{record.email ?? '—'}</p>
        </div>
        <div>
          <p className={FIELD_LABEL}>Birth year</p>
          <p className={FIELD_VALUE}>{record.birthYear ?? '—'}</p>
        </div>
      </div>
    </CardShell>
  );
}

export function RoleHistoryCard({ roles }: { roles: ContactRecord['roles'] }) {
  return (
    <CardShell title="Role history">
      {roles.length === 0 ? (
        <p className="text-xs text-muted-foreground">No roles yet.</p>
      ) : (
        roles.map((row) => (
          <div
            key={`${row.role}-${row.startedAt}`}
            className="flex items-center justify-between gap-3 border-b border-border py-2 last:border-0"
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-foreground">
              {formatRole(row.role)}
            </span>
            <span className="text-xs text-muted-foreground">{`Started ${formatDate(row.startedAt)}`}</span>
            <span className="text-xs text-foreground">
              {row.endedAt === null ? 'Current' : `Ended ${formatDate(row.endedAt)}`}
            </span>
          </div>
        ))
      )}
    </CardShell>
  );
}

export function ContactRotationsCard({
  rotations,
  ageGroupOptions,
}: {
  rotations: ContactRecord['rotations'];
  ageGroupOptions: readonly AgeGroupOption[];
}) {
  return (
    <CardShell title="Rotations">
      {rotations.length === 0 ? (
        <p className="text-xs text-muted-foreground">No rotation assignments.</p>
      ) : (
        rotations.map((row) => (
          <div
            key={row.historyId}
            className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 last:border-0"
          >
            <div className="min-w-0 space-y-1">
              {row.rotationExists ? (
                <Link
                  href={`/app/rotations/${row.rotationId}`}
                  className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
                >
                  {`${row.rotationYear} · Rotation ${row.rotationSlot}`}
                </Link>
              ) : (
                <p className="text-sm font-medium text-foreground">
                  {`${row.rotationYear} · Rotation ${row.rotationSlot}`}
                  <span className="ml-2 text-xs text-muted-foreground">Rotation deleted</span>
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {getAgeGroupLabel(ageGroupOptions, row.ageGroup)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {row.endedAt === null
                  ? `${formatDate(row.startedAt)} – Current`
                  : `${formatDate(row.startedAt)} – ${formatDate(row.endedAt)}`}
              </span>
              {row.endedAt !== null && <Badge variant="outline">ENDED</Badge>}
            </div>
          </div>
        ))
      )}
    </CardShell>
  );
}

export function ContactApplicationsCard({
  applications,
  ageGroupOptions,
}: {
  applications: ContactRecord['applications'];
  ageGroupOptions: readonly AgeGroupOption[];
}) {
  return (
    <CardShell title="Applications">
      {applications.length === 0 ? (
        <p className="text-xs text-muted-foreground">No applications.</p>
      ) : (
        applications.map((row) => (
          <div
            key={row.applicationId}
            className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 last:border-0"
          >
            <div className="flex items-center gap-2">
              <Badge variant="outline">{row.submissionYear}</Badge>
              <Link
                href={`/app/applications/${row.applicationId}`}
                className="text-sm text-foreground underline-offset-4 hover:underline"
              >
                {`${formatDate(row.submittedAt)} · ${getAgeGroupLabel(ageGroupOptions, row.ageGroupChoice1)}`}
              </Link>
            </div>
            {row.archived && <Badge variant="outline">Archived</Badge>}
          </div>
        ))
      )}
    </CardShell>
  );
}

export function ContactAccountCard({
  account,
  onLink,
  onUnlink,
  disabled,
}: {
  account: ContactRecord['account'];
  onLink: () => void;
  onUnlink: () => void;
  disabled: boolean;
}) {
  return (
    <CardShell title="Account">
      {account === null ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">No account linked.</p>
          <Button variant="outline" size="sm" onClick={onLink} disabled={disabled}>
            Link account
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <div>
            <p className="text-sm font-medium text-foreground">{account.name}</p>
            <p className="font-mono text-xs text-muted-foreground">{account.email ?? '—'}</p>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Badge variant="outline">Linked</Badge>
            <Button variant="destructive" size="sm" onClick={onUnlink} disabled={disabled}>
              Unlink account
            </Button>
          </div>
        </div>
      )}
    </CardShell>
  );
}

export interface ContactTagsCardProps {
  tags: ContactRecord['tags'];
  legacyCandidateId: ContactRecord['legacyCandidateId'];
  /** The add trigger, at the card header's right. */
  addAction?: ReactNode;
  /** Absent when the contact cannot lose a tag, so the card renders no remove control. */
  onRemove?: (tag: TagView) => void;
  /** The value whose removal is in flight. */
  pendingValue?: string | null;
  /** A removal failure, shown under the active group. */
  error?: string | null;
  /** A status reason, shown above the groups. */
  note?: string | null;
  /** The focus target when the add trigger is disabled. */
  activeGroupRef?: Ref<HTMLSpanElement>;
}

export function ContactTagsCard({
  tags,
  legacyCandidateId,
  addAction,
  onRemove,
  pendingValue = null,
  error = null,
  note = null,
  activeGroupRef,
}: ContactTagsCardProps) {
  const groups = groupTagsByNamespace(tags);
  return (
    <CardShell title="Tags" action={addAction}>
      <div className="space-y-3">
        {note === null ? null : <p className="text-xs text-muted-foreground">{note}</p>}
        {groups.length === 0 ? (
          <p className="text-xs text-muted-foreground">No tags yet.</p>
        ) : (
          groups.map((group, index) => (
            <div key={group.namespace} className="space-y-1">
              <p className={FIELD_LABEL}>{formatTagNamespace(group.namespace)}</p>
              <span ref={activeGroupRef} tabIndex={-1} className="block outline-none">
                {group.active.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No active tags.</p>
                ) : (
                  <span className="flex flex-wrap items-center gap-1">
                    {group.active.map((tag) => (
                      <Badge
                        key={`${tag.value}-${tag.startedAt}`}
                        variant="outline"
                        className={cn(
                          'gap-1 tabular-nums',
                          pendingValue === tag.value && 'opacity-60'
                        )}
                      >
                        {tag.value}
                        {onRemove === undefined ? null : (
                          <button
                            type="button"
                            aria-label={`Remove ${formatTagNamespace(tag.namespace)} ${tag.value}`}
                            disabled={pendingValue !== null}
                            onClick={() => onRemove(tag)}
                            className="rounded-sm text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            ×
                          </button>
                        )}
                      </Badge>
                    ))}
                  </span>
                )}
              </span>
              {index === 0 && error !== null ? (
                <p className="text-xs text-destructive">{error}</p>
              ) : null}
              {group.removed.map((tag) => (
                <div
                  key={`${tag.value}-${tag.startedAt}`}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 last:border-0"
                >
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="tabular-nums">
                      {tag.value}
                    </Badge>
                    <Badge variant="outline">ENDED</Badge>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {tag.endedAt === null
                      ? formatDate(tag.startedAt)
                      : `${formatDate(tag.startedAt)} – ${formatDate(tag.endedAt)}`}
                  </span>
                </div>
              ))}
            </div>
          ))
        )}
        {legacyCandidateId !== null && (
          <div className="border-t border-border pt-2">
            <p className={FIELD_LABEL}>Legacy candidate ID</p>
            <p className="font-mono text-xs font-bold tracking-wide text-foreground">
              {legacyCandidateId}
            </p>
          </div>
        )}
      </div>
    </CardShell>
  );
}

export function NextRotationPreferenceCard({
  preference,
  ageGroupOptions,
}: {
  preference: ContactRecord['latestNextRotationPreference'];
  ageGroupOptions: readonly AgeGroupOption[];
}) {
  return (
    <CardShell title="Next rotation preference">
      <p className={FIELD_VALUE}>
        {preference === null ? 'Not recorded.' : getAgeGroupLabel(ageGroupOptions, preference)}
      </p>
      <p className="text-xs text-muted-foreground">Latest recorded preference.</p>
    </CardShell>
  );
}

export function MergeHistoryCard({
  merges,
  onUndo,
  disabled,
}: {
  merges: ContactMergeRow[];
  onUndo: (mergeId: Id<'contactMerges'>, retiredMemberId: string) => void;
  disabled: boolean;
}) {
  return (
    <CardShell title="Merge history">
      {merges.length === 0 ? (
        <p className="text-xs text-muted-foreground">No merges.</p>
      ) : (
        merges.map((row) => (
          <div
            key={row.mergeId}
            className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 last:border-0"
          >
            <span className="text-sm text-foreground">{`${row.sourceMemberId} merged into ${row.survivorMemberId}`}</span>
            <div className="flex items-center gap-2">
              <Badge variant="outline">{row.status === 'merged' ? 'Merged' : 'Undone'}</Badge>
              {row.status === 'merged' && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  onClick={() => onUndo(row.mergeId, row.sourceMemberId)}
                >
                  Undo merge
                </Button>
              )}
            </div>
          </div>
        ))
      )}
    </CardShell>
  );
}

/** Duplicate hints on the person record. `Compare and merge` opens the merge dialog. */
export function DuplicateHintsCard({
  duplicates,
  onCompare,
  onDismiss,
  disabled,
}: {
  duplicates: ContactRecord['openDuplicates'];
  onCompare: (memberId: string) => void;
  onDismiss: (memberId: string) => void;
  disabled: boolean;
}) {
  return (
    <CardShell title="Duplicate hints">
      <div id="duplicates" className="space-y-2">
        {duplicates.length === 0 ? (
          <p className="text-xs text-muted-foreground">No duplicate hints.</p>
        ) : (
          duplicates.map((row) => (
            <div key={row.memberId} className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <MemberId memberId={row.memberId} link />
                <span className="text-sm text-foreground">{row.displayName}</span>
                {row.reasons.map((reason) => (
                  <Badge key={reason} variant="outline">{`Same ${reason}`}</Badge>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={disabled}
                  onClick={() => onCompare(row.memberId)}
                >
                  Compare and merge
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  onClick={() => onDismiss(row.memberId)}
                >
                  Dismiss
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </CardShell>
  );
}
