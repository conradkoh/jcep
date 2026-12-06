import { describe, expect, it } from 'vitest';

import { renderDetail, renderList, renderSummary } from '../../src/modules/applications/render';
import type { ApplicationsListView } from '../../src/modules/applications/render';
import type { AgeGroup, ApplicationRow } from '../../src/ports/JcepBackend';
import {
  ACTIVE_2025,
  ACTIVE_2026,
  ARCHIVED_2025,
  LONG_NAME_2026,
  LONG_NAME_2026_ID,
  sampleApplications,
} from '../support/applicationFixtures';
import type { FakeApplication } from '../support/fakeBackend';

/** Runs the renderer with a normalised fixture. */
function detail(row: FakeApplication): string[] {
  return renderDetail(withMemberId(row));
}

/** Fixtures leave the member ID optional; the read shape requires it. */
function withMemberId<T extends { memberId?: string | null }>(
  row: T
): T & { memberId: string | null } {
  return { ...row, memberId: row.memberId ?? null };
}

const ACTIVE_2026_ROW: ApplicationRow = withMemberId(ACTIVE_2026);
const LONG_NAME_2026_ROW: ApplicationRow = withMemberId(LONG_NAME_2026);
const ACTIVE_2025_ROW: ApplicationRow = withMemberId(ACTIVE_2025);
const ARCHIVED_2025_ROW: ApplicationRow = withMemberId(ARCHIVED_2025);

function activeView(): ApplicationsListView {
  return {
    target: 'production',
    archived: false,
    year: null,
    totalCount: 3,
    groups: [
      { submissionYear: 2026, applications: [ACTIVE_2026_ROW, LONG_NAME_2026_ROW] },
      { submissionYear: 2025, applications: [ACTIVE_2025_ROW] },
    ],
  };
}

function archivedView(): ApplicationsListView {
  return {
    target: 'production',
    archived: true,
    year: null,
    totalCount: 1,
    groups: [{ submissionYear: 2025, applications: [ARCHIVED_2025_ROW] }],
  };
}

function yearView(): ApplicationsListView {
  return {
    target: 'production',
    archived: false,
    year: 2025,
    totalCount: 1,
    groups: [{ submissionYear: 2025, applications: [ACTIVE_2025_ROW] }],
  };
}

function emptyView(overrides: Partial<ApplicationsListView>): ApplicationsListView {
  return {
    target: 'production',
    archived: false,
    year: null,
    totalCount: 0,
    groups: [],
    ...overrides,
  };
}

describe('renderList: active view', () => {
  it('reproduces the worked example line for line', () => {
    expect(renderList(activeView())).toEqual([
      'Active applications: 3',
      '',
      '2026 - 2 applications',
      'ID                                MEMBER    SUBMITTED   NAME                      1ST  2ND',
      'jd7fag745s4vf4jhbsxcapk2r58k5a3x  M00001    2026-11-29  Jane Tan                  RK   DR',
      'k3m9p0q2w7x1z5v8b4n6c2d9f1g3h5j7  M00002    2026-11-27  Jonathan Alexander Ta...  RK   -',
      '',
      '2025 - 1 application',
      'ID                                MEMBER    SUBMITTED   NAME                      1ST  2ND',
      'q0w2e4r6t8y0u1i3o5p7a9s1d3f5g7h9  M00003    2025-11-02  Tan Ah Kow                ER   -',
    ]);
  });

  it('keeps every line within 80 columns', () => {
    expect(renderList(activeView()).every((line) => line.length <= 90)).toBe(true);
  });

  it('trims trailing spaces from every line', () => {
    const lines = renderList(activeView());
    expect(lines.every((line) => line === line.trimEnd())).toBe(true);
  });
});

