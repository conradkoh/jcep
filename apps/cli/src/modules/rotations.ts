import { ROTATIONS_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import {
  CONVEX_ID_MAX_LENGTH,
  cancelledOperatorWrite,
  flagValue,
  mapOptional,
  operatorRead,
  operatorWrite,
  parseAgeGroup,
  parseOperatorDate,
  readMemberId,
  readYearFlag,
  requiredAgeGroup,
  requireDocumentId,
  requireText,
} from './operatorCommands';
import { referenceModule } from './referenceCommands';
import { detailLine, tableLines } from './referenceFormat';
import { formatUtcDate, formatUtcDateTime } from './utcDate';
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
import type { AgeGroup, RotationParticipantRow } from '../ports/JcepBackend';

const MODULE = 'rotations';
const YEAR_PATTERN = /^\d{4}$/;
const SLOT_PATTERN = /^[1-4]$/;
const MISSING_TARGET_COPY =
  'Error: No rotation or application matched on the target. Check the ID and the target.';
const MULTIPLE_ROTATIONS_COPY =
  'Error: The application is on more than one rotation. Remove the intended assignment by participant ID, then retry.';

const EVALUATION_DATE_FLAG: FlagSpec = {
  name: '--evaluation-date',
  value: { placeholder: 'yyyy-mm-dd' },
  summary: 'Evaluation date, read as midnight UTC.',
};
const LABEL_FLAG: FlagSpec = {
  name: '--label',
  value: { placeholder: 'text' },
  summary: 'Optional label. On update, --label= clears it.',
};
const AGE_GROUP_FLAG: FlagSpec = {
  name: '--age-group',
  value: { placeholder: 'RK|DR|AR|ER' },
  summary: 'Age group for the participant.',
};
const CONTACT_FLAG: FlagSpec = {
  name: '--contact',
  value: { placeholder: 'member-id' },
  summary: 'Contact member ID to place, for example M00001.',
};

/** Read commands (`list`, `show`) come from the shared reference factory, unchanged. */
const reference = referenceModule({
  resource: 'rotations',
  name: MODULE,
  summary: 'List, show and change rotations and their rosters.',
  title: 'Rotations',
  noun: 'rotation',
  nounPlural: 'rotations',
  readPermission: ROTATIONS_MANAGE_PERMISSION,
  listFlags: [
    { name: '--year', value: { placeholder: 'yyyy' }, summary: 'Only rotations in this year.' },
  ],
  readListFilter: (input) => {
    const flag = input.flags.get('--year');
    if (flag === undefined) return {};
    const value = typeof flag === 'string' ? flag : '';
    if (!YEAR_PATTERN.test(value)) {
      throw new CliFailure(
        'USAGE_INVALID_ARGUMENT',
        usageBadFlagValue('--year', 'Use a four-digit year, for example 2025.', MODULE)
      );
    }
    return { year: Number(value) };
  },
  formatList: (rows) =>
    tableLines(
      ['YEAR', 'SLOT', 'EVALUATION DATE', 'LABEL'],
      [6, 4, 16, 30],
      rows.map((row) => [
        String(row.year),
        String(row.slot),
        formatUtcDate(row.evaluationDate),
        row.label === null ? '' : sanitizeInline(row.label),
      ])
    ),
  formatDetail: (row) => [
    detailLine('ID', row.id),
    detailLine('Year', String(row.year)),
    detailLine('Slot', String(row.slot)),
    detailLine('Evaluation date', formatUtcDateTime(row.evaluationDate)),
    detailLine('Label', row.label === null ? '' : sanitizeInline(row.label)),
  ],
});

// ─── Shared readers ──────────────────────────────────────────────────────────

function readSlot(ctx: CommandContext, input: CommandInput): number {
  const value = flagValue(ctx, input, '--slot', { required: true });
  if (!SLOT_PATTERN.test(value)) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--slot', 'Use a rotation slot from 1 to 4.', MODULE)
    );
  }
  return Number(value);
}

/** The required `--application` flag, read as a full application ID. */
function readApplicationFlag(ctx: CommandContext, input: CommandInput): string {
  return requireDocumentId(
    flagValue(ctx, input, '--application', { required: true }),
    'application ID',
    MODULE
  );
}

/** The first non-flag word, such as a rotation or participant id. */
function readPositionalId(input: CommandInput, label: string): string {
  return requireText(input.positional ?? '', label, MODULE);
}

/** An empty `--label=` clears the label (null). Any other value must not be blank. */
function readLabel(value: string): string | null {
  return value === '' ? null : requireText(value, 'label', MODULE);
}

