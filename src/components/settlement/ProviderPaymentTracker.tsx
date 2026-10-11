import { useEffect, useMemo, useState, type FormEvent } from 'react';
import emptyHistory from '../../data/emptyHistory.json';
import type { ProviderPaymentRecord, SettlementWorkspace } from '../../types/settlement';
import { calculateSettlement, money } from '../../services/settlementEngine';
import type { WorkbookHistory } from '../../services/workbookHistory';
import { supabase, workspaceId } from '../../services/cloudClient';
import { Dialog, Empty, Panel } from './WorkspaceUI';

interface PaymentRow { month: string; providerId: string; provider: string; dueCents: number | null; paid?: ProviderPaymentRecord }
const monthEnd = (month: string) => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1, 0); return d.toISOString().slice(0, 10); };
const rowKey = (month: string, providerId: string) => `${month}/${providerId}`;

export function ProviderPaymentTracker({ workspace, onSave }: { workspace: SettlementWorkspace; onSave: (payment: ProviderPaymentRecord) => void }) {
  const [history, setHistory] = useState(emptyHistory as WorkbookHistory);
  const [historyStatus, setHistoryStatus] = useState(__BAZE_CLOUD__ ? 'Loading historical provider amounts…' : '');
  const [monthFilter, setMonthFilter] = useState('latest');
  const [providerFilter, setProviderFilter] = useState('');
  const [editing, setEditing] = useState<PaymentRow | null>(null);
  const [paidAt, setPaidAt] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');

  useEffect(() => {
    if (!__BAZE_CLOUD__ || !supabase) { setHistoryStatus(''); return; }
    let active = true;
    Promise.resolve(supabase.from('baze_workbook_history').select('payload').eq('workspace_id', workspaceId).single()).then(({ data, error }) => {
      if (!active) return;
      if (error || !data?.payload || !Array.isArray(data.payload.sections)) setHistoryStatus('Historical provider amounts could not be loaded.');
      else { setHistory(data.payload as WorkbookHistory); setHistoryStatus(''); }
    }).catch(() => { if (active) setHistoryStatus('Historical provider amounts could not be loaded. Reload to retry.'); });
    return () => { active = false; };
  }, []);

  const rows = useMemo(() => {
    const totals = new Map<string, { month: string; providerId: string; provider: string; payouts: (number | null)[] }>();
    const providerNames = new Map(history.providers.map(provider => [provider.id, provider.name]));
    const conflicts = new Map<string, Set<string>>();
    for (const conflict of history.summaryConflicts ?? []) for (const providerId of conflict.providerIds.filter((id): id is string => !!id)) {
      const key = rowKey(conflict.month, providerId);
      conflicts.set(key, new Set([...(conflicts.get(key) ?? []), conflict.title]));
    }
    for (const item of history.summaryRows ?? []) {
      if (!item.providerId || item.month > '2026-08') continue;
      const key = rowKey(item.month, item.providerId);
      const entry = totals.get(key) ?? { month: item.month, providerId: item.providerId, provider: providerNames.get(item.providerId) ?? item.providerId, payouts: [] };
      entry.payouts.push(conflicts.has(key) ? null : item.ownerCents);
      totals.set(key, entry);
    }

    const uploadMonths = new Set([...workspace.imports.flatMap(report => report.records.map(record => record.date.slice(0, 7))), ...Object.keys(workspace.monthlyPools)].filter(month => month >= '2026-09'));
    for (const month of uploadMonths) {
      const calc = calculateSettlement(workspace, { startDate: `${month}-01`, endDate: monthEnd(month), providerId: '', query: '' });
      const grouped = new Map<string, { provider: string; payouts: (number | null)[] }>();
      for (const item of calc.visibleRows.filter(item => item.providerId && item.qualifiedViews > 0)) {
        const group = grouped.get(item.providerId!) ?? { provider: item.provider, payouts: [] };
        group.payouts.push(item.payoutCents);
        grouped.set(item.providerId!, group);
      }
      for (const [providerId, group] of grouped) totals.set(rowKey(month, providerId), { month, providerId, provider: group.provider, payouts: group.payouts });
    }

    return [...totals.values()].map(entry => ({
      month: entry.month,
      providerId: entry.providerId,
      provider: entry.provider,
      dueCents: entry.payouts.some(value => value === null) ? null : entry.payouts.reduce<number>((sum, value) => sum + (value ?? 0), 0),
      paid: workspace.payments?.find(payment => payment.month === entry.month && payment.providerId === entry.providerId),
    } satisfies PaymentRow)).sort((a, b) => b.month.localeCompare(a.month) || a.provider.localeCompare(b.provider));
  }, [history, workspace]);

  const months = [...new Set(rows.map(row => row.month))];
  const activeMonth = monthFilter === 'latest' ? (rows[0]?.month ?? '') : monthFilter;
  const providers = [...new Map(rows.map(row => [row.providerId, row.provider])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const visible = rows.filter(row => (!activeMonth || row.month === activeMonth) && (!providerFilter || row.providerId === providerFilter));
  const paidCount = rows.filter(row => row.paid).length;
  const pendingRows = rows.filter(row => !row.paid);
  const pendingCents = pendingRows.reduce((sum, row) => sum + (row.dueCents ?? 0), 0);

  function openPayment(row: PaymentRow) {
    setEditing(row);
    setPaidAt(row.paid?.paidAt ?? new Date().toISOString().slice(0, 10));
    setAmount(((row.paid?.amountCents ?? row.dueCents ?? 0) / 100).toFixed(2));
    setReference(row.paid?.reference ?? '');
  }
  function savePayment(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const cents = Math.round(Number(amount) * 100);
    if (!Number.isFinite(cents) || cents < 0) return;
    onSave({ month: editing.month, providerId: editing.providerId, amountCents: cents, paidAt, reference: reference.trim() });
    setEditing(null);
  }

  return <>
    <Panel title="Provider payment tracker" eyebrow="FINANCE STATUS · MANUAL RECORDS">
      <p className="panel-description">Record payments here after Finance pays outside Baze. Each row shows the provider, month, amount due, payment date, amount recorded, and bank or M-Pesa reference. Saving a record only updates this tracker; it does not send money.</p>
      <div className="metric-grid payment-metrics">
        <div className="metric"><span>Paid provider months</span><strong>{paidCount}</strong><small>Payment date and reference recorded</small></div>
        <div className="metric"><span>Pending provider months</span><strong>{pendingRows.length}</strong><small>Amounts may be unavailable where source figures are incomplete</small></div>
        <div className="metric accent"><span>Known pending amounts</span><strong>{money(pendingCents)}</strong><small>Sum of unpaid amounts currently available</small></div>
      </div>
      {historyStatus && <p className="panel-description" role="status">{historyStatus}</p>}
      {historyStatus ? null : <>
        <div className="table-toolbar payment-filters">
          <label>Month<select aria-label="Payment month" value={activeMonth} onChange={event => setMonthFilter(event.target.value)}><option value="">All months</option>{months.map(month => <option key={month} value={month}>{new Date(`${month}-02T00:00:00`).toLocaleDateString('en-KE', { month: 'long', year: 'numeric' })}</option>)}</select></label>
          <label>Provider<select aria-label="Payment provider" value={providerFilter} onChange={event => setProviderFilter(event.target.value)}><option value="">All providers</option>{providers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <span className="muted">{visible.length} provider-months</span>
        </div>
        {visible.length ? <div className="table-scroll"><table><thead><tr><th>Month</th><th>Provider</th><th className="numeric">Amount due</th><th>Status</th><th>Paid on</th><th className="numeric">Amount recorded</th><th>Bank / M-Pesa reference</th><th>Action</th></tr></thead><tbody>{visible.map(row => <tr key={rowKey(row.month, row.providerId)}><td>{new Date(`${row.month}-02T00:00:00`).toLocaleDateString('en-KE', { month: 'short', year: 'numeric' })}</td><td><strong>{row.provider}</strong></td><td className="numeric payout">{row.dueCents === null ? 'Unavailable' : money(row.dueCents)}</td><td><span className={`badge ${row.paid ? 'green' : 'amber'}`}>{row.paid ? 'Paid' : 'Pending'}</span></td><td>{row.paid?.paidAt ?? '—'}</td><td className="numeric">{row.paid ? money(row.paid.amountCents) : '—'}</td><td>{row.paid?.reference ?? '—'}</td><td><button className="text-button" onClick={() => openPayment(row)}>{row.paid ? 'Edit record' : 'Mark paid'}</button></td></tr>)}</tbody></table></div> : <Empty>No provider-month amounts are available for this selection.</Empty>}
      </>}
    </Panel>
    {editing && <Dialog title={editing.paid ? 'Update payment record' : 'Record payment made'} onClose={() => setEditing(null)}><form className="form-stack" onSubmit={savePayment}>
      <p><strong>{editing.provider}</strong><br/>{new Date(`${editing.month}-02T00:00:00`).toLocaleDateString('en-KE', { month: 'long', year: 'numeric' })}<br/>Amount due: <strong>{editing.dueCents === null ? 'Unavailable' : money(editing.dueCents)}</strong></p>
      <label>Payment date<input type="date" required value={paidAt} onChange={event => setPaidAt(event.target.value)}/></label>
      <label>Amount paid (KES)<input type="number" required min="0" step="0.01" value={amount} onChange={event => setAmount(event.target.value)}/></label>
      <label>Bank / M-Pesa reference<input required value={reference} onChange={event => setReference(event.target.value)} maxLength={300}/></label>
      <p className="muted">This records a payment made outside Baze. It does not transfer money.</p>
      <button className="button primary">{editing.paid ? 'Update payment record' : 'Save payment record'}</button>
    </form></Dialog>}
  </>;
}
