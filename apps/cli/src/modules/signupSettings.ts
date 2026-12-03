import {
  SETTINGS_READ_PERMISSION,
  SETTINGS_WRITE_PERMISSION,
} from '@workspace/backend/application/auth/permissions';
import type { SignupMethod } from '@workspace/backend/config/signupMethods';

import {
  invalidPayload,
  readPayloadObject,
  readPayloadStringArray,
  referenceModule,
  rejectUnknownPayloadKeys,
} from './referenceCommands';
import { detailLine, tableLines } from './referenceFormat';

const CREATE_KEYS = ['allowedMethods'] as const;

export const signupSettingsModule = referenceModule({
  resource: 'signup-settings',
  name: 'signup-settings',
  summary: 'List, show, create, update, and delete signup policy.',
  title: 'Signup Settings',
  noun: 'signup settings',
  nounPlural: 'signup settings',
  readPermission: SETTINGS_READ_PERMISSION,
  writePermission: SETTINGS_WRITE_PERMISSION,
  bounded: true,
  parseCreate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    return { allowedMethods: readPayloadStringArray(record, 'allowedMethods') as SignupMethod[] };
  },
  parseUpdate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    if (!('allowedMethods' in record)) throw invalidPayload('allowedMethods');
    return { allowedMethods: readPayloadStringArray(record, 'allowedMethods') as SignupMethod[] };
  },
  formatList: (rows) =>
    tableLines(
      ['KEY', 'ALLOWED METHODS'],
      [10, 24],
      rows.map((row) => [row.id, row.allowedMethods.join(', ') || 'none'])
    ),
  formatDetail: (row) => [
    detailLine('Key', row.id),
    detailLine('Allowed methods', row.allowedMethods.join(', ') || 'none'),
    detailLine('Revision', String(row.revision)),
  ],
});
