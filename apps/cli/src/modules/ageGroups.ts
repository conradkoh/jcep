import {
  SETTINGS_READ_PERMISSION,
  SETTINGS_WRITE_PERMISSION,
} from '@workspace/backend/application/auth/permissions';

import {
  invalidPayload,
  readPayloadNullableString,
  readPayloadObject,
  readPayloadString,
  referenceModule,
  rejectUnknownPayloadKeys,
} from './referenceCommands';
import { detailLine, tableLines } from './referenceFormat';
import { sanitizeInline } from '../core/terminalSafe';

const CREATE_KEYS = ['reviewLabel', 'applicationDescriptionOverride'] as const;
const LIST_WIDTHS = [6, 22, 40] as const;

export const ageGroupsModule = referenceModule({
  resource: 'age-groups',
  name: 'age-groups',
  summary: 'List, show, create, update, and delete age groups.',
  title: 'Age Groups',
  noun: 'age group',
  nounPlural: 'age groups',
  readPermission: SETTINGS_READ_PERMISSION,
  writePermission: SETTINGS_WRITE_PERMISSION,
  bounded: true,
  parseCreate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    return {
      reviewLabel: readPayloadString(record, 'reviewLabel'),
      applicationDescriptionOverride: readPayloadNullableString(
        record,
        'applicationDescriptionOverride'
      ),
    };
  },
  parseUpdate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    const patch: { reviewLabel?: string; applicationDescriptionOverride?: string | null } = {};
    if ('reviewLabel' in record) patch.reviewLabel = readPayloadString(record, 'reviewLabel');
    if ('applicationDescriptionOverride' in record) {
      patch.applicationDescriptionOverride = readPayloadNullableString(
        record,
        'applicationDescriptionOverride'
      );
    }
    if (Object.keys(patch).length === 0) {
      throw invalidPayload('reviewLabel or applicationDescriptionOverride');
    }
    return patch;
  },
  formatList: (rows) =>
    tableLines(
      ['CODE', 'REVIEW LABEL', 'APPLICATION DESCRIPTION'],
      LIST_WIDTHS,
      rows.map((row) => [
        row.id,
        sanitizeInline(row.reviewLabel),
        sanitizeInline(row.applicationDescriptionOverride ?? row.reviewLabel),
      ])
    ),
  formatDetail: (row) => [
    detailLine('Code', row.id),
    detailLine('Review label', sanitizeInline(row.reviewLabel)),
    detailLine(
      'Application description',
      sanitizeInline(row.applicationDescriptionOverride ?? row.reviewLabel)
    ),
    detailLine('Revision', String(row.revision)),
  ],
});
