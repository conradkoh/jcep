'use client';

import type { AuditEntryView } from '../types';
import { formatAuditAction, formatAuditField, formatChange, formatDateTime } from '../utils/format';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface AuditTimelineCardProps {
  entries: AuditEntryView[];
  isLoading: boolean;
  isDone: boolean;
  currentUserId: string | null;
  onLoadMore: () => void;
}

/** One label per audit actor kind; a new kind must add a label here. */
const ACTOR_LABELS: Record<AuditEntryView['actorKind'], string> = {
  user: 'System',
  public_application: 'Public application',
  access_link: 'Access link',
  system: 'System',
};

function actorLabel(entry: AuditEntryView, currentUserId: string | null): string {
  if (entry.actorUserId !== null && entry.actorUserId === currentUserId) return 'You';
  return ACTOR_LABELS[entry.actorKind];
}

/** Insert-only audit trail. Newest first; 20 entries per page. */
export function AuditTimelineCard({
  entries,
  isLoading,
  isDone,
  currentUserId,
  onLoadMore,
}: AuditTimelineCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold uppercase tracking-wider">
          Audit timeline
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="max-h-[360px] overflow-y-auto">
          <ol className="border-l-2 border-border pl-4">
            {entries.map((entry, index) => (
              <li key={`${entry.at}-${index}`} className="relative pb-4 last:pb-0">
                <span
                  className="absolute -left-[21px] top-1 size-2 rounded-none bg-border"
                  aria-hidden
                />
                <p className="text-xs font-medium text-foreground">
                  {formatAuditAction(entry.action)}
                </p>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {`${formatDateTime(entry.at)} · ${actorLabel(entry, currentUserId)}`}
                </p>
                {entry.changes.slice(0, 3).map((change, changeIndex) => (
                  <p
                    key={`${change.field}-${changeIndex}`}
                    className="font-mono text-[10px] tabular-nums text-muted-foreground"
                  >
                    {`${formatAuditField(change.field)}: ${formatChange(change.before)} → ${formatChange(change.after)}`}
                  </p>
                ))}
              </li>
            ))}
          </ol>
          {entries.length === 0 && !isLoading && (
            <p className="text-xs text-muted-foreground">No audit entries.</p>
          )}
        </div>
        {!isDone && (
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={onLoadMore}
            disabled={isLoading}
          >
            {isLoading ? 'Loading…' : 'Load more'}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