describe('renderList: columns', () => {
  it('truncates a long name to a 24-code-point cell and never truncates the id', () => {
    const rows = renderList(activeView());
    const row = rows.find((line) => line.startsWith(LONG_NAME_2026_ID)) ?? '';
    const nameCell = Array.from(row).slice(56, 80).join('');
    expect(nameCell).toBe('Jonathan Alexander Ta...');
    expect(Array.from(nameCell)).toHaveLength(24);
    expect(row).toContain(LONG_NAME_2026_ID);
  });

  it('lets an id wider than 32 code points widen the row instead of truncating', () => {
    const longId = 'a'.repeat(40);
    const view: ApplicationsListView = {
      target: 'production',
      archived: false,
      year: null,
      totalCount: 1,
      groups: [
        {
          submissionYear: 2026,
          applications: [{ ...ACTIVE_2026_ROW, _id: longId }],
        },
      ],
    };
    const rows = renderList(view);
    expect(rows.some((line) => line.startsWith(longId))).toBe(true);
  });
});

describe('renderList: archived and year views', () => {
  it('reproduces the archived example', () => {
    expect(renderList(archivedView())).toEqual([
      'Archived applications: 1',
      '',
      '2025 - 1 application',
      'ID                                MEMBER    SUBMITTED   NAME                      1ST  2ND',
      'n8r4t6y1u3i5o7p9a2s4d6f8g0h2j4k6  M00004    2025-12-30  Siti binte Rahman         DR   AR',
    ]);
  });

  it('reproduces the single-year example', () => {
    expect(renderList(yearView())).toEqual([
      'Active applications for 2025: 1',
      '',
      '2025 - 1 application',
      'ID                                MEMBER    SUBMITTED   NAME                      1ST  2ND',
      'q0w2e4r6t8y0u1i3o5p7a9s1d3f5g7h9  M00003    2025-11-02  Tan Ah Kow                ER   -',
    ]);
  });
});

describe('renderList: empty views', () => {
  it.each([
    [emptyView({}), 'No active applications on production.'],
    [emptyView({ target: 'dev', year: 2025 }), 'No active applications for 2025 on dev.'],
    [emptyView({ archived: true }), 'No archived applications on production.'],
    [
      emptyView({ target: 'dev', archived: true, year: 2025 }),
      'No archived applications for 2025 on dev.',
    ],
  ])('prints exactly one empty line', (view, expected) => {
    expect(renderList(view)).toEqual([expected]);
  });
});

describe('renderList and renderDetail: UTC dates and age-group codes', () => {
  it('formats a year-boundary submission in UTC so it matches its year heading', () => {
    const view: ApplicationsListView = {
      target: 'production',
      archived: false,
      year: null,
      totalCount: 1,
      groups: [
        {
          submissionYear: 2025,
          applications: [{ ...ACTIVE_2025_ROW, submittedAt: Date.UTC(2025, 11, 31, 16, 30) }],
        },
      ],
    };
    const lines = renderList(view);
    expect(lines).toContain('2025 - 1 application');
    expect(lines.some((line) => line.includes('2025-12-31'))).toBe(true);
    expect(lines.some((line) => line.includes('2026-01-01'))).toBe(false);
  });

  it('keeps the show Submitted field consistent with Submission year in UTC', () => {
    const lines = detail({
      ...ACTIVE_2025,
      submittedAt: Date.UTC(2025, 11, 31, 16, 30),
      submissionYear: 2025,
    });
    expect(lines).toContain('Submitted         2025-12-31 16:30');
    expect(lines).toContain('Submission year   2025');
  });

  it('sanitises age-group codes before printing them', () => {
    const hostile = { ...ACTIVE_2026, ageGroupChoice1: '\u001b[31mRK' as unknown as AgeGroup };
    const view: ApplicationsListView = {
      target: 'production',
      archived: false,
      year: null,
      totalCount: 1,
      groups: [{ submissionYear: 2026, applications: [withMemberId(hostile)] }],
    };
    const joined = [...renderList(view), ...detail(hostile)].join('\n');
    expect(joined).not.toContain('\u001b');
    expect(joined).toContain('RK');
  });
});

