import {
  REVIEWS_MANAGE_PERMISSION,
  ROTATIONS_MANAGE_PERMISSION,
} from '@workspace/backend/application/auth/permissions';

import {
  CONVEX_ID_MAX_LENGTH,
  cancelledOperatorWrite,
  flagValue,
  mapOptional,
  operatorRead,
  operatorWrite,
  parseAgeGroup,
  parseOperatorDate,
  readYearFlag,
  requiredText,
  requireDocumentId,
  requireText,
} from './operatorCommands';
import { detailLine, tableLines } from './referenceFormat';
import { formatUtcDateTime } from './utcDate';
import { usageBadFlagValue } from '../core/copy';
import { CliFailure } from '../core/failure';
import type {
  CommandContext,
  CommandInput,
  CommandResult,
  CommandSpec,
  FlagSpec,
  ModuleSpec,
} from '../core/registry';
import { sanitizeInline } from '../core/terminalSafe';
import type { AgeGroup, ReviewFormRow, ReviewFormStatus } from '../ports/JcepBackend';

const MODULE = 'review-forms';
const ROTATION_NUMBER_PATTERN = /^[1-4]$/;
const STATUSES: readonly ReviewFormStatus[] = [
  'not_started',
  'in_progress',
  'complete',
  'submitted',
];

const MISSING_FORM_COPY =
  'Error: No review form with that ID on the target. Check the ID and the target.';
const MISSING_FORM_OR_PARTICIPANT_COPY =
  'Error: The form or participant was not found on the target. Check the IDs and the target.';
const MISSING_FORM_OR_CONTACT_COPY =
  'Error: The review form or contact was not found on the target. Check the IDs and the target.';
const DESTINATION_HAS_FORM_COPY = 'Error: The participant already has an active review form.';
const LIVE_LINK_COPY =
  'Error: The form is linked to another live participant. Remove that participant from its rotation first, then link again.';

const ROTATION_FLAG: FlagSpec = {
  name: '--rotation',
  value: { placeholder: 'n' },
  summary: 'Rotation number, 1 to 4.',
};
const STATUS_FLAG: FlagSpec = {
  name: '--status',
  value: { placeholder: 'status' },
  summary: 'not_started, in_progress, complete or submitted.',
};
const PARTICIPANT_FLAG: FlagSpec = {
  name: '--participant',
  value: { placeholder: 'participantId' },
  summary: 'Rotation participant ID.',
};

function readRotationNumber(value: string): number {
  if (!ROTATION_NUMBER_PATTERN.test(value)) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--rotation', 'Use a rotation number from 1 to 4.', MODULE)
    );
  }
  return Number(value);
}

function readStatus(value: string): ReviewFormStatus {
  const match = STATUSES.find((status) => status === value);
  if (match === undefined) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--status', 'Use not_started, in_progress, complete or submitted.', MODULE)
    );
  }
  return match;
}

/** The first non-flag word: the full form ID. */
function readFormId(input: CommandInput): string {
  return requireDocumentId(input.positional ?? '', 'form ID', MODULE);
}

const FORM_TABLE_HEADINGS = [
  'ID',
  'YEAR',
  'SLOT',
  'STATUS',
  'AGE',
  'JUNIOR COMMANDER',
  'JC MEMBER',
  'BUDDY',
  'BUDDY MEMBER',
];
const FORM_TABLE_WIDTHS = [CONVEX_ID_MAX_LENGTH, 6, 5, 12, 4, 24, 9, 20, 12];

function formRows(rows: readonly ReviewFormRow[]): string[] {
  if (rows.length === 0) return ['No review forms match these filters.'];
  return tableLines(
    FORM_TABLE_HEADINGS,
    FORM_TABLE_WIDTHS,
    rows.map((row) => [
      row.id,
      String(row.year),
      String(row.rotationNumber),
      row.status,
      row.ageGroup,
      sanitizeInline(row.juniorCommanderName),
      row.juniorCommanderMemberId ?? '-',
      sanitizeInline(row.buddyName),
      row.buddyMemberId ?? '-',
    ])
  );
}

// fallow-ignore-next-line complexity
function formDetail(row: ReviewFormRow): string[] {
  return [
    detailLine('ID', row.id),
    detailLine('Year', String(row.year)),
    detailLine('Rotation', String(row.rotationNumber)),
    detailLine('Status', row.status),
    detailLine('Age group', row.ageGroup),
    detailLine('Evaluation date', formatUtcDateTime(row.evaluationDate)),
    detailLine('Junior commander', sanitizeInline(row.juniorCommanderName)),
    detailLine('JC member ID', row.juniorCommanderMemberId ?? '-'),
    detailLine('Buddy', sanitizeInline(row.buddyName)),
    detailLine('Buddy member ID', row.buddyMemberId ?? '-'),
    detailLine('Participant ID', row.participantId ?? ''),
    detailLine('Rotation ID', row.rotationId ?? ''),
  ];
}

