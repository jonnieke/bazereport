import type { ProviderPaymentRecord, SettlementWorkspace } from '../types/settlement';
import type { WorkbookHistory } from './workbookHistory';
import { calculateSettlement, catalogWithDiscoveredTitles, titleKey } from './settlementEngine';
import { getMonthLastDay } from '../utils/dateUtils';

/** Providers are only paid once their cumulative unpaid earnings reach this amount. */
export const PAYOUT_THRESHOLD_CENTS = 100_000; // KES 1,000
/** Earnings are accumulated from this month onward. */
export const PAYOUT_START_MONTH = '2026-01';

export interface PaymentRow {
  month: string;
  providerId: string;
  provider: string;
  /** Provider earnings for the month; null when source figures are unavailable. */
  dueCents: number | null;
  paid?: ProviderPaymentRecord;
}

export type BalanceStatus = 'payable' | 'carry-forward' | 'settled';

export interface UnpaidMonth {
  month: string;
  outstandingCents: number;
}

export interface ProviderBalance {
  providerId: string;
  provider: string;
  /** Cumulative unpaid earnings from the start month. */
  outstandingCents: number;
  /** Total already recorded as paid in the window. */
  paidCents: number;
  unpaidMonths: UnpaidMonth[];
  /** Months whose amount is unknown, so the balance may be understated. */
  unavailableMonths: string[];
  status: BalanceStatus;
}

export const paymentRowKey = (month: string, providerId: string) => `${month}/${providerId}`;

/** What is still owed for one provider-month. Null means the amount cannot be determined. */
export function outstandingForRow(row: PaymentRow): number | null {
  if (row.paid) {
    // A recorded payment settles the month; a short payment leaves the remainder owed.
    return row.dueCents === null ? 0 : Math.max(0, row.dueCents - row.paid.amountCents);
  }
  return row.dueCents;
}

/** Builds one row per provider-month from workbook actuals (to Aug 2026) and uploads (Sep 2026+). */
export function buildPaymentRows(workspace: SettlementWorkspace, history: WorkbookHistory): PaymentRow[] {
  const totals = new Map<string, { month: string; providerId: string; provider: string; payouts: (number | null)[] }>();
  const providerNames = new Map([
    ...history.providers.map(provider => [provider.id, provider.name] as const),
    ...workspace.providers.map(provider => [provider.id, provider.name] as const),
  ]);
  const conflicts = new Map<string, Set<string>>();

  for (const conflict of history.summaryConflicts ?? []) {
    for (const providerId of conflict.providerIds.filter((id): id is string => !!id)) {
      const key = paymentRowKey(conflict.month, providerId);
      conflicts.set(key, new Set([...(conflicts.get(key) ?? []), conflict.title]));
    }
  }

  // Content ownership is consistent to the provider across all reporting months.
  // We index the workspace catalog so any title assigned by the user spreads retroactively
  // across all historical summary rows back to January 2026.
  const catalog = catalogWithDiscoveredTitles(workspace);
  const titleToProvider = new Map<string, { providerId: string | null; sharePct: number | null }>();
  for (const title of catalog) {
    for (const name of [title.name, ...title.aliases]) {
      titleToProvider.set(titleKey(name), {
        providerId: title.providerId,
        sharePct: title.sharePct ?? null,
      });
    }
  }

  for (const item of history.summaryRows ?? []) {
    if (item.month > '2026-08') continue;
    const catalogMatch = titleToProvider.get(titleKey(item.title));
    const effectiveProviderId =
      catalogMatch?.providerId !== undefined && catalogMatch.providerId !== null
        ? catalogMatch.providerId
        : item.providerId;

    if (!effectiveProviderId) continue;

    const key = paymentRowKey(item.month, effectiveProviderId);
    const entry = totals.get(key) ?? {
      month: item.month,
      providerId: effectiveProviderId,
      provider: providerNames.get(effectiveProviderId) ?? effectiveProviderId,
      payouts: [],
    };

    let payout = item.ownerCents;
    if ((payout == null || payout === 0) && item.grossCents != null && item.grossCents > 0) {
      const providerObj = workspace.providers.find(p => p.id === effectiveProviderId);
      const share = catalogMatch?.sharePct ?? providerObj?.sharePct ?? 60;
      payout = Math.round((item.grossCents * share) / 100);
    }

    entry.payouts.push(conflicts.has(key) ? null : payout);
    totals.set(key, entry);
  }

  const uploadMonths = new Set(
    [
      ...workspace.imports.flatMap(report => report.records.map(record => record.date.slice(0, 7))),
      ...Object.keys(workspace.monthlyPools),
    ].filter(month => month >= '2026-09')
  );

  for (const month of uploadMonths) {
    const calc = calculateSettlement(workspace, {
      startDate: `${month}-01`,
      endDate: getMonthLastDay(month),
      providerId: '',
      query: '',
    });
    const grouped = new Map<string, { provider: string; payouts: (number | null)[] }>();

    for (const item of calc.visibleRows.filter(item => item.providerId && item.qualifiedViews > 0)) {
      const group = grouped.get(item.providerId!) ?? { provider: item.provider, payouts: [] };
      group.payouts.push(item.payoutCents);
      grouped.set(item.providerId!, group);
    }

    for (const [providerId, group] of grouped) {
      totals.set(paymentRowKey(month, providerId), {
        month,
        providerId,
        provider: group.provider,
        payouts: group.payouts,
      });
    }
  }

  return [...totals.values()]
    .map(
      entry =>
        ({
          month: entry.month,
          providerId: entry.providerId,
          provider: entry.provider,
          dueCents: entry.payouts.some(value => value === null)
            ? null
            : entry.payouts.reduce<number>((sum, value) => sum + (value ?? 0), 0),
          paid: workspace.payments?.find(
            payment => payment.month === entry.month && payment.providerId === entry.providerId
          ),
        }) satisfies PaymentRow
    )
    .sort((a, b) => b.month.localeCompare(a.month) || a.provider.localeCompare(b.provider));
}

