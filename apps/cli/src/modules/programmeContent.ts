import {
  SETTINGS_READ_PERMISSION,
  SETTINGS_WRITE_PERMISSION,
} from '@workspace/backend/application/auth/permissions';
import type { ProgrammeApplicationCopy } from '@workspace/backend/application/referenceOperatorContracts';

import {
  invalidPayload,
  readPayloadObject,
  readPayloadString,
  referenceModule,
  rejectUnknownPayloadKeys,
} from './referenceCommands';
import { detailLine, tableLines } from './referenceFormat';
import { sanitizeInline } from '../core/terminalSafe';

const CREATE_KEYS = ['heading', 'motto', 'pledge', 'code', 'acknowledgement'] as const;

type CopyKey = (typeof CREATE_KEYS)[number];

const FIELD_READERS: {
  [K in CopyKey]: (record: Record<string, unknown>) => ProgrammeApplicationCopy[K];
} = {
  heading: (record) => readPayloadString(record, 'heading'),
  motto: (record) => readMotto(record),
  pledge: (record) => readPledge(record),
  code: (record) => readCode(record),
  acknowledgement: (record) => readPayloadString(record, 'acknowledgement'),
};

function readMotto(record: Record<string, unknown>) {
  const body = readPayloadObject(record.motto);
  rejectUnknownPayloadKeys(body, ['title', 'emphasis', 'body']);
  return {
    title: readPayloadString(body, 'title'),
    emphasis: readPayloadString(body, 'emphasis'),
    body: readPayloadString(body, 'body'),
  };
}

function readPledge(record: Record<string, unknown>) {
  const body = readPayloadObject(record.pledge);
  rejectUnknownPayloadKeys(body, ['title', 'body']);
  return {
    title: readPayloadString(body, 'title'),
    body: readPayloadString(body, 'body'),
  };
}

function readCode(record: Record<string, unknown>) {
  const body = readPayloadObject(record.code);
  rejectUnknownPayloadKeys(body, ['title', 'entries']);
  const entries = body.entries;
  if (!Array.isArray(entries)) throw invalidPayload('code.entries');
  return {
    title: readPayloadString(body, 'title'),
    entries: entries.map((entry) => {
      const item = readPayloadObject(entry);
      rejectUnknownPayloadKeys(item, ['label', 'body']);
      return { label: readPayloadString(item, 'label'), body: readPayloadString(item, 'body') };
    }),
  };
}

export const programmeContentModule = referenceModule({
  resource: 'programme-content',
  name: 'programme-content',
  summary: 'Read, create, update, publish, and delete content revisions.',
  title: 'Programme content',
  noun: 'content revision',
  nounPlural: 'content revisions',
  readPermission: SETTINGS_READ_PERMISSION,
  writePermission: SETTINGS_WRITE_PERMISSION,
  publishable: true,
  listFlags: [{ name: '--drafts', summary: 'List draft revisions instead of published ones.' }],
  listHelpLines: ['Published lists newest first; drafts need --drafts.'],
  readListFilter: (input) => (input.flags.has('--drafts') ? { drafts: true } : {}),
  parseCreate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    return {
      heading: readPayloadString(record, 'heading'),
      motto: readMotto(record),
      pledge: readPledge(record),
      code: readCode(record),
      acknowledgement: readPayloadString(record, 'acknowledgement'),
    } satisfies ProgrammeApplicationCopy;
  },
  parseUpdate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    const patch: Partial<ProgrammeApplicationCopy> = {};
    for (const key of CREATE_KEYS) {
      if (key in record) {
        (patch as Record<string, unknown>)[key] = FIELD_READERS[key](record);
      }
    }
    if (Object.keys(patch).length === 0) throw invalidPayload(CREATE_KEYS.join(' or '));
    return patch;
  },
  formatList: (rows) =>
    tableLines(
      ['ID', 'STATE', 'REV', 'HEADING'],
      [8, 10, 4, 40],
      rows.map((row) => [
        row.id,
        row.state,
        String(row.revision),
        sanitizeInline(row.content.heading),
      ])
    ),
  formatDetail: (row) => [
    detailLine('Generation', row.id),
    detailLine('State', row.state),
    detailLine('Revision', String(row.revision)),
    detailLine('Heading', sanitizeInline(row.content.heading)),
    detailLine('Motto', sanitizeInline(row.content.motto.title)),
    detailLine('Motto emphasis', sanitizeInline(row.content.motto.emphasis)),
    detailLine('Motto body', sanitizeInline(row.content.motto.body)),
    detailLine('Pledge', sanitizeInline(row.content.pledge.title)),
    detailLine('Pledge body', sanitizeInline(row.content.pledge.body)),
    detailLine('Code', sanitizeInline(row.content.code.title)),
    ...row.content.code.entries.map((entry) =>
      detailLine(sanitizeInline(entry.label), sanitizeInline(entry.body))
    ),
    detailLine('Acknowledgement', sanitizeInline(row.content.acknowledgement)),
  ],
});
