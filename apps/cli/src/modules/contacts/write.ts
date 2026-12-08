import { DIRECTORY_MANAGE_PERMISSION } from '@workspace/backend/application/auth/permissions';

import {
  created,
  duplicateWarning,
  linked,
  manyAccountsForEmail,
  noAccountForEmail,
  noFieldsToUpdate,
  statusChanged,
  unlinked,
  updated,
} from './copy';
import { readBirthYear, readEmail } from './flags';
import { CliFailure } from '../../core/failure';
import type { CommandContext, CommandResult, CommandSpec } from '../../core/registry';
import { sanitizeInline } from '../../core/terminalSafe';
import type { TargetLabel } from '../../core/types';
import type { AccountLinkRow, ContactDuplicate } from '../../ports/JcepBackend';
import {
  cancelledOperatorWrite,
  flagValue,
  mapOptional,
  operatorRead,
  operatorWrite,
  readMemberId,
  requiredText,
  requireText,
} from '../operatorCommands';

const MODULE = 'contacts';
const BIRTH_YEAR_FLAG = {
  name: '--birth-year',
  value: { placeholder: 'yyyy' },
  summary: 'Birth year. On update, --birth-year= clears it.',
} as const;

export const createCommand: CommandSpec = {
  name: 'create',
  summary: 'Create one contact and print its member ID.',
  flags: [
    { name: '--name', value: { placeholder: 'text' }, summary: 'Display name.' },
    { name: '--phone', value: { placeholder: 'number' }, summary: 'Phone number, optional.' },
    { name: '--email', value: { placeholder: 'email' }, summary: 'Email address, optional.' },
    BIRTH_YEAR_FLAG,
    { name: '--commander', summary: 'Also add the commander role.' },
  ],
  helpLines: [
    'A duplicate hint is a warning.',
    'It never blocks the create.',
    'Contacts writes skip the reference write gate.',
  ],
  changesData: true,
  // fallow-ignore-next-line complexity
  run: async (ctx, input): Promise<CommandResult> => {
    const displayName = requiredText(ctx, input, '--name', 'name');
    const phone = mapOptional(flagValue(ctx, input, '--phone'), (value) =>
      requireText(value, 'phone number', MODULE)
    );
    const email = mapOptional(flagValue(ctx, input, '--email'), readEmail);
    const birthYear = mapOptional(flagValue(ctx, input, '--birth-year'), readBirthYear);
    const asCommander = input.flags.get('--commander') === true;
    const result = await operatorWrite(
      ctx,
      DIRECTORY_MANAGE_PERMISSION,
      `Create contact ${sanitizeInline(displayName)}`,
      (sessionId) =>
        ctx.backend.createContact(sessionId, { displayName, phone, email, birthYear, asCommander }),
      { recordId: 'new' }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    noteDuplicates(ctx, result.possibleDuplicates);
    return { data: result, stdout: [created(result.memberId, ctx.targetLabel)] };
  },
};

export const updateCommand: CommandSpec = {
  name: 'update',
  summary: 'Change the name, phone, email or birth year.',
  positional: { name: 'memberId', label: 'member ID', usageName: 'memberId' },
  flags: [
    { name: '--name', value: { placeholder: 'text' }, summary: 'New display name.' },
    {
      name: '--phone',
      value: { placeholder: 'number' },
      summary: 'New phone. --phone= clears it.',
    },
    { name: '--email', value: { placeholder: 'email' }, summary: 'New email. --email= clears it.' },
    BIRTH_YEAR_FLAG,
  ],
  helpLines: [
    'Give at least one field.',
    'Omitted fields keep their stored values.',
    'A merged contact cannot be edited.',
  ],
  changesData: true,
  // fallow-ignore-next-line complexity
  run: async (ctx, input): Promise<CommandResult> => {
    const memberId = readMemberId(input.positional ?? '', 'member ID', MODULE);
    const displayName = mapOptional(flagValue(ctx, input, '--name'), (value) =>
      requireText(value, 'name', MODULE)
    );
    const phone = mapOptional(flagValue(ctx, input, '--phone', { allowEmpty: true }), (value) =>
      value === '' ? null : requireText(value, 'phone number', MODULE)
    );
    const email = mapOptional(flagValue(ctx, input, '--email', { allowEmpty: true }), (value) =>
      value === '' ? null : readEmail(value)
    );
    const birthYear = mapOptional(
      flagValue(ctx, input, '--birth-year', { allowEmpty: true }),
      (value) => (value === '' ? null : readBirthYear(value))
    );
    if (
      displayName === undefined &&
      phone === undefined &&
      email === undefined &&
      birthYear === undefined
    ) {
      throw new CliFailure('USAGE_INVALID_ARGUMENT', noFieldsToUpdate());
    }
    const result = await operatorWrite(
      ctx,
      DIRECTORY_MANAGE_PERMISSION,
      `Update contact ${memberId}`,
      (sessionId) =>
        ctx.backend.updateContact(sessionId, memberId, { displayName, phone, email, birthYear }),
      { recordId: memberId }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    noteDuplicates(ctx, result.possibleDuplicates);
    return { data: result, stdout: [updated(result.memberId, ctx.targetLabel)] };
  },
};

/** Archive and unarchive share one shape: one member ID in, one status out. */
function statusCommand(kind: 'archive' | 'unarchive'): CommandSpec {
  const verb = kind === 'archive' ? 'Archive' : 'Unarchive';
  return {
    name: kind,
    summary: `${verb} one contact. The history and the links stay.`,
    positional: { name: 'memberId', label: 'member ID', usageName: 'memberId' },
    helpLines: ['Archived contacts leave the pickers and the default list.'],
    changesData: true,
    run: async (ctx, input): Promise<CommandResult> => {
      const memberId = readMemberId(input.positional ?? '', 'member ID', MODULE);
      const result = await operatorWrite(
        ctx,
        DIRECTORY_MANAGE_PERMISSION,
        `${verb} contact ${memberId}`,
        (sessionId) =>
          kind === 'archive'
            ? ctx.backend.archiveContact(sessionId, memberId)
            : ctx.backend.unarchiveContact(sessionId, memberId),
        { recordId: memberId }
      );
      if (result === null) return cancelledOperatorWrite(ctx);
      return {
        data: { memberId, ...result },
        stdout: [statusChanged(memberId, result.status, ctx.targetLabel)],
      };
    },
  };
}

export const archiveCommand = statusCommand('archive');
export const unarchiveCommand = statusCommand('unarchive');

export const linkAccountCommand: CommandSpec = {
  name: 'link-account',
  summary: 'Link one account to one contact, found by email.',
  positional: { name: 'memberId', label: 'member ID', usageName: 'memberId' },
  flags: [
    {
      name: '--email',
      value: { placeholder: 'email' },
      summary: 'Email of the account to link.',
    },
  ],
  helpLines: [
    'One account links to at most one contact.',
    'The email must match exactly one account.',
  ],
  changesData: true,
  run: async (ctx, input): Promise<CommandResult> => {
    const memberId = readMemberId(input.positional ?? '', 'member ID', MODULE);
    const email = readEmail(requiredText(ctx, input, '--email', 'email'));
    const accounts = await operatorRead(ctx, DIRECTORY_MANAGE_PERMISSION, (sessionId) =>
      ctx.backend.findAccountsByEmail(sessionId, email)
    );
    const account = singleAccount(accounts, email, ctx.targetLabel);
    const result = await operatorWrite(
      ctx,
      DIRECTORY_MANAGE_PERMISSION,
      `Link account ${email} to contact ${memberId}`,
      (sessionId) => ctx.backend.linkContactAccount(sessionId, memberId, account.userId),
      { recordId: memberId }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return { data: { memberId, ...result }, stdout: [linked(memberId, ctx.targetLabel)] };
  },
};

export const unlinkAccountCommand: CommandSpec = {
  name: 'unlink-account',
  summary: 'Remove the account link from one contact.',
  positional: { name: 'memberId', label: 'member ID', usageName: 'memberId' },
  helpLines: ['Only the account link is cleared.', 'The contact keeps every record.'],
  changesData: true,
  run: async (ctx, input): Promise<CommandResult> => {
    const memberId = readMemberId(input.positional ?? '', 'member ID', MODULE);
    const result = await operatorWrite(
      ctx,
      DIRECTORY_MANAGE_PERMISSION,
      `Unlink the account from contact ${memberId}`,
      (sessionId) => ctx.backend.unlinkContactAccount(sessionId, memberId),
      { recordId: memberId }
    );
    if (result === null) return cancelledOperatorWrite(ctx);
    return { data: { memberId, ...result }, stdout: [unlinked(memberId, ctx.targetLabel)] };
  },
};

/** Exactly one account must match the email. None is NOT_FOUND; more than one is CONFLICT. */
function singleAccount(
  accounts: readonly AccountLinkRow[],
  email: string,
  targetLabel: TargetLabel
): AccountLinkRow {
  const first = accounts[0];
  if (first === undefined) {
    throw new CliFailure('NOT_FOUND', noAccountForEmail(email, targetLabel));
  }
  if (accounts.length > 1) {
    throw new CliFailure('CONFLICT', manyAccountsForEmail(email, targetLabel));
  }
  return first;
}

/** Duplicate hints are warnings on stderr in human mode. JSON mode keeps them in `data`. */
function noteDuplicates(ctx: CommandContext, duplicates: readonly ContactDuplicate[]): void {
  for (const duplicate of duplicates) ctx.note(duplicateWarning(duplicate));
}