/**
 * Sums each provider's unpaid earnings from `startMonth` and applies the minimum payout rule:
 * balances below the threshold are carried forward until the cumulative total reaches it.
 */
export function buildProviderBalances(
  rows: PaymentRow[],
  options: { startMonth?: string; thresholdCents?: number } = {}
): ProviderBalance[] {
  const startMonth = options.startMonth ?? PAYOUT_START_MONTH;
  const thresholdCents = options.thresholdCents ?? PAYOUT_THRESHOLD_CENTS;
  const byProvider = new Map<string, ProviderBalance>();

  for (const row of rows) {
    if (row.month < startMonth) continue;
    const balance = byProvider.get(row.providerId) ?? {
      providerId: row.providerId,
      provider: row.provider,
      outstandingCents: 0,
      paidCents: 0,
      unpaidMonths: [],
      unavailableMonths: [],
      status: 'settled' as BalanceStatus,
    };

    if (row.paid) balance.paidCents += row.paid.amountCents;
    const outstanding = outstandingForRow(row);
    if (outstanding === null) {
      balance.unavailableMonths.push(row.month);
    } else if (outstanding > 0) {
      balance.outstandingCents += outstanding;
      balance.unpaidMonths.push({ month: row.month, outstandingCents: outstanding });
    }
    byProvider.set(row.providerId, balance);
  }

  return [...byProvider.values()]
    .map(balance => ({
      ...balance,
      unpaidMonths: balance.unpaidMonths.sort((a, b) => a.month.localeCompare(b.month)),
      unavailableMonths: balance.unavailableMonths.sort(),
      status: (balance.outstandingCents >= thresholdCents
        ? 'payable'
        : balance.outstandingCents > 0
          ? 'carry-forward'
          : 'settled') as BalanceStatus,
    }))
    .sort(
      (a, b) =>
        b.outstandingCents - a.outstandingCents || a.provider.localeCompare(b.provider)
    );
}
