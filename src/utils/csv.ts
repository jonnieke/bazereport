/**
 * Standard CSV generation and injection defense for Baze reconciliation.
 */

/**
 * Escapes a cell value for CSV output, guarding against CSV injection formulas (=, +, -, @).
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  let s = String(value ?? '');
  if (/^[\s]*[=+@-]/.test(s) && typeof value !== 'number') {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

/**
 * Serializes a 2D array of cells into a well-formed RFC 4180 CSV string with CRLF line endings.
 */
export function generateCsvText(rows: (string | number | null | undefined)[][]): string {
  return rows.map(row => row.map(escapeCsvCell).join(',')).join('\r\n');
}
