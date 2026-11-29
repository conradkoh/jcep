import { describe, expect, it } from 'vitest';

import {
  listEmptyActive,
  listEmptyActiveYear,
  listEmptyArchived,
  listEmptyArchivedYear,
  listGroupHeading,
  listHeadingActive,
  listHeadingActiveYear,
  listHeadingArchived,
  listHeadingArchivedYear,
  listProgress,
  notFound,
  showProgress,
  summaryEmpty,
  summaryHeading,
  summaryProgress,
  usageBadYear,
  writeCancelled,
  writeConfirmationLines,
  writeNoop,
  writeProgress,
  writePromptInput,
  writeResult,
} from '../../src/modules/applications/copy';
import { ACTIVE_2026_ID } from '../support/applicationFixtures';

describe('applications list copy', () => {
  it('matches the terminal contract byte for byte', () => {
    expect(listProgress('production')).toBe('Loading applications from production...');
    expect(listHeadingActive(3)).toBe('Active applications: 3');
    expect(listHeadingActiveYear(2025, 3)).toBe('Active applications for 2025: 3');
    expect(listHeadingArchived(1)).toBe('Archived applications: 1');
    expect(listHeadingArchivedYear(2025, 1)).toBe('Archived applications for 2025: 1');
    expect(listGroupHeading(2025, 1)).toBe('2025 - 1 application');
    expect(listGroupHeading(2026, 3)).toBe('2026 - 3 applications');
    expect(listEmptyActive('production')).toBe('No active applications on production.');
    expect(listEmptyActiveYear(2025, 'dev')).toBe('No active applications for 2025 on dev.');
    expect(listEmptyArchived('production')).toBe('No archived applications on production.');
    expect(listEmptyArchivedYear(2025, 'dev')).toBe('No archived applications for 2025 on dev.');
  });
});

describe('applications show copy', () => {
  it('matches the terminal contract byte for byte', () => {
    expect(showProgress('dev')).toBe('Loading application from dev...');
  });
});

describe('applications summary copy', () => {
  it('matches the terminal contract byte for byte', () => {
    expect(summaryProgress('production')).toBe('Loading summary from production...');
    expect(summaryHeading(4)).toBe('Total applications (active and archived): 4');
    expect(summaryEmpty('production')).toBe('No applications on production.');
  });
});

describe('applications write copy', () => {
  it('builds the archive confirmation block', () => {
    expect(
      writeConfirmationLines({
        action: 'archive',
        targetLabel: 'production',
        applicationId: ACTIVE_2026_ID,
        fullName: 'Jane Tan',
      })
    ).toEqual([
      'Archive application on PRODUCTION?',
      `  Application ID  ${ACTIVE_2026_ID}`,
      '  Full name       Jane Tan',
      '  Action          archive',
    ]);
  });

  it('builds the unarchive confirmation block', () => {
    expect(
      writeConfirmationLines({
        action: 'unarchive',
        targetLabel: 'dev',
        applicationId: ACTIVE_2026_ID,
        fullName: 'Jane Tan',
      })
    ).toEqual([
      'Unarchive application on DEV?',
      `  Application ID  ${ACTIVE_2026_ID}`,
      '  Full name       Jane Tan',
      '  Action          unarchive',
    ]);
  });

  it('matches the terminal contract byte for byte', () => {
    expect(writeProgress('dev')).toBe('Checking application on dev...');
    expect(writePromptInput()).toBe('Type y or yes to continue. Anything else cancels: ');
    expect(writeCancelled()).toBe('Cancelled. Nothing was changed.');
    expect(writeResult('production', 'archive', ACTIVE_2026_ID, 'Jane Tan')).toBe(
      `Archived application ${ACTIVE_2026_ID} (Jane Tan) on production.`
    );
    expect(writeResult('dev', 'unarchive', ACTIVE_2026_ID, 'Jane Tan')).toBe(
      `Unarchived application ${ACTIVE_2026_ID} (Jane Tan) on dev.`
    );
    expect(writeNoop('production', true, ACTIVE_2026_ID, 'Jane Tan')).toBe(
      `Already archived: application ${ACTIVE_2026_ID} (Jane Tan) on production. Nothing changed.`
    );
    expect(writeNoop('production', false, ACTIVE_2026_ID, 'Jane Tan')).toBe(
      `Already active: application ${ACTIVE_2026_ID} (Jane Tan) on production. Nothing changed.`
    );
  });
});

describe('applications error copy', () => {
  it('matches the terminal contract byte for byte', () => {
    expect(notFound('production', 'x')).toBe(
      'Error: Application x not found on production. Check the ID and the target (--prod or --dev).'
    );
    expect(usageBadYear('abcd')).toBe(
      'Error: Invalid --year "abcd". Use a four-digit year, for example 2026.'
    );
  });
});

describe('applications copy sanitising', () => {
  it('strips ANSI escapes from backend-supplied values', () => {
    expect(notFound('production', '\u001b[31mx\u001b[0m')).toBe(
      'Error: Application x not found on production. Check the ID and the target (--prod or --dev).'
    );
    expect(
      writeResult('production', 'archive', ACTIVE_2026_ID, '\u001b[31mJane Tan\u001b[0m')
    ).toContain('(Jane Tan)');
  });

  it('never emits an escape byte', () => {
    const lines = [
      notFound('production', '\u001b[31mx\u001b[0m'),
      writeResult('production', 'archive', ACTIVE_2026_ID, '\u001b[31mJane Tan\u001b[0m'),
      writeNoop('production', false, ACTIVE_2026_ID, '\u001b[31mJane Tan\u001b[0m'),
      usageBadYear('\u001b[31mabcd\u001b[0m'),
    ];
    expect(lines.every((line) => !line.includes('\u001b'))).toBe(true);
  });
});

describe('applications copy line widths', () => {
  it('keeps every fixed layout line within 80 columns', () => {
    const lines = [
      listProgress('production'),
      listHeadingActive(3),
      listHeadingActiveYear(2025, 3),
      listHeadingArchived(1),
      listHeadingArchivedYear(2025, 1),
      listGroupHeading(2026, 3),
      listEmptyActive('production'),
      listEmptyActiveYear(2025, 'dev'),
      listEmptyArchived('production'),
      listEmptyArchivedYear(2025, 'dev'),
      showProgress('production'),
      summaryProgress('production'),
      summaryHeading(4),
      summaryEmpty('production'),
      writeProgress('production'),
      writePromptInput(),
      writeCancelled(),
      ...writeConfirmationLines({
        action: 'archive',
        targetLabel: 'production',
        applicationId: ACTIVE_2026_ID,
        fullName: 'Jane Tan',
      }),
    ];
    expect(lines.every((line) => line.length <= 80)).toBe(true);
  });
});
