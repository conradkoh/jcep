import {
  CONTACT_STAGES,
  CONTACT_STATUSES,
} from '@workspace/backend/application/directory/contract';
import type {
  ContactStage,
  ContactStatus,
} from '@workspace/backend/application/directory/contract';

import { usageBadFlagValue } from '../../core/copy';
import { CliFailure } from '../../core/failure';

const MODULE = 'contacts';
const BIRTH_YEAR_PATTERN = /^\d{4}$/;

/** One stage filter value. */
export function readStage(value: string): ContactStage {
  const found = CONTACT_STAGES.find((stage) => stage === value);
  if (found === undefined) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue(
        '--stage',
        'Use contact_only, applicant, candidate, junior_commander or commander.',
        MODULE
      )
    );
  }
  return found;
}

/** One status filter value. */
export function readStatus(value: string): ContactStatus {
  const found = CONTACT_STATUSES.find((status) => status === value);
  if (found === undefined) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--status', 'Use active, archived or merged.', MODULE)
    );
  }
  return found;
}

/** An email address. Only the shape is checked here; the server matches the account. */
export function readEmail(value: string): string {
  const email = value.trim();
  if (!email.includes('@')) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--email', 'Use one email address, for example jane@example.com.', MODULE)
    );
  }
  return email;
}

/** A four-digit birth year. The server bounds the range. */
export function readBirthYear(value: string): number {
  const text = value.trim();
  if (!BIRTH_YEAR_PATTERN.test(text)) {
    throw new CliFailure(
      'USAGE_INVALID_ARGUMENT',
      usageBadFlagValue('--birth-year', 'Use a four-digit year, for example 2008.', MODULE)
    );
  }
  return Number(text);
}