interface ListFilters {
  year: number;
  rotationNumber: number | undefined;
  status: ReviewFormStatus | undefined;
  cursor: string | null;
}

function readListFilters(ctx: CommandContext, input: CommandInput): ListFilters {
  return {
    year: readYearFlag(ctx, input),
    rotationNumber: mapOptional(flagValue(ctx, input, '--rotation'), readRotationNumber),
    status: mapOptional(flagValue(ctx, input, '--status'), readStatus),
    cursor: flagValue(ctx, input, '--cursor') ?? null,
  };
}

/** The continuation command keeps every active filter, so the next page matches this one. */
function continuationHint(ctx: CommandContext, filters: ListFilters, cursor: string): string {
  const rotation =
    filters.rotationNumber === undefined ? '' : ` --rotation ${filters.rotationNumber}`;
  const status = filters.status === undefined ? '' : ` --status ${filters.status}`;
  return `More rows: pnpm jcep ${MODULE} list --year ${filters.year}${rotation}${status} --cursor "${sanitizeInline(cursor)}"${ctx.devFlag}`;
}

const listCommand: CommandSpec = {
  name: 'list',
  summary: 'List review forms for one year. One page per run.',
  flags: [
    { name: '--year', value: { placeholder: 'yyyy' }, summary: 'Review year.' },
    ROTATION_FLAG,
    STATUS_FLAG,
    {
      name: '--cursor',
      value: { placeholder: 'token' },
      summary: 'Continue from the previous page.',
    },
  ],
  changesData: false,
  run: async (ctx, input): Promise<CommandResult> => {
    const filters = readListFilters(ctx, input);
    const page = await operatorRead(ctx, REVIEWS_MANAGE_PERMISSION, (sessionId) =>
      ctx.backend.listReviewForms(sessionId, {
        year: filters.year,
        rotationNumber: filters.rotationNumber,
        status: filters.status,
        cursor: filters.cursor,
      })
    );
    if (page.nextCursor !== null) {
      ctx.note(continuationHint(ctx, filters, page.nextCursor));
    }
    return { data: page, stdout: formRows(page.items) };
  },
};

const showCommand: CommandSpec = {
  name: 'show',
  summary: 'Show one review form.',
  positional: { name: 'formId', label: 'form ID', usageName: 'formId' },
  changesData: false,
  run: async (ctx, input): Promise<CommandResult> => {
    const formId = readFormId(input);
    const row = await operatorRead(
      ctx,
      REVIEWS_MANAGE_PERMISSION,
      (sessionId) => ctx.backend.getReviewForm(sessionId, formId),
      { notFound: MISSING_FORM_COPY }
    );
    if (row === null) throw new CliFailure('NOT_FOUND', MISSING_FORM_COPY);
    return { data: row, stdout: formDetail(row) };
  },
};

const createCommand: CommandSpec = {
  name: 'create',
  summary: 'Create a review form for one rotation participant.',
  flags: [
    PARTICIPANT_FLAG,
    {
      name: '--buddy-contact',
      value: { placeholder: 'member-id' },
      summary: 'Buddy commander contact (member ID).',
    },
  ],
  helpLines: [
    'The year, slot, evaluation date and junior',
    'commander come from the participant.',
    'The buddy is a commander contact. Its name is',
    'copied onto the form.',
  ],
  changesData: true,
  run: async (ctx, input): Promise<CommandResult> => {
    const participantId = requiredText(ctx, input, '--participant', 'participant ID');
    const buddyContact = requiredText(ctx, input, '--buddy-contact', 'buddy contact');
    const result = await operatorWrite(
      ctx,
      REVIEWS_MANAGE_PERMISSION,
      `Create review form for participant ${sanitizeInline(participantId)}`,
      (sessionId) => ctx.backend.createReviewForm(sessionId, { participantId, buddyContact }),
      {
        recordId: participantId,
        notFound: MISSING_FORM_OR_PARTICIPANT_COPY,
        inUse: DESTINATION_HAS_FORM_COPY,
      }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return {
      data: result,
      stdout: [`Created review form ${result.formId} on ${ctx.targetLabel}.`],
    };
  },
};

interface ParticularsUpdate {
  evaluationDate: number | undefined;
  buddyContact: string | undefined;
  juniorCommanderContact: string | undefined;
  ageGroup: AgeGroup | undefined;
}

/** The provided particulars. Throws when no field is given. Every value is checked before any write. */
function readParticularsUpdate(ctx: CommandContext, input: CommandInput): ParticularsUpdate {
  const update: ParticularsUpdate = {
    evaluationDate: mapOptional(flagValue(ctx, input, '--evaluation-date'), (value) =>
      parseOperatorDate(value, MODULE)
    ),
    buddyContact: mapOptional(flagValue(ctx, input, '--buddy-contact'), (value) =>
      requireText(value, 'buddy contact', MODULE)
    ),
    juniorCommanderContact: mapOptional(flagValue(ctx, input, '--jc-contact'), (value) =>
      requireText(value, 'junior commander contact', MODULE)
    ),
    ageGroup: mapOptional(flagValue(ctx, input, '--age-group'), (value) =>
      parseAgeGroup(value, MODULE)
    ),
  };
  const provided = Object.values(update).some((value) => value !== undefined);
  if (!provided) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--evaluation-date', 'Give at least one field to change.', MODULE)
    );
  }
  return update;
}

