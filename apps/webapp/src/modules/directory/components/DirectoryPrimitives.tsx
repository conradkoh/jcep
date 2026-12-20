import { AlertTriangle, Archive, GitMerge, Unlink, UserCheck } from 'lucide-react';
import Link from 'next/link';

import { CONTACT_STAGE_LABELS, type ContactStage, type ContactStatus } from '../types';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const STAGE_CLASSES: Record<ContactStage, { badge: string; marker: string }> = {
  contact_only: { badge: 'bg-muted text-muted-foreground', marker: 'bg-muted-foreground/60' },
  applicant: {
    badge: 'bg-blue-50 text-blue-700 dark:bg-blue-950/20 dark:text-blue-400',
    marker: 'bg-blue-600 dark:bg-blue-400',
  },
  candidate: {
    badge: 'bg-amber-50 text-amber-700 dark:bg-amber-950/20 dark:text-amber-400',
    marker: 'bg-amber-600 dark:bg-amber-400',
  },
  junior_commander: { badge: 'bg-primary/10 text-foreground', marker: 'bg-primary' },
  commander: {
    badge: 'bg-green-50 text-green-700 dark:bg-green-950/20 dark:text-green-400',
    marker: 'bg-green-600 dark:bg-green-400',
  },
};

/** The stage badge. The square marker is the only thing that separates it from a review badge. */
export function ContactStageBadge({
  stage,
  className,
}: {
  stage: ContactStage;
  className?: string;
}) {
  const styles = STAGE_CLASSES[stage];
  return (
    <Badge
      variant="outline"
      className={cn(
        'gap-1.5 border-transparent px-2 text-[10px] font-bold tracking-wider uppercase',
        styles.badge,
        className
      )}
    >
      <span className={cn('size-1.5 shrink-0 rounded-none', styles.marker)} aria-hidden />
      {CONTACT_STAGE_LABELS[stage]}
    </Badge>
  );
}

/** Neutral batch-year badges. The caller supplies the label for the placement. */
export function BatchTagBadges({
  years,
  className,
}: {
  years: readonly string[];
  className?: string;
}) {
  if (years.length === 0) return null;
  return (
    <span
      data-slot="batch-tag-badges"
      className={cn('flex flex-wrap items-center gap-1', className)}
    >
      {years.map((year) => (
        <Badge key={year} variant="outline" className="tabular-nums">
          {year}
        </Badge>
      ))}
    </span>
  );
}

export function MemberId({
  memberId,
  link = false,
  className,
}: {
  memberId: string;
  link?: boolean;
  className?: string;
}) {
  const classes = cn('font-mono text-xs font-bold tracking-wide tabular-nums', className);
  if (!link) return <span className={classes}>{memberId}</span>;
  return (
    <Link
      href={`/app/contacts/${memberId}`}
      className={cn(classes, 'underline-offset-4 hover:underline')}
    >
      {memberId}
    </Link>
  );
}

/** Every surface outside the person record renders this. Never a full phone. */
export function MaskedPhone({ last4, className }: { last4: string | null; className?: string }) {
  if (!last4) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <span
      className={cn('font-mono text-xs tabular-nums text-muted-foreground', className)}
    >{`•••• ${last4}`}</span>
  );
}

/** The full phone. `ContactDetailsCard` is the only import site. */
export function FullPhone({ phone, className }: { phone: string | null; className?: string }) {
  if (!phone) return <span className="text-sm text-muted-foreground">—</span>;
  return (
    <span className={cn('font-mono text-sm tabular-nums text-foreground', className)}>{phone}</span>
  );
}

export function DuplicateBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'gap-1 border-amber-300 bg-amber-50 text-[10px] font-bold tracking-wider text-amber-700 uppercase dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-400',
        className
      )}
    >
      <AlertTriangle className="size-3" aria-hidden />
      POSSIBLE DUPLICATE
    </Badge>
  );
}

/** Archived and merged are overlays, never stages. */
export function ContactStatusOverlay({
  status,
  mergedIntoMemberId,
}: {
  status: ContactStatus;
  mergedIntoMemberId?: string | null;
}) {
  if (status === 'active') return null;
  const classes =
    'gap-1 border-border text-[10px] font-bold tracking-wider uppercase text-muted-foreground';
  if (status === 'archived') {
    return (
      <Badge variant="outline" className={classes}>
        <Archive className="size-3" aria-hidden />
        ARCHIVED
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className={classes}>
      <GitMerge className="size-3" aria-hidden />
      {mergedIntoMemberId ? `MERGED INTO ${mergedIntoMemberId}` : 'MERGED'}
    </Badge>
  );
}

/** The account link state. The table row and the contact card render the same mark. */
export function AccountMark({
  hasAccount,
  className,
}: {
  hasAccount: boolean;
  className?: string;
}) {
  if (!hasAccount) {
    return <span className={cn('text-xs text-muted-foreground', className)}>No account</span>;
  }
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs text-foreground', className)}>
      <UserCheck className="size-3 text-green-600 dark:text-green-400" aria-hidden />
      Linked
    </span>
  );
}

export function NotLinkedMark() {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <Unlink className="size-3" aria-hidden />
      Not linked
    </span>
  );
}
