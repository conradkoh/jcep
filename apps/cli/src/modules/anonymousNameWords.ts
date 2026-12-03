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

const CREATE_KEYS = ['word'] as const;

export const anonymousNameWordsModule = referenceModule({
  resource: 'anonymous-name-words',
  name: 'anonymous-name-words',
  summary: 'List, show, create, update, and delete words.',
  title: 'Anonymous Name Words',
  noun: 'word',
  nounPlural: 'words',
  readPermission: SETTINGS_READ_PERMISSION,
  writePermission: SETTINGS_WRITE_PERMISSION,
  parseCreate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    return { word: readPayloadString(record, 'word') };
  },
  parseUpdate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    if (!('word' in record)) throw invalidPayload('word');
    return { word: readPayloadString(record, 'word') };
  },
  formatList: (rows) =>
    tableLines(
      ['KEY', 'KIND', 'WORD'],
      [16, 10, 24],
      rows.map((row) => [row.id, row.kind, sanitizeInline(row.word)])
    ),
  formatDetail: (row) => [
    detailLine('Key', row.id),
    detailLine('Kind', row.kind),
    detailLine('Word', sanitizeInline(row.word)),
    detailLine('Revision', String(row.revision)),
  ],
});
