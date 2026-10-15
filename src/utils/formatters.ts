/**
 * Standard financial and number formatting for Baze reconciliation.
 */

const KES_FORMATTER = new Intl.NumberFormat('en-KE', {
  style: 'currency',
  currency: 'KES',
});

export type MoneyFallback = 'pending' | 'unavailable' | 'dash';

/**
 * Formats an integer-cent amount into standard Kenyan Shillings (e.g. KES 79,868.00).
 */
export function formatMoney(
  cents: number | null,
  fallback: MoneyFallback = 'pending'
): string {
  if (cents === null) {
    if (fallback === 'unavailable') return 'Unavailable in workbook';
    if (fallback === 'dash') return '—';
    return 'Pending revenue';
  }
  return KES_FORMATTER.format(cents / 100);
}

/**
 * Canonical money helper for backward compatibility.
 */
export const money = (cents: number | null): string => formatMoney(cents, 'pending');

/**
 * Converts integer cents to a decimal currency amount or null.
 */
export function centsToDecimal(cents: number | null | undefined): number | null {
  return cents == null ? null : cents / 100;
}

/**
 * Formats whole view counts with digit grouping.
 */
export function formatCount(count: number | null): string {
  return count === null ? '—' : count.toLocaleString();
}

/**
 * Formats a percentage value (e.g. 60 -> "60%" or 45.5 -> "45.5%").
 */
export function formatPercent(value: number | null, decimals = 1): string {
  if (value === null) return '—';
  return `${value.toFixed(decimals)}%`;
}
