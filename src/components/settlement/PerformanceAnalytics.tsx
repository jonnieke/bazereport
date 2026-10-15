import { useMemo, useState } from 'react';
import type { SettlementWorkspace } from '../../types/settlement';
import {
  buildPerformance,
  performanceChange,
  type PerformanceMetric,
  type PerformanceRow,
  type PerformanceStats,
} from '../../services/performanceAnalytics';
import { csvText } from '../../services/settlementEngine';
import { downloadFile } from '../../services/settlementExports';
import { DownloadButton, Empty, Panel } from './WorkspaceUI';

const metricNames = {
  qualified: 'Qualified views',
  views: 'Total views',
  rate: '10-second qualification rate',
};

const value = (s: PerformanceStats, metric: PerformanceMetric) => s[metric];

const format = (n: number | null, metric: PerformanceMetric) =>
  n === null ? '—' : metric === 'rate' ? `${n.toFixed(1)}%` : n.toLocaleString();

const change = (row: PerformanceRow, metric: PerformanceMetric) =>
  metric === 'rate'
    ? row.current.rate === null || row.previous.rate === null
      ? 'No rate baseline'
      : `${row.current.rate - row.previous.rate >= 0 ? '+' : ''}${(
          row.current.rate - row.previous.rate
        ).toFixed(1)} pp`
    : performanceChange(row.current[metric], row.previous[metric]);

function Rankings({
  rows,
  metric,
  onSelect,
}: {
  rows: PerformanceRow[];
  metric: PerformanceMetric;
  onSelect: (id: string) => void;
}) {
  const sorted = [...rows]
    .sort((a, b) => (value(b.current, metric) ?? -1) - (value(a.current, metric) ?? -1))
    .slice(0, 10);

  const max = Math.max(
    1,
    ...sorted.flatMap(r => [value(r.current, metric) ?? 0, value(r.previous, metric) ?? 0])
  );

  return sorted.length ? (
    <div className="analytics-bars">
      {sorted.map(r => (
        <button
          key={r.id}
          className="analytics-bar-row"
          onClick={() => onSelect(r.id)}
          aria-label={`Explore ${r.name}`}
        >
          <span>
            <strong>{r.name}</strong>
            <small>
              {format(value(r.current, metric), metric)} · {change(r, metric)}
            </small>
          </span>
          <span className="analytics-bar-track">
            <i style={{ width: `${((value(r.previous, metric) ?? 0) / max) * 100}%` }} />
            <b style={{ width: `${((value(r.current, metric) ?? 0) / max) * 100}%` }} />
          </span>
        </button>
      ))}
      <p className="muted">
        Top 10 by selected metric. Green: selected period. Grey: comparison period. Select a bar
        to explore.
      </p>
    </div>
  ) : (
    <Empty>No consumption for this selection.</Empty>
  );
}

