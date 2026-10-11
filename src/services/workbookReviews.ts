import type { WorkbookHistory } from './workbookHistory';

interface ReviewBase { id: string; sourceSha256: string; note: string; at: string }
export type WorkbookReview = ReviewBase & (
  { kind: 'views'; sectionId: string; rowIndex: number; views: number | null } |
  { kind: 'section'; groupKey: string; sectionId: string | null; dateMode: 'interpreted' | 'stored' }
);

export function validateWorkbookReview(value: unknown): asserts value is WorkbookReview {
  if (!value || typeof value !== 'object') throw new Error('Invalid workbook review.');
  const r = value as WorkbookReview;
  if (typeof r.id !== 'string' || !r.id || typeof r.sourceSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(r.sourceSha256) ||
      typeof r.note !== 'string' || !r.note.trim() || r.note.length > 2000 || typeof r.at !== 'string' || !Number.isFinite(Date.parse(r.at))) throw new Error('Workbook reviews need a source, date and explanation.');
  if (r.kind === 'views') {
    if (typeof r.sectionId !== 'string' || !r.sectionId || !Number.isSafeInteger(r.rowIndex) || r.rowIndex < 0 || (r.views !== null && (!Number.isSafeInteger(r.views) || r.views < 0))) throw new Error('Enter a whole view count of zero or more.');
  } else if (r.kind === 'section') {
    if (typeof r.groupKey !== 'string' || !r.groupKey || !['interpreted', 'stored'].includes(r.dateMode) || (r.sectionId !== null && (typeof r.sectionId !== 'string' || !r.sectionId))) throw new Error('Invalid workbook record choice.');
  } else throw new Error('Unsupported workbook review.');
}

// Reviews are overlays tied to a specific source file. Never rewrite source data or money.
export function reviewedWorkbook(history: WorkbookHistory, reviews: WorkbookReview[]) {
  const latest = new Map<string, Extract<WorkbookReview, {kind:'views'}>>();
  for (const r of reviews) if (r.sourceSha256 === history.sha256 && r.kind === 'views') latest.set(`${r.sectionId}/${r.rowIndex}`, r);
  return { ...history, sections: history.sections.map(s => ({...s, rows: s.rows.map((row, i) => {
    const review = latest.get(`${s.id}/${i}`);
    if (!review || review.views === null || row.views !== null) return row;
    return {...row, views: review.views, issues: [...row.issues.filter(issue => issue !== 'Missing or invalid workbook views'), `Reviewed view count: ${review.note}`]};
  })})) };
}

export function workbookReviewChoices(history: WorkbookHistory, reviews: WorkbookReview[], dateMode: 'interpreted'|'stored') {
  const choices: Record<string,string> = {};
  for (const r of reviews) {
    if (r.sourceSha256 !== history.sha256 || r.kind !== 'section' || r.dateMode !== dateMode) continue;
    const section = history.sections.find(s => s.id === r.sectionId);
    const month = section && (dateMode === 'stored' ? section.originalDate.slice(0,7) : section.month);
    if (section && r.groupKey === `${month}/${section.providerId}`) choices[r.groupKey] = section.id;
    else if (r.sectionId === null) delete choices[r.groupKey];
  }
  return choices;
}
