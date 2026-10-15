import type { SettlementWorkspace } from '../types/settlement';
import type { SummaryRow, WorkbookHistory } from './workbookHistory';
import { calculateSettlement, catalogWithDiscoveredTitles, titleKey } from './settlementEngine.ts';
import { reportingPeriod } from './reportingPeriod.ts';

export const ONFON_ID = 'provider-onfonmedia';
export const isOnfon = (p: { id: string; name: string }) =>
  p.id === ONFON_ID || ['onfon', 'onfonmedia'].includes(titleKey(p.name));

export interface RevenueSummaryRow {
  providerId: string;
  provider: string;
  month: string;
  grossCents: number | null;
  companyShareCents: number | null;
  contentCents: number | null;
  totalCents: number | null;
  source: string;
  issues: string[];
}

const plus = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);

export function buildRevenueSummary(
  w: SettlementWorkspace,
  history: WorkbookHistory,
  startDate: string,
  endDate: string,
  providerId = ''
) {
  const period = reportingPeriod(startDate, endDate);
  const company = w.providers.find(p => !p.deletedAt && isOnfon(p));
  const companyId = company?.id ?? ONFON_ID;
  const names = new Map([
    ...history.providers.map(p => [p.id, p.name] as const),
    ...w.providers.map(p => [p.id, p.name] as const),
    [companyId, 'Onfon Media'] as const,
  ]);
  const monthly = new Map<string, RevenueSummaryRow>();
  const included = (month: string) =>
    (!startDate || `${month}-31` >= startDate) && (!endDate || `${month}-01` <= endDate);

  function add(
    id: string,
    month: string,
    gross: number | null,
    content: number | null,
    share: number | null,
    source: string,
    issues: string[] = []
  ) {
    const k = `${id}/${month}`;
    const a = monthly.get(k) ?? {
      providerId: id,
      provider: names.get(id) ?? id,
      month,
      grossCents: 0,
      contentCents: 0,
      companyShareCents: 0,
      totalCents: 0,
      source,
      issues: [],
    };
    a.grossCents = plus(a.grossCents, gross);
    a.contentCents = plus(a.contentCents, content);
    a.companyShareCents = plus(a.companyShareCents, share);
    // A provider's total is their payable content earnings. The Onfon row combines
    // all retained company share with earnings from content it owns.
    a.totalCents = id === companyId ? plus(a.contentCents, a.companyShareCents) : a.contentCents;
    a.issues = [...new Set([...a.issues, ...issues])];
    monthly.set(k, a);
  }

  const sourceRows = (history.summaryRows ?? []).filter(
    r => period.history && r.month <= '2026-08' && included(r.month)
  );

  // Content ownership is consistent to the provider across all reporting months.
  // We index the workspace catalog so any title assigned by the user spreads retroactively
  // across all historical summary rows back to January 2026.
  const catalog = catalogWithDiscoveredTitles(w);
  const titleToProvider = new Map<string, { providerId: string | null; sharePct: number | null }>();
  for (const title of catalog) {
    for (const name of [title.name, ...title.aliases]) {
      titleToProvider.set(titleKey(name), {
        providerId: title.providerId,
        sharePct: title.sharePct ?? null,
      });
    }
  }

  for (const r of sourceRows) {
    const issues =
      r.grossCents === null || r.ownerCents === null || r.companyCents === null
        ? ['Some source amounts are unavailable']
        : [];
    if (r.dateNote) issues.push(r.dateNote);

    const catalogMatch = titleToProvider.get(titleKey(r.title));
    const effectiveProviderId =
      catalogMatch?.providerId !== undefined && catalogMatch.providerId !== null
        ? catalogMatch.providerId
        : r.providerId;

    if (r.ownContent && (!effectiveProviderId || effectiveProviderId === companyId)) {
      add(companyId, r.month, r.grossCents, r.grossCents, 0, 'Workbook Summary actuals', issues);
    } else {
      let ownerCents = r.ownerCents;
      let companyCents = r.companyCents;

      if (effectiveProviderId && (ownerCents == null || ownerCents === 0) && r.grossCents != null && r.grossCents > 0) {
        const providerObj = w.providers.find(p => p.id === effectiveProviderId);
        const share = catalogMatch?.sharePct ?? providerObj?.sharePct ?? 60;
        ownerCents = Math.round((r.grossCents * share) / 100);
        companyCents = r.grossCents - ownerCents;
      }

      add(companyId, r.month, 0, 0, companyCents, 'Workbook Summary actuals', issues);
      if (effectiveProviderId) {
        add(effectiveProviderId, r.month, r.grossCents, ownerCents, companyCents, 'Workbook Summary actuals', issues);
      }
    }
  }

  for (const c of history.summaryConflicts ?? []) {
    if (period.history && c.month <= '2026-08' && included(c.month)) {
      const issue = `Conflicting Summary allocations for ${c.title}`;
      add(companyId, c.month, null, null, null, 'Workbook Summary actuals', [issue]);
      for (const id of c.providerIds) {
        if (id && id !== ONFON_ID) {
          add(id, c.month, null, null, 0, 'Workbook Summary actuals', [issue]);
        }
      }
    }
  }

  const uploads = calculateSettlement(w, { startDate: period.uploadsStart, endDate, providerId: '', query: '' });
  if (period.uploads) {
    for (const allocation of uploads.months) {
      const month = allocation.month;
      // Calculate once per month; provider filters never change the global rate.
      const from = period.uploadsStart > `${month}-01` ? period.uploadsStart : `${month}-01`;
      const to = endDate && endDate < `${month}-31` ? endDate : `${month}-31`;
      const monthlyRows = calculateSettlement(w, { startDate: from, endDate: to, providerId: '', query: '' }).rows;
      for (const m of monthlyRows) {
        const issues = m.grossCents === null ? ['Revenue pending'] : [];
        if (m.providerId === companyId) {
          add(
            companyId,
            month,
            m.grossCents,
            m.payoutCents,
            m.grossCents === null || m.payoutCents === null ? null : m.grossCents - m.payoutCents,
            'Uploaded qualified views',
            issues
          );
        } else {
          if (m.providerId) {
            add(
              m.providerId,
              month,
              m.grossCents,
              m.payoutCents,
              m.grossCents === null || m.payoutCents === null ? null : m.grossCents - m.payoutCents,
              'Uploaded qualified views',
              issues
            );
          }
          add(
            companyId,
            month,
            0,
            0,
            m.grossCents === null || m.payoutCents === null ? null : m.grossCents - m.payoutCents,
            'Uploaded qualified views',
            !m.providerId ? ['Unassigned content needs an owner'] : issues
          );
        }
      }
    }
  }

  const months = [...monthly.values()]
    .filter(r => !providerId || r.providerId === providerId)
    .sort((a, b) => a.month.localeCompare(b.month) || a.provider.localeCompare(b.provider));

  const totals = new Map<string, RevenueSummaryRow>();
  for (const m of months) {
    const t = totals.get(m.providerId) ?? {
      ...m,
      month: 'Selected period',
      grossCents: 0,
      contentCents: 0,
      companyShareCents: 0,
      totalCents: 0,
      source: '',
      issues: [],
    };
    for (const field of ['grossCents', 'contentCents', 'companyShareCents', 'totalCents'] as const) {
      t[field] = plus(t[field], m[field]);
    }
    t.issues = [...new Set([...t.issues, ...m.issues])];
    t.source = [...new Set([t.source, m.source].filter(Boolean))].join(' + ');
    totals.set(m.providerId, t);
  }

  const coverage = [...new Set(sourceRows.map(r => r.month))];
  const warnings: string[] = [];
  if (period.history && !history.summaryRows) {
    warnings.push('Historical revenue summaries have not been imported yet.');
  }

  for (const month of coverage) {
    const rows = sourceRows.filter(r => r.month === month);
    const pools = [...new Set(rows.map(r => r.poolCents))];
    if (pools.length === 1 && pools[0] !== null && rows.every(r => r.grossCents !== null)) {
      const difference = pools[0] - rows.reduce((n, r) => n + (r.grossCents ?? 0), 0);
      if (Math.abs(difference) > rows.length) {
        warnings.push(
          `${month}: Summary title allocations differ from the global pool by KES ${(difference / 100).toFixed(2)}. No difference is added to Onfon or any provider.`
        );
      }
    }
  }

  warnings.push(...workbookCoverageWarnings(history, startDate, endDate, period.history, sourceRows));

  return {
    rows: [...totals.values()].sort((a, b) => a.provider.localeCompare(b.provider)),
    months,
    warnings,
  };
}

