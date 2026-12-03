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

const CREATE_KEYS = ['version'] as const;

export const appVersionModule = referenceModule({
  resource: 'app-version',
  name: 'app-version',
  summary: 'List, show, create, update, and delete the version.',
  title: 'App Version',
  noun: 'version',
  nounPlural: 'versions',
  readPermission: SETTINGS_READ_PERMISSION,
  writePermission: SETTINGS_WRITE_PERMISSION,
  bounded: true,
  parseCreate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    return { version: readPayloadString(record, 'version') };
  },
  parseUpdate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    if (!('version' in record)) throw invalidPayload('version');
    return { version: readPayloadString(record, 'version') };
  },
  formatList: (rows) =>
    tableLines(
      ['KEY', 'VERSION'],
      [10, 16],
      rows.map((row) => [row.id, sanitizeInline(row.version)])
    ),
  formatDetail: (row) => [
    detailLine('Key', row.id),
    detailLine('Version', sanitizeInline(row.version)),
    detailLine('Revision', String(row.revision)),
  ],
});
