import { fitColumn } from '../core/terminalSafe';

/** Column where detail values start, counted from column 0. */
export const DETAIL_LABEL_WIDTH = 18;
export const LIST_GAP = '  ';

/** `Label             value` — callers pass already-sanitised values. */
export function detailLine(label: string, value: string): string {
  return `${label.padEnd(DETAIL_LABEL_WIDTH)}${value}`;
}

/**
 * Header plus one fixed-width line per row. Every cell except the last is fitted to its column
 * width and padded; the last cell is printed as-is so trailing space never appears.
 */
export function tableLines(
  headers: readonly string[],
  widths: readonly number[],
  rows: readonly (readonly string[])[]
): string[] {
  const line = (cells: readonly string[]): string =>
    cells
      .map((cell, index) =>
        index === cells.length - 1
          ? cell
          : fitColumn(cell, widths[index] ?? 0).padEnd(widths[index] ?? 0)
      )
      .join(LIST_GAP)
      .trimEnd();
  return [line(headers), ...rows.map(line)];
}