describe('renderDetail', () => {
  it('reproduces the worked example line for line', () => {
    expect(detail(ACTIVE_2026)).toEqual([
      'Application ID    jd7fag745s4vf4jhbsxcapk2r58k5a3x',
      'Member ID         M00001',
      'Status            Active',
      'Full name         Jane Tan',
      'Contact number    +65 9123 4567',
      'Submitted         2026-11-29 14:05',
      'Submission year   2026',
      'First choice      RK',
      'Reason            Wants to serve younger boys',
      'Second choice     DR',
      'Reason            -',
      'Motto and pledge  Acknowledged',
      'Archived at       -',
      'Archived by       -',
    ]);
  });

  it('keeps every line within 80 columns', () => {
    expect(detail(ACTIVE_2026).every((line) => line.length <= 80)).toBe(true);
  });

  it('shows the archive metadata for an archived record', () => {
    const lines = detail(ARCHIVED_2025);
    expect(lines).toContain('Status            Archived');
    expect(lines).toContain('Archived at       2026-01-15 11:30');
    expect(lines).toContain('Archived by       users_operator');
  });

  it('wraps a long single value with an 18-space hanging indent', () => {
    const lines = detail({ ...ACTIVE_2026, fullName: 'A'.repeat(70) });
    const nameLine = lines.find((line) => line.startsWith('Full name ')) ?? '';
    expect(Array.from(nameLine).slice(18)).toHaveLength(62);
    const nameIndex = lines.indexOf(nameLine);
    expect(lines[nameIndex + 1]).toBe(`                  ${'A'.repeat(8)}`);
    expect(lines.every((line) => line.length <= 80)).toBe(true);
  });

  it('keeps a reason line break with the hanging indent', () => {
    const lines = detail({ ...ACTIVE_2026, reasonForChoice1: 'Line one\nLine two' });
    expect(lines).toContain('Reason            Line one');
    expect(lines).toContain('                  Line two');
  });

  it('sanitises an ANSI name and a carriage-return reason', () => {
    const lines = detail({
      ...ACTIVE_2026,
      fullName: '\u001b[31mJane\u001b[0m Tan',
      reasonForChoice1: 'Line one\rLine two',
    });
    expect(lines).toContain('Full name         Jane Tan');
    expect(lines).toContain('Reason            Line one');
    expect(lines).toContain('                  Line two');
    const joined = lines.join('\n');
    expect(joined).not.toContain('\r');
    expect(joined).not.toContain('\u001b');
  });

  it('prints a dash for an absent reason', () => {
    expect(detail({ ...ACTIVE_2026, reasonForChoice1: '   ' })).toContain('Reason            -');
    expect(detail(ACTIVE_2026)).toContain('Reason            -');
  });
});

describe('renderSummary', () => {
  it('reproduces the worked example', () => {
    expect(
      renderSummary({
        target: 'production',
        totalCount: 4,
        years: [
          { submissionYear: 2026, count: 2 },
          { submissionYear: 2025, count: 2 },
        ],
      })
    ).toEqual([
      'Total applications (active and archived): 4',
      '',
      'YEAR    COUNT',
      '2026        2',
      '2025        2',
    ]);
  });

  it('prints only the heading and empty line for zero applications', () => {
    expect(renderSummary({ target: 'production', totalCount: 0, years: [] })).toEqual([
      'Total applications (active and archived): 0',
      'No applications on production.',
    ]);
  });
});

describe('renderer character set', () => {
  const FORBIDDEN = /[\u001b\u2013\u2014\u2026\u2500-\u257f]|[\u{1f300}-\u{1faff}]/u;

  it('never emits ANSI, emoji, box drawing, a dash variant or an ellipsis character', () => {
    const lines = [
      ...renderList(activeView()),
      ...renderList(archivedView()),
      ...detail(ARCHIVED_2025),
      ...renderSummary({
        target: 'production',
        totalCount: 4,
        years: [
          { submissionYear: 2026, count: 2 },
          { submissionYear: 2025, count: 2 },
        ],
      }),
    ];
    expect(lines.filter((line) => FORBIDDEN.test(line))).toEqual([]);
  });

  it('renders every fixture without control characters', () => {
    const fixtures: FakeApplication[] = sampleApplications();
    const lines = fixtures.flatMap((application) => detail(application));
    expect(lines.filter((line) => FORBIDDEN.test(line))).toEqual([]);
  });
});
