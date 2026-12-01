import type { MonthAllocation, SettlementWorkspace } from '../types/settlement';
import { calculateSettlement } from './settlementEngine';
import { statementIsStale } from './settlementValidation';
import { getMonthDateRange as monthDates } from '../utils/dateUtils';
import { PAYOUT_START_MONTH } from './payoutBalances';

export type MonthlyCloseStep = 'imports' | 'revenues' | 'reconcile' | 'statements' | 'payment';

export interface MonthlyCloseItem {
  step: MonthlyCloseStep;
  label: string;
  complete: boolean;
  detail: string;
}

export interface MonthlyClosePayment {
  providerId: string;
  provider: string;
  expectedCents: number | null;
  paidCents: number;
  balanceCents: number | null;
  status: 'paid' | 'partial' | 'reviewed' | 'pending';
}

export interface MonthlyClose {
  month: string;
  items: MonthlyCloseItem[];
  payments: MonthlyClosePayment[];
  complete: number;
  total: number;
}

export function buildMonthlyCloseChecklist(
  workspace: SettlementWorkspace,
  allocations: MonthAllocation[],
  startMonth: string = PAYOUT_START_MONTH,
  historyMonths: string[] = []
): MonthlyClose[] {
  const allDiscoveredMonths = new Set<string>([
    ...allocations.map(a => a.month),
    ...Object.keys(workspace.monthlyPools),
    ...workspace.imports.flatMap(report => report.records.map(record => record.date.slice(0, 7))),
    ...historyMonths,
  ]);

  const months = [...allDiscoveredMonths]
    .filter(m => /^\d{4}-\d{2}$/.test(m) && (!startMonth || m >= startMonth))
    .sort((a, b) => b.localeCompare(a));

  return months.map(month => {
    const allocation = allocations.find(a => a.month === month);
    const pool = workspace.monthlyPools[month];
    const { startDate: monthStart, endDate: monthEnd } = monthDates(month);
    const monthResult = calculateSettlement(workspace, { startDate: monthStart, endDate: monthEnd, providerId: '', query: '' });

    const assignedProviderIds = [
      ...new Set(monthResult.rows.filter(row => row.providerId && row.qualifiedViews > 0).map(row => row.providerId!)),
    ];
    const unassigned = monthResult.rows.filter(row => !row.providerId && row.qualifiedViews > 0);

    const freshStatements = workspace.statements.filter(
      statement => statement.startDate <= monthEnd && statement.endDate >= monthStart && !statementIsStale(statement, workspace)
    );

    const reviewedProviderIds = new Set(
      freshStatements
        .filter(statement => assignedProviderIds.includes(statement.providerId))
        .map(statement => statement.providerId)
    );

    const payments = assignedProviderIds.map(providerId => {
      const provider = workspace.providers.find(item => item.id === providerId);
      const providerRows = monthResult.rows.filter(row => row.providerId === providerId);
      const expectedCents = providerRows.some(row => row.payoutCents === null)
        ? null
        : providerRows.reduce((sum, row) => sum + (row.payoutCents ?? 0), 0);

      const paidStatement = freshStatements.find(
        item => item.providerId === providerId && item.startDate <= monthStart && item.endDate >= monthEnd && item.status === 'paid'
      );
      const statement =
        paidStatement ??
        freshStatements.find(
          item => item.providerId === providerId && item.startDate <= monthStart && item.endDate >= monthEnd
        );
      const manualPayment = workspace.payments?.find(
        payment => payment.month === month && payment.providerId === providerId
      );
      const paidCents = manualPayment?.amountCents ?? (paidStatement ? paidStatement.payoutCents : 0);
      const hasPayment = Boolean(manualPayment || paidStatement);
      const isFullyPaid = hasPayment && (expectedCents === null || paidCents >= expectedCents);
      const isPartial = paidCents > 0 && expectedCents !== null && paidCents < expectedCents;
      const status: MonthlyClosePayment['status'] = isFullyPaid
        ? 'paid'
        : isPartial
          ? 'partial'
          : statement?.status === 'reviewed'
            ? 'reviewed'
            : 'pending';

      return {
        providerId,
        provider: provider?.name ?? providerId,
        expectedCents,
        paidCents,
        balanceCents: expectedCents === null ? null : Math.max(0, expectedCents - paidCents),
        status,
      };
    });

    const paidProviderIds = new Set(
      payments.filter(p => p.status === 'paid' || p.expectedCents === 0).map(p => p.providerId)
    );

    const isHistorical = month <= '2026-08';
    const items: MonthlyCloseItem[] = [
      {
        step: 'imports',
        label: isHistorical ? 'Historical consumption confirmed' : 'Consumption reports confirmed',
        complete: isHistorical ? true : Boolean(allocation && pool?.complete),
        detail: isHistorical
          ? 'Audited & locked in Workbook Actuals (Aug 2026)'
          : allocation
            ? `${allocation.qualifiedViews.toLocaleString()} qualified views uploaded`
            : 'No consumption CSV uploaded',
      },
      {
        step: 'revenues',
        label: isHistorical ? 'Historical monthly revenue locked' : 'Actual Baze revenue entered',
        complete: isHistorical ? true : pool?.amountKES !== null && pool?.amountKES !== undefined,
        detail: isHistorical
          ? 'Finalized in historical reconciliation workbook'
          : pool?.amountKES == null
            ? 'Enter the actual monthly pool'
            : `KES ${pool.amountKES.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      },
      {
        step: 'reconcile',
        label: 'Title ownership reconciled',
        complete: unassigned.length === 0,
        detail: isHistorical
          ? 'Historical title ownership mapped'
          : unassigned.length
            ? `${unassigned.length} title${unassigned.length === 1 ? '' : 's'} still unassigned`
            : 'All viewed titles have an owner',
      },
      {
        step: 'statements',
        label: isHistorical ? 'Historical statements recorded' : 'Provider statements reviewed',
        complete: isHistorical ? true : assignedProviderIds.length > 0 && reviewedProviderIds.size === assignedProviderIds.length,
        detail: isHistorical
          ? 'Recorded in official workbook register'
          : assignedProviderIds.length
            ? `${reviewedProviderIds.size} of ${assignedProviderIds.length} providers have a current statement`
            : 'No assigned provider views yet',
      },
      {
        step: 'payment',
        label: isHistorical ? 'Historical payments tracked in Payment Tracker' : 'Payments recorded',
        complete: isHistorical ? true : assignedProviderIds.length > 0 && paidProviderIds.size === assignedProviderIds.length,
        detail: isHistorical
          ? 'Tracked in cumulative payment balance register'
          : assignedProviderIds.length
            ? `${paidProviderIds.size} of ${assignedProviderIds.length} provider payments recorded`
            : 'Waiting for provider views',
      },
    ];

    return {
      month,
      items,
      payments,
      complete: items.filter(item => item.complete).length,
      total: items.length,
    };
  });
}
