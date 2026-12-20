'use client';

import type { Id } from '@workspace/backend/convex/_generated/dataModel';
import { FileSearch, MoreVertical, Plus, Search, SearchX, SlidersHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { ArchiveContactDialog } from './ArchiveContactDialog';
import { CreateContactDialog } from './CreateContactDialog';
import { DirectoryBatchFilter } from './DirectoryBatchFilter';
import {
  DirectoryFilterControls,
  STAGE_OPTIONS,
  countActiveFilters,
  toContactFilters,
} from './DirectoryFilters';
import { DirectoryListItem } from './DirectoryListItem';
import { DirectoryEmptyCreateCard, DirectoryListSkeleton } from './DirectoryStateCards';
import { DirectoryTable } from './DirectoryTable';
import { LinkAccountDialog } from './LinkAccountDialog';
import { MergeContactsDialog } from './MergeContactsDialog';
import { UnlinkAccountDialog } from './UnlinkAccountDialog';
import { useAccountLink } from '../hooks/useContactAccounts';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useContactList, useContactRecord, useContactWrites } from '../hooks/useDirectory';
import {
  EMPTY_DIRECTORY_FILTERS,
  type ContactListRow,
  type ContactRole,
  type DirectoryFilterValues,
} from '../types';

import { useHasPermission, ROTATIONS_MANAGE_PERMISSION } from '@/application/auth';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataList } from '@/components/ui/data-list';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  formatReviewStatus,
  formatRole,
  formatRotationPeriod,
} from '@/modules/directory/utils/format';
import { useListRotations } from '@/modules/rotations/hooks/useRotations';

const SEARCH_DEBOUNCE_MS = 250;
const ANY = '__any__';

/** One inline Stage or Status select. The sentinel maps to no filter. */
function InlineSelect({
  id,
  placeholder,
  value,
  options,
  onChange,
}: {
  id: string;
  placeholder: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <Select
      value={value === '' ? ANY : value}
      onValueChange={(next) => onChange(next === null || next === ANY ? '' : next)}
    >
      <SelectTrigger id={id} className="w-[150px]">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>{placeholder}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The secondary filters as removable chips. The label is the chip's accessible name. */
function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <Badge variant="secondary" className="gap-1">
      {label}
      <button type="button" aria-label={`Remove ${label} filter`} onClick={onRemove}>
        ×
      </button>
    </Badge>
  );
}

