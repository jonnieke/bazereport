import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import emptyHistory from '../../data/emptyHistory.json';
import type { ProviderPaymentRecord, SettlementWorkspace } from '../../types/settlement';
import { money } from '../../services/settlementEngine';
import type { WorkbookHistory } from '../../services/workbookHistory';
import {
  buildPaymentRows,
  buildProviderBalances,
  paymentRowKey as rowKey,
  PAYOUT_START_MONTH,
  PAYOUT_THRESHOLD_CENTS,
  type PaymentRow,
  type ProviderBalance,
} from '../../services/payoutBalances';
import { supabase, workspaceId } from '../../services/cloudClient';
import { Dialog, Empty, Panel } from './WorkspaceUI';
import { formatDisplayMonth } from '../../utils/dateUtils';

const today = () => new Date().toISOString().slice(0, 10);

const BALANCE_LABEL = {
  payable: 'Payable now',
  'carry-forward': 'Below minimum · carried forward',
  settled: 'Settled',
} as const;

const BALANCE_BADGE = { payable: 'green', 'carry-forward': 'amber', settled: 'neutral' } as const;

export function ProviderPaymentTracker({
  workspace,
  onSave,
  onSaveMany,
  onRemove,
  readOnly = false,
}: {
  workspace: SettlementWorkspace;
  onSave: (payment: ProviderPaymentRecord) => void;
  /** Records several provider-month payments in one change. */
  onSaveMany: (payments: ProviderPaymentRecord[], message: string) => void;
  /** Marks one provider-month unpaid again by removing its payment record. */
  onRemove: (month: string, providerId: string, provider: string) => void;
  readOnly?: boolean;
}) {
  const [history, setHistory] = useState(emptyHistory as WorkbookHistory);
  const [historyStatus, setHistoryStatus] = useState(
    __BAZE_CLOUD__ ? 'Loading historical provider amounts…' : ''
  );
  const [monthFilter, setMonthFilter] = useState('latest');
  const [providerFilter, setProviderFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showSettled, setShowSettled] = useState(false);
  const [viewingBalanceId, setViewingBalanceId] = useState<string | null>(null);
  const [editing, setEditing] = useState<PaymentRow | null>(null);
  const [settling, setSettling] = useState<ProviderBalance | null>(null);
  const [paidAt, setPaidAt] = useState(today());
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const trackerSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!__BAZE_CLOUD__ || !supabase) {
      setHistoryStatus('');
      return;
    }
    let active = true;
    Promise.resolve(
      supabase.from('baze_workbook_history').select('payload').eq('workspace_id', workspaceId).single()
    )
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !data?.payload || !Array.isArray(data.payload.sections)) {
          setHistoryStatus('Historical provider amounts could not be loaded.');
        } else {
          setHistory(data.payload as WorkbookHistory);
          setHistoryStatus('');
        }
      })
      .catch(() => {
        if (active) setHistoryStatus('Historical provider amounts could not be loaded. Reload to retry.');
      });

    return () => {
      active = false;
    };
  }, []);

  const rows = useMemo(() => buildPaymentRows(workspace, history), [history, workspace]);
  const balances = useMemo(() => buildProviderBalances(rows), [rows]);

  const viewingBalance = useMemo(
    () => balances.find(b => b.providerId === viewingBalanceId) ?? null,
    [balances, viewingBalanceId]
  );
  const viewingProviderRows = useMemo(() => {
    if (!viewingBalanceId) return [];
    return rows.filter(r => r.providerId === viewingBalanceId);
  }, [rows, viewingBalanceId]);

  const payableRows = rows.filter(row => row.paid || row.dueCents === null || row.dueCents > 0);
  const months = [...new Set(payableRows.map(row => row.month))];
  const activeMonth = monthFilter === 'latest' ? (payableRows[0]?.month ?? '') : monthFilter;
  const providers = [...new Map(payableRows.map(row => [row.providerId, row.provider])).entries()].sort(
    (a, b) => a[1].localeCompare(b[1])
  );

  const visible = payableRows.filter(row => {
    const status = row.paid ? 'paid' : row.dueCents === null ? 'unavailable' : 'pending';
    return (
      (!activeMonth || row.month === activeMonth) &&
      (!providerFilter || row.providerId === providerFilter) &&
      (!statusFilter || status === statusFilter)
    );
  });

  const paidCount = rows.filter(row => row.paid).length;
  const unavailableRows = rows.filter(row => !row.paid && row.dueCents === null);

  const payableBalances = balances.filter(b => b.status === 'payable');
  const carriedBalances = balances.filter(b => b.status === 'carry-forward');
  const payableCents = payableBalances.reduce((n, b) => n + b.outstandingCents, 0);
  const carriedCents = carriedBalances.reduce((n, b) => n + b.outstandingCents, 0);
  const shownBalances = balances.filter(b => showSettled || b.status !== 'settled');

  function openPayment(row: PaymentRow) {
    setEditing(row);
    setPaidAt(row.paid?.paidAt ?? today());
    setAmount(((row.paid?.amountCents ?? row.dueCents ?? 0) / 100).toFixed(2));
    setReference(row.paid?.reference ?? '');
  }

  function savePayment(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const cents = Math.round(Number(amount) * 100);
    if (!Number.isFinite(cents) || cents < 0) return;
    onSave({
      month: editing.month,
      providerId: editing.providerId,
      amountCents: cents,
      paidAt,
      reference: reference.trim(),
    });
    setEditing(null);
  }

  /** Paid/unpaid switch: paying opens payment details to require a real reference; unpaying removes the record. */
  function togglePaid(row: PaymentRow, markPaid: boolean) {
    if (markPaid) {
      if (row.dueCents === null) return;
      openPayment(row);
    } else if (
      window.confirm(
        `Mark ${row.provider} · ${formatDisplayMonth(row.month)} as unpaid? The payment record (${row.paid?.reference ?? 'no reference'}) will be removed.`
      )
    ) {
      onRemove(row.month, row.providerId, row.provider);
    }
  }

  function openSettle(balance: ProviderBalance) {
    setSettling(balance);
    setPaidAt(today());
    setReference('');
  }

  function saveSettlement(event: FormEvent) {
    event.preventDefault();
    if (!settling || !reference.trim()) return;
    const targets = rows.filter(
      row =>
        row.providerId === settling.providerId &&
        row.month >= PAYOUT_START_MONTH &&
        row.dueCents !== null &&
        settling.unpaidMonths.some(unpaid => unpaid.month === row.month)
    );
    onSaveMany(
      targets.map(row => {
        const hasPartial =
          row.paid &&
          row.paid.amountCents > 0 &&
          row.paid.amountCents < (row.dueCents ?? 0) &&
          row.paid.reference.trim();
        const mergedRef = hasPartial
          ? `${row.paid!.reference.trim()} + ${reference.trim()}`.slice(0, 300)
          : reference.trim().slice(0, 300);
        return {
          month: row.month,
          providerId: row.providerId,
          amountCents: row.dueCents as number,
          paidAt,
          reference: mergedRef,
        };
      }),
      `Paid ${settling.provider} cumulative balance ${money(settling.outstandingCents)} across ${targets.length} month(s) · ${reference.trim()}`
    );
    setSettling(null);
  }

  function reviewProvider(balance: ProviderBalance) {
    setViewingBalanceId(balance.providerId);
    setProviderFilter(balance.providerId);
    setMonthFilter('');
    setStatusFilter('');
  }

  function jumpToRegister(providerId: string) {
    setProviderFilter(providerId);
    setMonthFilter('');
    setStatusFilter('');
    setViewingBalanceId(null);
    setTimeout(() => {
      trackerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }

  return (
    <>
      <Panel title="Unpaid balances" eyebrow={`CUMULATIVE SINCE ${formatDisplayMonth(PAYOUT_START_MONTH).toUpperCase()}`}>
        <p className="panel-description">
          Providers are paid directly, outside Baze. Unpaid earnings add up month after month from{' '}
          {formatDisplayMonth(PAYOUT_START_MONTH)}. A provider becomes payable once the cumulative unpaid
          total reaches the minimum of <strong>{money(PAYOUT_THRESHOLD_CENTS)}</strong>; smaller balances
          carry forward to the next month.
        </p>

        <div className="metric-grid payment-metrics">
          <div className="metric accent">
            <span>Payable now</span>
            <strong>{money(payableCents)}</strong>
            <small>{payableBalances.length} provider(s) at or above the minimum</small>
          </div>
          <div className="metric">
            <span>Carried forward</span>
            <strong>{money(carriedCents)}</strong>
            <small>{carriedBalances.length} provider(s) below the minimum</small>
          </div>
          <div className="metric">
            <span>Total unpaid</span>
            <strong>{money(payableCents + carriedCents)}</strong>
            <small>Known amounts only</small>
          </div>
          <div className="metric">
            <span>Amount unavailable</span>
            <strong>{unavailableRows.length}</strong>
            <small>Provider-months needing source figures</small>
          </div>
        </div>

        {historyStatus ? (
          <p className="panel-description" role="status">
            {historyStatus}
          </p>
        ) : shownBalances.length ? (
          <>
            <div className="table-toolbar">
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={showSettled}
                  onChange={event => setShowSettled(event.target.checked)}
                />
                Show fully settled providers
              </label>
              <span className="muted">{shownBalances.length} provider(s)</span>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Unpaid months</th>
                    <th className="numeric">Cumulative unpaid</th>
                    <th className="numeric">Already paid</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {shownBalances.map(balance => {
                    const first = balance.unpaidMonths[0]?.month;
                    const last = balance.unpaidMonths.at(-1)?.month;
                    return (
                      <tr key={balance.providerId}>
                        <td>
                          <strong>{balance.provider}</strong>
                          {balance.unavailableMonths.length > 0 && (
                            <small className="warning-text">
                              {balance.unavailableMonths.length} month(s) unavailable · balance may be higher
                            </small>
                          )}
                        </td>
                        <td>
                          {first && last
                            ? `${balance.unpaidMonths.length} (${formatDisplayMonth(first)}${
                                first === last ? '' : ` – ${formatDisplayMonth(last)}`
                              })`
                            : '—'}
                        </td>
                        <td className="numeric payout">{money(balance.outstandingCents)}</td>
                        <td className="numeric">{money(balance.paidCents)}</td>
                        <td>
                          <span className={`badge ${BALANCE_BADGE[balance.status]}`}>
                            {BALANCE_LABEL[balance.status]}
                          </span>
                          {balance.status === 'carry-forward' && (
                            <small>
                              {money(PAYOUT_THRESHOLD_CENTS - balance.outstandingCents)} more to reach the minimum
                            </small>
                          )}
                        </td>
                        <td>
                          <div className="row-actions">
                            <button type="button" className="text-button" onClick={() => reviewProvider(balance)}>
                              View months
                            </button>
                            {balance.status === 'payable' && !readOnly && (
                              <button type="button" className="text-button" onClick={() => openSettle(balance)}>
                                Mark balance paid
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <Empty>No unpaid provider earnings since {formatDisplayMonth(PAYOUT_START_MONTH)}.</Empty>
        )}
      </Panel>

      <div ref={trackerSectionRef} id="payment-tracker">
        <Panel title="Provider payment tracker" eyebrow="FINANCE STATUS · MANUAL RECORDS">
          <p className="panel-description">
            Switch a month to <strong>Paid</strong> when you have paid the provider directly. Use{' '}
            <strong>Details</strong> to record the payment date, amount and bank or M-Pesa reference. Saving
            a record only updates this tracker; it does not send money.
          </p>

          <div className="metric-grid payment-metrics">
            <div className="metric">
              <span>Paid provider months</span>
              <strong>{paidCount}</strong>
              <small>Payment date and reference recorded</small>
            </div>
          </div>

          {historyStatus ? null : (
            <>
              <div className="table-toolbar payment-filters">
                <label>
                  Month
                  <select
                    aria-label="Payment month"
                    value={activeMonth}
                    onChange={event => setMonthFilter(event.target.value)}
                  >
                    <option value="">All months</option>
                    {months.map(month => (
                      <option key={month} value={month}>
                        {formatDisplayMonth(month)}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Provider
                  <select
                    aria-label="Payment provider"
                    value={providerFilter}
                    onChange={event => setProviderFilter(event.target.value)}
                  >
                    <option value="">All providers</option>
                    {providers.map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Status
                  <select
                    aria-label="Payment status"
                    value={statusFilter}
                    onChange={event => setStatusFilter(event.target.value)}
                  >
                    <option value="">All statuses</option>
                    <option value="paid">Paid</option>
                    <option value="pending">Unpaid</option>
                    <option value="unavailable">Amount unavailable</option>
                  </select>
                </label>

                <span className="muted">{visible.length} provider-months</span>
              </div>

              {providerFilter && (
                <div className="table-toolbar" style={{ paddingTop: 0 }}>
                  <span className="filter-pill">
                    Showing: <strong>{providers.find(([id]) => id === providerFilter)?.[1] ?? providerFilter}</strong>
                    <button
                      type="button"
                      aria-label="Clear provider filter"
                      onClick={() => setProviderFilter('')}
                    >
                      ✕
                    </button>
                  </span>
                  <button type="button" className="text-button" onClick={() => setProviderFilter('')}>
                    Clear filter
                  </button>
                </div>
              )}

              {visible.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th>Provider</th>
                        <th className="numeric">Amount due</th>
                        <th>Paid?</th>
                        <th>Paid on</th>
                        <th className="numeric">Amount recorded</th>
                        <th>Bank / M-Pesa reference</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map(row => {
                        const unavailable = !row.paid && row.dueCents === null;
                        return (
                          <tr key={rowKey(row.month, row.providerId)}>
                            <td>{formatDisplayMonth(row.month)}</td>
                            <td>
                              <strong>{row.provider}</strong>
                            </td>
                            <td className="numeric payout">
                              {row.dueCents === null ? 'Unavailable' : money(row.dueCents)}
                            </td>
                            <td>
                              {unavailable ? (
                                <span className="badge neutral">Amount unavailable</span>
                              ) : (
                                <label className="check-label">
                                  <input
                                    type="checkbox"
                                    role="switch"
                                    aria-label={`${row.provider} ${formatDisplayMonth(row.month)} paid`}
                                    checked={Boolean(row.paid)}
                                    disabled={readOnly}
                                    onChange={event => togglePaid(row, event.target.checked)}
                                  />
                                  <span className={`badge ${row.paid ? 'green' : 'amber'}`}>
                                    {row.paid ? 'Paid' : 'Unpaid'}
                                  </span>
                                </label>
                              )}
                            </td>
                            <td>{row.paid?.paidAt ?? '—'}</td>
                            <td className="numeric">{row.paid ? money(row.paid.amountCents) : '—'}</td>
                            <td>{row.paid?.reference ?? '—'}</td>
                            <td>
                              {unavailable ? (
                                <span className="muted">Resolve amount first</span>
                              ) : readOnly ? (
                                <span className="muted">View only</span>
                              ) : (
                                <button type="button" className="text-button" onClick={() => openPayment(row)}>
                                  {row.paid ? 'Edit details' : 'Details'}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>No provider-month amounts are available for this selection.</Empty>
              )}
            </>
          )}
        </Panel>
      </div>

      {editing && (
        <Dialog title={editing.paid ? 'Update payment record' : 'Record payment made'} onClose={() => setEditing(null)}>
          <form className="form-stack" onSubmit={savePayment}>
            <p>
              <strong>{editing.provider}</strong>
              <br />
              {formatDisplayMonth(editing.month)}
              <br />
              Amount due:{' '}
              <strong>{editing.dueCents === null ? 'Unavailable' : money(editing.dueCents)}</strong>
            </p>
            <label>
              Payment date
              <input type="date" required value={paidAt} onChange={event => setPaidAt(event.target.value)} />
            </label>
            <label>
              Amount paid (KES)
              <input
                type="number"
                required
                min="0"
                step="0.01"
                value={amount}
                onChange={event => setAmount(event.target.value)}
              />
            </label>
            <label>
              Bank / M-Pesa reference
              <input
                required
                value={reference}
                onChange={event => setReference(event.target.value)}
                maxLength={300}
              />
            </label>
            <p className="muted">This records a payment made outside Baze. It does not transfer money.</p>
            <button type="submit" className="button primary">
              {editing.paid ? 'Update payment record' : 'Save payment record'}
            </button>
          </form>
        </Dialog>
      )}

      {settling && (
        <Dialog title="Mark cumulative balance paid" onClose={() => setSettling(null)}>
          <form className="form-stack" onSubmit={saveSettlement}>
            <p>
              <strong>{settling.provider}</strong>
              <br />
              Cumulative unpaid: <strong>{money(settling.outstandingCents)}</strong> across{' '}
              {settling.unpaidMonths.length} month(s)
            </p>
            <ul className="muted">
              {settling.unpaidMonths.map(unpaid => (
                <li key={unpaid.month}>
                  {formatDisplayMonth(unpaid.month)}: {money(unpaid.outstandingCents)}
                </li>
              ))}
            </ul>
            <label>
              Payment date
              <input type="date" required value={paidAt} onChange={event => setPaidAt(event.target.value)} />
            </label>
            <label>
              Bank / M-Pesa reference
              <input
                required
                value={reference}
                onChange={event => setReference(event.target.value)}
                maxLength={300}
                placeholder="One reference for the whole payment"
              />
            </label>
            <p className="muted">
              Every month above is marked paid with this date and reference. You can switch individual months
              back to unpaid afterwards. This records a payment made outside Baze.
            </p>
            <button type="submit" className="button primary" disabled={!reference.trim()}>
              Mark {money(settling.outstandingCents)} paid
            </button>
          </form>
        </Dialog>
      )}

      {viewingBalance && (
        <Dialog
          className="wide"
          title={`${viewingBalance.provider} · Monthly payment breakdown`}
          onClose={() => setViewingBalanceId(null)}
        >
          <div className="form-stack">
            <div className="metric-grid payment-metrics" style={{ padding: 0 }}>
              <div className="metric accent">
                <span>Cumulative unpaid</span>
                <strong>{money(viewingBalance.outstandingCents)}</strong>
                <small>Since {formatDisplayMonth(PAYOUT_START_MONTH)}</small>
              </div>
              <div className="metric">
                <span>Already paid</span>
                <strong>{money(viewingBalance.paidCents)}</strong>
                <small>Recorded payments</small>
              </div>
              <div className="metric">
                <span>Status</span>
                <span className={`badge ${BALANCE_BADGE[viewingBalance.status]}`} style={{ alignSelf: 'flex-start', marginTop: 4 }}>
                  {BALANCE_LABEL[viewingBalance.status]}
                </span>
                {viewingBalance.status === 'carry-forward' && (
                  <small className="warning-text">
                    {money(PAYOUT_THRESHOLD_CENTS - viewingBalance.outstandingCents)} more to reach minimum
                  </small>
                )}
              </div>
            </div>

            <div className="table-scroll" style={{ maxHeight: '420px' }}>
              <table>
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className="numeric">Amount due</th>
                    <th>Paid?</th>
                    <th>Paid on</th>
                    <th className="numeric">Amount recorded</th>
                    <th>Bank / M-Pesa reference</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {viewingProviderRows.map(row => {
                    const unavailable = !row.paid && row.dueCents === null;
                    return (
                      <tr key={rowKey(row.month, row.providerId)}>
                        <td>
                          <strong>{formatDisplayMonth(row.month)}</strong>
                          {row.month < PAYOUT_START_MONTH && (
                            <small className="muted" style={{ display: 'block' }}>Before Jan 2026</small>
                          )}
                        </td>
                        <td className="numeric payout">
                          {row.dueCents === null ? 'Unavailable' : money(row.dueCents)}
                        </td>
                        <td>
                          {unavailable ? (
                            <span className="badge neutral">Amount unavailable</span>
                          ) : (
                            <label className="check-label">
                              <input
                                type="checkbox"
                                role="switch"
                                aria-label={`${row.provider} ${formatDisplayMonth(row.month)} paid`}
                                checked={Boolean(row.paid)}
                                disabled={readOnly}
                                onChange={event => togglePaid(row, event.target.checked)}
                              />
                              <span className={`badge ${row.paid ? 'green' : 'amber'}`}>
                                {row.paid ? 'Paid' : 'Unpaid'}
                              </span>
                            </label>
                          )}
                        </td>
                        <td>{row.paid?.paidAt ?? '—'}</td>
                        <td className="numeric">{row.paid ? money(row.paid.amountCents) : '—'}</td>
                        <td>{row.paid?.reference ?? '—'}</td>
                        <td>
                          {unavailable ? (
                            <span className="muted">Unavailable</span>
                          ) : readOnly ? (
                            <span className="muted">View only</span>
                          ) : (
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => openPayment(row)}
                            >
                              {row.paid ? 'Edit details' : 'Details'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="row-actions" style={{ justifyContent: 'space-between', alignItems: 'center', paddingTop: 8 }}>
              <div>
                {viewingBalance.status === 'payable' && !readOnly && (
                  <button
                    type="button"
                    className="button primary"
                    onClick={() => {
                      const bal = viewingBalance;
                      setViewingBalanceId(null);
                      openSettle(bal);
                    }}
                  >
                    Mark balance paid ({money(viewingBalance.outstandingCents)})
                  </button>
                )}
              </div>
              <div className="row-actions">
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => jumpToRegister(viewingBalance.providerId)}
                >
                  View in full register below
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setViewingBalanceId(null)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
