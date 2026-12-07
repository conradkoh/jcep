import { APPLICATIONS_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import {
  invalidPayload,
  readPayloadInteger,
  readPayloadObject,
  readPayloadString,
  referenceModule,
  rejectUnknownPayloadKeys,
} from './referenceCommands';
import { LIST_GAP, detailLine } from './referenceFormat';
import { formatUtcDate } from './utcDate';
import { usageBadFlagValue } from '../core/copy';
import { CliFailure } from '../core/failure';
import { fitColumn, sanitizeInline } from '../core/terminalSafe';

const BATCH_YEAR_PATTERN = /^\d{4}$/;
const ID_WIDTH = 10;
const MEMBER_WIDTH = 8;
const NAME_WIDTH = 24;
const BORN_WIDTH = 4;
const CREATE_KEYS = ['fullName', 'birthYear', 'batchYears'] as const;

function readBatchYears(record: Record<string, unknown>): number[] {
  const value = record.batchYears;
  if (
    !Array.isArray(value) ||
    value.some((year) => typeof year !== 'number' || !Number.isInteger(year))
  ) {
    throw invalidPayload('batchYears');
  }
  return value as number[];
}

export const programmeCandidatesModule = referenceModule({
  resource: 'programme-candidates',
  name: 'programme-candidates',
  summary: 'List, show, create, update, and delete candidates.',
  title: 'Candidates',
  noun: 'candidate',
  nounPlural: 'candidates',
  readPermission: APPLICATIONS_MANAGE_PERMISSION,
  writePermission: APPLICATIONS_MANAGE_PERMISSION,
  listFlags: [
    {
      name: '--batch',
      value: { placeholder: 'yyyy' },
      summary: 'Show one JCEP batch year only.',
    },
  ],
  listHelpLines: [
    'One page of 50 rows; continue with --cursor.',
    'Create allocates the candidate ID. After an unclear failure, run list before you retry.',
  ],
  serverAllocatedId: true,
  labelWriteResult: (row) => ('memberId' in row ? `${row.id} (${row.memberId ?? '-'})` : row.id),
  extraHelpLines: ['show, update and delete accept a candidate ID or a member ID.'],
  readListFilter: (input) => {
    const flag = input.flags.get('--batch');
    if (flag === undefined) return {};
    const value = typeof flag === 'string' ? flag : '';
    if (!BATCH_YEAR_PATTERN.test(value)) {
      throw new CliFailure(
        'USAGE_INVALID_ARGUMENT',
        usageBadFlagValue(
          '--batch',
          'Use a four-digit year, for example 2027.',
          'programme-candidates'
        )
      );
    }
    return { batchYear: Number(value) };
  },
  parseCreate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    return {
      fullName: readPayloadString(record, 'fullName'),
      birthYear: readPayloadInteger(record, 'birthYear'),
      batchYears: readBatchYears(record),
    };
  },
  // fallow-ignore-next-line complexity
  parseUpdate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    const patch: { fullName?: string; birthYear?: number; batchYears?: number[] } = {};
    if ('fullName' in record) patch.fullName = readPayloadString(record, 'fullName');
    if ('birthYear' in record) patch.birthYear = readPayloadInteger(record, 'birthYear');
    if ('batchYears' in record) patch.batchYears = readBatchYears(record);
    if (Object.keys(patch).length === 0) throw invalidPayload('fullName, birthYear or batchYears');
    return patch;
  },
  formatList: (rows) => [
    [
      'ID'.padEnd(ID_WIDTH),
      'MEMBER'.padEnd(MEMBER_WIDTH),
      'NAME'.padEnd(NAME_WIDTH),
      'BORN'.padEnd(BORN_WIDTH),
      'BATCHES',
    ]
      .join(LIST_GAP)
      .trimEnd(),
    ...rows.map((row) =>
      [
        row.id.padEnd(ID_WIDTH),
        (row.memberId ?? '-').padEnd(MEMBER_WIDTH),
        fitColumn(sanitizeInline(row.fullName), NAME_WIDTH).padEnd(NAME_WIDTH),
        String(row.birthYear).padEnd(BORN_WIDTH),
        row.batchYears.join(','),
      ]
        .join(LIST_GAP)
        .trimEnd()
    ),
  ],
  formatDetail: (row) => [
    detailLine('ID', row.id),
    detailLine('Member ID', row.memberId ?? '-'),
    detailLine('Full name', sanitizeInline(row.fullName)),
    detailLine('Birth year', String(row.birthYear)),
    detailLine('Batches', row.batchYears.join(', ')),
    detailLine('Revision', String(row.revision)),
    ...(row.endedBatches ?? []).map((period) =>
      detailLine(
        `Ended ${period.batchYear}`,
        `${formatUtcDate(period.startedAt)} to ${formatUtcDate(period.endedAt)}`
      )
    ),
  ],
});