/** The `/app/contacts` route body. One list serves the card and table layouts. */
export function DirectoryListPage() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, SEARCH_DEBOUNCE_MS);
  const [filterValues, setFilterValues] = useState<DirectoryFilterValues>(EMPTY_DIRECTORY_FILTERS);
  const [batchYears, setBatchYears] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<DirectoryFilterValues>(EMPTY_DIRECTORY_FILTERS);
  const [createOpen, setCreateOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<ContactListRow | null>(null);
  const [mergeTarget, setMergeTarget] = useState<{
    memberId: string;
    counterpartMemberId: string | null;
  } | null>(null);
  const [accountTarget, setAccountTarget] = useState<{
    memberId: string;
    mode: 'link' | 'unlink';
  } | null>(null);
  const [isWorking, setIsWorking] = useState(false);

  const canManageRotations = useHasPermission(ROTATIONS_MANAGE_PERMISSION);
  const { rotations } = useListRotations(canManageRotations);
  const filters = useMemo(
    () => toContactFilters(filterValues, batchYears),
    [filterValues, batchYears]
  );
  const { rows, isLoading, isLoadingMore, nextCursor, truncated, loadMore } = useContactList({
    search: debouncedSearch,
    filters,
  });
  const { record: mergeRecord } = useContactRecord(mergeTarget?.memberId ?? null);
  const { record: accountRecord } = useContactRecord(accountTarget?.memberId ?? null);
  const { archiveContact, unarchiveContact } = useContactWrites();
  const { unlinkAccount } = useAccountLink();
  const activeCount = countActiveFilters(filterValues);
  const totalFilterCount = activeCount + (batchYears.length > 0 ? 1 : 0);

  const clearAll = () => {
    setFilterValues(EMPTY_DIRECTORY_FILTERS);
    setSearch('');
    setBatchYears([]);
  };

  const runWrite = async (action: () => Promise<unknown>, message: string) => {
    setIsWorking(true);
    try {
      await action();
      toast.success(message);
    } finally {
      setIsWorking(false);
    }
  };

  const confirmArchive = () => {
    if (archiveTarget === null) return;
    const memberId = archiveTarget.memberId;
    void runWrite(() => archiveContact({ contact: memberId }), `Contact ${memberId} archived`).then(
      () => setArchiveTarget(null)
    );
  };

  const confirmUnlink = () => {
    if (accountTarget === null) return;
    const memberId = accountTarget.memberId;
    void runWrite(() => unlinkAccount({ contact: memberId }), 'Account unlinked').then(() =>
      setAccountTarget(null)
    );
  };

  const rotationLabel =
    filterValues.rotationId === ''
      ? null
      : (rotations ?? []).find(
          (rotation) => rotation._id === (filterValues.rotationId as Id<'rotations'>)
        );

  const chips = [
    filterValues.role !== '' && {
      key: 'role',
      label: `Role: ${formatRole(filterValues.role as ContactRole)}`,
    },
    filterValues.applicationYear !== '' && {
      key: 'applicationYear',
      label: `Year: ${filterValues.applicationYear}`,
    },
    filterValues.rotationId !== '' && {
      key: 'rotationId',
      label: `Rotation: ${rotationLabel ? formatRotationPeriod(rotationLabel.rotationYear, rotationLabel.rotationQuarter) : filterValues.rotationId}`,
    },
    filterValues.reviewStatus !== '' && {
      key: 'reviewStatus',
      label: `Review: ${formatReviewStatus(filterValues.reviewStatus as Parameters<typeof formatReviewStatus>[0])}`,
    },
    filterValues.hasAccount !== '' && {
      key: 'hasAccount',
      label: `Account: ${filterValues.hasAccount === 'linked' ? 'Linked' : 'Not linked'}`,
    },
  ].filter((chip): chip is { key: keyof DirectoryFilterValues; label: string } => chip !== false);

  return (
    <div className="container mx-auto max-w-7xl space-y-6 px-4 py-6 lg:p-6">
      <header className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-foreground md:text-3xl">Contacts</h1>
          <p className="text-sm text-muted-foreground">Search and manage every JCEP person</p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            className={buttonVariants({ variant: 'outline', size: 'icon' })}
            aria-label="Directory actions"
          >
            <MoreVertical className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              render={<Link href="/app/admin/contacts/backfill" />}
              className="cursor-pointer"
            >
              <FileSearch className="size-4" />
              Backfill report
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <Card className="gap-2 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative order-1 w-full min-w-0 sm:w-auto sm:max-w-[360px] sm:grow sm:basis-[220px]">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search name, member ID, phone or email"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="pl-10"
            />
          </div>

          <div className="order-3 flex w-full basis-full flex-wrap items-center gap-2 xl:order-2 xl:w-auto xl:basis-auto">
            <div className="hidden items-center gap-2 sm:flex">
              <InlineSelect
                id="inline-stage"
                placeholder="Any stage"
                value={filterValues.stage}
                options={STAGE_OPTIONS}
                onChange={(stage) => setFilterValues((previous) => ({ ...previous, stage }))}
              />
              <InlineSelect
                id="inline-status"
                placeholder="Active"
                value={filterValues.status}
                options={[
                  { value: 'archived', label: 'Archived' },
                  { value: 'merged', label: 'Merged' },
                ]}
                onChange={(status) => setFilterValues((previous) => ({ ...previous, status }))}
              />
            </div>
            <DirectoryBatchFilter selected={batchYears} onSelectedChange={setBatchYears} />
          </div>

          <div className="order-2 flex w-full items-center gap-2 sm:ml-auto sm:w-auto xl:order-3">
            <Button
              variant="outline"
              onClick={() => {
                setDraftFilters(filterValues);
                setFiltersOpen(true);
              }}
            >
              <SlidersHorizontal className="size-4" />
              <span className="lg:hidden">Filters</span>
              <span className="hidden lg:inline">More filters</span>
              {activeCount > 0 && <Badge variant="secondary">{activeCount}</Badge>}
            </Button>
            <Button className="flex-1 sm:flex-none" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" />
              Create Contact
            </Button>
          </div>
        </div>

        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
            {chips.map((chip) => (
              <FilterChip
                key={chip.key}
                label={chip.label}
                onRemove={() => setFilterValues((previous) => ({ ...previous, [chip.key]: '' }))}
              />
            ))}
            <Button variant="ghost" size="sm" className="ml-auto" onClick={clearAll}>
              Clear all
            </Button>
          </div>
        )}
      </Card>

      <Dialog open={filtersOpen} onOpenChange={setFiltersOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Filters</DialogTitle>
          </DialogHeader>
          <DirectoryFilterControls
            values={draftFilters}
            onChange={(patch) => setDraftFilters((previous) => ({ ...previous, ...patch }))}
            rotations={rotations ?? []}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraftFilters(EMPTY_DIRECTORY_FILTERS)}>
              Clear all
            </Button>
            <Button
              onClick={() => {
                setFilterValues(draftFilters);
                setFiltersOpen(false);
              }}
            >
              Apply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {truncated && (
        <Alert>
          <AlertDescription>Too many matches to show them all.</AlertDescription>
        </Alert>
      )}

      {isLoading ? (
        <DirectoryListSkeleton />
      ) : rows.length === 0 ? (
        search.trim() === '' && totalFilterCount === 0 ? (
          <DirectoryEmptyCreateCard onCreate={() => setCreateOpen(true)} />
        ) : (
          <EmptyState
            icon={SearchX}
            title="No contacts match these filters"
            description="Try a different search term or clear the filters."
            action={<Button onClick={clearAll}>Clear filters</Button>}
          />
        )
      ) : (
        <>
          <div className="hidden md:block">
            <DirectoryTable
              rows={rows}
              selectedBatchYears={batchYears}
              onEdit={(row) => router.push(`/app/contacts/${row.memberId}/edit`)}
              onArchive={setArchiveTarget}
              onUnarchive={(row) =>
                void runWrite(
                  () => unarchiveContact({ contact: row.memberId }),
                  `Contact ${row.memberId} restored`
                )
              }
              onMerge={(row) =>
                setMergeTarget({ memberId: row.memberId, counterpartMemberId: null })
              }
              onLinkAccount={(row) => setAccountTarget({ memberId: row.memberId, mode: 'link' })}
              onUnlinkAccount={(row) =>
                setAccountTarget({ memberId: row.memberId, mode: 'unlink' })
              }
            />
          </div>
          <DataList className="md:hidden">
            {rows.map((row) => (
              <DirectoryListItem key={row.contactId} row={row} selectedBatchYears={batchYears} />
            ))}
          </DataList>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs tabular-nums text-muted-foreground">
          {`${rows.length} contacts loaded`}
          {totalFilterCount > 0 && ` · ${totalFilterCount} filters`}
        </p>
        {nextCursor !== null && (
          <Button variant="outline" size="sm" onClick={loadMore} disabled={isLoadingMore}>
            {isLoadingMore ? 'Loading…' : 'Load more'}
          </Button>
        )}
      </div>

      <CreateContactDialog open={createOpen} onOpenChange={setCreateOpen} />
      <ArchiveContactDialog
        open={archiveTarget !== null}
        onOpenChange={(open) => !open && setArchiveTarget(null)}
        memberId={archiveTarget?.memberId ?? null}
        isWorking={isWorking}
        onConfirm={confirmArchive}
      />
      {mergeRecord ? (
        <MergeContactsDialog
          open
          onOpenChange={(open) => !open && setMergeTarget(null)}
          contact={mergeRecord}
          counterpartMemberId={mergeTarget?.counterpartMemberId ?? null}
          onMerged={(result) => {
            setMergeTarget(null);
            router.push(`/app/contacts/${result.survivorMemberId}`);
          }}
        />
      ) : null}
      {accountRecord && accountTarget?.mode === 'link' ? (
        <LinkAccountDialog
          open
          onOpenChange={(open) => !open && setAccountTarget(null)}
          contact={accountRecord}
          onLinked={() => setAccountTarget(null)}
        />
      ) : null}
      {accountRecord && accountTarget?.mode === 'unlink' ? (
        <UnlinkAccountDialog
          open
          onOpenChange={(open) => !open && setAccountTarget(null)}
          accountName={accountRecord.account?.name ?? null}
          isWorking={isWorking}
          onConfirm={confirmUnlink}
        />
      ) : null}
    </div>
  );
}
