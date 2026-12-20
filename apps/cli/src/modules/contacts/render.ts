import { listEmpty } from './copy';
import { fitColumn, sanitizeInline } from '../../core/terminalSafe';
import type { TargetLabel } from '../../core/types';
import type { ContactDetail, ContactRow, TagView } from '../../ports/JcepBackend';
import { detailLine, tableLines } from '../referenceFormat';
import { formatUtcDate } from '../utcDate';

const MEMBER_WIDTH = 8;
const NAME_WIDTH = 28;
const STAGE_WIDTH = 18;
const STATUS_WIDTH = 9;
const PHONE_WIDTH = 10;
const HEADINGS = ['MEMBER', 'NAME', 'STAGE', 'STATUS', 'PHONE'];
const WIDTHS = [MEMBER_WIDTH, NAME_WIDTH, STAGE_WIDTH, STATUS_WIDTH, PHONE_WIDTH];
/** The list shows the last four digits only. */
const MASKED_PHONE_PREFIX = '••••';
const ABSENT = '-';

export function renderList(rows: readonly ContactRow[], target: TargetLabel): string[] {
  if (rows.length === 0) return [listEmpty(target)];
  return tableLines(
    HEADINGS,
    WIDTHS,
    rows.map((row) => [
      row.memberId,
      fitColumn(sanitizeInline(row.displayName), NAME_WIDTH),
      row.stage,
      row.status,
      maskedPhone(row.phoneLast4),
    ])
  );
}

function maskedPhone(last4: string | null): string {
  return last4 === null ? ABSENT : `${MASKED_PHONE_PREFIX}${last4}`;
}

/** Active tags as `ns:value`, ascending; `-` when none. */
function activeTags(tags: readonly TagView[]): string {
  const active = tags
    .filter((tag) => tag.endedAt === null)
    .map((tag) => `${tag.namespace}:${tag.value}`)
    .sort();
  return active.length === 0 ? ABSENT : active.join(', ');
}

/** The person record. This is the only place the module prints a full phone or an email. */
export function renderDetail(detail: ContactDetail): string[] {
  return [
    detailLine('Member ID', detail.memberId),
    detailLine('Contact ID', detail.contactId),
    detailLine('Name', sanitizeInline(detail.displayName)),
    detailLine('Stage', detail.stage),
    detailLine('Status', detail.status),
    detailLine('Phone', orAbsent(detail.phone)),
    detailLine('Email', orAbsent(detail.email)),
    detailLine('Birth year', detail.birthYear === null ? ABSENT : String(detail.birthYear)),
    detailLine('Merged into', detail.mergedIntoMemberId ?? ABSENT),
    detailLine('Account', accountLabel(detail.account)),
    detailLine('Tags', activeTags(detail.tags)),
    detailLine('Legacy candidate ID', detail.legacyCandidateId ?? ABSENT),
    ...roleLines(detail.roles),
  ];
}

function orAbsent(value: string | null): string {
  return value === null ? ABSENT : sanitizeInline(value);
}

function accountLabel(account: { name: string; email: string | null } | null): string {
  if (account === null) return ABSENT;
  const name = sanitizeInline(account.name);
  return account.email === null ? name : `${name} (${sanitizeInline(account.email)})`;
}

function roleLines(roles: ContactDetail['roles']): string[] {
  return roles.map((role) => {
    const end = role.endedAt === null ? 'current' : formatUtcDate(role.endedAt);
    return detailLine('Role', `${role.role} from ${formatUtcDate(role.startedAt)} to ${end}`);
  });
}
