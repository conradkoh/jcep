import { sanitizeInline } from '../../core/terminalSafe';
import type { TargetLabel } from '../../core/types';

export type WriteAction = 'archive' | 'unarchive';

export function listProgress(targetLabel: TargetLabel): string {
  return `Loading applications from ${targetLabel}...`;
}

export function listHeadingActive(count: number): string {
  return `Active applications: ${count}`;
}

export function listHeadingActiveYear(year: number, count: number): string {
  return `Active applications for ${year}: ${count}`;
}

export function listHeadingArchived(count: number): string {
  return `Archived applications: ${count}`;
}

export function listHeadingArchivedYear(year: number, count: number): string {
  return `Archived applications for ${year}: ${count}`;
}

export function listGroupHeading(year: number, count: number): string {
  return `${year} - ${count} ${count === 1 ? 'application' : 'applications'}`;
}

export function listEmptyActive(targetLabel: TargetLabel): string {
  return `No active applications on ${targetLabel}.`;
}

export function listEmptyActiveYear(year: number, targetLabel: TargetLabel): string {
  return `No active applications for ${year} on ${targetLabel}.`;
}

export function listEmptyArchived(targetLabel: TargetLabel): string {
  return `No archived applications on ${targetLabel}.`;
}

export function listEmptyArchivedYear(year: number, targetLabel: TargetLabel): string {
  return `No archived applications for ${year} on ${targetLabel}.`;
}

export function showProgress(targetLabel: TargetLabel): string {
  return `Loading application from ${targetLabel}...`;
}

export function summaryProgress(targetLabel: TargetLabel): string {
  return `Loading summary from ${targetLabel}...`;
}

export function summaryHeading(totalCount: number): string {
  return `Total applications (active and archived): ${totalCount}`;
}

export function summaryEmpty(targetLabel: TargetLabel): string {
  return `No applications on ${targetLabel}.`;
}

export function writeProgress(targetLabel: TargetLabel): string {
  return `Checking application on ${targetLabel}...`;
}

export function writeConfirmationLines(options: {
  action: WriteAction;
  targetLabel: TargetLabel;
  applicationId: string;
  fullName: string;
}): string[] {
  const verb = options.action === 'archive' ? 'Archive' : 'Unarchive';
  return [
    `${verb} application on ${options.targetLabel.toUpperCase()}?`,
    confirmField('Application ID', sanitizeInline(options.applicationId)),
    confirmField('Full name', sanitizeInline(options.fullName)),
    confirmField('Action', options.action),
  ];
}

function confirmField(label: string, value: string): string {
  return `  ${label.padEnd(14)}  ${value}`;
}

export function writePromptInput(): string {
  return 'Type y or yes to continue. Anything else cancels: ';
}

export function writeCancelled(): string {
  return 'Cancelled. Nothing was changed.';
}

/** A mutation whose response was lost may have committed; the copy must not claim otherwise. */
export function writeOutcomeUnknown(
  targetLabel: TargetLabel,
  applicationId: string,
  devFlag: string
): string {
  return `Error: Could not confirm the change on ${targetLabel}. It may or may not have been applied. Check with: pnpm jcep applications show ${sanitizeInline(applicationId)}${devFlag}`;
}

export function writeResult(
  targetLabel: TargetLabel,
  action: WriteAction,
  applicationId: string,
  fullName: string
): string {
  const verb = action === 'archive' ? 'Archived' : 'Unarchived';
  return `${verb} application ${sanitizeInline(applicationId)} (${sanitizeInline(fullName)}) on ${targetLabel}.`;
}

export function writeNoop(
  targetLabel: TargetLabel,
  archived: boolean,
  applicationId: string,
  fullName: string
): string {
  const state = archived ? 'Already archived' : 'Already active';
  return `${state}: application ${sanitizeInline(applicationId)} (${sanitizeInline(fullName)}) on ${targetLabel}. Nothing changed.`;
}

export function notFound(targetLabel: TargetLabel, applicationId: string): string {
  return `Error: Application ${sanitizeInline(applicationId)} not found on ${targetLabel}. Check the ID and the target (--prod or --dev).`;
}

export function usageBadYear(input: string): string {
  return `Error: Invalid --year "${sanitizeInline(input)}". Use a four-digit year, for example 2026.`;
}
