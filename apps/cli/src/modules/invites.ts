import { INVITES_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { referenceModule } from './referenceCommands';
import { detailLine, tableLines } from './referenceFormat';
import { formatUtcDateTime } from './utcDate';

export const invitesModule = referenceModule({
  resource: 'invites',
  name: 'invites',
  summary: 'List and show invites without codes or people.',
  title: 'Invites',
  noun: 'invite',
  nounPlural: 'invites',
  readPermission: INVITES_MANAGE_PERMISSION,
  formatList: (rows) =>
    tableLines(
      ['ID', 'CREATED', 'EXPIRES', 'STATUS'],
      [28, 16, 16, 10],
      rows.map((row) => [
        row.id,
        formatUtcDateTime(row.createdAt),
        row.expiresAt === null ? 'never' : formatUtcDateTime(row.expiresAt),
        row.status,
      ])
    ),
  formatDetail: (row) => [
    detailLine('ID', row.id),
    detailLine('Created', formatUtcDateTime(row.createdAt)),
    detailLine('Expires', row.expiresAt === null ? 'never' : formatUtcDateTime(row.expiresAt)),
    detailLine('Status', row.status),
  ],
});
