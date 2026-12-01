import { useMemo, useState } from 'react';
import type { MonthAllocation, SettlementWorkspace } from '../../types/settlement';
import {
  buildMonthlyCloseChecklist,
  type MonthlyCloseItem,
  type MonthlyClosePayment,
  type MonthlyCloseStep,
} from '../../services/monthlyClose';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Circle,
  HelpCircle,
  RotateCcw,
  Search,
} from 'lucide-react';
import { Empty, Panel } from './WorkspaceUI';
import { money } from '../../services/settlementEngine';
import { formatDisplayMonth } from '../../utils/dateUtils';
import { PAYOUT_START_MONTH } from '../../services/payoutBalances';

const actionLabels: Record<MonthlyCloseStep, string> = {
  imports: 'Review reports',
  revenues: 'Enter revenue',
  reconcile: 'Assign titles',
  statements: 'Review statements',
  payment: 'Track provider payments',
};

export type ResultsSortOption =
  | 'expected-desc'
  | 'expected-asc'
  | 'balance-desc'
  | 'balance-asc'
  | 'alpha-asc'
  | 'alpha-desc'
  | 'paid-desc';

export function MonthlyCloseChecklist({
  workspace,
  allocations,
  historyMonths = [],
  onNavigate,
}: {
  workspace: SettlementWorkspace;
  allocations: MonthAllocation[];
  historyMonths?: string[];
  onNavigate: (step: MonthlyCloseStep) => void;
}) {
  const allMonths = useMemo(
    () => buildMonthlyCloseChecklist(workspace, allocations, PAYOUT_START_MONTH, historyMonths),
    [workspace, allocations, historyMonths]
  );

  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [monthStatusFilter, setMonthStatusFilter] = useState<'all' | 'in-progress' | 'closed'>('all');
  const [monthOrder, setMonthOrder] = useState<'newest' | 'oldest'>('newest');
  const [resultsSort, setResultsSort] = useState<ResultsSortOption>('expected-desc');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | 'pending' | 'paid'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showInfo, setShowInfo] = useState<boolean>(false);

  const availableMonthKeys = useMemo(
    () => allMonths.map(m => m.month),
    [allMonths]
  );

  const filteredMonths = useMemo(() => {
    let result = [...allMonths];

    if (selectedMonth !== 'all') {
      result = result.filter(m => m.month === selectedMonth);
    }

    if (monthStatusFilter === 'closed') {
      result = result.filter(m => m.complete === m.total);
    } else if (monthStatusFilter === 'in-progress') {
      result = result.filter(m => m.complete < m.total);
    }

    if (monthOrder === 'oldest') {
      result.sort((a, b) => a.month.localeCompare(b.month));
    } else {
      result.sort((a, b) => b.month.localeCompare(a.month));
    }

    return result;
  }, [allMonths, selectedMonth, monthStatusFilter, monthOrder]);

  const summary = useMemo(() => {
    const totalMonths = allMonths.length;
    const closedMonths = allMonths.filter(m => m.complete === m.total).length;
    const inProgressMonths = totalMonths - closedMonths;
    let totalExpectedCents = 0;
    let totalPaidCents = 0;
    let totalBalanceCents = 0;

    for (const m of allMonths) {
      for (const p of m.payments) {
        totalExpectedCents += p.expectedCents ?? 0;
        totalPaidCents += p.paidCents;
        totalBalanceCents += p.balanceCents ?? 0;
      }
    }

    return {
      totalMonths,
      closedMonths,
      inProgressMonths,
      totalExpectedCents,
      totalPaidCents,
      totalBalanceCents,
    };
  }, [allMonths]);

  function handleColumnSort(col: 'provider' | 'expected' | 'balance' | 'paid') {
    if (col === 'provider') {
      setResultsSort(current => (current === 'alpha-asc' ? 'alpha-desc' : 'alpha-asc'));
    } else if (col === 'expected') {
      setResultsSort(current => (current === 'expected-desc' ? 'expected-asc' : 'expected-desc'));
    } else if (col === 'balance') {
      setResultsSort(current => (current === 'balance-desc' ? 'balance-asc' : 'balance-desc'));
    } else if (col === 'paid') {
      setResultsSort(current => (current === 'paid-desc' ? 'expected-desc' : 'paid-desc'));
    }
  }

  function getSortedAndFilteredPayments(payments: MonthlyClosePayment[]): MonthlyClosePayment[] {
    const query = searchQuery.trim().toLowerCase();
    const filtered = payments.filter(p => {
      if (paymentStatusFilter === 'pending' && p.status === 'paid') return false;
      if (paymentStatusFilter === 'paid' && p.status !== 'paid') return false;
      if (query && !p.provider.toLowerCase().includes(query)) return false;
      return true;
    });

    return filtered.sort((a, b) => {
      switch (resultsSort) {
        case 'expected-desc':
          return (b.expectedCents ?? -1) - (a.expectedCents ?? -1);
        case 'expected-asc':
          return (a.expectedCents ?? -1) - (b.expectedCents ?? -1);
        case 'balance-desc':
          return (b.balanceCents ?? -1) - (a.balanceCents ?? -1);
        case 'balance-asc':
          return (a.balanceCents ?? -1) - (b.balanceCents ?? -1);
        case 'alpha-asc':
          return a.provider.localeCompare(b.provider, undefined, { sensitivity: 'base' });
        case 'alpha-desc':
          return b.provider.localeCompare(a.provider, undefined, { sensitivity: 'base' });
        case 'paid-desc':
          return b.paidCents - a.paidCents;
        default:
          return 0;
      }
    });
  }

  const hasActiveFilters =
    selectedMonth !== 'all' ||
    monthStatusFilter !== 'all' ||
    monthOrder !== 'newest' ||
    resultsSort !== 'expected-desc' ||
    paymentStatusFilter !== 'all' ||
    searchQuery.trim().length > 0;

  function resetFilters() {
    setSelectedMonth('all');
    setMonthStatusFilter('all');
    setMonthOrder('newest');
    setResultsSort('expected-desc');
    setPaymentStatusFilter('all');
    setSearchQuery('');
  }

  return (
    <Panel
      title="Monthly close checklist"
      eyebrow="Close each reporting month with confidence"
      action={
        <button
          type="button"
          className="text-button"
          onClick={() => setShowInfo(prev => !prev)}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
        >
          <HelpCircle size={15} />
          {showInfo ? 'Hide close guide' : 'What is this page for?'}
        </button>
      }
    >
      <p className="panel-description">
        Turn consumption reports into clear, traceable provider payments. A month closes when its
        report set, actual revenue pool, title ownership, provider statements, and payment records
        are complete.
      </p>

      {showInfo && (
        <div className="close-info-box" role="region" aria-label="Monthly close explainer">
          <strong>What is the Monthly Close page for?</strong>
          <p style={{ margin: '4px 0 8px' }}>
            The Monthly Close console is your operational hub for finalizing monthly accounting
            periods. It monitors the 5 mandatory checkpoints required before payouts are certified:
          </p>
          <ul>
            <li>
              <strong>1. Consumption reports confirmed:</strong> All subscriber video playback CSVs
              for that period are imported and deduplicated.
            </li>
            <li>
              <strong>2. Actual Baze revenue entered:</strong> Distributable revenue pool is recorded
              in KES to calculate accurate rate-per-qualified-view.
            </li>
            <li>
              <strong>3. Title ownership reconciled:</strong> Every viewed title is linked to its
              rightful content provider (0 unassigned views).
            </li>
            <li>
              <strong>4. Provider statements reviewed:</strong> Individual monthly statements are
              verified without discrepancies or outdated figures.
            </li>
            <li>
              <strong>5. Provider payments recorded:</strong> Payment records confirm whether
              amounts were disbursed or carried forward.
            </li>
          </ul>
          <p style={{ marginTop: '8px', color: '#526959' }}>
            <em>
              Note: Reporting months backdate across the 2026 calendar year (from January 2026
              onward). Filter and sort below to inspect any period or provider.
            </em>
          </p>
        </div>
      )}

      {/* Summary Metrics */}
      <div className="metric-grid payment-metrics">
        <div className="metric">
          <span>Reporting months</span>
          <strong>{summary.totalMonths}</strong>
          <small>
            {summary.closedMonths} closed · {summary.inProgressMonths} in progress
          </small>
        </div>
        <div className="metric">
          <span>Expected payouts</span>
          <strong>{money(summary.totalExpectedCents)}</strong>
          <small>Total pool allocations</small>
        </div>
        <div className="metric">
          <span>Already paid</span>
          <strong>{money(summary.totalPaidCents)}</strong>
          <small>Recorded provider settlements</small>
        </div>
        <div className="metric">
          <span>Unpaid balance</span>
          <strong>{money(summary.totalBalanceCents)}</strong>
          <small>Outstanding across months</small>
        </div>
      </div>

      {/* Filter and Sorting Toolbar */}
      <div className="close-toolbar">
        <label>
          Month
          <select
            aria-label="Filter by month"
            value={selectedMonth}
            onChange={e => setSelectedMonth(e.target.value)}
          >
            <option value="all">All reporting months ({allMonths.length})</option>
            {availableMonthKeys.map(key => (
              <option key={key} value={key}>
                {formatDisplayMonth(key)}
              </option>
            ))}
          </select>
        </label>

        <label>
          Month status
          <select
            aria-label="Filter by month status"
            value={monthStatusFilter}
            onChange={e => setMonthStatusFilter(e.target.value as 'all' | 'in-progress' | 'closed')}
          >
            <option value="all">All statuses</option>
            <option value="in-progress">In progress ({summary.inProgressMonths})</option>
            <option value="closed">Closed ({summary.closedMonths})</option>
          </select>
        </label>

        <label>
          Month order
          <select
            aria-label="Sort months"
            value={monthOrder}
            onChange={e => setMonthOrder(e.target.value as 'newest' | 'oldest')}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>

        <label>
          Sort results by
          <select
            aria-label="Sort provider results"
            value={resultsSort}
            onChange={e => setResultsSort(e.target.value as ResultsSortOption)}
          >
            <option value="expected-desc">Expected payout: High to low</option>
            <option value="expected-asc">Expected payout: Low to high</option>
            <option value="balance-desc">Balance: High to low</option>
            <option value="balance-asc">Balance: Low to high</option>
            <option value="alpha-asc">Alphabetical: A to Z</option>
            <option value="alpha-desc">Alphabetical: Z to A</option>
            <option value="paid-desc">Paid amount: High to low</option>
          </select>
        </label>

        <label>
          Payment status
          <select
            aria-label="Filter by provider payment status"
            value={paymentStatusFilter}
            onChange={e => setPaymentStatusFilter(e.target.value as 'all' | 'pending' | 'paid')}
          >
            <option value="all">All provider statuses</option>
            <option value="pending">Pending payment only</option>
            <option value="paid">Paid only</option>
          </select>
        </label>

        <label>
          Search provider
          <div className="search-box">
            <Search size={14} />
            <input
              type="text"
              placeholder="Filter by provider..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>
        </label>

        {hasActiveFilters && (
          <button
            type="button"
            className="text-button"
            onClick={resetFilters}
            style={{ marginBottom: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
          >
            <RotateCcw size={13} />
            Reset filters
          </button>
        )}
      </div>

      {filteredMonths.length ? (
        <div className="close-grid">
          {filteredMonths.map(month => {
            const isClosed = month.complete === month.total;
            const sortedPayments = getSortedAndFilteredPayments(month.payments);
            const totalMonthExpected = month.payments.reduce(
              (sum, p) => sum + (p.expectedCents ?? 0),
              0
            );
            const totalMonthBalance = month.payments.reduce(
              (sum, p) => sum + (p.balanceCents ?? 0),
              0
            );

            return (
              <section className="close-card" key={month.month}>
                <div className="close-card-head">
                  <div>
                    <strong>{formatDisplayMonth(month.month)}</strong>
                    <small>
                      {month.complete} of {month.total} steps complete · {month.payments.length}{' '}
                      provider{month.payments.length === 1 ? '' : 's'}
                    </small>
                  </div>
                  <span className={`badge ${isClosed ? 'green' : 'amber'}`}>
                    {isClosed ? 'Closed' : 'In progress'}
                  </span>
                </div>

                <ul className="close-items">
                  {month.items.map((item: MonthlyCloseItem) => (
                    <li key={item.step}>
                      <span className={item.complete ? 'close-complete' : 'close-pending'}>
                        {item.complete ? <CheckCircle2 size={17} /> : <Circle size={17} />}
                      </span>
                      <span>
                        <strong>{item.label}</strong>
                        <small>{item.detail}</small>
                      </span>
                      {!item.complete && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => onNavigate(item.step)}
                        >
                          {actionLabels[item.step]}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>

                {month.payments.length > 0 && (
                  <div className="close-payments">
                    <div className="close-payment-head">
                      <div>
                        <h3>Provider payment balances</h3>
                        <span className="muted">
                          {sortedPayments.length} of {month.payments.length} provider
                          {month.payments.length === 1 ? '' : 's'} shown · Expected:{' '}
                          {money(totalMonthExpected)} · Balance: {money(totalMonthBalance)}
                        </span>
                      </div>
                    </div>

                    {sortedPayments.length ? (
                      <div className="table-scroll">
                        <table>
                          <thead>
                            <tr>
                              <th
                                className="sortable-th"
                                onClick={() => handleColumnSort('provider')}
                                title="Click to sort alphabetically"
                              >
                                <span className="sort-th-content">
                                  Provider
                                  {resultsSort === 'alpha-asc' && <ArrowUp size={12} />}
                                  {resultsSort === 'alpha-desc' && <ArrowDown size={12} />}
                                  {!resultsSort.startsWith('alpha') && (
                                    <ArrowUpDown size={11} style={{ opacity: 0.4 }} />
                                  )}
                                </span>
                              </th>
                              <th
                                className="numeric sortable-th"
                                onClick={() => handleColumnSort('expected')}
                                title="Click to sort by expected payout"
                              >
                                <span className="sort-th-content" style={{ justifyContent: 'flex-end' }}>
                                  Expected payout
                                  {resultsSort === 'expected-desc' && <ArrowDown size={12} />}
                                  {resultsSort === 'expected-asc' && <ArrowUp size={12} />}
                                  {!resultsSort.startsWith('expected') && (
                                    <ArrowUpDown size={11} style={{ opacity: 0.4 }} />
                                  )}
                                </span>
                              </th>
                              <th
                                className="numeric sortable-th"
                                onClick={() => handleColumnSort('paid')}
                                title="Click to sort by amount paid"
                              >
                                <span className="sort-th-content" style={{ justifyContent: 'flex-end' }}>
                                  Paid
                                  {resultsSort === 'paid-desc' && <ArrowDown size={12} />}
                                </span>
                              </th>
                              <th
                                className="numeric sortable-th"
                                onClick={() => handleColumnSort('balance')}
                                title="Click to sort by balance"
                              >
                                <span className="sort-th-content" style={{ justifyContent: 'flex-end' }}>
                                  Balance
                                  {resultsSort === 'balance-desc' && <ArrowDown size={12} />}
                                  {resultsSort === 'balance-asc' && <ArrowUp size={12} />}
                                  {!resultsSort.startsWith('balance') && (
                                    <ArrowUpDown size={11} style={{ opacity: 0.4 }} />
                                  )}
                                </span>
                              </th>
                              <th>Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sortedPayments.map(payment => (
                              <tr key={payment.providerId}>
                                <td>
                                  <strong>{payment.provider}</strong>
                                </td>
                                <td className="numeric">{money(payment.expectedCents)}</td>
                                <td className="numeric">{money(payment.paidCents)}</td>
                                <td className="numeric payout">{money(payment.balanceCents)}</td>
                                <td>
                                  <span
                                    className={`badge ${
                                      payment.status === 'paid' ? 'green' : 'amber'
                                    }`}
                                  >
                                    {payment.status === 'paid'
                                      ? 'Paid'
                                      : payment.status === 'partial'
                                        ? 'Partially paid'
                                        : 'Pending payment'}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <Empty>
                        No providers match your current filter or search criteria for{' '}
                        {formatDisplayMonth(month.month)}.
                      </Empty>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <Empty>
          No reporting months match the selected filters. Change or reset your filters above to
          view checklist items.
        </Empty>
      )}
    </Panel>
  );
}
