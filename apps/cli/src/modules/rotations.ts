import { ROTATIONS_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { referenceModule } from './referenceCommands';
import { detailLine, tableLines } from './referenceFormat';
import { formatUtcDate, formatUtcDateTime } from './utcDate';
import { usageBadFlagValue } from '../core/copy';
import { CliFailure } from '../core/failure';
import { sanitizeInline } from '../core/terminalSafe';

const YEAR_PATTERN = /^\d{4}$/;

export const rotationsModule = referenceModule({
  resource: 'rotations',
  name: 'rotations',
  summary: 'List and show rotations.',
  title: 'Rotations',
  noun: 'rotation',
  nounPlural: 'rotations',
  readPermission: ROTATIONS_MANAGE_PERMISSION,
  listFlags: [
    { name: '--year', value: { placeholder: 'yyyy' }, summary: 'Only rotations in this year.' },
  ],
  readListFilter: (input) => {
    const flag = input.flags.get('--year');
    if (flag === undefined) return {};
    const value = typeof flag === 'string' ? flag : '';
    if (!YEAR_PATTERN.test(value)) {
      throw new CliFailure(
        'USAGE_INVALID_ARGUMENT',
        usageBadFlagValue('--year', 'Use a four-digit year, for example 2025.', 'rotations')
      );
    }
    return { year: Number(value) };
  },
  formatList: (rows) =>
    tableLines(
      ['YEAR', 'SLOT', 'EVALUATION DATE', 'LABEL'],
      [6, 4, 16, 30],
      rows.map((row) => [
        String(row.year),
        String(row.slot),
        formatUtcDate(row.evaluationDate),
        row.label === null ? '' : sanitizeInline(row.label),
      ])
    ),
  formatDetail: (row) => [
    detailLine('ID', row.id),
    detailLine('Year', String(row.year)),
    detailLine('Slot', String(row.slot)),
    detailLine('Evaluation date', formatUtcDateTime(row.evaluationDate)),
    detailLine('Label', row.label === null ? '' : sanitizeInline(row.label)),
  ],
});
