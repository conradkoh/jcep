import {
  SETTINGS_READ_PERMISSION,
  SETTINGS_WRITE_PERMISSION,
} from '@workspace/backend/application/auth/permissions';
import { isSignupMethod } from '@workspace/backend/config/signupMethods';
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
    return { allowedMethods: readMethods(record) };
  },
  parseUpdate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    if (!('allowedMethods' in record)) throw invalidPayload('allowedMethods');
    return { allowedMethods: readMethods(record) };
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

/** Only the two supported tokens; anything else is a bad input file, never a server round trip. */
function readMethods(record: Record<string, unknown>): SignupMethod[] {
  const raw = readPayloadStringArray(record, 'allowedMethods');
  const methods = raw.filter(isSignupMethod);
  if (methods.length !== raw.length) throw invalidPayload('allowedMethods');
  return methods;
}
