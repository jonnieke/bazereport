import type { SettlementWorkspace } from '../types/settlement';
import { catalogWithDiscoveredTitles, titleKey } from './settlementEngine';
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
  choices: Record<string, string> = {},
  workspace?: SettlementWorkspace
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
    groups.set(key, [...(groups.get(key) ?? []), { ...s, month, rows: [...s.rows] }]);
  }

  let reconciledSummaryCount = 0;
  let unassignedSummaryCount = 0;
  let unassignedSummaryGrossCents = 0;

  // When a live workspace is supplied, any summaryRow that was originally unassigned in the
  // workbook (providerId === null) and has since been assigned to a provider in the workspace
  // catalog is reflected in that provider's historical section across all months.
  if (workspace && Array.isArray(history.summaryRows) && history.summaryRows.length > 0) {
    const catalog = catalogWithDiscoveredTitles(workspace);
    const titleToProvider = new Map<string, { providerId: string | null; sharePct: number | null }>();
    for (const title of catalog) {
      for (const name of [title.name, ...title.aliases]) {
        titleToProvider.set(titleKey(name), {
          providerId: title.providerId,
          sharePct: title.sharePct ?? null,
        });
      }
    }

    const providerNames = new Map<string, string>([
      ...history.providers.map(p => [p.id, p.name] as const),
      ...workspace.providers.map(p => [p.id, p.name] as const),
    ]);
    const isCompany = (id: string) => {
      const name = providerNames.get(id) ?? '';
      return id === 'provider-onfonmedia' || ['onfon', 'onfonmedia'].includes(titleKey(name));
    };

    // Index existing section titles per month and compute monthly per-view rate for view derivation
    const sectionTitlesByMonth = new Map<string, Set<string>>();
    const monthStats = new Map<
      string,
      { views: number; gross: number; controlViews: number | null; poolCents: number | null }
    >();

    for (const s of history.sections) {
      const m = selection.dateMode === 'stored' ? s.originalDate.slice(0, 7) : s.month;
      const titles = sectionTitlesByMonth.get(m) ?? new Set<string>();
      const stats = monthStats.get(m) ?? {
        views: 0,
        gross: 0,
        controlViews: s.controlViews,
        poolCents: s.poolCents,
      };
      for (const r of s.rows) {
        titles.add(titleKey(r.title));
        if (r.views != null && r.views > 0 && r.grossCents != null && r.grossCents > 0) {
          stats.views += r.views;
          stats.gross += r.grossCents;
        }
      }
      sectionTitlesByMonth.set(m, titles);
      monthStats.set(m, stats);
    }

    for (const sr of history.summaryRows) {
      if (sr.ownContent || (sr.grossCents ?? 0) <= 0) continue;
      const month = selection.dateMode === 'stored' ? sr.originalDate.slice(0, 7) : sr.month;
      if (
        (selection.startDate && lastDay(month) < selection.startDate) ||
        (selection.endDate && `${month}-01` > selection.endDate)
      ) {
        continue;
      }

      const tKey = titleKey(sr.title);
      if (sectionTitlesByMonth.get(month)?.has(tKey)) {
        continue;
      }

      const catalogMatch = titleToProvider.get(tKey);
      const effectiveProviderId =
        catalogMatch?.providerId !== undefined && catalogMatch.providerId !== null
          ? catalogMatch.providerId
          : sr.providerId;

      if (!effectiveProviderId) {
        if (!selection.providerId) {
          unassignedSummaryCount += 1;
          unassignedSummaryGrossCents += sr.grossCents ?? 0;
        }
        continue;
      }

      if (isCompany(effectiveProviderId)) continue;
      if (selection.providerId && effectiveProviderId !== selection.providerId) continue;

      const providerObj = workspace.providers.find(p => p.id === effectiveProviderId);
      const providerName =
        providerObj?.name ?? providerNames.get(effectiveProviderId) ?? effectiveProviderId;
      const sharePct = catalogMatch?.sharePct ?? providerObj?.sharePct ?? 60;
      const payoutCents =
        sr.ownerCents != null && sr.ownerCents > 0
          ? sr.ownerCents
          : sr.grossCents != null
          ? Math.round((sr.grossCents * sharePct) / 100)
          : null;

      const mStat = monthStats.get(month);
      const ratePerView = mStat && mStat.views > 0 && mStat.gross > 0 ? mStat.gross / mStat.views : 0;
      const derivedViews =
        sr.grossCents != null && ratePerView > 0 ? Math.round(sr.grossCents / ratePerView) : null;

      const newRow: HistoryRow = {
        title: sr.title,
        views: derivedViews,
        grossCents: sr.grossCents,
        payoutCents,
        sharePct,
        source: `${sr.source} (Reconciled)`,
        issues: [],
      };

      reconciledSummaryCount += 1;
      const groupKey = `${month}/${effectiveProviderId}`;
      const existingGroup = groups.get(groupKey);
      if (existingGroup && existingGroup.length > 0) {
        for (const sec of existingGroup) {
          sec.rows = [...sec.rows, newRow];
          if (sec.workbookTotal) {
            sec.workbookTotal = {
              ...sec.workbookTotal,
              views:
                sec.workbookTotal.views !== null && derivedViews !== null
                  ? sec.workbookTotal.views + derivedViews
                  : sec.workbookTotal.views,
              grossCents:
                sec.workbookTotal.grossCents !== null && sr.grossCents !== null
                  ? sec.workbookTotal.grossCents + sr.grossCents
                  : sec.workbookTotal.grossCents,
              payoutCents:
                sec.workbookTotal.payoutCents !== null && payoutCents !== null
                  ? sec.workbookTotal.payoutCents + payoutCents
                  : sec.workbookTotal.payoutCents,
            };
          }
        }
      } else {
        groups.set(groupKey, [
          {
            id: `reconciled-${month}-${effectiveProviderId}`,
            month,
            originalDate: sr.originalDate,
            dateNote: sr.dateNote,
            providerId: effectiveProviderId,
            provider: providerName,
            source: `${sr.source} (Reconciled)`,
            controlViews: mStat?.controlViews ?? null,
            poolCents: sr.poolCents ?? mStat?.poolCents ?? null,
            rows: [newRow],
            workbookTotal: null,
            duplicateSources: [],
          },
        ]);
      }
    }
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
    reconciledSummaryCount,
    unassignedSummaryCount,
    unassignedSummaryGrossCents,
  };
}
