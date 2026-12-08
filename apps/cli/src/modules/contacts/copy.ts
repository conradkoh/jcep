import { sanitizeInline } from '../../core/terminalSafe';
import type { TargetLabel } from '../../core/types';
import type { ContactDuplicate } from '../../ports/JcepBackend';

export function listProgress(targetLabel: TargetLabel): string {
  return `Loading contacts from ${targetLabel}...`;
}

export function showProgress(targetLabel: TargetLabel): string {
  return `Loading contact from ${targetLabel}...`;
}

export function listEmpty(targetLabel: TargetLabel): string {
  return `No contacts match on ${targetLabel}.`;
}

export function listHeading(count: number): string {
  return `Contacts: ${count}`;
}

export function moreRowsHint(cursor: string, devFlag: string): string {
  return `More rows: pnpm jcep contacts list --cursor "${sanitizeInline(cursor)}"${devFlag}`;
}

export function truncatedNotice(): string {
  return 'The filter reached its scan limit. Narrow the search to see every match.';
}

export function duplicateWarning(duplicate: ContactDuplicate): string {
  return `Warning: possible duplicate ${sanitizeInline(duplicate.memberId)} (${duplicate.reasons.join(', ')}).`;
}

export function created(memberId: string, targetLabel: TargetLabel): string {
  return `Created contact ${sanitizeInline(memberId)} on ${targetLabel}.`;
}

export function updated(memberId: string, targetLabel: TargetLabel): string {
  return `Updated contact ${sanitizeInline(memberId)} on ${targetLabel}.`;
}

export function statusChanged(memberId: string, status: string, targetLabel: TargetLabel): string {
  return `Contact ${sanitizeInline(memberId)} is now ${sanitizeInline(status)} on ${targetLabel}.`;
}

export function linked(memberId: string, targetLabel: TargetLabel): string {
  return `Linked the account to contact ${sanitizeInline(memberId)} on ${targetLabel}.`;
}

export function unlinked(memberId: string, targetLabel: TargetLabel): string {
  return `Unlinked the account from contact ${sanitizeInline(memberId)} on ${targetLabel}.`;
}

export function missingContact(memberId: string, targetLabel: TargetLabel): string {
  return `Error: No contact ${sanitizeInline(memberId)} on ${targetLabel}. Check the member ID and the target (--prod or --dev).`;
}

export function missingCandidate(memberId: string, targetLabel: TargetLabel): string {
  return `Error: No candidate ${sanitizeInline(memberId)} on ${targetLabel}. Create the candidate first, then try again.`;
}

export function notACandidate(memberId: string, targetLabel: TargetLabel): string {
  return `Error: Contact ${sanitizeInline(memberId)} on ${targetLabel} has no candidate role.`;
}

export function noAccountForEmail(email: string, targetLabel: TargetLabel): string {
  return `Error: No account on ${targetLabel} has the email ${sanitizeInline(email)}. Create the account first, then link it.`;
}

export function manyAccountsForEmail(email: string, targetLabel: TargetLabel): string {
  return `Error: More than one account on ${targetLabel} has the email ${sanitizeInline(email)}. Give an email that matches exactly one account.`;
}

export function noFieldsToUpdate(): string {
  return 'Error: Give at least one field. Run: pnpm jcep contacts --help';
}
