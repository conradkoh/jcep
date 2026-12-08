import type { ContactRecord } from '../types';
import { formatRole, formatRotationPeriod } from './format';
import { activeBatchYears } from './tags';

/** One row of the field comparison. */
export interface MergeComparisonRow {
  label: string;
  source: string;
  survivor: string;
  result: string;
}

const STAGE_RANK = [
  'contact_only',
  'applicant',
  'candidate',
  'junior_commander',
  'commander',
] as const;

/** `•••• 1234` from a stored display value; the comparison never shows a full phone. */
function maskedPhone(value: string | null): string {
  if (value === null) return '—';
  const digits = value.replace(/\D/g, '');
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : '—';
}

function stageLabel(record: ContactRecord): string {
  return record.stage.replace(/_/g, ' ').toUpperCase();
}

function accountLabel(record: ContactRecord): string {
  return record.account === null ? 'Not linked' : 'Linked';
}

function roleLabels(record: ContactRecord): string {
  if (record.roles.length === 0) return '—';
  return record.roles.map((row) => formatRole(row.role)).join(', ');
}

/** `2027, 2028` from the record tags, or an em dash. */
function tagLabels(record: ContactRecord): string {
  const years = activeBatchYears(record.tags);
  return years.length === 0 ? '—' : years.join(', ');
}

/**
 * The blocks the server refuses. The client shows them and disables the button, so an admin
 * never types a member ID before learning the pair cannot merge.
 */
export function findMergeConflicts(source: ContactRecord, survivor: ContactRecord): string[] {
  const conflicts: string[] = [];
  if (
    source.account !== null &&
    survivor.account !== null &&
    source.account.userId !== survivor.account.userId
  ) {
    conflicts.push('Both contacts have different linked accounts.');
  }
  const survivorRotations = new Set(survivor.rotations.map((row) => row.rotationId));
  for (const rotation of source.rotations) {
    if (survivorRotations.has(rotation.rotationId)) {
      conflicts.push(
        `Both contacts are on ${formatRotationPeriod(rotation.rotationYear, rotation.rotationSlot)}.`
      );
    }
  }
  const survivorForms = new Set(survivor.reviewForms.map((row) => row.formId));
  for (const form of source.reviewForms) {
    if (survivorForms.has(form.formId)) {
      conflicts.push(
        `Both contacts are on the review form for ${formatRotationPeriod(form.rotationYear, form.rotationNumber)}.`
      );
    }
  }
  return conflicts;
}

/** The comparison the dialog shows: retired contact on the left, kept contact on the right. */
export function buildMergeComparison(
  source: ContactRecord,
  survivor: ContactRecord
): MergeComparisonRow[] {
  const higherStage =
    STAGE_RANK.indexOf(source.stage) > STAGE_RANK.indexOf(survivor.stage)
      ? stageLabel(source)
      : stageLabel(survivor);
  return [
    {
      label: 'Name',
      source: source.displayName,
      survivor: survivor.displayName,
      result: 'Survivor',
    },
    {
      label: 'Phone',
      source: maskedPhone(source.phoneDisplay),
      survivor: maskedPhone(survivor.phoneDisplay),
      result: 'Survivor',
    },
    {
      label: 'Email',
      source: source.email ?? '—',
      survivor: survivor.email ?? '—',
      result: 'Survivor',
    },
    {
      label: 'Stage',
      source: stageLabel(source),
      survivor: stageLabel(survivor),
      result: higherStage,
    },
    { label: 'Roles', source: roleLabels(source), survivor: roleLabels(survivor), result: 'Union' },
    {
      label: 'Account',
      source: accountLabel(source),
      survivor: accountLabel(survivor),
      result: survivor.account === null ? 'None' : 'Survivor',
    },
    {
      label: 'Applications',
      source: String(source.applications.length),
      survivor: String(survivor.applications.length),
      result: `${source.applications.length} moved`,
    },
    {
      label: 'Rotations',
      source: String(source.rotations.length),
      survivor: String(survivor.rotations.length),
      result: `${source.rotations.length} moved`,
    },
    {
      label: 'Review forms',
      source: String(source.reviewForms.length),
      survivor: String(survivor.reviewForms.length),
      result: `${source.reviewForms.length} moved`,
    },
    {
      label: 'Tags',
      source: tagLabels(source),
      survivor: tagLabels(survivor),
      result: 'Union',
    },
    {
      label: 'Member ID',
      source: source.memberId,
      survivor: survivor.memberId,
      result: survivor.memberId,
    },
  ];
}
