import { REVIEWS_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';
import type { Questions } from '@workspace/backend/application/referenceOperatorContracts';

import {
  invalidPayload,
  readPayloadObject,
  readPayloadString,
  referenceModule,
  rejectUnknownPayloadKeys,
} from './referenceCommands';
import { detailLine, tableLines } from './referenceFormat';
import { sanitizeInline } from '../core/terminalSafe';

const SECTION_KEYS = ['buddyEvaluation', 'jcReflection', 'jcFeedback'] as const;
const BUDDY_KEYS = [
  'tasksParticipated',
  'strengths',
  'areasForImprovement',
  'wordsOfEncouragement',
] as const;
const REFLECTION_KEYS = [
  'activitiesParticipated',
  'learningsFromJCEP',
  'whatToDoDifferently',
  'goalsForNextRotation',
] as const;
const FEEDBACK_KEYS = ['gratitudeToBuddy', 'programFeedback'] as const;

type SectionKey = (typeof SECTION_KEYS)[number];
type SectionSpec = {
  buddyEvaluation: typeof BUDDY_KEYS;
  jcReflection: typeof REFLECTION_KEYS;
  jcFeedback: typeof FEEDBACK_KEYS;
};
const SECTION_FIELDS: SectionSpec = {
  buddyEvaluation: BUDDY_KEYS,
  jcReflection: REFLECTION_KEYS,
  jcFeedback: FEEDBACK_KEYS,
};

function readSection<K extends SectionKey>(
  record: Record<string, unknown>,
  section: K
): Record<(typeof SECTION_FIELDS)[K][number], string> {
  const body = readPayloadObject(record[section]);
  rejectUnknownPayloadKeys(body, SECTION_FIELDS[section]);
  const value: Record<string, string> = {};
  for (const field of SECTION_FIELDS[section]) value[field] = readPayloadString(body, field);
  return value as Record<(typeof SECTION_FIELDS)[K][number], string>;
}

export const reviewQuestionsModule = referenceModule({
  resource: 'review-questions',
  name: 'review-questions',
  summary: 'Read, create, update, publish, and delete question banks.',
  title: 'Review question banks',
  noun: 'review question bank',
  nounPlural: 'review question banks',
  readPermission: REVIEWS_MANAGE_PERMISSION,
  writePermission: REVIEWS_MANAGE_PERMISSION,
  publishable: true,
  listFlags: [{ name: '--drafts', summary: 'List draft revisions instead of published ones.' }],
  listHelpLines: ['Published lists newest first; drafts need --drafts.'],
  readListFilter: (input) => (input.flags.has('--drafts') ? { drafts: true } : {}),
  parseCreate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, SECTION_KEYS);
    return {
      buddyEvaluation: readSection(record, 'buddyEvaluation'),
      jcReflection: readSection(record, 'jcReflection'),
      jcFeedback: readSection(record, 'jcFeedback'),
    } satisfies Questions;
  },
  parseUpdate: (payload) => {
    const record = readPayloadObject(payload);
    rejectUnknownPayloadKeys(record, SECTION_KEYS);
    const patch: Partial<Questions> = {};
    for (const section of SECTION_KEYS) {
      if (section in record) patch[section] = readSection(record, section);
    }
    if (Object.keys(patch).length === 0) throw invalidPayload(SECTION_KEYS.join(' or '));
    return patch;
  },
  formatList: (rows) =>
    tableLines(
      ['ID', 'STATE', 'REV', 'PROMPTS'],
      [8, 10, 4, 40],
      rows.map((row) => [
        row.id,
        row.state,
        String(row.revision),
        String(countPrompts(row.content)),
      ])
    ),
  formatDetail: (row) => [
    detailLine('ID', row.id),
    detailLine('Schema version', String(row.schemaVersion)),
    detailLine('Generation', String(row.generation)),
    detailLine('State', row.state),
    detailLine('Revision', String(row.revision)),
    detailLine('Buddy tasks', sanitizeInline(row.content.buddyEvaluation.tasksParticipated)),
    detailLine('Buddy strengths', sanitizeInline(row.content.buddyEvaluation.strengths)),
    detailLine('Buddy improve', sanitizeInline(row.content.buddyEvaluation.areasForImprovement)),
    detailLine('Buddy encourage', sanitizeInline(row.content.buddyEvaluation.wordsOfEncouragement)),
    detailLine('JC activities', sanitizeInline(row.content.jcReflection.activitiesParticipated)),
    detailLine('JC learnings', sanitizeInline(row.content.jcReflection.learningsFromJCEP)),
    detailLine('JC differently', sanitizeInline(row.content.jcReflection.whatToDoDifferently)),
    detailLine('JC goals', sanitizeInline(row.content.jcReflection.goalsForNextRotation)),
    detailLine('JC gratitude', sanitizeInline(row.content.jcFeedback.gratitudeToBuddy)),
    detailLine('JC programme', sanitizeInline(row.content.jcFeedback.programFeedback)),
  ],
});

function countPrompts(content: Questions): number {
  return (
    Object.keys(content.buddyEvaluation).length +
    Object.keys(content.jcReflection).length +
    Object.keys(content.jcFeedback).length
  );
}
