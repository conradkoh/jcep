import { fitColumn, sanitizeInline } from '../../core/terminalSafe';
import type { TargetLabel } from '../../core/types';
import type { CandidateRow, CandidateWriteResult } from '../../ports/JcepBackend';
import { detailLine, tableLines } from '../referenceFormat';

const MEMBER_WIDTH = 8;
const NAME_WIDTH = 28;
const BORN_WIDTH = 4;
const HEADINGS = ['MEMBER', 'NAME', 'BORN', 'BATCHES'];
const WIDTHS = [MEMBER_WIDTH, NAME_WIDTH, BORN_WIDTH, 24];
const ABSENT = '-';

export function renderCandidateList(rows: readonly CandidateRow[], target: TargetLabel): string[] {
  if (rows.length === 0) return [`No candidates match on ${target}.`];
  return tableLines(
    HEADINGS,
    WIDTHS,
    rows.map((row) => [
      row.memberId,
      fitColumn(sanitizeInline(row.fullName), NAME_WIDTH),
      row.birthYear === null ? ABSENT : String(row.birthYear),
      row.batchYears.join(','),
    ])
  );
}

export function renderCandidateDetail(row: CandidateWriteResult): string[] {
  return [
    detailLine('Member ID', row.memberId),
    detailLine('Full name', sanitizeInline(row.fullName)),
    detailLine('Birth year', row.birthYear === null ? ABSENT : String(row.birthYear)),
    detailLine('Batch years', row.batchYears.length === 0 ? ABSENT : row.batchYears.join(', ')),
    ...row.possibleDuplicates.map((duplicate) =>
      detailLine(
        'Duplicate hint',
        `${sanitizeInline(duplicate.memberId)} (${duplicate.reasons.join(', ')})`
      )
    ),
  ];
}
