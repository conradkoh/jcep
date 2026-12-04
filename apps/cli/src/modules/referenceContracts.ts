import { SETTINGS_READ_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { referenceModule } from './referenceCommands';
import { detailLine, tableLines } from './referenceFormat';
import { sanitizeInline } from '../core/terminalSafe';

export const referenceContractsModule = referenceModule({
  resource: 'reference-contracts',
  name: 'reference-contracts',
  summary: 'List and show the shipped code contracts.',
  title: 'Reference contracts',
  noun: 'reference contract',
  nounPlural: 'reference contracts',
  readPermission: SETTINGS_READ_PERMISSION,
  bounded: true,
  formatList: (rows) =>
    tableLines(
      ['ID', 'TITLE'],
      [22, 40],
      rows.map((row) => [row.id, sanitizeInline(row.title)])
    ),
  formatDetail: (row) => [
    detailLine('ID', row.id),
    detailLine('Title', sanitizeInline(row.title)),
    detailLine('Value', sanitizeInline(JSON.stringify(row.value))),
  ],
});
