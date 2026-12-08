'use client';

import {
  ClipboardList,
  Copy,
  FileSearch,
  FileText,
  Hash,
  RefreshCw,
  RotateCcw,
  UserPlus,
  Users,
  UsersRound,
} from 'lucide-react';
import { useState } from 'react';

import { useBackfillReport } from '../hooks/useBackfillReport';
import { useContactRecord } from '../hooks/useDirectory';
import type { BackfillReport } from '../types';
import { DuplicateSuggestionsPanel } from './DuplicateSuggestionsPanel';
import { MergeContactsDialog } from './MergeContactsDialog';
import { ReviewFormQueuePanel } from './ReviewFormQueuePanel';
import { formatDateTime, formatMemberId, recentYears } from '../utils/format';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { StatCard } from '@/components/ui/stat-card';

type Pair = { leftMemberId: string; rightMemberId: string };

/** The eight counters, in the order fixed by the design. */
const STATS = [
  { title: 'Contacts', key: 'contactsTotal', icon: Users, kind: 'plain' },
  { title: 'Member ID high water', key: 'memberIdHighWater', icon: Hash, kind: 'plain' },
  { title: 'Pending applications', key: 'pendingApplications', icon: FileText, kind: 'pending' },
  { title: 'Pending candidates', key: 'pendingCandidates', icon: UserPlus, kind: 'pending' },
  { title: 'Pending participants', key: 'pendingParticipants', icon: RotateCcw, kind: 'pending' },
  { title: 'Forms missing JC', key: 'formsMissingJcContact', icon: ClipboardList, kind: 'pending' },
  {
    title: 'Forms missing buddy',
    key: 'formsMissingBuddyContact',
    icon: UsersRound,
    kind: 'pending',
  },
  { title: 'Open duplicates', key: 'openDuplicateSuggestions', icon: Copy, kind: 'pending' },
] as const satisfies readonly {
  title: string;
  key: keyof BackfillReport;
  icon: typeof Users;
  kind: 'plain' | 'pending';
}[];

/** The report reads only. Every write on this page starts from an explicit Link, Create, or merge. */
export function BackfillReportPage() {
  const { report, isRunning, error, run } = useBackfillReport();
  const [generatedAt, setGeneratedAt] = useState<number | null>(null);
  const [pair, setPair] = useState<Pair | null>(null);
  const [year, setYear] = useState(() => recentYears(1)[0]);
  const { record: leftRecord } = useContactRecord(pair?.leftMemberId ?? null);

  const runAndStamp = async () => {
    await run();
    setGeneratedAt(Date.now());
  };

  return (
    <div className="container mx-auto max-w-7xl space-y-6 px-4 py-6 lg:p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold text-foreground md:text-3xl">Directory Backfill</h1>
        <p className="text-sm text-muted-foreground">Review the one-time contact backfill.</p>
      </header>

      <Alert>
        <AlertTitle>The deploy runs the backfill automatically.</AlertTitle>
        <AlertDescription>
          Member IDs cannot be deleted. A merge runs the backfill once; rerun it by hand only when
          the deploy job reported a failure.{' '}
          <code>npx convex run directory/backfill:runContactBackfill</code>
        </AlertDescription>
      </Alert>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" onClick={() => void runAndStamp()} disabled={isRunning}>
          <RefreshCw className="size-4" />
          {isRunning ? 'Running…' : 'Run report'}
        </Button>
        {generatedAt !== null && (
          <p className="text-xs tabular-nums text-muted-foreground">
            {`Report generated ${formatDateTime(generatedAt)}`}
          </p>
        )}
      </div>

      {report === null ? (
        isRunning ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[0, 1, 2, 3].map((card) => (
              <Skeleton key={card} className="h-[104px] w-full" />
            ))}
          </div>
        ) : (
          <>
            <EmptyState
              icon={FileSearch}
              title="No report yet"
              description="Run the report to see backfill counts."
              action={<Button onClick={() => void runAndStamp()}>Run report</Button>}
            />
            {error !== null && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </>
        )
      ) : (
        <>
          {error !== null && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {STATS.map((stat) => {
              const value = report[stat.key];
              const display =
                stat.key === 'memberIdHighWater'
                  ? value === 0
                    ? '—'
                    : formatMemberId(value)
                  : String(value);
              return (
                <StatCard
                  key={stat.key}
                  title={stat.title}
                  value={display}
                  icon={stat.icon}
                  variant={stat.kind === 'plain' ? 'default' : value > 0 ? 'accent' : 'muted'}
                />
              );
            })}
          </div>
        </>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <DuplicateSuggestionsPanel onMerge={setPair} />
        <ReviewFormQueuePanel
          year={year}
          onYearChange={setYear}
          yearOptions={recentYears(5)}
          onLinked={() => void runAndStamp()}
        />
      </div>

      {pair !== null && leftRecord ? (
        <MergeContactsDialog
          open
          onOpenChange={(open) => !open && setPair(null)}
          contact={leftRecord}
          counterpartMemberId={pair.rightMemberId}
          onMerged={() => setPair(null)}
        />
      ) : null}
    </div>
  );
}