const WORKBOOK_FIRST_MONTH = '2021-07';
const WORKBOOK_LAST_MONTH = '2026-08';

function nextMonth(month: string) {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

function formatKes(cents: number) {
  return `KES ${(cents / 100).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Explains why historical months can look empty. These checks only report what the
 * workbook contains; they never move, estimate or reassign money.
 */
function workbookCoverageWarnings(
  history: WorkbookHistory,
  startDate: string,
  endDate: string,
  historyActive: boolean,
  sourceRows: SummaryRow[]
): string[] {
  const summaryRows = history.summaryRows ?? [];
  if (!historyActive || !summaryRows.length) return [];

  const warnings: string[] = [];
  const sectionMonths = new Set(history.sections.map(s => s.month));
  const summaryMonths = new Set(summaryRows.map(r => r.month));

  // 1. Summary amounts exist, but no provider worksheet says who owns the titles.
  for (const month of [...new Set(sourceRows.map(r => r.month))].sort()) {
    if (sectionMonths.has(month)) continue;
    const unattributed = sourceRows
      .filter(r => r.month === month && !r.providerId && !r.ownContent)
      .reduce((n, r) => n + (r.ownerCents ?? 0), 0);
    if (unattributed > 0) {
      warnings.push(
        `${month}: the workbook has Summary amounts but no provider worksheet for this month, so ${formatKes(unattributed)} of provider earnings cannot be attributed to a provider.`
      );
    }
  }

  // 2. Calendar months with no data anywhere in the workbook.
  const first = startDate ? startDate.slice(0, 7) : WORKBOOK_FIRST_MONTH;
  const last = endDate ? endDate.slice(0, 7) : WORKBOOK_LAST_MONTH;
  const missing: string[] = [];
  for (
    let m = first < WORKBOOK_FIRST_MONTH ? WORKBOOK_FIRST_MONTH : first;
    m <= last && m <= WORKBOOK_LAST_MONTH;
    m = nextMonth(m)
  ) {
    if (!summaryMonths.has(m) && !sectionMonths.has(m)) missing.push(m);
  }
  const ranges: string[] = [];
  for (let i = 0; i < missing.length; ) {
    let j = i;
    while (j + 1 < missing.length && nextMonth(missing[j]) === missing[j + 1]) j++;
    ranges.push(i === j ? missing[i] : `${missing[i]} to ${missing[j]}`);
    i = j + 1;
  }
  if (ranges.length) {
    warnings.push(`The workbook contains no data for ${ranges.join(', ')}. These months are blank in the source, not lost.`);
  }

  // 3. Late-2025 blocks stamped with a 2026 date are excluded by the September 2026 cutover.
  const coversLate2025 = (!endDate || endDate >= '2025-10-01') && (!startDate || startDate <= '2025-12-31');
  if (coversLate2025) {
    const stray = new Map<string, number>();
    for (const r of summaryRows) {
      if (r.month > WORKBOOK_LAST_MONTH && (r.grossCents ?? 0) > 0) {
        stray.set(r.month, (stray.get(r.month) ?? 0) + (r.grossCents ?? 0));
      }
    }
    for (const [month, gross] of [...stray].sort()) {
      warnings.push(
        `The workbook has ${formatKes(gross)} of Summary allocations stamped ${month}, a date after the workbook cutover. They look like a mis-dated earlier period and are excluded until the source date is confirmed.`
      );
    }
  }

  return warnings;
}

