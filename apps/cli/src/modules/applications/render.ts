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
  summaryEmpty,
  summaryHeading,
} from './copy';
import { fitColumn, sanitizeBlock, sanitizeInline, wrapText } from '../../core/terminalSafe';
import type { TargetLabel } from '../../core/types';
import type { ApplicationRecord, ApplicationRow } from '../../ports/JcepBackend';

const LIST_ID_MIN_WIDTH = 32;
const LIST_SUBMITTED_WIDTH = 10;
const LIST_NAME_WIDTH = 24;
const LIST_CHOICE_WIDTH = 3;
const LIST_GAP = '  ';
const SHOW_LABEL_WIDTH = 18;
const SHOW_VALUE_WIDTH = 62;

export interface ApplicationListGroup {
  submissionYear: number;
  applications: readonly ApplicationRow[];
}

export interface ApplicationsListView {
  target: TargetLabel;
  archived: boolean;
  year: number | null;
  totalCount: number;
  groups: readonly ApplicationListGroup[];
}

export interface SummaryYearCount {
  submissionYear: number;
  count: number;
}

export interface ApplicationsSummaryView {
  target: TargetLabel;
  totalCount: number;
  years: readonly SummaryYearCount[];
}

export function renderList(view: ApplicationsListView): string[] {
  if (view.totalCount === 0) return [emptyListLine(view)];
  const lines: string[] = [listHeading(view), ''];
  view.groups.forEach((group, index) => {
    if (index > 0) lines.push('');
    lines.push(listGroupHeading(group.submissionYear, group.applications.length));
    lines.push(...tableLines(group.applications));
  });
  return lines;
}

function emptyListLine(view: ApplicationsListView): string {
  if (view.archived) return archivedEmptyLine(view);
  return view.year === null
    ? listEmptyActive(view.target)
    : listEmptyActiveYear(view.year, view.target);
}

function archivedEmptyLine(view: ApplicationsListView): string {
  return view.year === null
    ? listEmptyArchived(view.target)
    : listEmptyArchivedYear(view.year, view.target);
}

function listHeading(view: ApplicationsListView): string {
  if (view.archived) return archivedHeading(view);
  return view.year === null
    ? listHeadingActive(view.totalCount)
    : listHeadingActiveYear(view.year, view.totalCount);
}

function archivedHeading(view: ApplicationsListView): string {
  return view.year === null
    ? listHeadingArchived(view.totalCount)
    : listHeadingArchivedYear(view.year, view.totalCount);
}

interface TableCell {
  id: string;
  submitted: string;
  name: string;
  first: string;
  second: string;
}

const TABLE_HEADER: TableCell = {
  id: 'ID',
  submitted: 'SUBMITTED',
  name: 'NAME',
  first: '1ST',
  second: '2ND',
};

function tableLines(applications: readonly ApplicationRow[]): string[] {
  const rows = applications.map(rowCells);
  const idWidth = Math.max(LIST_ID_MIN_WIDTH, ...rows.map((row) => codePointLength(row.id)));
  return [formatRow(TABLE_HEADER, idWidth), ...rows.map((row) => formatRow(row, idWidth))];
}

function rowCells(application: ApplicationRow): TableCell {
  return {
    id: sanitizeInline(application._id),
    submitted: formatUtcDate(application.submittedAt),
    name: fitColumn(sanitizeInline(application.fullName), LIST_NAME_WIDTH),
    first: sanitizeInline(application.ageGroupChoice1),
    second: sanitizeInline(application.ageGroupChoice2 ?? '-'),
  };
}

function formatRow(cells: TableCell, idWidth: number): string {
  return [
    padCell(cells.id, idWidth),
    padCell(cells.submitted, LIST_SUBMITTED_WIDTH),
    padCell(cells.name, LIST_NAME_WIDTH),
    padCell(cells.first, LIST_CHOICE_WIDTH),
    padCell(cells.second, LIST_CHOICE_WIDTH),
  ]
    .join(LIST_GAP)
    .trimEnd();
}