/** The optional update fields. Throws when neither field is given. */
function readRotationUpdate(
  ctx: CommandContext,
  input: CommandInput
): { evaluationDate?: number; label?: string | null } {
  const dateFlag = flagValue(ctx, input, '--evaluation-date');
  const labelFlag = flagValue(ctx, input, '--label', { allowEmpty: true });
  if (dateFlag === undefined && labelFlag === undefined) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--label', 'Give --evaluation-date or --label.', MODULE)
    );
  }
  return {
    evaluationDate: mapOptional(dateFlag, (value) => parseOperatorDate(value, MODULE)),
    label: mapOptional(labelFlag, readLabel),
  };
}

// ─── Rotation commands ───────────────────────────────────────────────────────

const createCommand: CommandSpec = {
  name: 'create',
  summary: 'Create one rotation for a year and slot.',
  flags: [
    { name: '--year', value: { placeholder: 'yyyy' }, summary: 'Rotation year.' },
    { name: '--slot', value: { placeholder: 'n' }, summary: 'Rotation slot, 1 to 4.' },
    EVALUATION_DATE_FLAG,
    LABEL_FLAG,
  ],
  changesData: true,
  run: async (ctx, input) => {
    const year = readYearFlag(ctx, input);
    const slot = readSlot(ctx, input);
    const evaluationDate = parseOperatorDate(
      flagValue(ctx, input, '--evaluation-date', { required: true }),
      MODULE
    );
    const label = mapOptional(flagValue(ctx, input, '--label'), (value) =>
      requireText(value, 'label', MODULE)
    );
    const result = await operatorWrite(
      ctx,
      ROTATIONS_MANAGE_PERMISSION,
      `Create rotation ${year} slot ${slot}`,
      (sessionId) => ctx.backend.createRotation(sessionId, { year, slot, evaluationDate, label }),
      {
        recordId: `${year}-${slot}`,
        conflict: 'Error: A rotation already exists for this year and slot.',
      }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return {
      data: result,
      stdout: [`Created rotation ${result.rotationId} on ${ctx.targetLabel}.`],
    };
  },
};

const updateCommand: CommandSpec = {
  name: 'update',
  summary: 'Change the evaluation date or label of one rotation.',
  positional: { name: 'rotationId', label: 'rotation ID', usageName: 'rotationId' },
  flags: [EVALUATION_DATE_FLAG, LABEL_FLAG],
  helpLines: [
    'Give --evaluation-date, --label, or both.',
    'Omitted fields keep their stored values.',
    'Use --label= to clear the label.',
  ],
  changesData: true,
  run: async (ctx, input) => {
    const rotationId = readPositionalId(input, 'rotation ID');
    const fields = readRotationUpdate(ctx, input);
    const result = await operatorWrite(
      ctx,
      ROTATIONS_MANAGE_PERMISSION,
      `Update rotation ${sanitizeInline(rotationId)}`,
      (sessionId) => ctx.backend.updateRotation(sessionId, { rotationId, ...fields }),
      { recordId: rotationId, notFound: MISSING_TARGET_COPY }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return {
      data: result,
      stdout: [`Updated rotation ${result.rotationId} on ${ctx.targetLabel}.`],
    };
  },
};

const deleteCommand: CommandSpec = {
  name: 'delete',
  summary: 'Delete one rotation with no participants or review forms.',
  positional: { name: 'rotationId', label: 'rotation ID', usageName: 'rotationId' },
  helpLines: [
    'Remove every participant first.',
    'Delete or move its review forms first.',
    'A form keeps its year and slot.',
  ],
  changesData: true,
  run: async (ctx, input) => {
    const rotationId = requireDocumentId(input.positional ?? '', 'rotation ID', MODULE);
    const result = await operatorWrite(
      ctx,
      ROTATIONS_MANAGE_PERMISSION,
      `Delete rotation ${sanitizeInline(rotationId)}`,
      (sessionId) => ctx.backend.deleteRotation(sessionId, rotationId),
      {
        recordId: rotationId,
        notFound: MISSING_TARGET_COPY,
        inUse: 'Error: The rotation still has participants or review forms. Remove them first.',
      }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return {
      data: { rotationId, deleted: true },
      stdout: [`Deleted rotation ${rotationId} on ${ctx.targetLabel}.`],
    };
  },
};

// ─── Roster commands ─────────────────────────────────────────────────────────

const ROSTER_HEADINGS = ['MEMBER', 'NAME', 'AGE GROUP', 'PARTICIPANT ID', 'APPLICATION ID'];
const ROSTER_WIDTHS = [8, 28, 9, CONVEX_ID_MAX_LENGTH, CONVEX_ID_MAX_LENGTH];

function rosterLines(rows: readonly RotationParticipantRow[]): string[] {
  if (rows.length === 0) return ['No participants on this rotation.'];
  return tableLines(
    ROSTER_HEADINGS,
    ROSTER_WIDTHS,
    rows.map((row) => [
      row.memberId ?? '-',
      sanitizeInline(row.fullName),
      row.ageGroup,
      row.id,
      row.applicationId ?? '-',
    ])
  );
}

const participantsListCommand: CommandSpec = {
  name: 'participants list',
  summary: 'List the participants on one rotation.',
  positional: { name: 'rotationId', label: 'rotation ID', usageName: 'rotationId' },
  changesData: false,
  run: async (ctx, input): Promise<CommandResult> => {
    const rotationId = readPositionalId(input, 'rotation ID');
    const rows = await operatorRead(
      ctx,
      ROTATIONS_MANAGE_PERMISSION,
      (sessionId) => ctx.backend.listRotationParticipants(sessionId, rotationId),
      { notFound: MISSING_TARGET_COPY }
    );
    if (rows === null) {
      throw new CliFailure('NOT_FOUND', MISSING_TARGET_COPY);
    }
    return { data: { items: rows }, stdout: rosterLines(rows) };
  },
};

const participantsAddCommand: CommandSpec = {
  name: 'participants add',
  summary: 'Add an application to one rotation.',
  positional: { name: 'rotationId', label: 'rotation ID', usageName: 'rotationId' },
  flags: [
    { name: '--application', value: { placeholder: 'id' }, summary: 'Application ID to add.' },
    AGE_GROUP_FLAG,
  ],
  helpLines: [
    'Add puts the application on this rotation only.',
    'A move from another rotation uses participants assign.',
  ],
  changesData: true,
  run: async (ctx, input) => {
    const rotationId = requireDocumentId(input.positional ?? '', 'rotation ID', MODULE);
    const applicationId = readApplicationFlag(ctx, input);
    const ageGroup = requiredAgeGroup(ctx, input);
    const result = await operatorWrite(
      ctx,
      ROTATIONS_MANAGE_PERMISSION,
      `Add application ${sanitizeInline(applicationId)} to rotation ${sanitizeInline(rotationId)}`,
      (sessionId) =>
        ctx.backend.addRotationParticipant(sessionId, { rotationId, applicationId, ageGroup }),
      {
        recordId: applicationId,
        notFound: MISSING_TARGET_COPY,
        conflict: 'Error: That application is already on this rotation.',
      }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return {
      data: result,
      stdout: [`Added participant ${result.participantId} on ${ctx.targetLabel}.`],
    };
  },
};

const participantsAddContactCommand: CommandSpec = {
  name: 'participants add-contact',
  summary: 'Place a contact on one rotation.',
  positional: { name: 'rotationId', label: 'rotation ID', usageName: 'rotationId' },
  flags: [CONTACT_FLAG, AGE_GROUP_FLAG],
  helpLines: [
    'Use add-contact when the person has no application.',
    'An archived contact is refused with INVALID_INPUT.',
  ],
  changesData: true,
  run: async (ctx, input) => {
    const rotationId = requireDocumentId(input.positional ?? '', 'rotation ID', MODULE);
    const contact = readMemberId(
      flagValue(ctx, input, '--contact', { required: true }),
      '--contact',
      MODULE
    );
    const ageGroup = requiredAgeGroup(ctx, input);
    const result = await operatorWrite(
      ctx,
      ROTATIONS_MANAGE_PERMISSION,
      `Place contact ${sanitizeInline(contact)} on rotation ${sanitizeInline(rotationId)}`,
      (sessionId) => ctx.backend.addContactToRotation(sessionId, { rotationId, contact, ageGroup }),
      {
        recordId: contact,
        notFound: MISSING_TARGET_COPY,
        conflict: 'Error: That contact is already on this rotation.',
      }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return {
      data: result,
      stdout: [`Added participant ${result.participantId} on ${ctx.targetLabel}.`],
    };
  },
};

const participantsRemoveCommand: CommandSpec = {
  name: 'participants remove',
  summary: 'Remove one participant from its rotation.',
  positional: { name: 'participantId', label: 'participant ID', usageName: 'participantId' },
  helpLines: ['Review forms stay in place.', 'Their link to this participant is cleared.'],
  changesData: true,
  run: async (ctx, input) => {
    const participantId = requireDocumentId(input.positional ?? '', 'participant ID', MODULE);
    const result = await operatorWrite(
      ctx,
      ROTATIONS_MANAGE_PERMISSION,
      `Remove participant ${sanitizeInline(participantId)}`,
      (sessionId) => ctx.backend.removeRotationParticipant(sessionId, participantId),
      { recordId: participantId, notFound: MISSING_TARGET_COPY }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return {
      data: { participantId, removed: true },
      stdout: [`Removed participant ${participantId} on ${ctx.targetLabel}.`],
    };
  },
};

const participantsAssignCommand: CommandSpec = {
  name: 'participants assign',
  summary: 'Place an application on a rotation.',
  positional: { name: 'applicationId', label: 'application ID', usageName: 'applicationId' },
  flags: [
    { name: '--rotation', value: { placeholder: 'id' }, summary: 'Destination rotation ID.' },
    AGE_GROUP_FLAG,
  ],
  helpLines: [
    'Assign moves an application with one other row.',
    'With two or more other rows, remove the',
    'intended one by participant ID first.',
  ],
  changesData: true,
  run: async (ctx, input) => {
    const applicationId = requireDocumentId(input.positional ?? '', 'application ID', MODULE);
    const rotationId = requireDocumentId(
      flagValue(ctx, input, '--rotation', { required: true }),
      'rotation ID',
      MODULE
    );
    const ageGroup = requiredAgeGroup(ctx, input);
    const result = await operatorWrite(
      ctx,
      ROTATIONS_MANAGE_PERMISSION,
      `Assign application ${sanitizeInline(applicationId)} to rotation ${sanitizeInline(rotationId)}`,
      (sessionId) =>
        ctx.backend.assignRotationParticipant(sessionId, { applicationId, rotationId, ageGroup }),
      {
        recordId: applicationId,
        notFound: MISSING_TARGET_COPY,
        conflict: MULTIPLE_ROTATIONS_COPY,
      }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return {
      data: result,
      stdout: [`Assigned application ${applicationId} on ${ctx.targetLabel}.`],
    };
  },
};

/** `none` removes the application from the rotation. Any other value is an age group. */
function readAgeGroupOrNone(ctx: CommandContext, input: CommandInput): AgeGroup | null {
  const raw = flagValue(ctx, input, '--age-group', { required: true });
  return raw === 'none' ? null : parseAgeGroup(raw, MODULE);
}

const participantsSetAgeGroupCommand: CommandSpec = {
  name: 'participants set-age-group',
  summary: 'Set or clear an age group.',
  positional: { name: 'rotationId', label: 'rotation ID', usageName: 'rotationId' },
  flags: [
    { name: '--application', value: { placeholder: 'id' }, summary: 'Application ID.' },
    {
      name: '--age-group',
      value: { placeholder: 'RK|DR|AR|ER|none' },
      summary: 'New age group, or none to clear.',
    },
  ],
  helpLines: [
    'A new age group places the application here.',
    'It moves the application when needed.',
    'none removes it from this rotation only.',
  ],
  changesData: true,
  run: async (ctx, input) => {
    const rotationId = requireDocumentId(input.positional ?? '', 'rotation ID', MODULE);
    const applicationId = readApplicationFlag(ctx, input);
    const ageGroup = readAgeGroupOrNone(ctx, input);
    const result = await operatorWrite(
      ctx,
      ROTATIONS_MANAGE_PERMISSION,
      `Set age group of application ${sanitizeInline(applicationId)} on rotation ${sanitizeInline(rotationId)}`,
      (sessionId) =>
        ctx.backend.setRotationParticipantAgeGroup(sessionId, {
          rotationId,
          applicationId,
          ageGroup,
        }),
      {
        recordId: applicationId,
        notFound: MISSING_TARGET_COPY,
        conflict: MULTIPLE_ROTATIONS_COPY,
      }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return {
      data: result,
      stdout: [`Updated the roster of rotation ${rotationId} on ${ctx.targetLabel}.`],
    };
  },
};

/** The read commands from the reference factory, then the write and roster commands. */
export const rotationsModule: ModuleSpec = {
  ...reference,
  helpFooter: [
    ...reference.helpFooter,
    'Writes need --dev or --prod. Roster changes skip the write gate.',
    'Use full Convex document IDs for delete and roster writes.',
  ],
  commands: [
    ...reference.commands,
    createCommand,
    updateCommand,
    deleteCommand,
    participantsListCommand,
    participantsAddCommand,
    participantsAddContactCommand,
    participantsRemoveCommand,
    participantsAssignCommand,
    participantsSetAgeGroupCommand,
  ],
};
