import { reviewStatuses, type ReviewStatus } from '@workspace/backend/application/review/contract';

import type { ContactRole } from '../types';

/** `12` becomes `M00012`; the backend already formats stored IDs. */
export function formatMemberId(serial: number): string {
  return `M${String(serial).padStart(5, '0')}`;
}

const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

/** The last four digits of a typed phone number, or null. Never returns the full number. */
export function phoneLast4(value: string): string | null {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

/** `6 Dec 2026`. */
export function formatDate(timestamp: number): string {
  return DATE_FORMAT.format(new Date(timestamp)).replace(/^0/, '');
}

/** `6 Dec 2026, 14:32`. */
export function formatDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return `${formatDate(timestamp)}, ${time}`;
}

/** `2026 · Rotation 2`. */
export function formatRotationPeriod(year: number, slot: number): string {
  return `${year} · Rotation ${slot}`;
}

const ROLE_LABELS: Record<ContactRole, string> = {
  applicant: 'Applicant',
  candidate: 'Candidate',
  junior_commander: 'Junior Commander',
  commander: 'Commander',
};

export function formatRole(role: ContactRole): string {
  return ROLE_LABELS[role];
}

const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = Object.fromEntries(
  reviewStatuses.map((status) => [status.code, status.label])
) as Record<ReviewStatus, string>;

/** `Submitted`. The one review-status vocabulary on every surface. */
export function formatReviewStatus(status: ReviewStatus): string {
  return REVIEW_STATUS_LABELS[status];
}

const AUDIT_ACTIONS: Record<string, string> = {
  create: 'Contact created',
  update: 'Contact updated',
  archive: 'Contact archived',
  unarchive: 'Contact unarchived',
  role_add: 'Role added',
  role_end: 'Role ended',
  link_account: 'Account linked',
  unlink_account: 'Account unlinked',
  merge: 'Contact merged',
  unmerge: 'Merge undone',
  link_application: 'Application linked',
  link_participant: 'Rotation linked',
  end_participant: 'Rotation ended',
  link_review_form: 'Review form linked',
  candidate_sync: 'Candidate record updated',
  tag_add: 'Tag added',
  tag_remove: 'Tag removed',
  duplicate_dismiss: 'Duplicate hint dismissed',
};

export function formatAuditAction(action: string): string {
  return AUDIT_ACTIONS[action] ?? action;
}

const AUDIT_FIELDS: Record<string, string> = {
  displayName: 'Name',
  phone: 'Phone',
  email: 'Email',
  birthYear: 'Birth year',
  status: 'Status',
  role: 'Role',
  tag: 'Tag',
  userId: 'Account',
  duplicate: 'Duplicate hint',
};

export function formatAuditField(field: string): string {
  return AUDIT_FIELDS[field] ?? field;
}

/** An audit value; `null` renders an em dash. */
export function formatChange(value: string | number | boolean | null): string {
  if (value === null) return '—';
  return String(value);
}

/** `[2026, 2025, 2024, 2023, 2022]`. One year list for the filters and the queue. */
export function recentYears(count: number, now: number = Date.now()): number[] {
  const currentYear = new Date(now).getFullYear();
  return Array.from({ length: count }, (_, index) => currentYear - index);
}
