import { useMemo, useState } from 'react';
import type { SettlementWorkspace } from '../../types/settlement';
import {
  buildPerformance,
  buildFormatComparison,
  buildProviderOverTime,
  buildContentTrajectory,
  generateProviderAdvisory,
  performanceChange,
  normalizeFormat,
  type PerformanceMetric,
  type PerformanceRow,
  type PerformanceStats,
  type ContentFormat,
} from '../../services/performanceAnalytics';
import { formatDisplayMonth, getMonthDateRange } from '../../utils/dateUtils';
import { csvText } from '../../services/settlementEngine';
import { downloadFile } from '../../services/settlementExports';
import { DownloadButton, Empty, Panel } from './WorkspaceUI';
import {
  BarChart3,
  TrendingUp,
  TrendingDown,
  Film,
  Tv,
  Video,
  Layers,
  Clock,
  Eye,
  Award,
  Sparkles,
  Lightbulb,
  CheckCircle2,
  AlertTriangle,
  Download,
  Copy,
  Calendar,
  ArrowUpRight,
  Filter,
  Search,
  FileText,
  ChevronRight,
  Info,
} from 'lucide-react';
import '../../analytics.css';

type AnalyticsSubTab = 'overview' | 'formats' | 'providers' | 'content' | 'advisory';

const metricLabels: Record<PerformanceMetric, string> = {
  qualified: 'Qualified Views (>= 10s)',
  views: 'Total Views',
  rate: '10s Qualification Rate (%)',
};

const formatValue = (n: number | null, metric: PerformanceMetric) =>
  n === null ? '—' : metric === 'rate' ? `${n.toFixed(1)}%` : n.toLocaleString();