function padCell(value: string, width: number): string {
  const length = codePointLength(value);
  return length >= width ? value : `${value}${' '.repeat(width - length)}`;
}

function codePointLength(value: string): number {
  return Array.from(value).length;
}

/** Printed for a value that is not stored on the application. */
const SHOW_ABSENT = '-';

export function renderDetail(record: ApplicationRecord): string[] {
  const lines: string[] = [];
  singleValue(lines, 'Application ID', sanitizeInline(record._id));
  singleValue(lines, 'Status', archivedStatus(record));
  singleValue(lines, 'Full name', sanitizeInline(record.fullName));
  singleValue(lines, 'Contact number', sanitizeInline(record.contactNumber));
  singleValue(lines, 'Submitted', formatUtcDateTime(record.submittedAt));
  singleValue(lines, 'Submission year', String(record.submissionYear));
  singleValue(lines, 'First choice', sanitizeInline(record.ageGroupChoice1));
  multiValue(lines, 'Reason', record.reasonForChoice1);
  singleValue(lines, 'Second choice', sanitizeInline(orAbsent(record.ageGroupChoice2)));
  multiValue(lines, 'Reason', record.reasonForChoice2);
  singleValue(lines, 'Motto and pledge', mottoLabel(record));
  singleValue(lines, 'Archived at', archivedAtLabel(record));
  singleValue(lines, 'Archived by', archivedByLabel(record));
  return lines.map((line) => line.trimEnd());
}

function archivedStatus(record: ApplicationRecord): string {
  return record.archivedAt === null ? 'Active' : 'Archived';
}

function orAbsent(value: string | null): string {
  return value ?? SHOW_ABSENT;
}

function mottoLabel(record: ApplicationRecord): string {
  return record.acknowledgedMottoAndPledge ? 'Acknowledged' : 'Not acknowledged';
}

function archivedAtLabel(record: ApplicationRecord): string {
  return record.archivedAt === null ? SHOW_ABSENT : formatUtcDateTime(record.archivedAt);
}

function archivedByLabel(record: ApplicationRecord): string {
  return record.archivedBy === null ? SHOW_ABSENT : sanitizeInline(record.archivedBy);
}

function singleValue(lines: string[], label: string, value: string): void {
  emitChunks(lines, label, wrapText(value, SHOW_VALUE_WIDTH));
}

function multiValue(lines: string[], label: string, text: string | null): void {
  const value = text === null || text.trim() === '' ? SHOW_ABSENT : sanitizeBlock(text);
  const chunks = value.split('\n').flatMap((line) => wrapText(line, SHOW_VALUE_WIDTH));
  emitChunks(lines, label, chunks);
}

function emitChunks(lines: string[], label: string, chunks: readonly string[]): void {
  const [first = '', ...rest] = chunks;
  lines.push(`${label.padEnd(SHOW_LABEL_WIDTH)}${first}`);
  for (const chunk of rest) lines.push(`${' '.repeat(SHOW_LABEL_WIDTH)}${chunk}`);
}

export function renderSummary(view: ApplicationsSummaryView): string[] {
  const heading = summaryHeading(view.totalCount);
  if (view.totalCount === 0) return [heading, summaryEmpty(view.target)];
  return [
    heading,
    '',
    summaryHeader(),
    ...view.years.map((entry) => summaryRow(entry.submissionYear, entry.count)),
  ];
}

function summaryHeader(): string {
  return `${'YEAR'.padEnd(6)}  ${'COUNT'.padStart(5)}`;
}

function summaryRow(year: number, count: number): string {
  return `${String(year).padEnd(6)}  ${String(count).padStart(5)}`;
}

/** UTC so a row can never contradict the server's UTC `submissionYear`. */
function formatUtcDate(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getUTCFullYear()}-${twoDigits(date.getUTCMonth() + 1)}-${twoDigits(date.getUTCDate())}`;
}

function formatUtcDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  return `${formatUtcDate(timestamp)} ${twoDigits(date.getUTCHours())}:${twoDigits(date.getUTCMinutes())}`;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}
