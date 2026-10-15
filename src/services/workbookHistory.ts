import { getMonthLastDay as lastDay } from '../utils/dateUtils';

export interface HistoryRow {
  title: string;
  views: number | null;
  grossCents: number | null;
  payoutCents: number | null;
  sharePct: number | null;
  source: string;
  issues: string[];
}

export interface HistorySection {
  id: string;
  month: string;
  originalDate: string;
  dateNote: string;
  providerId: string;
  provider: string;
  source: string;
  controlViews: number | null;
  poolCents: number | null;
  rows: HistoryRow[];
  workbookTotal: {
    source: string;
    views: number | null;
    grossCents: number | null;
    payoutCents: number | null;
  } | null;
  duplicateSources: string[];
}

export interface SummaryRow {
  id: string;
  month: string;
  originalDate: string;
  dateNote: string;
  title: string;
  providerId: string | null;
  grossCents: number | null;
  ownerCents: number | null;
  companyCents: number | null;
  ownContent: boolean;
  source: string;
  poolCents: number | null;
  duplicateSources: string[];
  resolutionNote?: string;
}

export interface WorkbookHistory {
  sourceName: string;
  sha256: string;
  months: string[];
  providers: { id: string; name: string }[];
  sections: HistorySection[];
  skippedSections: string[];
  summaryRows?: SummaryRow[];
  summaryConflicts?: {
    month: string;
    title: string;
    providerIds: (string | null)[];
    sources: string[];
  }[];
}

export interface HistorySelection {
  startDate: string;
  endDate: string;
  providerId: string;
  dateMode: 'interpreted' | 'stored';
}

// A global monthly pool is repeated on provider sections: never add those copies.
export function workbookRevenueMonths(history: WorkbookHistory, selection: HistorySelection) {
  const months = new Map<string, Set<number | null>>();
  for (const section of history.sections) {
    const month = selection.dateMode === 'stored' ? section.originalDate.slice(0, 7) : section.month;
    if (
      (selection.startDate && lastDay(month) < selection.startDate) ||
      (selection.endDate && `${month}-01` > selection.endDate)
    ) {
      continue;
    }
    const values = months.get(month) ?? new Set<number | null>();
    values.add(section.poolCents);
    months.set(month, values);
  }

  return [...months]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, values]) => ({
      month,
      poolCents: values.size === 1 ? [...values][0] : null,
      conflict: values.size > 1,
    }));
}

export function selectWorkbookHistory(
  history: WorkbookHistory,
  selection: HistorySelection,
  choices: Record<string, string> = {}
) {
  const groups = new Map<string, HistorySection[]>();
  for (const s of history.sections) {
    const month = selection.dateMode === 'stored' ? s.originalDate.slice(0, 7) : s.month;
    if (
      (selection.startDate && lastDay(month) < selection.startDate) ||
      (selection.endDate && `${month}-01` > selection.endDate) ||
      (selection.providerId && s.providerId !== selection.providerId)
    ) {
      continue;
    }
    const key = `${month}/${s.providerId}`;
    groups.set(key, [...(groups.get(key) ?? []), { ...s, month }]);
  }

  const selected: HistorySection[] = [];
  const conflicts: { key: string; sections: HistorySection[] }[] = [];
  for (const [key, sections] of groups) {
    if (sections.length === 1) {
      selected.push(sections[0]);
    } else {
      conflicts.push({ key, sections });
      const choice = sections.find(s => s.id === choices[key]);
      if (choice) selected.push(choice);
    }
  }

  selected.sort((a, b) => a.month.localeCompare(b.month) || a.provider.localeCompare(b.provider));
  const rows = selected.flatMap(s =>
    s.rows.map(r => ({
      ...r,
      month: s.month,
      provider: s.provider,
      providerId: s.providerId,
      sectionId: s.id,
      dateNote: s.dateNote,
      originalDate: s.originalDate,
    }))
  );

  const sum = (field: 'views' | 'grossCents' | 'payoutCents') =>
    rows.some(r => r[field] === null) ? null : rows.reduce((n, r) => n + (r[field] ?? 0), 0);

  const partialMonths = [
    ...new Set(
      selected
        .filter(
          s =>
            (selection.startDate && selection.startDate > `${s.month}-01`) ||
            (selection.endDate && selection.endDate < lastDay(s.month))
        )
        .map(s => s.month)
    ),
  ];

  return {
    selected,
    rows,
    conflicts,
    partialMonths,
    views: sum('views'),
    grossCents: sum('grossCents'),
    payoutCents: sum('payoutCents'),
  };
}
