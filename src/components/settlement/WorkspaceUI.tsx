import { useEffect, useRef, type ReactNode } from 'react';
import { X, Download, ArrowUpRight } from 'lucide-react';
import type { CatalogTitle, SettlementProvider, TitleAllocation } from '../../types/settlement';
import { money } from '../../services/settlementEngine';
import type { TitleEngagementSummary } from '../../services/settlementExports';

export function Dialog({
  title,
  children,
  onClose,
  className = '',
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => {
      if (d && d.open) d.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={onClose}
      onClick={e => {
        if (e.target === ref.current) onClose();
      }}
      className={`workspace-dialog ${className}`.trim()}
    >
      <div className="dialog-head">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close dialog"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function Panel({
  title,
  eyebrow,
  action,
  children,
}: {
  title: string;
  eyebrow?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          {eyebrow && <span className="eyebrow">{eyebrow}</span>}
          <h2>{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty-state">{children}</div>;
}

export function DownloadButton({
  children,
  onClick,
  disabled = false,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="button secondary"
      disabled={disabled}
      onClick={onClick}
    >
      <Download size={15} />
      {children}
    </button>
  );
}

export type EpisodeBreakdownItem = {
  title: string;
  totalViews: number;
  qualifiedViews: number;
  belowThreshold: number;
  avgDurationSec: number;
  maxDurationSec: number;
  totalWatchSeconds: number;
  engagementRatePct: number;
  activeDays: number;
  firstDate: string;
  lastDate: string;
};

function formatWatchDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(1)} min`;
  return `${(seconds / 3600).toFixed(1)} hrs`;
}

export function TitleTable({
  rows,
  onProvider,
  providers,
  catalog,
  onAlias,
  episodesByTitleId,
  engagementByTitleId,
  searchQuery = '',
}: {
  rows: TitleAllocation[];
  onProvider?: (id: string, providerId: string | null) => void;
  providers: SettlementProvider[];
  catalog: CatalogTitle[];
  onAlias?: (sourceId: string, targetId: string) => void;
  episodesByTitleId?: Record<string, EpisodeBreakdownItem[]>;
  engagementByTitleId?: Record<string, TitleEngagementSummary>;
  searchQuery?: string;
}) {
  if (!rows.length) {
    return <Empty>No titles match this reporting period and selection.</Empty>;
  }

  const cleanQuery = searchQuery.trim().toLowerCase();
  const showEngagement = Boolean(engagementByTitleId);

  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Content title</th>
            <th>Content provider</th>
            <th className="numeric">Views</th>
            <th className="numeric">Qualified</th>
            {showEngagement && <th className="numeric">Watch time &amp; engagement</th>}
            <th className="numeric">Gross allocation</th>
            <th className="numeric">Share</th>
            <th className="numeric">Provider payout</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const episodes = episodesByTitleId?.[r.titleId] ?? [];
            const eng = engagementByTitleId?.[r.titleId];
            const matchingEpisodes = cleanQuery
              ? episodes.filter((ep) => ep.title.toLowerCase().includes(cleanQuery))
              : [];
            return (
            <tr key={r.titleId}>
              <td>
                <strong>{r.title}</strong>
                {matchingEpisodes.length > 0 && (
                  <small style={{ display: 'block', color: '#1b6e3c', fontWeight: 600, marginTop: '2px' }}>
                    Matched episode{matchingEpisodes.length === 1 ? '' : 's'}:{' '}
                    {matchingEpisodes
                      .map(
                        (ep) =>
                          `${ep.title} (${ep.qualifiedViews.toLocaleString()}/${ep.totalViews.toLocaleString()} views · ${Math.round(ep.avgDurationSec)}s avg · ${formatWatchDuration(ep.totalWatchSeconds)} · ${ep.engagementRatePct}% eng · ${ep.firstDate}${ep.firstDate !== ep.lastDate ? ` to ${ep.lastDate}` : ''})`
                      )
                      .join(' · ')}
                  </small>
                )}
                {episodes.length > 0 && (
                  <details style={{ marginTop: '4px', fontSize: '11px', color: '#526959' }}>
                    <summary style={{ cursor: 'pointer', userSelect: 'none' }}>
                      {episodes.length} episode{episodes.length === 1 ? '' : 's'} in report
                    </summary>
                    <div style={{ marginTop: '4px', paddingLeft: '8px', borderLeft: '2px solid #dce4dd', display: 'grid', gap: '3px' }}>
                      {episodes.map((ep) => (
                        <div key={ep.title}>
                          <span>{ep.title}</span> — <strong>{ep.qualifiedViews.toLocaleString()}</strong>/{ep.totalViews.toLocaleString()} views ·{' '}
                          {Math.round(ep.avgDurationSec)}s avg · {formatWatchDuration(ep.totalWatchSeconds)} watch ·{' '}
                          {ep.engagementRatePct}% eng · {ep.firstDate}
                          {ep.firstDate !== ep.lastDate ? ` to ${ep.lastDate}` : ''}
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                {r.missingMonths.length > 0 && (
                  <small className="warning-text">
                    Missing revenue: {r.missingMonths.join(', ')}
                  </small>
                )}
                {onAlias && !r.providerId && (
                  <select
                    aria-label={`Match ${r.title} to existing title`}
                    value=""
                    className="alias-select"
                    onChange={(e) => {
                      if (e.target.value) onAlias(r.titleId, e.target.value);
                    }}
                  >
                    <option value="">Match a name variant…</option>
                    {catalog
                      .filter((t) => t.id !== r.titleId && t.providerId)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                )}
              </td>
              <td>
                {onProvider ? (
                  <select
                    className={!r.providerId ? 'unassigned-select' : ''}
                    value={r.providerId ?? ''}
                    aria-label={`Provider for ${r.title}`}
                    onChange={(e) => onProvider(r.titleId, e.target.value || null)}
                  >
                    <option value="">Unassigned</option>
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className={!r.providerId ? 'badge amber' : ''}>
                    {r.provider}
                  </span>
                )}
              </td>
              <td className="numeric">{r.totalViews.toLocaleString()}</td>
              <td className="numeric">{r.qualifiedViews.toLocaleString()}</td>
              {showEngagement && (
                <td className="numeric">
                  {eng ? (
                    <>
                      <strong>{formatWatchDuration(eng.totalWatchSeconds)}</strong>
                      <small>
                        {Math.round(eng.avgDurationSec)}s avg · {eng.qualificationRatePct}% qual · {eng.activeDays}d
                      </small>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
              )}
              <td className="numeric">{money(r.grossCents)}</td>
              <td className="numeric">
                {r.sharePct === null ? '—' : `${r.sharePct}%`}
              </td>
              <td className="numeric payout">
                {r.providerId ? money(r.payoutCents) : 'Held unassigned'}
              </td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function StepLink({
  number,
  title,
  text,
  onClick,
}: {
  number: string;
  title: string;
  text: string;
  onClick: () => void;
}) {
  return (
    <button className="step-link" onClick={onClick}>
      <span className="step-number">{number}</span>
      <span>
        <strong>{title}</strong>
        <small>{text}</small>
      </span>
      <ArrowUpRight size={18} />
    </button>
  );
}
