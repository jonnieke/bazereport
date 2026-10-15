/**
 * Canonical date utilities for Baze reconciliation.
 * Uses UTC dates to avoid timezone shift errors across reporting months.
 */

const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates a YYYY-MM month string.
 */
export function isValidMonthKey(month: unknown): month is string {
  return typeof month === 'string' && MONTH_REGEX.test(month);
}

/**
 * Validates a strict YYYY-MM-DD ISO date string.
 */
export function isValidIsoDate(date: unknown): date is string {
  if (typeof date !== 'string' || !DATE_REGEX.test(date)) return false;
  const parsed = Date.parse(date);
  if (!Number.isFinite(parsed)) return false;
  return new Date(date).toISOString().slice(0, 10) === date;
}

/**
 * Returns the last ISO calendar day of a YYYY-MM month (e.g. "2026-09" -> "2026-09-30").
 */
export function getMonthLastDay(month: string): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return date.toISOString().slice(0, 10);
}

/**
 * Returns the full date bounds for a reporting month.
 */
export function getMonthDateRange(month: string): { startDate: string; endDate: string } {
  return {
    startDate: `${month}-01`,
    endDate: getMonthLastDay(month),
  };
}

/**
 * Formats a YYYY-MM month into a localized string (e.g. "September 2026").
 */
export function formatDisplayMonth(month: string): string {
  return new Date(`${month}-02T00:00:00Z`).toLocaleDateString('en-KE', {
    month: 'long',
    year: 'numeric',
  });
}
