import { useState } from 'react';
import type { HistorySection, WorkbookHistory } from '../../services/workbookHistory';
import type { WorkbookReview } from '../../services/workbookReviews';
import { money } from '../../services/settlementEngine';
import { Panel } from './WorkspaceUI';

type Save = (review: WorkbookReview) => void;

const sum = (s: HistorySection, field: 'views' | 'grossCents' | 'payoutCents') =>
  s.rows.some(r => r[field] === null) ? null : s.rows.reduce((n, r) => n + (r[field] ?? 0), 0);

const amount = (n: number | null) => (n === null ? 'Needs checking' : money(n));

const reviewBase = (history: WorkbookHistory, note: string) => ({
  id: crypto.randomUUID(),
  sourceSha256: history.sha256,
  note: note.trim(),
  at: new Date().toISOString(),
});

function RecordChoice({
  history,
  group,
  choice,
  dateMode,
  onSave,
}: {
  history: WorkbookHistory;
  group: { key: string; sections: HistorySection[] };
  choice?: string;
  dateMode: 'interpreted' | 'stored';
  onSave: Save;
}) {
  const [selected, setSelected] = useState(choice ?? '');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');

  return (
    <details className="review-item">
      <summary>
        <strong>
          {group.sections[0].provider} · {group.sections[0].month}
        </strong>
        <span className={`badge ${choice ? 'green' : 'amber'}`}>
          {choice ? 'Record chosen' : 'Choose between different records'}
        </span>
      </summary>
      <p>
        Two or more records exist for this provider and month. Compare the titles and amounts below
        with your approved reconciliation or original report. No version is assumed correct.
      </p>

      <div className="review-options">
        {group.sections.map((s, index) => (
          <div className={`review-option ${selected === s.id ? 'selected' : ''}`} key={s.id}>
            <label className="check-label">
              <input
                type="radio"
                name={`record-${group.key}`}
                value={s.id}
                checked={selected === s.id}
                onChange={() => {
                  setSelected(s.id);
                  setMessage('');
                }}
              />
              <strong>Record {index + 1}</strong>
              {choice === s.id && <span className="badge green">Current choice</span>}
            </label>
            <p>
              {s.rows.length} title rows ·{' '}
              {sum(s, 'views') === null
                ? 'Some view counts are missing'
                : `${sum(s, 'views')?.toLocaleString()} views`}
            </p>
            <p>
              Gross allocation: <strong>{amount(sum(s, 'grossCents'))}</strong>
              <br />
              Provider share amount: <strong>{amount(sum(s, 'payoutCents'))}</strong>
            </p>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Views</th>
                    <th>Gross</th>
                    <th>Provider amount</th>
                  </tr>
                </thead>
                <tbody>
                  {s.rows.map((r, i) => (
                    <tr key={i}>
                      <td>{r.title}</td>
                      <td>{r.views ?? 'Missing'}</td>
                      <td>{amount(r.grossCents)}</td>
                      <td>{amount(r.payoutCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <details>
              <summary>Workbook location</summary>
              <p>
                {s.source} · original date {s.originalDate}
              </p>
            </details>
          </div>
        ))}
      </div>

      <form
        className="form-stack"
        onSubmit={e => {
          e.preventDefault();
          if (!selected || !note.trim()) return;
          onSave({
            ...reviewBase(history, note),
            kind: 'section',
            groupKey: group.key,
            sectionId: selected,
            dateMode,
          });
          setMessage('Choice added to the workspace. Check the save status at the top of the page.');
          setNote('');
        }}
      >
        <label>
          What confirms your choice?
          <input
            required
            maxLength={2000}
            value={note}
            placeholder="For example: approved July reconciliation, checked against the original report"
            onChange={e => setNote(e.target.value)}
          />
        </label>
        <div className="heading-actions">
          <button type="submit" className="button primary" disabled={!selected || !note.trim()}>
            Save record choice
          </button>
          {choice && (
            <button
              type="button"
              className="button secondary"
              disabled={!note.trim()}
              onClick={() => {
                onSave({
                  ...reviewBase(history, note),
                  kind: 'section',
                  groupKey: group.key,
                  sectionId: null,
                  dateMode,
                });
                setSelected('');
                setNote('');
                setMessage('Choice cleared. This provider is excluded again until reviewed.');
              }}
            >
              Clear choice
            </button>
          )}
        </div>
      </form>

      {!choice && (
        <p className="muted">
          Not sure? Leave this for later. This provider’s figures stay excluded from totals until you
          save a choice.
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  );
}

function MissingCount({
  history,
  section,
  index,
  current,
  onSave,
}: {
  history: WorkbookHistory;
  section: HistorySection;
  index: number;
  current?: Extract<WorkbookReview, { kind: 'views' }>;
  onSave: Save;
}) {
  const row = section.rows[index];
  const [views, setViews] = useState(current?.views?.toString() ?? '');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const valid = views.trim() !== '' && Number.isSafeInteger(Number(views)) && Number(views) >= 0;

  return (
    <details className="review-item">
      <summary>
        <strong>{row.title}</strong>
        <span>
          {section.provider} · {section.month}
        </span>
        <span className={`badge ${current?.views != null ? 'green' : 'amber'}`}>
          {current?.views != null ? `${current.views} views · reviewed` : 'View count missing'}
        </span>
      </summary>
      <p>
        The workbook has no valid view count for this title. Its recorded gross allocation is{' '}
        {amount(row.grossCents)} and provider amount is {amount(row.payoutCents)}. Those money
        amounts will stay unchanged.
      </p>
      <p>
        Check the original consumption report or an approved reconciliation. Enter zero only if that
        source confirms zero views. If you cannot confirm a count, leave it pending.
      </p>

      <form
        className="form-stack"
        onSubmit={e => {
          e.preventDefault();
          if (!valid || !note.trim()) return;
          onSave({
            ...reviewBase(history, note),
            kind: 'views',
            sectionId: section.id,
            rowIndex: index,
            views: Number(views),
          });
          setNote('');
          setMessage('Correction added to the workspace. Check the save status at the top of the page.');
        }}
      >
        <div className="form-grid">
          <label>
            Confirmed view count
            <input
              type="number"
              min="0"
              step="1"
              max={Number.MAX_SAFE_INTEGER}
              required
              value={views}
              onChange={e => setViews(e.target.value)}
            />
          </label>
          <label>
            Supporting report or explanation
            <input
              required
              maxLength={2000}
              placeholder="Report name, period and where you checked this count"
              value={note}
              onChange={e => setNote(e.target.value)}
            />
          </label>
        </div>
        <div className="heading-actions">
          <button type="submit" className="button primary" disabled={!valid || !note.trim()}>
            Save confirmed count
          </button>
          {current?.views != null && (
            <button
              className="button secondary"
              type="button"
              disabled={!note.trim()}
              onClick={() => {
                onSave({
                  ...reviewBase(history, note),
                  kind: 'views',
                  sectionId: section.id,
                  rowIndex: index,
                  views: null,
                });
                setViews('');
                setNote('');
                setMessage('Correction removed. The original missing count is restored.');
              }}
            >
              Restore original missing count
            </button>
          )}
        </div>
      </form>

      {current?.views != null && (
        <p className="muted">
          Last review: {current.note} · {new Date(current.at).toLocaleString('en-KE')}
        </p>
      )}
      <details>
        <summary>Workbook location</summary>
        <p>
          {history.sourceName} · {row.source}
        </p>
      </details>
      {message && <p role="status">{message}</p>}
    </details>
  );
}

export default function WorkbookReviewPanel({
  history,
  selected,
  conflicts,
  choices,
  dateMode,
  reviews,
  onSave,
}: {
  history: WorkbookHistory;
  selected: HistorySection[];
  conflicts: { key: string; sections: HistorySection[] }[];
  choices: Record<string, string>;
  dateMode: 'interpreted' | 'stored';
  reviews: WorkbookReview[];
  onSave: Save;
}) {
  const [showReviewed, setShowReviewed] = useState(false);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const sourceReviews = reviews.filter(r => r.sourceSha256 === history.sha256);
  const latest = new Map<string, Extract<WorkbookReview, { kind: 'views' }>>();
  for (const r of sourceReviews) {
    if (r.kind === 'views') latest.set(`${r.sectionId}/${r.rowIndex}`, r);
  }

  const selectedIds = new Set(selected.map(s => s.id));
  const missing = history.sections
    .filter(s => selectedIds.has(s.id))
    .flatMap(s =>
      s.rows.flatMap((r, index) =>
        r.views === null ? [{ section: s, index, current: latest.get(`${s.id}/${index}`) }] : []
      )
    );
  const pending = missing.filter(r => r.current?.views == null);
  const visible = missing.filter(
    r =>
      (showReviewed || r.current?.views == null) &&
      `${r.section.provider} ${r.section.rows[r.index].title}`
        .toLowerCase()
        .includes(query.toLowerCase())
  );
  const pageCount = Math.max(1, Math.ceil(visible.length / 10));
  const currentPage = Math.min(page, pageCount);
  const pageRows = visible.slice((currentPage - 1) * 10, currentPage * 10);
  const unresolved = conflicts.filter(g => !choices[g.key]);
  const selectionReviews = sourceReviews.filter(
    r =>
      selectedIds.has(r.sectionId ?? '') ||
      (r.kind === 'section' && r.dateMode === dateMode && conflicts.some(g => g.key === r.groupKey))
  );

  return (
    <Panel title="Items needing review" eyebrow="Start here · one item at a time">
      <p className="panel-description">
        Your historical revenue is already loaded. You only need to check the items listed here. A
        missing count is not zero, and a duplicate record should not be chosen by guesswork.
      </p>

      <div className="review-steps">
        <div>
          <strong>1. Compare different records</strong>
          <p>
            {unresolved.length} provider-month groups waiting. Open a provider below to compare
            versions side by side.
          </p>
        </div>
        <div>
          <strong>2. Check missing view counts</strong>
          <p>
            {pending.length} title rows waiting in the included records. Use your original report to
            confirm each count.
          </p>
        </div>
        <div>
          <strong>3. Check totals and export</strong>
          <p>
            Saved reviews update this report and its CSV. They do not recalculate historical money
            or record a payment.
          </p>
        </div>
      </div>

      {!unresolved.length && !pending.length && (
        <p role="status" className="alert success">
          No unresolved record choices or missing view counts in the included records. Check any
          other source warnings below before using the figures.
        </p>
      )}

      {conflicts.length > 0 && (
        <>
          <h3>Compare provider records</h3>
          {conflicts.map(g => (
            <RecordChoice
              key={`${dateMode}/${g.key}/${choices[g.key] ?? ''}`}
              history={history}
              group={g}
              choice={choices[g.key]}
              dateMode={dateMode}
              onSave={onSave}
            />
          ))}
        </>
      )}

      {missing.length > 0 && (
        <>
          <h3>Check title view counts</h3>
          <div className="table-toolbar">
            <label className="search-field">
              <input
                aria-label="Find a review item"
                placeholder="Find a title or provider…"
                value={query}
                onChange={e => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
              />
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                checked={showReviewed}
                onChange={e => {
                  setShowReviewed(e.target.checked);
                  setPage(1);
                }}
              />
              Show reviewed counts
            </label>
          </div>

          {pageRows.map(r => (
            <MissingCount
              key={`${r.section.id}/${r.index}/${r.current?.id ?? ''}`}
              history={history}
              section={r.section}
              index={r.index}
              current={r.current}
              onSave={onSave}
            />
          ))}

          {visible.length > 10 && (
            <div className="pagination">
              <button
                type="button"
                className="button secondary"
                disabled={currentPage === 1}
                onClick={() => setPage(currentPage - 1)}
              >
                Previous review items
              </button>
              <span>
                {visible.length} matching items · page {currentPage} of {pageCount}
              </span>
              <button
                type="button"
                className="button secondary"
                disabled={currentPage === pageCount}
                onClick={() => setPage(currentPage + 1)}
              >
                Next review items
              </button>
            </div>
          )}

          {!visible.length && (
            <p>
              No matching view-count items. Use “Show reviewed counts” to see earlier corrections.
            </p>
          )}
        </>
      )}

      {selectionReviews.length > 0 && (
        <details className="review-item">
          <summary>
            Review history · {selectionReviews.length} changes for this selection
          </summary>
          <ul>
            {[...selectionReviews].reverse().map(r => (
              <li key={r.id}>
                {r.kind === 'views'
                  ? r.views === null
                    ? 'Restored original missing count'
                    : `Confirmed ${r.views} views`
                  : r.sectionId
                  ? 'Chose a provider record'
                  : 'Cleared a record choice'}{' '}
                · {r.note} · {new Date(r.at).toLocaleString('en-KE')}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Panel>
  );
}
