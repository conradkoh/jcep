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

const CREATE_KEYS = ['url', 'title', 'description'] as const;

export const programmeScheduleModule = referenceModule({
  resource: 'programme-schedule',
  name: 'programme-schedule',
  summary: 'List, show, create, update, and delete the schedule.',
  title: 'Programme Schedule',
  noun: 'schedule',
  nounPlural: 'schedules',
  readPermission: SETTINGS_READ_PERMISSION,
  writePermission: SETTINGS_WRITE_PERMISSION,
  bounded: true,
  parseCreate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    return {
      url: readPayloadString(record, 'url'),
      title: readPayloadString(record, 'title'),
      description: readPayloadString(record, 'description'),
    };
  },
  parseUpdate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    const patch: { url?: string; title?: string; description?: string } = {};
    for (const key of CREATE_KEYS) {
      if (key in record) patch[key] = readPayloadString(record, key);
    }
    if (Object.keys(patch).length === 0) throw invalidPayload('url, title or description');
    return patch;
  },
  formatList: (rows) =>
    tableLines(
      ['KEY', 'TITLE', 'URL'],
      [10, 28, 60],
      rows.map((row) => [row.id, sanitizeInline(row.title), sanitizeInline(row.url)])
    ),
  formatDetail: (row) => [
    detailLine('Key', row.id),
    detailLine('URL', sanitizeInline(row.url)),
    detailLine('Title', sanitizeInline(row.title)),
    detailLine('Description', sanitizeInline(row.description)),
    detailLine('Revision', String(row.revision)),
  ],
});