const updateCommand: CommandSpec = {
  name: 'update',
  summary: 'Change the particulars of one review form.',
  positional: { name: 'formId', label: 'form ID', usageName: 'formId' },
  flags: [
    {
      name: '--evaluation-date',
      value: { placeholder: 'yyyy-mm-dd' },
      summary: 'Evaluation date, read as midnight UTC.',
    },
    {
      name: '--buddy-contact',
      value: { placeholder: 'member-id' },
      summary: 'Buddy commander contact (member ID).',
    },
    {
      name: '--jc-contact',
      value: { placeholder: 'member-id' },
      summary: 'Junior commander contact (member ID).',
    },
    { name: '--age-group', value: { placeholder: 'RK|DR|AR|ER' }, summary: 'Age group.' },
  ],
  helpLines: [
    'Give at least one field.',
    'Omitted fields keep their stored values.',
    'The Buddy contact must be an active commander.',
    'A submitted form cannot change.',
  ],
  changesData: true,
  run: async (ctx, input): Promise<CommandResult> => {
    const formId = readFormId(input);
    const fields = readParticularsUpdate(ctx, input);
    const result = await operatorWrite(
      ctx,
      REVIEWS_MANAGE_PERMISSION,
      `Update review form ${sanitizeInline(formId)}`,
      (sessionId) => ctx.backend.updateReviewForm(sessionId, { formId, ...fields }),
      { recordId: formId, notFound: MISSING_FORM_OR_CONTACT_COPY }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return {
      data: result,
      stdout: [`Updated review form ${result.formId} on ${ctx.targetLabel}.`],
    };
  },
};

const linkCommand: CommandSpec = {
  name: 'link',
  summary: 'Link one review form to a rotation participant.',
  positional: { name: 'formId', label: 'form ID', usageName: 'formId' },
  flags: [PARTICIPANT_FLAG],
  helpLines: ['Linking needs rotations:manage.', 'The form and participant share a year and slot.'],
  changesData: true,
  run: async (ctx, input): Promise<CommandResult> => {
    const formId = readFormId(input);
    const participantId = requireDocumentId(
      flagValue(ctx, input, '--participant', { required: true }),
      'participant ID',
      MODULE
    );
    const result = await operatorWrite(
      ctx,
      ROTATIONS_MANAGE_PERMISSION,
      `Link review form ${sanitizeInline(formId)} to participant ${sanitizeInline(participantId)}`,
      (sessionId) => ctx.backend.linkReviewForm(sessionId, { formId, participantId }),
      {
        recordId: formId,
        notFound: MISSING_FORM_OR_PARTICIPANT_COPY,
        conflict: LIVE_LINK_COPY,
        inUse: DESTINATION_HAS_FORM_COPY,
      }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return {
      data: result,
      stdout: [`Linked review form ${result.formId} to participant ${result.participantId}.`],
    };
  },
};

export const reviewFormsModule: ModuleSpec = {
  name: MODULE,
  summary: 'List, show, create, update and link review forms.',
  commands: [listCommand, showCommand, createCommand, updateCommand, linkCommand],
  helpFooter: [
    `Needs ${REVIEWS_MANAGE_PERMISSION}. Link needs ${ROTATIONS_MANAGE_PERMISSION}.`,
    'Writes need --dev or --prod. Form writes skip the reference write gate.',
    'Every list prints one page of 50 rows. Continue with --cursor.',
    'Use full Convex document IDs for show, update and link.',
  ],
};
