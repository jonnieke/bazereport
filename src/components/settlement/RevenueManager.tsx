import { useState, useEffect, type FormEvent } from 'react';
import type { MonthAllocation, MonthlyPool } from '../../types/settlement';
import { money } from '../../services/settlementEngine';
import { formatDisplayMonth } from '../../utils/dateUtils';
import { PAYOUT_START_MONTH } from '../../services/payoutBalances';
import { Panel } from './WorkspaceUI';

function MonthEditor({
  month,
  allocation,
  value,
  onSave,
  readOnly,
}: {
  month: string;
  allocation?: MonthAllocation;
  value: MonthlyPool;
  onSave: (month: string, pool: MonthlyPool) => void;
  readOnly: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSave(month, draft);
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  return (
    <form className="month-editor" onSubmit={handleSubmit}>
      <div className="month-editor-title">
        <strong>{formatDisplayMonth(month)}</strong>
        <span className={`badge ${value.amountKES === null ? 'amber' : 'green'}`}>
          {value.amountKES === null
            ? 'Revenue needed'
            : money(Math.round(value.amountKES * 100))}
        </span>
      </div>

      <fieldset className="access-fieldset" disabled={readOnly}>
        <div className="form-grid">
          <label>
            Monthly revenue pool (KES)
            <input
              type="number"
              min="0"
              max="1000000000000"
              step="0.01"
              placeholder="Not entered"
              value={draft.amountKES ?? ''}
              onChange={(e) => {
                setSaved(false);
                setDraft({
                  ...draft,
                  amountKES: e.target.value === '' ? null : Number(e.target.value),
                });
              }}
            />
          </label>
          <label>
            Workbook / carrier control views (optional)
            <input
              type="number"
              min="0"
              step="1"
              placeholder="Optional comparison"
              value={draft.controlViews ?? ''}
              onChange={(e) => {
                setSaved(false);
                setDraft({
                  ...draft,
                  controlViews: e.target.value === '' ? null : Number(e.target.value),
                });
              }}
            />
          </label>
        </div>

        <p className="muted">
          Uploaded qualified views:{' '}
          <strong>{allocation?.qualifiedViews.toLocaleString() ?? 0}</strong>
          {draft.controlViews != null && allocation && (
            <>
              {' '}
              · Difference from control:{' '}
              <strong
                className={
                  draft.controlViews !== allocation.qualifiedViews
                    ? 'warning-text'
                    : ''
                }
              >
                {allocation.qualifiedViews - draft.controlViews}
              </strong>
            </>
          )}
          . Allocation always uses the uploaded qualified-view total.
        </p>

        <label className="check-label">
          <input
            type="checkbox"
            checked={draft.complete}
            onChange={(e) => {
              setSaved(false);
              setDraft({ ...draft, complete: e.target.checked });
            }}
          />
          I have uploaded all consumption reports for this month
        </label>

        <label>
          Revenue source / reconciliation note
          <input
            value={draft.note}
            onChange={(e) => {
              setSaved(false);
              setDraft({ ...draft, note: e.target.value });
            }}
          />
        </label>

        <div>
          <button className="button secondary">Save monthly revenue</button>
          {saved && (
            <span role="status" className="saved-label">
              Saved
            </span>
          )}
        </div>
      </fieldset>
    </form>
  );
}

export function RevenueManager({
  months,
  pools,
  onSave,
  readOnly = false,
}: {
  months: MonthAllocation[];
  pools: Record<string, MonthlyPool>;
  onSave: (month: string, pool: MonthlyPool) => void;
  readOnly?: boolean;
}) {
  const [newMonth, setNewMonth] = useState('');
  const keys = [...new Set([...months.map((m) => m.month), ...Object.keys(pools)])].sort();

  const handleAddMonth = (e: FormEvent) => {
    e.preventDefault();
    if (newMonth >= PAYOUT_START_MONTH && !pools[newMonth]) {
      onSave(newMonth, {
        amountKES: null,
        controlViews: null,
        complete: false,
        note: '',
      });
    }
    setNewMonth('');
  };

  return (
    <Panel title="Monthly revenue pools" eyebrow="The source of every payout">
      <p className="panel-description">
        Enter each month's actual distributable revenue. A blank amount means pending;
        zero means no revenue. No estimates are added. Partial date ranges retain the
        full month's rate.
      </p>

      <fieldset className="access-fieldset" disabled={readOnly}>
        <form className="inline-form" onSubmit={handleAddMonth}>
          <label>
            Add reporting month
            <input
              required
              type="month"
              min={PAYOUT_START_MONTH}
              value={newMonth}
              onChange={(e) => setNewMonth(e.target.value)}
            />
          </label>
          <button className="button secondary">Add month</button>
        </form>

        <div className="month-grid">
          {keys.map((month) => (
            <MonthEditor
              key={month}
              month={month}
              allocation={months.find((m) => m.month === month)}
              value={
                pools[month] ?? {
                  amountKES: null,
                  controlViews: null,
                  complete: false,
                  note: '',
                }
              }
              onSave={onSave}
              readOnly={readOnly}
            />
          ))}
        </div>
      </fieldset>
    </Panel>
  );
}