export default function PerformanceAnalytics({
  workspace,
  startDate,
  endDate,
  providerId,
  onProvider,
  onDateRangeChange,
}: {
  workspace: SettlementWorkspace;
  startDate: string;
  endDate: string;
  providerId: string;
  onProvider: (id: string) => void;
  onDateRangeChange?: (start: string, end: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<AnalyticsSubTab>('overview');
  const [metric, setMetric] = useState<PerformanceMetric>('qualified');
  const [titleId, setTitleId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedBriefing, setCopiedBriefing] = useState(false);
  const [hoveredDayIndex, setHoveredDayIndex] = useState<number | null>(null);

  // Core analytics datasets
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

  // Format intelligence (Movies vs Series vs Shorts)
  const formatData = useMemo(
    () => buildFormatComparison(workspace, startDate, endDate, providerId),
    [workspace, startDate, endDate, providerId]
  );

  // Provider tracking over time
  const providerOverTime = useMemo(
    () => (providerId ? buildProviderOverTime(workspace, providerId) : null),
    [workspace, providerId]
  );

  // Content trajectory for selected title (or first available title)
  const firstTitleId = summary?.titles[0]?.id ?? '';
  const activeTitleId = validTitle || firstTitleId;
  const contentTrajectory = useMemo(
    () => (activeTitleId ? buildContentTrajectory(workspace, activeTitleId) : null),
    [workspace, activeTitleId]
  );

  // Actionable advisory insights
  const advisoryInsights = useMemo(
    () => generateProviderAdvisory(workspace, providerId, startDate, endDate),
    [workspace, providerId, startDate, endDate]
  );

  if (!data || !summary || !formatData) {
    return (
      <div className="analytics-v2-container">
        <Panel title="Video Analytics" eyebrow="Performance Intelligence">
          <Empty>Select a valid date range of up to 10 years to explore video analytics.</Empty>
        </Panel>
      </div>
    );
  }

  const titles = [...summary.titles].sort((a, b) => a.name.localeCompare(b.name));
  const providerOptions = workspace.providers
    .filter(p => !p.deletedAt)
    .map(p => ({ id: p.id, name: p.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  providerOptions.push({ id: 'unassigned', name: 'Unassigned titles' });

  // Top titles filtered by search
  const filteredTitles = [...data.titles]
    .filter(t => `${t.name} ${t.provider}`.toLowerCase().includes(searchQuery.trim().toLowerCase()))
    .sort((a, b) => (b.current.qualified ?? 0) - (a.current.qualified ?? 0));

  // Top gainers (momentum)
  const topGainers = [...summary.titles]
    .filter(t => t.previous.qualified > 0)
    .sort((a, b) => {
      const gA = (a.current.qualified - a.previous.qualified) / a.previous.qualified;
      const gB = (b.current.qualified - b.previous.qualified) / b.previous.qualified;
      return gB - gA;
    })
    .slice(0, 5);

  // SVG Trend Path Calculation
  const dailyMax = Math.max(
    1,
    ...data.currentDays.map(d => d.current[metric] ?? 0),
    ...data.previousDays.map(d => d.current[metric] ?? 0)
  );
  const dayCount = Math.max(data.currentDays.length, data.previousDays.length);

  const getPoints = (days: typeof data.currentDays) => {
    let started = false;
    return days
      .map((d, i) => {
        const val = d.current[metric];
        if (val === null) return '';
        const x = 50 + (i / Math.max(1, dayCount - 1)) * 880;
        const y = 210 - (val / dailyMax) * 175;
        const cmd = started ? 'L' : 'M';
        started = true;
        return `${cmd}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .filter(Boolean)
      .join(' ');
  };

  const currentPath = getPoints(data.currentDays);
  const previousPath = getPoints(data.previousDays);

  // Copy Executive Creator Briefing Note
  const copyCreatorBriefing = () => {
    const selectedProviderObj = workspace.providers.find(p => p.id === providerId);
    const pName = selectedProviderObj?.name ?? (providerId === 'unassigned' ? 'Unassigned Titles' : 'All Content Partners');

    const briefing = `=== BAZE CREATOR INTELLIGENCE BRIEFING ===
Partner: ${pName}
Reporting Period: ${startDate} to ${endDate}

PERFORMANCE SUMMARY:
• Total Views: ${data.current.views.toLocaleString()}
• Qualified Views (>= 10s): ${data.current.qualified.toLocaleString()} (${data.current.rate?.toFixed(1) ?? '—'}% qualification rate)
• Drop-off before 10s: ${data.current.below.toLocaleString()} views
• Watch Time Delivered: ${formatData.totalWatchHours.toLocaleString()} hours

FORMAT BREAKDOWN:
• Feature Movies: ${formatData.formats.movie.qualifiedViews.toLocaleString()} qualified views (${formatData.formats.movie.totalWatchHours} hrs watch time, avg ${formatData.formats.movie.avgDurationSeconds}s)
• Series Episodes: ${formatData.formats.series.qualifiedViews.toLocaleString()} qualified views (${formatData.formats.series.totalWatchHours} hrs watch time, avg ${formatData.formats.series.avgDurationSeconds}s)
• Baze Shorts: ${formatData.formats.short.qualifiedViews.toLocaleString()} qualified views (${formatData.formats.short.totalWatchHours} hrs watch time, avg ${formatData.formats.short.avgDurationSeconds}s)

KEY ADVISORY RECOMMENDATIONS:
${advisoryInsights.map((ins, idx) => `${idx + 1}. [${ins.category.toUpperCase()}] ${ins.headline}\n   → ${ins.actionableStep}`).join('\n\n')}

Generated by Baze Video Analytics Engine.
`;

    void navigator.clipboard
      ?.writeText(briefing)
      .then(() => {
        setCopiedBriefing(true);
        setTimeout(() => setCopiedBriefing(false), 3000);
      })
      .catch(() => {});
  };

  // CSV Export for Comprehensive Analytics
  const exportAnalyticsMatrix = () => {
    const rows = [
      [
        'Content Title',
        'Provider',
        'Format',
        'Total Views',
        'Qualified Views (>=10s)',
        'Previous Qualified Views',
        'Qualified Change (%)',
        '10s Pass Rate (%)',
        'Views Dropped (<10s)',
        'All-Time Watch Hours',
        'All-Time Traction Status',
      ],
      ...data.titles.map(t => {
        const traj = buildContentTrajectory(workspace, t.id);
        const fmt = traj?.format ?? 'short';
        const hours = traj?.totalWatchHours ?? 0;
        return [
          t.name,
          t.provider,
          fmt.toUpperCase(),
          t.current.views,
          t.current.qualified,
          t.previous.qualified,
          performanceChange(t.current.qualified, t.previous.qualified),
          t.current.rate !== null ? `${t.current.rate.toFixed(1)}%` : '—',
          t.current.below,
          hours,
          traj?.tractionBadge.toUpperCase() ?? 'ACTIVE',
        ];
      }),
    ];
    downloadFile(`baze-video-analytics-${startDate}-${endDate}.csv`, csvText(rows));
  };

  return (
    <div className="analytics-v2-container">
      {/* Sub-Navigation Tabs */}
      <div className="analytics-tab-nav" role="tablist" aria-label="Analytics view selection">
        <button
          type="button"
          className={`analytics-tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          <BarChart3 size={16} />
          Overview & Trends
        </button>
        <button
          type="button"
          className={`analytics-tab-btn ${activeTab === 'formats' ? 'active' : ''}`}
          onClick={() => setActiveTab('formats')}
        >
          <Layers size={16} />
          Movies vs Series vs Shorts
          <span className="analytics-tab-badge">3 Formats</span>
        </button>
        <button
          type="button"
          className={`analytics-tab-btn ${activeTab === 'providers' ? 'active' : ''}`}
          onClick={() => setActiveTab('providers')}
        >
          <Tv size={16} />
          Provider Tracking
        </button>
        <button
          type="button"
          className={`analytics-tab-btn ${activeTab === 'content' ? 'active' : ''}`}
          onClick={() => setActiveTab('content')}
        >
          <Film size={16} />
          Content & Episodes
        </button>
        <button
          type="button"
          className={`analytics-tab-btn ${activeTab === 'advisory' ? 'active' : ''}`}
          onClick={() => setActiveTab('advisory')}
        >
          <Lightbulb size={16} />
          Provider Advisory Playbook
          {advisoryInsights.length > 0 && (
            <span className="analytics-tab-badge">{advisoryInsights.length}</span>
          )}
        </button>
      </div>

      {/* Global Filter & Preset Bar */}
      <div className="analytics-filter-bar">
        <div className="analytics-presets">
          <span className="analytics-preset-label">Period Presets:</span>
          {onDateRangeChange &&
            (() => {
              const months = [
                ...new Set(
                  workspace.imports.flatMap(imp => imp.records.map(r => r.date.slice(0, 7)))
                ),
              ].sort((a, b) => b.localeCompare(a));
              const recent = months.slice(0, 2);
              const latestYear = months[0]?.slice(0, 4);
              const ytdStart = latestYear ? `${latestYear}-01-01` : '';
              const ytdEnd = months[0] ? getMonthDateRange(months[0]).endDate : '';
              return (
                <>
                  {recent.map(month => {
                    const range = getMonthDateRange(month);
                    return (
                      <button
                        key={month}
                        type="button"
                        className={`analytics-preset-pill ${
                          startDate === range.startDate && endDate === range.endDate ? 'active' : ''
                        }`}
                        onClick={() => onDateRangeChange(range.startDate, range.endDate)}
                      >
                        {formatDisplayMonth(month)}
                      </button>
                    );
                  })}
                  {latestYear && ytdStart && ytdEnd && (
                    <button
                      type="button"
                      className={`analytics-preset-pill ${
                        startDate === ytdStart && endDate === ytdEnd ? 'active' : ''
                      }`}
                      onClick={() => onDateRangeChange(ytdStart, ytdEnd)}
                    >
                      {latestYear} YTD
                    </button>
                  )}
                </>
              );
            })()}
          <span className="muted" style={{ marginLeft: 8 }}>
            Comparing {startDate} – {endDate} with {data.range.previousStart} – {data.range.previousEnd}
          </span>
        </div>

        <div className="analytics-controls-right">
          <div className="analytics-select-wrap">
            <Filter size={14} />
            <select
              aria-label="Filter by provider"
              value={providerId}
              onChange={e => {
                onProvider(e.target.value);
                setTitleId('');
              }}
            >
              <option value="">All Content Providers</option>
              {providerOptions.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            className="button secondary"
            onClick={exportAnalyticsMatrix}
            title="Download full analytics matrix CSV"
          >
            <Download size={14} />
            Export CSV
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: OVERVIEW & TRENDS */}
      {/* ========================================================================= */}
      {activeTab === 'overview' && (
        <div className="stack">
          {/* Top 4 Colorful KPI Cards */}
          <div className="kpi-deck">
            <div className="kpi-card emerald">
              <div className="kpi-header">
                <span className="kpi-title">Qualified Views</span>
                <div className="kpi-icon-wrap">
                  <CheckCircle2 size={18} />
                </div>
              </div>
              <div className="kpi-value">{data.current.qualified.toLocaleString()}</div>
              <div className="kpi-subtext">
                <span
                  className={`trend-pill ${
                    data.current.qualified >= data.previous.qualified ? 'up' : 'down'
                  }`}
                >
                  {data.current.qualified >= data.previous.qualified ? (
                    <TrendingUp size={12} />
                  ) : (
                    <TrendingDown size={12} />
                  )}
                  {performanceChange(data.current.qualified, data.previous.qualified)}
                </span>
                <span>vs previous ({data.previous.qualified.toLocaleString()})</span>
              </div>
            </div>

            <div className="kpi-card cyan">
              <div className="kpi-header">
                <span className="kpi-title">Total Views (Reach)</span>
                <div className="kpi-icon-wrap">
                  <Eye size={18} />
                </div>
              </div>
              <div className="kpi-value">{data.current.views.toLocaleString()}</div>
              <div className="kpi-subtext">
                <span
                  className={`trend-pill ${
                    data.current.views >= data.previous.views ? 'up' : 'down'
                  }`}
                >
                  {performanceChange(data.current.views, data.previous.views)}
                </span>
                <span>prior ({data.previous.views.toLocaleString()})</span>
              </div>
            </div>

            <div className="kpi-card purple">
              <div className="kpi-header">
                <span className="kpi-title">10s Pass Rate</span>
                <div className="kpi-icon-wrap">
                  <Award size={18} />
                </div>
              </div>
              <div className="kpi-value">
                {data.current.rate !== null ? `${data.current.rate.toFixed(1)}%` : '—'}
              </div>
              <div className="kpi-subtext">
                <span className="trend-pill neutral">
                  {data.current.rate !== null && data.previous.rate !== null
                    ? `${data.current.rate - data.previous.rate >= 0 ? '+' : ''}${(
                        data.current.rate - data.previous.rate
                      ).toFixed(1)} pp`
                    : 'Benchmark'}
                </span>
                <span>{data.current.below.toLocaleString()} dropped before 10s</span>
              </div>
            </div>

            <div className="kpi-card amber">
              <div className="kpi-header">
                <span className="kpi-title">Watch Time Delivered</span>
                <div className="kpi-icon-wrap">
                  <Clock size={18} />
                </div>
              </div>
              <div className="kpi-value">{formatData.totalWatchHours.toLocaleString()} hrs</div>
              <div className="kpi-subtext">
                <span className="trend-pill neutral">
                  Dominant: {formatData.dominantFormat.toUpperCase()}
                </span>
                <span>deepest: {formatData.deepestWatchTimeFormat.toUpperCase()}</span>
              </div>
            </div>
          </div>

          {/* Interactive Multi-Metric SVG Trend Chart */}
          <div className="chart-container-card">
            <div className="chart-header">
              <div className="chart-title-area">
                <h3>Daily Audience Trajectory & Velocity</h3>
                <p>
                  Comparing selected period ({startDate} to {endDate}) against previous (
                  {data.range.previousStart} to {data.range.previousEnd})
                </p>
              </div>

              <div className="chart-legend">
                <label className="analytics-select-wrap">
                  <span>Metric:</span>
                  <select
                    value={metric}
                    onChange={e => setMetric(e.target.value as PerformanceMetric)}
                  >
                    <option value="qualified">Qualified Views (&gt;= 10s)</option>
                    <option value="views">Total Views</option>
                    <option value="rate">Qualification Rate (%)</option>
                  </select>
                </label>

                <div className="chart-legend-item">
                  <span className="chart-legend-dot" style={{ background: '#10b981' }} />
                  <span>Selected Period</span>
                </div>
                <div className="chart-legend-item">
                  <span className="chart-legend-dot" style={{ background: '#94a3b8' }} />
                  <span>Previous Period</span>
                </div>
              </div>
            </div>

            <div className="svg-trend-wrapper">
              <svg viewBox="0 0 960 250" role="img" aria-label="Daily trend chart">
                <defs>
                  <linearGradient id="selectedGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Gridlines */}
                {[0, 0.25, 0.5, 0.75, 1].map(ratio => {
                  const y = 210 - ratio * 175;
                  const val = dailyMax * ratio;
                  return (
                    <g key={ratio}>
                      <line x1="45" y1={y} x2="935" y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                      <text x="38" y={y + 4} textAnchor="end" fontSize="10" fill="#94a3b8">
                        {formatValue(val, metric)}
                      </text>
                    </g>
                  );
                })}

                {/* Prior Period Line */}
                <path d={previousPath} fill="none" stroke="#94a3b8" strokeWidth="2" strokeDasharray="4 4" />

                {/* Current Period Area & Line */}
                {currentPath && (
                  <>
                    <path
                      d={`${currentPath} L930,210 L50,210 Z`}
                      fill="url(#selectedGradient)"
                    />
                    <path d={currentPath} fill="none" stroke="#10b981" strokeWidth="3" />
                  </>
                )}

                {/* Interactive Points */}
                {data.currentDays.map((d, i) => {
                  const val = d.current[metric];
                  if (val === null) return null;
                  const cx = 50 + (i / Math.max(1, dayCount - 1)) * 880;
                  const cy = 210 - (val / dailyMax) * 175;
                  const isHovered = hoveredDayIndex === i;

                  return (
                    <g key={d.date}>
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isHovered ? 6 : 3.5}
                        fill={isHovered ? '#059669' : '#10b981'}
                        stroke="#fff"
                        strokeWidth="2"
                        style={{ cursor: 'pointer', transition: 'r 0.15s' }}
                        onMouseEnter={() => setHoveredDayIndex(i)}
                        onMouseLeave={() => setHoveredDayIndex(null)}
                      />
                    </g>
                  );
                })}

                <line x1="45" y1="210" x2="935" y2="210" stroke="#cbd5e1" strokeWidth="1.5" />
                <text x="50" y="235" fontSize="11" fill="#64748b">
                  Day 1 ({data.currentDays[0]?.date})
                </text>
                <text x="930" y="235" textAnchor="end" fontSize="11" fill="#64748b">
                  Day {dayCount} ({data.currentDays.at(-1)?.date})
                </text>
              </svg>

              {/* Scrubber Tooltip */}
              {hoveredDayIndex !== null && data.currentDays[hoveredDayIndex] && (
                <div className="chart-tooltip-box">
                  <strong>{data.currentDays[hoveredDayIndex].date}</strong>
                  <span>
                    Selected: {formatValue(data.currentDays[hoveredDayIndex].current[metric], metric)}
                  </span>
                  {data.previousDays[hoveredDayIndex] && (
                    <span style={{ color: '#cbd5e1' }}>
                      Prior ({data.previousDays[hoveredDayIndex].date}):{' '}
                      {formatValue(data.previousDays[hoveredDayIndex].current[metric], metric)}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Format Quick Tri-Banner & Trending Gainers */}
          <div className="analytics-columns">
            <div className="chart-container-card">
              <div className="chart-header">
                <div className="chart-title-area">
                  <h3>Format Share Distribution</h3>
                  <p>How views & watch time distribute across Movies, Series, and Shorts</p>
                </div>
              </div>

              <div className="format-metrics-table">
                <div className="format-metric-row">
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Film size={14} color="#8b5cf6" /> Feature Movies
                  </span>
                  <strong>
                    {formatData.formats.movie.qualifiedViews.toLocaleString()} views (
                    {formatData.formats.movie.shareOfQualifiedPct}%)
                  </strong>
                </div>
                <div className="format-share-track">
                  <div
                    className="format-share-fill"
                    style={{
                      width: `${formatData.formats.movie.shareOfQualifiedPct}%`,
                      background: '#8b5cf6',
                    }}
                  />
                </div>

                <div className="format-metric-row" style={{ marginTop: 8 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Tv size={14} color="#0284c7" /> Episodic Series
                  </span>
                  <strong>
                    {formatData.formats.series.qualifiedViews.toLocaleString()} views (
                    {formatData.formats.series.shareOfQualifiedPct}%)
                  </strong>
                </div>
                <div className="format-share-track">
                  <div
                    className="format-share-fill"
                    style={{
                      width: `${formatData.formats.series.shareOfQualifiedPct}%`,
                      background: '#0284c7',
                    }}
                  />
                </div>

                <div className="format-metric-row" style={{ marginTop: 8 }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Video size={14} color="#f59e0b" /> Baze Shorts
                  </span>
                  <strong>
                    {formatData.formats.short.qualifiedViews.toLocaleString()} views (
                    {formatData.formats.short.shareOfQualifiedPct}%)
                  </strong>
                </div>
                <div className="format-share-track">
                  <div
                    className="format-share-fill"
                    style={{
                      width: `${formatData.formats.short.shareOfQualifiedPct}%`,
                      background: '#f59e0b',
                    }}
                  />
                </div>
              </div>

              <p className="muted">
                Explore deep comparative metrics and duration benchmarks on the{' '}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setActiveTab('formats')}
                >
                  Movies vs Series vs Shorts tab →
                </button>
              </p>
            </div>

            <div className="chart-container-card">
              <div className="chart-header">
                <div className="chart-title-area">
                  <h3>Trending Traction & Breakout Titles</h3>
                  <p>Titles with highest velocity growth compared to previous period</p>
                </div>
              </div>

              <div className="table-scroll" style={{ maxHeight: 240 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Qualified</th>
                      <th>Growth</th>
                      <th>10s Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topGainers.length ? (
                      topGainers.map(t => (
                        <tr
                          key={t.id}
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            setTitleId(t.id);
                            setActiveTab('content');
                          }}
                        >
                          <td>
                            <strong>{t.name}</strong>
                            <small>{t.provider}</small>
                          </td>
                          <td>{t.current.qualified.toLocaleString()}</td>
                          <td>
                            <span className="trend-pill up">
                              <TrendingUp size={11} />
                              {performanceChange(t.current.qualified, t.previous.qualified)}
                            </span>
                          </td>
                          <td>{t.current.rate?.toFixed(1) ?? '—'}%</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} className="muted" style={{ textAlign: 'center' }}>
                          Upload additional periods to observe multi-week momentum.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: MOVIES VS SERIES VS SHORTS (FORMAT INTELLIGENCE) */}
      {/* ========================================================================= */}
      {activeTab === 'formats' && (
        <div className="stack">
          {/* Format Cards Tri-Deck */}
          <div className="format-tri-deck">
            {/* 1. Feature Movies */}
            <div className="format-card movie">
              <div className="format-card-top">
                <div className="format-badge-icon">
                  <Film size={24} />
                </div>
                <div className="format-title-group">
                  <strong>Feature Movies</strong>
                  <span>High Watch Depth</span>
                </div>
              </div>

              <div className="format-metrics-table">
                <div className="format-metric-row">
                  <span>Qualified Views:</span>
                  <strong>{formatData.formats.movie.qualifiedViews.toLocaleString()}</strong>
                </div>
                <div className="format-metric-row">
                  <span>10s Pass Rate:</span>
                  <strong>{formatData.formats.movie.qualificationRate}%</strong>
                </div>
                <div className="format-metric-row">
                  <span>Total Watch Time:</span>
                  <strong>{formatData.formats.movie.totalWatchHours.toLocaleString()} hrs</strong>
                </div>
                <div className="format-metric-row">
                  <span>Avg Watch Duration:</span>
                  <strong>
                    {Math.round(formatData.formats.movie.avgDurationSeconds / 60)} mins (
                    {formatData.formats.movie.avgDurationSeconds}s)
                  </strong>
                </div>
                <div className="format-metric-row">
                  <span>Catalog Depth:</span>
                  <strong>{formatData.formats.movie.uniqueTitlesCount} titles</strong>
                </div>
              </div>

              <div className="format-share-bar-wrap">
                <div className="format-share-label">
                  <span>Platform Watch-Time Share</span>
                  <span>{formatData.formats.movie.shareOfWatchTimePct}%</span>
                </div>
                <div className="format-share-track">
                  <div
                    className="format-share-fill"
                    style={{ width: `${formatData.formats.movie.shareOfWatchTimePct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* 2. Episodic Series */}
            <div className="format-card series">
              <div className="format-card-top">
                <div className="format-badge-icon">
                  <Tv size={24} />
                </div>
                <div className="format-title-group">
                  <strong>Episodic Series</strong>
                  <span>High Repeat Loyalty</span>
                </div>
              </div>

              <div className="format-metrics-table">
                <div className="format-metric-row">
                  <span>Qualified Views:</span>
                  <strong>{formatData.formats.series.qualifiedViews.toLocaleString()}</strong>
                </div>
                <div className="format-metric-row">
                  <span>10s Pass Rate:</span>
                  <strong>{formatData.formats.series.qualificationRate}%</strong>
                </div>
                <div className="format-metric-row">
                  <span>Total Watch Time:</span>
                  <strong>{formatData.formats.series.totalWatchHours.toLocaleString()} hrs</strong>
                </div>
                <div className="format-metric-row">
                  <span>Avg Episode Duration:</span>
                  <strong>
                    {Math.round(formatData.formats.series.avgDurationSeconds / 60)} mins (
                    {formatData.formats.series.avgDurationSeconds}s)
                  </strong>
                </div>
                <div className="format-metric-row">
                  <span>Episodes Tracked:</span>
                  <strong>{formatData.formats.series.uniqueEpisodesCount} episodes</strong>
                </div>
              </div>

              <div className="format-share-bar-wrap">
                <div className="format-share-label">
                  <span>Platform Watch-Time Share</span>
                  <span>{formatData.formats.series.shareOfWatchTimePct}%</span>
                </div>
                <div className="format-share-track">
                  <div
                    className="format-share-fill"
                    style={{ width: `${formatData.formats.series.shareOfWatchTimePct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* 3. Baze Shorts */}
            <div className="format-card short">
              <div className="format-card-top">
                <div className="format-badge-icon">
                  <Video size={24} />
                </div>
                <div className="format-title-group">
                  <strong>Baze Shorts</strong>
                  <span>Top-of-Funnel Reach</span>
                </div>
              </div>

              <div className="format-metrics-table">
                <div className="format-metric-row">
                  <span>Qualified Views:</span>
                  <strong>{formatData.formats.short.qualifiedViews.toLocaleString()}</strong>
                </div>
                <div className="format-metric-row">
                  <span>10s Pass Rate:</span>
                  <strong>{formatData.formats.short.qualificationRate}%</strong>
                </div>
                <div className="format-metric-row">
                  <span>Total Watch Time:</span>
                  <strong>{formatData.formats.short.totalWatchHours.toLocaleString()} hrs</strong>
                </div>
                <div className="format-metric-row">
                  <span>Avg Clip Duration:</span>
                  <strong>{formatData.formats.short.avgDurationSeconds} seconds</strong>
                </div>
                <div className="format-metric-row">
                  <span>Shorts Published:</span>
                  <strong>{formatData.formats.short.uniqueTitlesCount} clips</strong>
                </div>
              </div>

              <div className="format-share-bar-wrap">
                <div className="format-share-label">
                  <span>Platform Watch-Time Share</span>
                  <span>{formatData.formats.short.shareOfWatchTimePct}%</span>
                </div>
                <div className="format-share-track">
                  <div
                    className="format-share-fill"
                    style={{ width: `${formatData.formats.short.shareOfWatchTimePct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Comparative Matrix Table */}
          <Panel
            title="Format Performance Benchmark Matrix"
            eyebrow="Comparative Analytics"
          >
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Content Format</th>
                    <th>Total Views</th>
                    <th>Qualified Views</th>
                    <th>Views Below 10s</th>
                    <th>10s Qualification %</th>
                    <th>Avg Duration</th>
                    <th>Watch Hours</th>
                    <th>Paid Views</th>
                    <th>Free Views</th>
                    <th>Strategic Role</th>
                  </tr>
                </thead>
                <tbody>
                  {(['movie', 'series', 'short'] as const).map(fmt => {
                    const f = formatData.formats[fmt];
                    return (
                      <tr key={fmt}>
                        <td>
                          <strong>{f.label}</strong>
                          <small>{fmt.toUpperCase()} FORMAT</small>
                        </td>
                        <td>{f.totalViews.toLocaleString()}</td>
                        <td style={{ color: '#166534', fontWeight: 700 }}>
                          {f.qualifiedViews.toLocaleString()}
                        </td>
                        <td>{f.belowThreshold.toLocaleString()}</td>
                        <td>
                          <span
                            className={`trend-pill ${
                              f.qualificationRate >= 75
                                ? 'up'
                                : f.qualificationRate >= 60
                                ? 'neutral'
                                : 'down'
                            }`}
                          >
                            {f.qualificationRate}%
                          </span>
                        </td>
                        <td>{f.avgDurationSeconds}s</td>
                        <td>{f.totalWatchHours.toLocaleString()} hrs</td>
                        <td>{f.paidViews.toLocaleString()}</td>
                        <td>{f.freeViews.toLocaleString()}</td>
                        <td>
                          <small>
                            {fmt === 'movie'
                              ? 'Premium high-value feature. Anchors viewer subscription perception.'
                              : fmt === 'series'
                              ? 'Recurring viewer engagement. Highest return binge behavior.'
                              : 'Discovery engine. Fast viral acquisition for new audiences.'}
                          </small>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: PROVIDER TRACKING OVER TIME */}
      {/* ========================================================================= */}
      {activeTab === 'providers' && (
        <div className="stack">
          <Panel
            title={
              providerOverTime
                ? `${providerOverTime.providerName} Performance Trajectory`
                : 'Select a Provider to Track Trajectory Over Time'
            }
            eyebrow="Multi-Month Provider Intelligence"
          >
            {providerOverTime ? (
              <div className="stack">
                {/* Provider Benchmark Cards */}
                <div className="kpi-deck">
                  <div className="kpi-card emerald">
                    <span className="kpi-title">Qualified Views</span>
                    <div className="kpi-value">
                      {providerOverTime.qualifiedViews.toLocaleString()}
                    </div>
                    <small className="muted">Across all imported reporting months</small>
                  </div>

                  <div className="kpi-card purple">
                    <span className="kpi-title">10s Qualification Rate</span>
                    <div className="kpi-value">{providerOverTime.qualificationRate}%</div>
                    <div className="kpi-subtext">
                      <span
                        className={`trend-pill ${
                          providerOverTime.platformBenchmarkComparison.differencePp >= 0
                            ? 'up'
                            : 'down'
                        }`}
                      >
                        {providerOverTime.platformBenchmarkComparison.differencePp >= 0
                          ? '+'
                          : ''}
                        {providerOverTime.platformBenchmarkComparison.differencePp} pp
                      </span>
                      <span>
                        Platform avg: {providerOverTime.platformBenchmarkComparison.platformRate}%
                      </span>
                    </div>
                  </div>

                  <div className="kpi-card amber">
                    <span className="kpi-title">Total Watch Time</span>
                    <div className="kpi-value">
                      {providerOverTime.totalWatchHours.toLocaleString()} hrs
                    </div>
                    <small className="muted">Cumulative viewer attention delivered</small>
                  </div>

                  <div className="kpi-card cyan">
                    <span className="kpi-title">Active Catalog Titles</span>
                    <div className="kpi-value">{providerOverTime.activeTitlesCount}</div>
                    <small className="muted">Titles generating views</small>
                  </div>
                </div>

                {/* Provider Trajectory Over Time Table */}
                <div className="chart-container-card">
                  <div className="chart-header">
                    <div className="chart-title-area">
                      <h3>Monthly Performance Evolution</h3>
                      <p>
                        Tracking monthly qualified views, qualification rates, and platform market
                        share
                      </p>
                    </div>
                  </div>

                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Month</th>
                          <th>Total Views</th>
                          <th>Qualified Views</th>
                          <th>10s Pass Rate</th>
                          <th>Watch Time</th>
                          <th>Active Titles</th>
                          <th>Platform Share</th>
                        </tr>
                      </thead>
                      <tbody>
                        {providerOverTime.monthlyTrend.map(m => (
                          <tr key={m.month}>
                            <td>
                              <strong>{m.month}</strong>
                            </td>
                            <td>{m.totalViews.toLocaleString()}</td>
                            <td style={{ color: '#166534', fontWeight: 700 }}>
                              {m.qualifiedViews.toLocaleString()}
                            </td>
                            <td>{m.qualificationRate}%</td>
                            <td>{m.totalWatchHours} hrs</td>
                            <td>{m.activeTitles}</td>
                            <td>
                              <span className="trend-pill neutral">{m.platformSharePct}%</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : (
              <div className="empty-state">
                <p>
                  Choose a content provider from the dropdown above to view their multi-month
                  trajectory and benchmark against the platform.
                </p>
                <div className="analytics-presets" style={{ justifyContent: 'center', marginTop: 14 }}>
                  {workspace.providers.slice(0, 4).map(p => (
                    <button
                      key={p.id}
                      type="button"
                      className="button secondary"
                      onClick={() => onProvider(p.id)}
                    >
                      Track {p.name} →
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Panel>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: CONTENT & EPISODES */}
      {/* ========================================================================= */}
      {activeTab === 'content' && (
        <div className="stack">
          {/* Title Selector Bar */}
          <div className="analytics-filter-bar">
            <div className="analytics-select-wrap" style={{ flex: 1 }}>
              <Film size={16} />
              <select
                aria-label="Select title to inspect"
                value={activeTitleId}
                onChange={e => setTitleId(e.target.value)}
                style={{ width: '100%', maxWidth: 400 }}
              >
                {titles.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.provider})
                  </option>
                ))}
              </select>
            </div>

            {contentTrajectory && (
              <span className={`traction-badge ${contentTrajectory.tractionBadge}`}>
                {contentTrajectory.tractionBadge === 'breakout' && <Sparkles size={12} />}
                {contentTrajectory.tractionBadge.toUpperCase()}: {contentTrajectory.tractionReason}
              </span>
            )}
          </div>

          {contentTrajectory ? (
            <div className="stack">
              {/* Title KPI Summary */}
              <div className="kpi-deck">
                <div className="kpi-card emerald">
                  <span className="kpi-title">Qualified Views</span>
                  <div className="kpi-value">
                    {contentTrajectory.qualifiedViews.toLocaleString()}
                  </div>
                  <small className="muted">
                    Out of {contentTrajectory.totalViews.toLocaleString()} total views
                  </small>
                </div>

                <div className="kpi-card purple">
                  <span className="kpi-title">10s Qualification Rate</span>
                  <div className="kpi-value">{contentTrajectory.qualificationRate}%</div>
                  <small className="muted">
                    {contentTrajectory.belowThreshold.toLocaleString()} viewers bounced &lt; 10s
                  </small>
                </div>

                <div className="kpi-card amber">
                  <span className="kpi-title">Watch Duration</span>
                  <div className="kpi-value">{contentTrajectory.avgDuration}s avg</div>
                  <small className="muted">
                    Total {contentTrajectory.totalWatchHours} hours delivered
                  </small>
                </div>

                <div className="kpi-card cyan">
                  <span className="kpi-title">Format & Episodes</span>
                  <div className="kpi-value">
                    {contentTrajectory.format.toUpperCase()}
                  </div>
                  <small className="muted">
                    {contentTrajectory.episodes.length} episodes / clips
                  </small>
                </div>
              </div>

              {/* Series Episode Retention Funnel (if series) */}
              {contentTrajectory.format === 'series' && contentTrajectory.episodes.length > 1 && (
                <div className="chart-container-card">
                  <div className="chart-header">
                    <div className="chart-title-area">
                      <h3>Episode Retention Funnel</h3>
                      <p>Viewer drop-off from Pilot (Episode 1) to subsequent episodes</p>
                    </div>
                  </div>

                  <div className="funnel-container">
                    {contentTrajectory.episodes.map(ep => (
                      <div key={ep.episodeTitle} className="funnel-step">
                        <span className="funnel-label" title={ep.episodeTitle}>
                          {ep.episodeTitle}
                        </span>
                        <div className="funnel-bar-track">
                          <div
                            className="funnel-bar-fill"
                            style={{
                              width: `${Math.max(8, ep.retentionFromEp1Pct)}%`,
                            }}
                          >
                            {ep.qualifiedViews.toLocaleString()} views
                          </div>
                        </div>
                        <span className="funnel-stat">
                          {ep.retentionFromEp1Pct}% of Ep 1
                        </span>
                      </div>
                    ))}
                  </div>

                  <p className="muted">
                    Advice: If drop-off exceeds 35% between Episode 1 and Episode 2, advise provider
                    to add end-of-episode cliffhangers or next-episode preview cards.
                  </p>
                </div>
              )}

              {/* Searchable Content Table */}
              <Panel title="All Content Performance Matrix" eyebrow="Title Explorer">
                <div className="table-toolbar">
                  <label className="search-field">
                    <Search size={14} />
                    <input
                      placeholder="Search title or provider…"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                    />
                  </label>
                  <span className="muted">{filteredTitles.length} titles in active range</span>
                </div>

                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Title / Provider</th>
                        <th>Total Views</th>
                        <th>Qualified</th>
                        <th>Prior Qualified</th>
                        <th>Change</th>
                        <th>10s Rate</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTitles.map(t => {
                        const traj = buildContentTrajectory(workspace, t.id);
                        return (
                          <tr key={t.id}>
                            <td>
                              <strong>{t.name}</strong>
                              <small>{t.provider}</small>
                            </td>
                            <td>{t.current.views.toLocaleString()}</td>
                            <td style={{ color: '#166534', fontWeight: 700 }}>
                              {t.current.qualified.toLocaleString()}
                            </td>
                            <td>{t.previous.qualified.toLocaleString()}</td>
                            <td>
                              <span
                                className={`trend-pill ${
                                  t.current.qualified >= t.previous.qualified ? 'up' : 'down'
                                }`}
                              >
                                {performanceChange(t.current.qualified, t.previous.qualified)}
                              </span>
                            </td>
                            <td>{t.current.rate !== null ? `${t.current.rate.toFixed(1)}%` : '—'}</td>
                            <td>
                              {traj && (
                                <span className={`traction-badge ${traj.tractionBadge}`}>
                                  {traj.tractionBadge.toUpperCase()}
                                </span>
                              )}
                            </td>
                            <td>
                              <button
                                type="button"
                                className="button secondary"
                                style={{ padding: '4px 8px', fontSize: 10 }}
                                onClick={() => setTitleId(t.id)}
                              >
                                Deep Dive →
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>
          ) : (
            <Empty>No content found matching this selection.</Empty>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 5: PROVIDER ADVISORY PLAYBOOK */}
      {/* ========================================================================= */}
      {activeTab === 'advisory' && (
        <div className="stack">
          {/* Executive Shareable Creator Briefing Card */}
          <div className="briefing-box">
            <div className="briefing-header">
              <h3>
                <Sparkles size={20} />
                Provider Advisory & Executive Briefing
              </h3>

              <div className="briefing-actions">
                <button
                  type="button"
                  className="copy-pill-btn"
                  onClick={copyCreatorBriefing}
                >
                  <Copy size={13} />
                  {copiedBriefing ? 'Copied to Clipboard!' : 'Copy Partner Advisory Note'}
                </button>
              </div>
            </div>

            <div className="briefing-text">
              This automated advisory playbook uses real qualified view completion rates, watch
              time depth, and format comparative benchmarks to generate actionable creative and
              distribution recommendations for your content partners.
            </div>
          </div>

          {/* Actionable Recommendations Deck */}
          <div className="advisory-deck">
            {advisoryInsights.length ? (
              advisoryInsights.map(item => (
                <div key={item.id} className={`advisory-card ${item.severity}`}>
                  <div className="advisory-icon-badge">
                    {item.severity === 'high' ? (
                      <AlertTriangle size={20} />
                    ) : item.severity === 'positive' ? (
                      <CheckCircle2 size={20} />
                    ) : (
                      <Lightbulb size={20} />
                    )}
                  </div>

                  <div className="advisory-body">
                    <div className="advisory-title-row">
                      <h4>{item.headline}</h4>
                      <span className="advisory-priority-tag">
                        {item.severity === 'high'
                          ? 'High Priority Alert'
                          : item.severity === 'positive'
                          ? 'Growth Milestone'
                          : 'Optimization Tip'}
                      </span>
                    </div>

                    <div className="advisory-evidence">
                      <strong>Data Evidence: </strong>
                      {item.evidence}
                    </div>

                    <div className="advisory-evidence">
                      <strong>Strategic Context: </strong>
                      {item.recommendation}
                    </div>

                    <div className="advisory-action-box">
                      <strong>Recommended Action for Creator: </strong>
                      {item.actionableStep}
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <Panel title="Creative Advisory" eyebrow="Advisory Engine">
                <Empty>
                  No specific creative warnings detected for this filter selection. View metrics and
                  10s retention rates are healthy.
                </Empty>
              </Panel>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
