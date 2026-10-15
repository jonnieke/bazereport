import { useEffect, useMemo, useState } from 'react';
import historyData from '../../data/emptyHistory.json';
import type { WorkbookHistory } from '../../services/workbookHistory';
import type { SettlementWorkspace } from '../../types/settlement';
import { buildRevenueSummary, type RevenueSummaryRow } from '../../services/revenueSummary';
import { csvText, money } from '../../services/settlementEngine';
import { downloadFile } from '../../services/settlementExports';
import { supabase, workspaceId } from '../../services/cloudClient';
import { DownloadButton, Empty, Panel } from './WorkspaceUI';

const display = (value: number | null, row: RevenueSummaryRow) => {
  if (value === null) {
    return row.issues.includes('Revenue pending') ? 'Pending revenue' : 'Needs review';
  }
  return money(value);
};

export default function RevenueSummaryReport({
  workspace,
  startDate,
  endDate,
  providerId,
}: {
  workspace: SettlementWorkspace;
  startDate: string;
  endDate: string;
  providerId: string;
}) {
  const [history, setHistory] = useState(historyData as WorkbookHistory);
  const [status, setStatus] = useState(__BAZE_CLOUD__ ? 'Loading protected revenue actuals…' : '');

  useEffect(() => {
    if (!__BAZE_CLOUD__ || !supabase) return;
    let active = true;
    Promise.resolve(
      supabase
        .from('baze_workbook_history')
        .select('payload')
        .eq('workspace_id', workspaceId)
        .single()
    )
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !Array.isArray(data?.payload?.sections)) {
          setStatus('Revenue actuals could not be loaded. Reload to retry.');
        } else {
          setHistory(data.payload as WorkbookHistory);
          setStatus('');
        }
      })
      .catch(() => {
        if (active) setStatus('Revenue actuals could not be loaded. Reload to retry.');
      });

    return () => {
      active = false;
    };
  }, []);

  const result = useMemo(
    () => buildRevenueSummary(workspace, history, startDate, endDate, providerId),
    [workspace, history, startDate, endDate, providerId]
  );

  function exportSummary() {
    downloadFile(
      `baze-revenue-summary-${startDate}-${endDate}.csv`,
      csvText([
        [
          'Period start',
          'Period end',
          'Period / month',
          'Provider',
          'Content gross KES',
          'Onfon share from this content KES',
          'Content earnings KES',
          'Provider total earnings KES',
          'Source',
          'Checks',
        ],
        ...[...result.rows, ...result.months].map(r => [
          startDate,
          endDate,
          r.month,
          r.provider,
          r.grossCents === null ? null : r.grossCents / 100,
          r.companyShareCents === null ? null : r.companyShareCents / 100,
          r.contentCents === null ? null : r.contentCents / 100,
          r.totalCents === null ? null : r.totalCents / 100,
          r.source,
          [...r.issues, ...result.warnings].join('; '),
        ]),
      ])
    );
  }

  function renderTable(rows: RevenueSummaryRow[], monthly = false) {
    return (
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {monthly && <th>Month</th>}
              <th>Provider</th>
              <th className="numeric">Content gross allocation</th>
              <th className="numeric">Onfon share from this content</th>
              <th className="numeric">Content earnings</th>
              <th className="numeric">Provider total earnings</th>
              <th>Source / checks</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={`${r.providerId}/${r.month}`}>
                {monthly && <td>{r.month}</td>}
                <td>
                  <strong>{r.provider}</strong>
                </td>
                <td className="numeric">{display(r.grossCents, r)}</td>
                <td className="numeric">{display(r.companyShareCents, r)}</td>
                <td className="numeric">{display(r.contentCents, r)}</td>
                <td className="numeric payout">{display(r.totalCents, r)}</td>
                <td>
                  <small>{r.source}</small>
                  {r.issues.map(issue => (
                    <small className="warning-text" key={issue}>
                      {issue}
                    </small>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (status) return <Empty>{status}</Empty>;

  return (
    <Panel
      title="Revenue summary for selected duration"
      eyebrow={`${startDate || 'First record'} to ${endDate || 'Latest record'}`}
      action={
        <DownloadButton onClick={exportSummary} disabled={!result.rows.length}>
          Export revenue summary
        </DownloadButton>
      }
    >
      <p className="panel-description">
        Every provider row shows the Onfon share generated by that provider’s content: normally 40%
        of gross allocation. That value belongs to Onfon and is not added to the provider’s payout.
        Onfon earns 60% on content you manually assign to it, like other providers; its row combines
        its company share with those content earnings. Historical agreement exceptions retain their
        recorded amounts.
      </p>
      <p className="panel-description">
        Unassigned titles stay unassigned until you choose their provider in Content catalog. Content
        earnings measure revenue contribution; calculating ROI also requires production and
        acquisition costs.
      </p>
      <p className="panel-description">
        Through August 2026: actual allocations from the workbook’s Summary sheet. September onward:
        uploaded qualified views and entered revenue. Historical periods include whole months.
        Missing revenue stays pending; these totals do not confirm payment.
      </p>

      {result.warnings.map(warning => (
        <div className="alert warning" role="status" key={warning}>
          {warning}
        </div>
      ))}

      {result.rows.length ? (
        <>
          {renderTable(result.rows)}
          <details className="review-item">
            <summary>Monthly breakdown and source checks</summary>
            {renderTable(result.months, true)}
          </details>
        </>
      ) : (
        <Empty>
          No included revenue records for this provider and duration. Check your dates or choose
          another provider.
        </Empty>
      )}
    </Panel>
  );
}
