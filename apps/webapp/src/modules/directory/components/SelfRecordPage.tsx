'use client';

import { IdCard } from 'lucide-react';

import { ContactStageBadge, MemberId } from './DirectoryPrimitives';
import { useContactSelfRecord } from '../hooks/useDirectory';
import { formatDate, formatReviewStatus } from '../utils/format';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { getAgeGroupLabel, useAgeGroupOptions } from '@/modules/jcep/hooks/useAgeGroupOptions';

/** Read-only self record. It renders only `getMyContactRecord` data. */
export function SelfRecordPage() {
  const { record, isLoading } = useContactSelfRecord();
  const ageGroups = useAgeGroupOptions();
  const options = ageGroups.options;

  return (
    <div className="container mx-auto max-w-3xl space-y-6 px-4 py-6 lg:p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold text-foreground md:text-3xl">My Record</h1>
        <p className="text-sm text-muted-foreground">Your JCEP record. This page is read-only.</p>
      </header>

      {isLoading ? (
        <div className="space-y-6">
          {[0, 1, 2].map((card) => (
            <Skeleton key={card} className="h-32 w-full" />
          ))}
        </div>
      ) : record === null || record === undefined ? (
        <EmptyState
          icon={IdCard}
          title="No record linked"
          description="Your account is not linked to a JCEP contact yet. Ask a programme administrator to link it."
        />
      ) : (
        <>
          <Card>
            <CardContent className="space-y-2 pt-6">
              <p className="text-lg font-bold text-foreground">{record.displayName}</p>
              <div className="flex flex-wrap items-center gap-2">
                <MemberId memberId={record.memberId} />
                <ContactStageBadge stage={record.stage} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold uppercase tracking-wider">
                Stage and roles
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 pt-0">
              {record.roles.map((role) => (
                <div
                  key={`${role.role}-${role.startedAt}`}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 last:border-0"
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-foreground">
                    {role.role.replace(/_/g, ' ').toUpperCase()}
                  </span>
                  <span className="text-xs text-muted-foreground">{`Started ${formatDate(role.startedAt)}`}</span>
                  <span className="text-xs text-foreground">
                    {role.endedAt === null ? 'Current' : `Ended ${formatDate(role.endedAt)}`}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold uppercase tracking-wider">
                Rotations
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 pt-0">
              {record.rotations.length === 0 ? (
                <p className="text-xs text-muted-foreground">No rotation assignments.</p>
              ) : (
                record.rotations.map((rotation) => (
                  <div
                    key={`${rotation.rotationYear}-${rotation.rotationSlot}-${rotation.startedAt}`}
                    className="space-y-1 border-b border-border py-2 last:border-0"
                  >
                    <p className="text-sm font-medium text-foreground">
                      {`${rotation.rotationYear} · Rotation ${rotation.rotationSlot}`}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {getAgeGroupLabel(options, rotation.ageGroup)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {rotation.endedAt === null
                        ? `${formatDate(rotation.startedAt)} – Current`
                        : `${formatDate(rotation.startedAt)} – ${formatDate(rotation.endedAt)}`}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold uppercase tracking-wider">
                Review forms
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 pt-0">
              {record.reviewForms.length === 0 ? (
                <p className="text-xs text-muted-foreground">No review forms yet.</p>
              ) : (
                record.reviewForms.map((form) => (
                  <div
                    key={form.formId}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-2 last:border-0"
                  >
                    <span className="text-sm text-foreground">
                      {`${form.rotationYear} R${form.rotationNumber} · As ${form.role === 'jc' ? 'Junior Commander' : 'Buddy'}`}
                    </span>
                    <Badge variant="outline">{formatReviewStatus(form.status)}</Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
