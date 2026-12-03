import {
  SETTINGS_READ_PERMISSION,
  SETTINGS_WRITE_PERMISSION,
} from '@workspace/backend/application/auth/permissions';

import {
  invalidPayload,
  readPayloadObject,
  readPayloadString,
  referenceModule,
  rejectUnknownPayloadKeys,
} from './referenceCommands';
import { detailLine, tableLines } from './referenceFormat';
import { sanitizeInline } from '../core/terminalSafe';

const CREATE_KEYS = ['label'] as const;

export const directoryLabelsModule = referenceModule({
  resource: 'directory-labels',
  name: 'directory-labels',
  summary: 'List, show, create, update, and delete labels.',
  title: 'Directory Labels',
  noun: 'directory label',
  nounPlural: 'directory labels',
  readPermission: SETTINGS_READ_PERMISSION,
  writePermission: SETTINGS_WRITE_PERMISSION,
  bounded: true,
  parseCreate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    return { label: readPayloadString(record, 'label') };
  },
  parseUpdate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    if (!('label' in record)) throw invalidPayload('label');
    return { label: readPayloadString(record, 'label') };
  },
  formatList: (rows) =>
    tableLines(
      ['KEY', 'LABEL'],
      [18, 24],
      rows.map((row) => [row.id, sanitizeInline(row.label)])
    ),
  formatDetail: (row) => [
    detailLine('Key', row.id),
    detailLine('Label', sanitizeInline(row.label)),
    detailLine('Revision', String(row.revision)),
  ],
});
