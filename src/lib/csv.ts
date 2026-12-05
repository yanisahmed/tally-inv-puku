/**
 * CSV export helpers.
 *
 * Values are written with a UTF-8 byte order mark so spreadsheet applications
 * open Bangla text correctly.
 */

/** Escape a single CSV field. */
export function csvField(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  const text = typeof value === 'string' ? value : String(value);

  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

/** Build a CSV document from a header row and data rows. */
export function buildCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvField).join(',')];

  for (const row of rows) {
    lines.push(row.map(csvField).join(','));
  }

  return lines.join('\r\n');
}

/** The response headers used for a CSV download. */
export function csvHeaders(filename: string): Record<string, string> {
  return {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
  };
}

/** Prepend the UTF-8 byte order mark. */
export function withBom(csv: string): string {
  return `﻿${csv}`;
}
