import { DIRECTORY_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import { renderCandidateDetail } from './render';
import { inputFileMalformed, inputFileUnreadable } from '../../core/copy';
import { CliFailure } from '../../core/failure';
import type { CommandContext, CommandInput, CommandResult, CommandSpec } from '../../core/registry';
import type { ContactDuplicate } from '../../ports/JcepBackend';
import { duplicateWarning } from '../contacts/copy';
import {
  cancelledOperatorWrite,
  flagValue,
  operatorWrite,
  readMemberId,
  requireText,
} from '../operatorCommands';
import {
  readPayloadInteger,
  readPayloadObject,
  readPayloadString,
  rejectUnknownPayloadKeys,
  invalidPayload,
} from '../referenceCommands';

const MODULE = 'programme-candidates';
const CREATE_KEYS = ['fullName', 'birthYear', 'batchYears', 'memberId'] as const;
const UPDATE_KEYS = ['fullName', 'birthYear', 'batchYears'] as const;

function readBatchYears(record: Record<string, unknown>): number[] {
  const value = record.batchYears;
  if (
    !Array.isArray(value) ||
    value.some((year) => typeof year !== 'number' || !Number.isInteger(year))
  ) {
    throw invalidPayload('batchYears');
  }
  return value as number[];
}

async function readPayload(ctx: CommandContext, input: CommandInput) {
  const path = flagValue(ctx, input, '--input', { required: true });
  let text: string;
  try {
    text = await ctx.readInput(path);
  } catch {
    throw new CliFailure('INVALID_INPUT', inputFileUnreadable());
  }
  let payload: unknown;
  try {
    payload = JSON.parse(text) as unknown;
  } catch {
    throw new CliFailure('INVALID_INPUT', inputFileMalformed());
  }
  return readPayloadObject(payload);
}

function noteDuplicates(ctx: CommandContext, duplicates: readonly ContactDuplicate[]): void {
  for (const duplicate of duplicates) ctx.note(duplicateWarning(duplicate));
}

export const createCommand: CommandSpec = {
  name: 'create',
  summary: 'Create a candidate from a JSON input file.',
  flags: [
    {
      name: '--input',
      value: { placeholder: 'path' },
      summary: 'Read the record from this JSON file.',
    },
  ],
  helpLines: [
    'Keys: fullName, birthYear, batchYears, memberId.',
    'New contact: give fullName and birthYear.',
    'Existing member: give memberId only.',
    'Create allocates nothing.',
    'After an unclear failure, list before a retry.',
  ],
  changesData: true,
  run: async (ctx, input): Promise<CommandResult> => {
    const record = await readPayload(ctx, input);
    rejectUnknownPayloadKeys(record, CREATE_KEYS);
    const payload = {
      fullName:
        record.fullName === undefined
          ? undefined
          : requireText(readPayloadString(record, 'fullName'), 'fullName', MODULE),
      birthYear:
        record.birthYear === undefined ? undefined : readPayloadInteger(record, 'birthYear'),
      batchYears: record.batchYears === undefined ? undefined : readBatchYears(record),
      memberId:
        record.memberId === undefined
          ? undefined
          : readMemberId(readPayloadString(record, 'memberId'), 'memberId', MODULE),
    };
    const result = await operatorWrite(
      ctx,
      DIRECTORY_MANAGE_PERMISSION,
      'Create candidate',
      (sessionId) => ctx.backend.createCandidate(sessionId, payload),
      { recordId: 'new', readCommand: 'programme-candidates list' }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    noteDuplicates(ctx, result.possibleDuplicates);
    return {
      data: result,
      stdout: [
        result.createdContact
          ? `Created candidate ${result.memberId} on ${ctx.targetLabel}.`
          : `Added the candidate role to ${result.memberId} on ${ctx.targetLabel}.`,
        ...renderCandidateDetail(result),
      ],
    };
  },
};

export const updateCommand: CommandSpec = {
  name: 'update',
  summary: 'Update name, birth year or batch years.',
  positional: { name: 'memberId', label: 'member ID', usageName: 'memberId' },
  flags: [
    {
      name: '--input',
      value: { placeholder: 'path' },
      summary: 'Read the record from this JSON file.',
    },
  ],
  helpLines: ['Input keys: fullName, birthYear, batchYears.', 'Give at least one key.'],
  changesData: true,
  run: async (ctx, input): Promise<CommandResult> => {
    const memberId = readMemberId(input.positional ?? '', 'member ID', MODULE);
    const record = await readPayload(ctx, input);
    rejectUnknownPayloadKeys(record, UPDATE_KEYS);
    const payload = {
      member: memberId,
      fullName:
        record.fullName === undefined
          ? undefined
          : requireText(readPayloadString(record, 'fullName'), 'fullName', MODULE),
      birthYear:
        record.birthYear === undefined ? undefined : readPayloadInteger(record, 'birthYear'),
      batchYears: record.batchYears === undefined ? undefined : readBatchYears(record),
    };
    if (
      payload.fullName === undefined &&
      payload.birthYear === undefined &&
      payload.batchYears === undefined
    ) {
      throw invalidPayload('at least one field');
    }
    const result = await operatorWrite(
      ctx,
      DIRECTORY_MANAGE_PERMISSION,
      `Update candidate ${memberId}`,
      (sessionId) => ctx.backend.updateCandidate(sessionId, payload),
      { recordId: memberId, readCommand: `programme-candidates show ${memberId}` }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    noteDuplicates(ctx, result.possibleDuplicates);
    return {
      data: result,
      stdout: [
        `Updated candidate ${memberId} on ${ctx.targetLabel}.`,
        ...renderCandidateDetail(result),
      ],
    };
  },
};

export const deleteCommand: CommandSpec = {
  name: 'delete',
  summary: 'End one candidate role.',
  helpLines: ['The contact and its batch tags stay.'],
  positional: { name: 'memberId', label: 'member ID', usageName: 'memberId' },
  changesData: true,
  run: async (ctx, input): Promise<CommandResult> => {
    const memberId = readMemberId(input.positional ?? '', 'member ID', MODULE);
    const result = await operatorWrite(
      ctx,
      DIRECTORY_MANAGE_PERMISSION,
      `Delete candidate ${memberId}`,
      (sessionId) => ctx.backend.deleteCandidate(sessionId, { member: memberId }),
      { recordId: memberId, readCommand: `programme-candidates show ${memberId}` }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return {
      data: result,
      stdout: [
        result.roleEnded
          ? `Ended the candidate role for ${memberId} on ${ctx.targetLabel}. The contact and its batch tags stay.`
          : `Candidate ${memberId} already had no open candidate role on ${ctx.targetLabel}.`,
      ],
    };
  },
};
