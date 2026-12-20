'use client';

import { api } from '@workspace/backend/convex/_generated/api';
import { useSessionMutation, useSessionQuery } from 'convex-helpers/react/sessions';
import { useState } from 'react';
import { toast } from 'sonner';

import type { ReviewFormQueueItem } from '../types';
import { CreateContactDialog } from './CreateContactDialog';
import { MemberId, NotLinkedMark } from './DirectoryPrimitives';
import { ReviewFormLinkDialog } from './ReviewFormLinkDialog';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

export interface ReviewFormQueuePanelProps {
  year: number;
  onYearChange: (year: number) => void;
  yearOptions: number[];
  onLinked: () => void;
}

type Role = 'jc' | 'buddy';
interface Target {
  item: ReviewFormQueueItem;
  role: Role;
  mode: 'link' | 'create';
}

/** The ambiguity queue for one year. Each missing role has Link, Create, and Leave for now. */
export function ReviewFormQueuePanel({
  year,
  onYearChange,
  yearOptions,
  onLinked,
}: ReviewFormQueuePanelProps) {
  const queue = useSessionQuery(api.directory.reviewLinks.listReviewFormContactQueue, { year });
  const linkContact = useSessionMutation(api.directory.reviewLinks.linkReviewFormContact);
  const [target, setTarget] = useState<Target | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const refresh = () => {
    setTarget(null);
    onLinked();
  };

  const createAndLink = async (created: { memberId: string; contactId: string }) => {
    if (target === null) return;
    const { item, role } = target;
    const expected = role === 'jc' ? item.juniorCommanderContactId : item.buddyContactId;
    try {
      await linkContact({
        formId: item.formId,
        role,
        contact: created.memberId,
        expectedContactId: expected,
      });
      toast.success(
        `${role === 'jc' ? 'Junior Commander' : 'Buddy'} linked to ${created.memberId}`
      );
      refresh();
    } catch {
      toast.error('The link was not saved. Try again.');
    }
  };

  const rows = queue?.items ?? [];

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CardTitle className="text-sm font-semibold uppercase tracking-wider">
            Review forms awaiting a person link
          </CardTitle>
          <Badge variant="secondary">{`${rows.length} forms`}</Badge>
        </div>
        <Select value={String(year)} onValueChange={(value) => onYearChange(Number(value))}>
          <SelectTrigger id="queue-year" className="w-[120px]">
            <SelectValue placeholder="Year" />
          </SelectTrigger>
          <SelectContent>
            {yearOptions.map((option) => (
              <SelectItem key={option} value={String(option)}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        {queue === undefined ? (
          <div className="space-y-2">
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} className="h-24 w-full" />
            ))}
          </div>
        ) : (
          <>
            {queue.truncated && (
              <Alert>
                <AlertDescription>Showing the first 500 forms. Narrow by year.</AlertDescription>
              </Alert>
            )}
            {rows.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {`Every review form has a person link for ${year}.`}
              </p>
            ) : (
              rows.map((item) => (
                <Card key={item.formId}>
                  <CardHeader>
                    <CardTitle className="text-sm font-medium">{`${item.year} · Rotation ${item.rotationNumber} · ${item.juniorCommanderName}`}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 pt-0">
                    {(['jc', 'buddy'] as const).map((role) => {
                      const recordedName =
                        role === 'jc' ? item.juniorCommanderName : item.buddyName;
                      const linkedMemberId =
                        role === 'jc' ? item.juniorCommanderMemberId : item.buddyMemberId;
                      return (
                        <div
                          key={role}
                          className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2"
                        >
                          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            {role === 'jc' ? 'JC' : 'Buddy'}
                          </span>
                          <span className="text-sm text-foreground">{recordedName}</span>
                          {linkedMemberId !== null ? (
                            <MemberId memberId={linkedMemberId} link />
                          ) : (
                            <>
                              <NotLinkedMark />
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setTarget({ item, role, mode: 'link' })}
                              >
                                Link
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setTarget({ item, role, mode: 'create' })}
                              >
                                Create
                              </Button>
                            </>
                          )}
                        </div>
                      );
                    })}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setCollapsed((previous) => new Set(previous).add(item.formId))}
                    >
                      Leave for now
                    </Button>
                    {collapsed.has(item.formId) && (
                      <p className="text-xs text-muted-foreground">
                        Stays in the queue until linked.
                      </p>
                    )}
                  </CardContent>
                </Card>
              ))
            )}
          </>
        )}
      </CardContent>

      {target?.mode === 'link' && (
        <ReviewFormLinkDialog
          open
          onOpenChange={(open) => !open && setTarget(null)}
          item={target.item}
          role={target.role}
          onLinked={refresh}
        />
      )}
      {target?.mode === 'create' && (
        <CreateContactDialog
          open
          onOpenChange={(open) => !open && setTarget(null)}
          initialName={
            target.role === 'jc' ? target.item.juniorCommanderName : target.item.buddyName
          }
          asCommanderDefault={target.role === 'buddy'}
          onCreated={(created) => void createAndLink(created)}
        />
      )}
    </Card>
  );
}
