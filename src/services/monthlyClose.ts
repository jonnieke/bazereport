import type { MonthAllocation, SettlementWorkspace } from '../types/settlement';
import { calculateSettlement } from './settlementEngine';
import { statementIsStale } from './settlementValidation';

export type MonthlyCloseStep = 'imports' | 'revenues' | 'reconcile' | 'statements' | 'payment';
export interface MonthlyCloseItem { step: MonthlyCloseStep; label: string; complete: boolean; detail: string }
export interface MonthlyClosePayment { providerId: string; provider: string; expectedCents: number | null; paidCents: number; balanceCents: number | null; status: 'paid' | 'reviewed' | 'pending' }
export interface MonthlyClose { month: string; items: MonthlyCloseItem[]; payments: MonthlyClosePayment[]; complete: number; total: number }

const monthDates = (month: string) => {
  const last = new Date(`${month}-01T00:00:00Z`);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return { startDate: `${month}-01`, endDate: last.toISOString().slice(0, 10) };
};

export function buildMonthlyCloseChecklist(workspace: SettlementWorkspace, allocations: MonthAllocation[]): MonthlyClose[] {
  const months = [...new Set([...allocations.map(a => a.month), ...Object.keys(workspace.monthlyPools)])].filter(m => m >= '2026-09').sort((a, b) => b.localeCompare(a));
  return months.map(month => {
    const allocation = allocations.find(a => a.month === month);
    const pool = workspace.monthlyPools[month];
    const monthResult = calculateSettlement(workspace, { ...monthDates(month), providerId: '', query: '' });
    const assignedProviderIds = [...new Set(monthResult.rows.filter(row => row.providerId && row.qualifiedViews > 0).map(row => row.providerId!))];
    const unassigned = monthResult.rows.filter(row => !row.providerId && row.qualifiedViews > 0);
    const freshStatements = workspace.statements.filter(statement => statement.startDate <= `${month}-31` && statement.endDate >= `${month}-01` && !statementIsStale(statement, workspace));
    const reviewedProviderIds = new Set(freshStatements.filter(statement => assignedProviderIds.includes(statement.providerId)).map(statement => statement.providerId));
    const paidProviderIds = new Set((workspace.payments ?? []).filter(payment => payment.month === month && assignedProviderIds.includes(payment.providerId)).map(payment => payment.providerId));
    const payments = assignedProviderIds.map(providerId => {
      const provider = workspace.providers.find(item => item.id === providerId);
      const providerRows = monthResult.rows.filter(row => row.providerId === providerId);
      const expectedCents = providerRows.some(row => row.payoutCents === null) ? null : providerRows.reduce((sum, row) => sum + (row.payoutCents ?? 0), 0);
      const statement = freshStatements.find(item => item.providerId === providerId && item.startDate <= `${month}-01` && item.endDate >= monthDates(month).endDate);
      const manualPayment = workspace.payments?.find(payment => payment.month === month && payment.providerId === providerId);
      const paidCents = manualPayment?.amountCents ?? 0;
      const status: MonthlyClosePayment['status'] = manualPayment ? 'paid' : statement?.status === 'reviewed' ? 'reviewed' : 'pending';
      return { providerId, provider: provider?.name ?? providerId, expectedCents, paidCents, balanceCents: expectedCents === null ? null : Math.max(0, expectedCents - paidCents), status };
    });
    const items: MonthlyCloseItem[] = [
      { step: 'imports', label: 'Consumption reports confirmed', complete: !!allocation && !!pool?.complete, detail: allocation ? `${allocation.qualifiedViews.toLocaleString()} qualified views uploaded` : 'No consumption CSV uploaded' },
      { step: 'revenues', label: 'Actual Baze revenue entered', complete: pool?.amountKES !== null && pool?.amountKES !== undefined, detail: pool?.amountKES == null ? 'Enter the actual monthly pool' : `KES ${pool.amountKES.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` },
      { step: 'reconcile', label: 'Title ownership reconciled', complete: unassigned.length === 0, detail: unassigned.length ? `${unassigned.length} title${unassigned.length === 1 ? '' : 's'} still unassigned` : 'All viewed titles have an owner' },
      { step: 'statements', label: 'Provider statements reviewed', complete: assignedProviderIds.length > 0 && reviewedProviderIds.size === assignedProviderIds.length, detail: assignedProviderIds.length ? `${reviewedProviderIds.size} of ${assignedProviderIds.length} providers have a current statement` : 'No assigned provider views yet' },
      { step: 'payment', label: 'Payments recorded', complete: assignedProviderIds.length > 0 && paidProviderIds.size === assignedProviderIds.length, detail: assignedProviderIds.length ? `${paidProviderIds.size} of ${assignedProviderIds.length} provider payments recorded` : 'Waiting for provider views' },
    ];
    return { month, items, payments, complete: items.filter(item => item.complete).length, total: items.length };
  });
}
