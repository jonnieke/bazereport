import type { MonthAllocation, SettlementWorkspace } from '../../types/settlement';
import { buildMonthlyCloseChecklist, type MonthlyCloseStep } from '../../services/monthlyClose';
import { CheckCircle2, Circle } from 'lucide-react';
import { Empty, Panel } from './WorkspaceUI';
import { money } from '../../services/settlementEngine';
import { formatDisplayMonth } from '../../utils/dateUtils';

const actionLabels: Record<MonthlyCloseStep, string> = {
  imports: 'Review reports',
  revenues: 'Enter revenue',
  reconcile: 'Assign titles',
  statements: 'Review statements',
  payment: 'Track provider payments',
};

export function MonthlyCloseChecklist({
  workspace,
  allocations,
  onNavigate,
}: {
  workspace: SettlementWorkspace;
  allocations: MonthAllocation[];
  onNavigate: (step: MonthlyCloseStep) => void;
}) {
  const months = buildMonthlyCloseChecklist(workspace, allocations);

  return (
    <Panel title="Monthly close checklist" eyebrow="Close each reporting month with confidence">
      <p className="panel-description">
        A month closes when its report set, actual revenue, title ownership, provider
        statements, and payment records are complete. The checklist updates automatically
        from your workspace.
      </p>

      {months.length ? (
        <div className="close-grid">
          {months.map((month) => {
            const isClosed = month.complete === month.total;
            return (
              <section className="close-card" key={month.month}>
                <div className="close-card-head">
                  <div>
                    <strong>{formatDisplayMonth(month.month)}</strong>
                    <small>
                      {month.complete} of {month.total} steps complete
                    </small>
                  </div>
                  <span className={`badge ${isClosed ? 'green' : 'amber'}`}>
                    {isClosed ? 'Closed' : 'In progress'}
                  </span>
                </div>

                <ul className="close-items">
                  {month.items.map((item) => (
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
                    <h3>Provider payment balances</h3>
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Provider</th>
                            <th className="numeric">Expected payout</th>
                            <th className="numeric">Paid</th>
                            <th className="numeric">Balance</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {month.payments.map((payment) => (
                            <tr key={payment.providerId}>
                              <td>
                                <strong>{payment.provider}</strong>
                              </td>
                              <td className="numeric">{money(payment.expectedCents)}</td>
                              <td className="numeric">{money(payment.paidCents)}</td>
                              <td className="numeric payout">
                                {money(payment.balanceCents)}
                              </td>
                              <td>
                                <span
                                  className={`badge ${
                                    payment.status === 'paid' ? 'green' : 'amber'
                                  }`}
                                >
                                  {payment.status === 'paid' ? 'Paid' : 'Pending payment'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <Empty>
          Upload a consumption report or add a reporting month to start a monthly close
          checklist.
        </Empty>
      )}
    </Panel>
  );
}