export default function PerformanceAnalytics({
  workspace,
  startDate,
  endDate,
  providerId,
  onProvider,
}: {
  workspace: SettlementWorkspace;
  startDate: string;
  endDate: string;
  providerId: string;
  onProvider: (id: string) => void;
}) {
  const [metric, setMetric] = useState<PerformanceMetric>('qualified');
  const [titleId, setTitleId] = useState('');
  const [query, setQuery] = useState('');

  const summary = useMemo(
    () => buildPerformance(workspace, startDate, endDate, providerId),
    [workspace, startDate, endDate, providerId]
  );
  const allProviders = useMemo(
    () => buildPerformance(workspace, startDate, endDate, ''),
    [workspace, startDate, endDate]
  );

  const validTitle = summary?.titles.some(t => t.id === titleId) ? titleId : '';
  const data = useMemo(
    () => buildPerformance(workspace, startDate, endDate, providerId, validTitle),
    [workspace, startDate, endDate, providerId, validTitle]
  );

  if (!data || !summary) {
    return <Empty>Select a valid date range of up to 10 years to view analytics.</Empty>;
  }

  const rows = [...data.titles]
    .filter(t => `${t.name} ${t.provider}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (value(b.current, metric) ?? -1) - (value(a.current, metric) ?? -1));

  const titles = [...summary.titles].sort((a, b) => a.name.localeCompare(b.name));
  const titleIndex = titles.findIndex(t => t.id === validTitle);
  const providerRows = allProviders?.providers ?? [];
  const providerIndex = providerRows.findIndex(p => p.id === providerId);

  const providerOptions = workspace.providers
    .filter(p => !p.deletedAt)
    .map(p => ({ id: p.id, name: p.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  providerOptions.push({ id: 'unassigned', name: 'Unassigned titles' });

  const dailyMax = Math.max(
    1,
    ...data.currentDays.map(d => value(d.current, metric) ?? 0),
    ...data.previousDays.map(d => value(d.current, metric) ?? 0)
  );
  const dayCount = Math.max(data.currentDays.length, data.previousDays.length);

  const points = (days: typeof data.currentDays) =>
    days
      .map((d, i) =>
        value(d.current, metric) === null
          ? ''
          : `${i === 0 || value(days[i - 1].current, metric) === null ? 'M' : 'L'}${
              45 + (i / Math.max(1, dayCount - 1)) * 890
            },${210 - ((value(d.current, metric) ?? 0) / dailyMax) * 175}`
      )
      .join(' ');

  const exportMatrix = () =>
    downloadFile(
      `baze-performance-${startDate}-${endDate}.csv`,
      csvText([
        [
          'Period start',
          'Period end',
          'Comparison start',
          'Comparison end',
          'Provider',
          'Title',
          'Total views',
          'Previous total views',
          'Qualified views',
          'Previous qualified views',
          'Qualified change',
          'Qualification rate percent',
          'Previous qualification rate percent',
          'Below 10s',
          'Comparison status',
        ],
        ...rows.map(r => [
          startDate,
          endDate,
          data.range.previousStart,
          data.range.previousEnd,
          r.provider,
          r.name,
          r.current.views,
          r.previous.views,
          r.current.qualified,
          r.previous.qualified,
          performanceChange(r.current.qualified,r.previous.qualified),
          r.current.rate,
          r.previous.rate,
          r.current.below,
          data.currentComplete && data.previousComplete
            ? 'Reports confirmed complete'
            : 'Provisional: report completeness unconfirmed',
        ]),
      ])
    );

  const overall: PerformanceRow = {
    id: 'total',
    name: 'Selection',
    provider: '',
    current: data.current,
    previous: data.previous,
  };

  return (
    <div className="stack analytics-page">
      <Panel
        title="Performance explorer"
        eyebrow="Views & audience response"
        action={<DownloadButton onClick={exportMatrix}>Export performance matrix</DownloadButton>}
      >
        <p className="panel-description">
          {startDate} to {endDate} compared with {data.range.previousStart} to{' '}
          {data.range.previousEnd} · {data.range.mode}. Revenue is not required. Both periods use
          current title ownership and aliases.
        </p>
        <p className="panel-description">
          Qualified views per day:{' '}
          {(data.current.qualified / data.currentDays.length).toFixed(1)} selected (
          {data.currentDays.length} days) versus{' '}
          {(data.previous.qualified / data.previousDays.length).toFixed(1)} previous (
          {data.previousDays.length} days). This helps compare months of different lengths.
        </p>

        <div className="analytics-navigation" aria-label="Analytics drill-down navigation">
          <div className="analytics-navigation-group">
            <label>
              Content provider
              <select
                aria-label="Analytics provider"
                value={providerId}
                onChange={e => {
                  onProvider(e.target.value);
                  setTitleId('');
                }}
              >
                <option value="">All providers</option>
                {providerOptions.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            {providerIndex >= 0 && (
              <div className="analytics-stepper">
                <span>
                  {providerIndex + 1} of {providerRows.length}
                </span>
                <button
                  type="button"
                  className="button secondary"
                  aria-label="Previous provider"
                  disabled={providerIndex === 0}
                  onClick={() => {
                    onProvider(providerRows[providerIndex - 1].id);
                    setTitleId('');
                  }}
                >
                  ← Previous provider
                </button>
                <button
                  type="button"
                  className="button secondary"
                  aria-label="Next provider"
                  disabled={providerIndex === providerRows.length - 1}
                  onClick={() => {
                    onProvider(providerRows[providerIndex + 1].id);
                    setTitleId('');
                  }}
                >
                  Next provider →
                </button>
              </div>
            )}
          </div>

          <div className="analytics-navigation-group">
            <label>
              Content title
              <select
                aria-label="Analytics title"
                value={validTitle}
                onChange={e => setTitleId(e.target.value)}
              >
                <option value="">All titles</option>
                {titles.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            {titleIndex >= 0 && (
              <div className="analytics-stepper">
                <span>
                  {titleIndex + 1} of {titles.length}
                </span>
                <button
                  type="button"
                  className="button secondary"
                  aria-label="Previous title"
                  disabled={titleIndex === 0}
                  onClick={() => setTitleId(titles[titleIndex - 1].id)}
                >
                  ← Previous title
                </button>
                <button
                  type="button"
                  className="button secondary"
                  aria-label="Next title"
                  disabled={titleIndex === titles.length - 1}
                  onClick={() => setTitleId(titles[titleIndex + 1].id)}
                >
                  Next title →
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="table-toolbar">
          <label>
            Chart metric{' '}
            <select
              aria-label="Analytics metric"
              value={metric}
              onChange={e => setMetric(e.target.value as PerformanceMetric)}
            >
              {Object.entries(metricNames).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>

        {(!data.currentComplete || !data.previousComplete) && (
          <p className="analytics-warning" role="status">
            Provisional comparison:{' '}
            {!data.currentComplete ? 'selected-period reports are unconfirmed. ' : ''}
            {!data.previousComplete ? 'comparison-period reports are unconfirmed. ' : ''}
            Missing uploads can look like declines. A zero means no uploaded views, not proof of no
            audience.
          </p>
        )}

        <div className="metric-grid">
          {(['qualified', 'views', 'rate'] as const).map(m => (
            <div className="metric" key={m}>
              <span>{metricNames[m]}</span>
              <strong>{format(value(data.current, m), m)}</strong>
              <small>
                {change(overall, m)} · previous {format(value(data.previous, m), m)}
              </small>
            </div>
          ))}
          <div className="metric">
            <span>Views below 10 seconds</span>
            <strong>{data.current.below.toLocaleString()}</strong>
            <small>Previous: {data.previous.below.toLocaleString()}</small>
          </div>
        </div>
      </Panel>

      <Panel title="Daily performance trend" eyebrow={metricNames[metric]}>
        <div className="analytics-trend">
          <svg
            viewBox="0 0 960 250"
            role="img"
            aria-label={`${metricNames[metric]} daily trend comparing selected and previous periods`}
          >
            <line x1="45" y1="210" x2="935" y2="210" stroke="#ccd7cf" />
            <text x="5" y="40">
              {format(dailyMax, metric)}
            </text>
            <text x="25" y="215">
              0
            </text>
            <path d={points(data.previousDays)} fill="none" stroke="#8d9c93" strokeWidth="2" />
            <path d={points(data.currentDays)} fill="none" stroke="#176b50" strokeWidth="3" />
            {data.currentDays.map((d, i) =>
              value(d.current, metric) === null ? null : (
                <circle
                  key={d.date}
                  cx={45 + (i / Math.max(1, dayCount - 1)) * 890}
                  cy={210 - ((value(d.current, metric) ?? 0) / dailyMax) * 175}
                  r="3"
                  fill="#176b50"
                >
                  <title>
                    {d.date}: {format(value(d.current, metric), metric)}
                  </title>
                </circle>
              )
            )}
            <text x="45" y="240">
              Day 1
            </text>
            <text x="860" y="240">
              Day {dayCount}
            </text>
          </svg>
          <p className="muted">
            Green: selected period · Grey: previous period. Aligned by day within each period;
            calendar months can have different lengths. Hover a green point for its date and value.
          </p>
        </div>
      </Panel>

      <div className="analytics-columns">
        <Panel title="Provider performance" eyebrow={metricNames[metric]}>
          <Rankings
            rows={data.providers}
            metric={metric}
            onSelect={id => {
              setTitleId('');
              onProvider(id);
            }}
          />
        </Panel>
        <Panel title="Title performance" eyebrow={metricNames[metric]}>
          <Rankings rows={data.titles} metric={metric} onSelect={setTitleId} />
        </Panel>
      </div>

      <Panel
        title="Performance matrix & creative review"
        eyebrow="Current and previous periods"
      >
        <div className="table-toolbar">
          <label className="search-field">
            <input
              aria-label="Search performance matrix"
              placeholder="Search title or provider…"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </label>
          <span className="muted">
            {rows.length} titles · Export follows this search and title selection
          </span>
        </div>
        <p className="panel-description">
          Qualification rate = views reaching 10 seconds ÷ total views; it is not completion rate
          or unique viewers. Review changes alongside promotion, release dates and content length.
          Small samples and incomplete uploads need caution.
        </p>

        {rows.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Title / provider</th>
                  <th>Views</th>
                  <th>Qualified</th>
                  <th>Previous qualified</th>
                  <th>Change</th>
                  <th>10s rate</th>
                  <th>Rate change</th>
                  <th>Review prompt</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.name}</strong>
                      <small>{r.provider}</small>
                    </td>
                    <td>{r.current.views}</td>
                    <td>{r.current.qualified}</td>
                    <td>{r.previous.qualified}</td>
                    <td>{performanceChange(r.current.qualified, r.previous.qualified)}</td>
                    <td>{format(r.current.rate, 'rate')}</td>
                    <td>{change(r, 'rate')}</td>
                    <td>
                      <small>
                        {!r.previous.views
                          ? 'Establish a baseline; prior uploaded views are absent.'
                          : r.current.views < 20 || r.previous.views < 20
                          ? 'Small sample; collect more views before advising.'
                          : r.current.qualified < r.previous.qualified
                          ? (r.current.rate ?? 0) >= (r.previous.rate ?? 0)
                            ? 'Reach fell while qualification held. Check distribution and promotion.'
                            : 'Views and qualification fell. Review opening, audience fit and distribution.'
                          : (r.current.rate ?? 0) < (r.previous.rate ?? 0)
                          ? 'Views grew or held; qualification softened. Review audience targeting and opening.'
                          : 'Qualification and qualified views held or grew. Review what can be repeated.'}
                      </small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No titles match this selection.</Empty>
        )}
      </Panel>
    </div>
  );
}
