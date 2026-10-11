import type { MonthAllocation, SettlementWorkspace } from '../../types/settlement';
import { buildMonthlyCloseChecklist, type MonthlyCloseStep } from '../../services/monthlyClose';
import { CheckCircle2, Circle } from 'lucide-react';
import { Empty, Panel } from './WorkspaceUI';

const actionLabels: Record<MonthlyCloseStep, string> = { imports: 'Review reports', revenues: 'Enter revenue', reconcile: 'Assign titles', statements: 'Review statements', payment: 'Record payments' };

export function MonthlyCloseChecklist({ workspace, allocations, onNavigate }: { workspace: SettlementWorkspace; allocations: MonthAllocation[]; onNavigate: (step: MonthlyCloseStep) => void }) {
  const months = buildMonthlyCloseChecklist(workspace, allocations);
  return <Panel title="Monthly close checklist" eyebrow="Close each reporting month with confidence">
    <p className="panel-description">A month closes when its report set, actual revenue, title ownership, provider statements, and payment records are complete. The checklist updates automatically from your workspace.</p>
    {months.length ? <div className="close-grid">{months.map(month => <section className="close-card" key={month.month}>
      <div className="close-card-head"><div><strong>{new Date(`${month.month}-02T00:00:00`).toLocaleDateString('en-KE', { month: 'long', year: 'numeric' })}</strong><small>{month.complete} of {month.total} steps complete</small></div><span className={`badge ${month.complete === month.total ? 'green' : 'amber'}`}>{month.complete === month.total ? 'Closed' : 'In progress'}</span></div>
      <ul className="close-items">{month.items.map(item => <li key={item.step}><span className={item.complete ? 'close-complete' : 'close-pending'}>{item.complete ? <CheckCircle2 size={17} /> : <Circle size={17} />}</span><span><strong>{item.label}</strong><small>{item.detail}</small></span>{!item.complete && <button className="text-button" onClick={() => onNavigate(item.step)}>{actionLabels[item.step]}</button>}</li>)}</ul>
    </section>)}</div> : <Empty>Upload a consumption report or add a reporting month to start a monthly close checklist.</Empty>}
  </Panel>;
}
