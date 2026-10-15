import { useEffect, useRef, type ReactNode } from 'react';
import { X, Download, ArrowUpRight } from 'lucide-react';
import type { CatalogTitle, SettlementProvider, TitleAllocation } from '../../types/settlement';
import { money } from '../../services/settlementEngine';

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

export function TitleTable({
  rows,
  onProvider,
  providers,
  catalog,
  onAlias,
}: {
  rows: TitleAllocation[];
  onProvider?: (id: string, providerId: string | null) => void;
  providers: SettlementProvider[];
  catalog: CatalogTitle[];
  onAlias?: (sourceId: string, targetId: string) => void;
}) {
  if (!rows.length) {
    return <Empty>No titles match this reporting period and selection.</Empty>;
  }

  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Content title</th>
            <th>Content provider</th>
            <th className="numeric">Views</th>
            <th className="numeric">Qualified</th>
            <th className="numeric">Gross allocation</th>
            <th className="numeric">Share</th>
            <th className="numeric">Provider payout</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.titleId}>
              <td>
                <strong>{r.title}</strong>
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
              <td className="numeric">{money(r.grossCents)}</td>
              <td className="numeric">
                {r.sharePct === null ? '—' : `${r.sharePct}%`}
              </td>
              <td className="numeric payout">
                {r.providerId ? money(r.payoutCents) : 'Held unassigned'}
              </td>
            </tr>
          ))}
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
