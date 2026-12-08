'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import Link from 'next/link';
import type { ReactNode } from 'react';

import type { ContactMergeRow, ContactRecord } from '../types';
import { FullPhone, MemberId } from './DirectoryPrimitives';
import { formatDate, formatRole } from '../utils/format';
import { formatTagNamespace, groupTagsByNamespace } from '../utils/tags';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getAgeGroupLabel } from '@/modules/jcep/hooks/useAgeGroupOptions';
import type { AgeGroupOption } from '@/modules/jcep/types';

const FIELD_LABEL = 'text-[10px] font-bold uppercase tracking-wider text-muted-foreground';
const FIELD_VALUE = 'text-sm text-foreground';

function CardShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold uppercase tracking-wider">{title}</CardTitle>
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

export function ContactTagsCard({
  tags,
  legacyCandidateId,
}: {
  tags: ContactRecord['tags'];
  legacyCandidateId: ContactRecord['legacyCandidateId'];
}) {
  const groups = groupTagsByNamespace(tags);
  return (
    <CardShell title="Tags">
      <div className="space-y-3">
        {groups.length === 0 ? (
          <p className="text-xs text-muted-foreground">No tags yet.</p>
        ) : (
          groups.map((group) => (
            <div key={group.namespace} className="space-y-1">
              <p className={FIELD_LABEL}>{formatTagNamespace(group.namespace)}</p>
              {group.active.length === 0 ? (
                <p className="text-xs text-muted-foreground">No active tags.</p>
              ) : (
                <div className="flex flex-wrap items-center gap-1">
                  {group.active.map((tag) => (
                    <Badge
                      key={`${tag.value}-${tag.startedAt}`}
                      variant="outline"
                      className="tabular-nums"
                    >
                      {tag.value}
                    </Badge>
                  ))}
                </div>
              )}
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
