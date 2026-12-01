import type {
  VideoRecord,
  CatalogTitle,
  ImportedReport,
  ProviderStatement,
  ReportSelection,
  SettlementWorkspace,
  TitleAllocation,
  MonthAllocation,
} from '../types/settlement';

export function findPaidOverlap(statements: ProviderStatement[], recordKeys: string[]) {
  const keys = new Set(recordKeys);
  return statements.find(s => s.status === 'paid' && s.recordKeys.some(k => keys.has(k)));
}

export const titleKey = (value: string) =>
  value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{N}]/gu, '');

export const recordKey = (r: VideoRecord) =>
  JSON.stringify([r.date, r.provider, r.type, r.content, r.payType, r.episodeTitle].map(s => s.trim().toLowerCase()));

export const recordSignature = (r: VideoRecord) =>
  JSON.stringify([r.totalViews, r.qualifiedViews, r.belowThreshold, r.avgDuration, r.maxDuration, r.engagementRate]);

// A report can contain distinct content IDs with the same displayed episode name.
// Preserve all rows within a file; compare whole identity groups across files.
function recordGroups(records: VideoRecord[]) {
  const groups = new Map<string, VideoRecord[]>();
  for (const r of records) {
    const key = recordKey(r);
    let list = groups.get(key);
    if (!list) {
      list = [];
      groups.set(key, list);
    }
    list.push(r);
  }
  return groups;
}

const groupSignature = (records: VideoRecord[]) => JSON.stringify(records.map(recordSignature).sort());
const uniqueRecordsCache = new WeakMap<ImportedReport[], VideoRecord[]>();

export function uniqueRecords(imports: ImportedReport[]): VideoRecord[] {
  const cached = uniqueRecordsCache.get(imports);
  if (cached) return cached;

  const groups = new Map<string, VideoRecord[]>();
  for (const report of imports) {
    for (const [key, records] of recordGroups(report.records)) {
      const previous = groups.get(key);
      if (previous && groupSignature(previous) !== groupSignature(records)) {
        throw new Error(
          `Conflicting reports for ${records[0].content} on ${records[0].date}. Remove the superseded report before importing its correction.`
        );
      }
      if (!previous) groups.set(key, records);
    }
  }

  const result = [...groups.values()].flat();
  uniqueRecordsCache.set(imports, result);
  return result;
}

let lastCatalogTitles: SettlementWorkspace['titles'] | null = null;
let lastCatalogImports: SettlementWorkspace['imports'] | null = null;
let lastCatalogResult: CatalogTitle[] | null = null;

export function catalogWithDiscoveredTitles(w: SettlementWorkspace): CatalogTitle[] {
  if (lastCatalogTitles === w.titles && lastCatalogImports === w.imports && lastCatalogResult) {
    return lastCatalogResult;
  }

  const titles = [...w.titles];
  const keys = new Set(titles.flatMap(t => [t.name, ...t.aliases].map(titleKey)));
  for (const record of uniqueRecords(w.imports)) {
    const key = titleKey(record.content);
    if (!keys.has(key)) {
      titles.push({
        id: `discovered-${key}`,
        name: record.content,
        providerId: null,
        aliases: [],
        sharePct: null,
        source: 'Consumption report; ownership not yet assigned',
      });
      keys.add(key);
    }
  }

  lastCatalogTitles = w.titles;
  lastCatalogImports = w.imports;
  lastCatalogResult = titles;
  return titles;
}

export function checkImport(w: SettlementWorkspace, incoming: ImportedReport) {
  if (w.imports.some(r => r.sha256 === incoming.sha256)) {
    return { duplicateFile: true, newRows: 0, duplicateRows: incoming.records.length, conflicts: [] as string[] };
  }

  const existing = recordGroups(uniqueRecords(w.imports));
  let duplicateRows = 0;
  let newRows = 0;
  const conflicts: string[] = [];

  for (const [key, rows] of recordGroups(incoming.records)) {
    const previous = existing.get(key);
    if (previous) {
      if (groupSignature(previous) !== groupSignature(rows)) {
        conflicts.push(`${rows[0].date}: ${rows[0].content} / ${rows[0].episodeTitle}`);
      } else {
        duplicateRows += rows.length;
      }
    } else {
      newRows += rows.length;
    }
  }

  return { duplicateFile: false, newRows, duplicateRows, conflicts };
}

// Largest-remainder apportionment keeps the total exact to the cent.
export function allocateCents(total: number, weights: number[]): number[] {
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new Error('Revenue must be a non-negative amount with at most two decimal places.');
  }
  if (weights.some(w => !Number.isSafeInteger(w) || w < 0)) {
    throw new Error('Allocation weights must be non-negative whole numbers.');
  }

  const sum = weights.reduce((a, b) => a + BigInt(b), 0n);
  if (!sum) return weights.map(() => 0);

  const products = weights.map(w => BigInt(total) * BigInt(w));
  const allocated = products.map(p => Number(p / sum));
  const remainder = total - allocated.reduce((a, b) => a + b, 0);
  const order = products
    .map((p, i) => ({ i, fraction: p % sum }))
    .sort((a, b) => (a.fraction === b.fraction ? a.i - b.i : a.fraction > b.fraction ? -1 : 1));

  for (let i = 0; i < remainder; i++) {
    allocated[order[i].i]++;
  }

  return allocated;
}

const sortedRecordsCache = new WeakMap<VideoRecord[], VideoRecord[]>();

function getSortedUniqueRecords(unique: VideoRecord[]): VideoRecord[] {
  const cached = sortedRecordsCache.get(unique);
  if (cached) return cached;

  const decorated = unique.map(r => ({
    r,
    key: recordKey(r),
    sig: recordSignature(r),
  }));
  decorated.sort((a, b) => a.key.localeCompare(b.key) || a.sig.localeCompare(b.sig));

  const sorted = decorated.map(d => d.r);
  sortedRecordsCache.set(unique, sorted);
  return sorted;
}

export function calculateSettlement(w: SettlementWorkspace, selection: ReportSelection) {
  const all = getSortedUniqueRecords(uniqueRecords(w.imports));
  const catalog = catalogWithDiscoveredTitles(w);
  const index = new Map<string, CatalogTitle>();

  for (const title of catalog) {
    for (const name of [title.name, ...title.aliases]) {
      const key = titleKey(name);
      if (index.has(key) && index.get(key)!.id !== title.id) {
        throw new Error(`The title alias “${name}” belongs to more than one catalog entry.`);
      }
      index.set(key, title);
    }
  }

  const providers = new Map(w.providers.filter(p => !p.deletedAt).map(p => [p.id, p]));
  const monthRecords = new Map<string, VideoRecord[]>();
  for (const r of all) {
    const month = r.date.slice(0, 7);
    const rows = monthRecords.get(month) || [];
    rows.push(r);
    monthRecords.set(month, rows);
  }

  const aggregates = new Map<string, TitleAllocation>();
  const months: MonthAllocation[] = [];
  const selected = (r: VideoRecord) =>
    (!selection.startDate || r.date >= selection.startDate) && (!selection.endDate || r.date <= selection.endDate);

  for (const [month, records] of [...monthRecords].sort(([a], [b]) => a.localeCompare(b))) {
    const config = w.monthlyPools[month];
    const configuredPoolCents = config?.amountKES != null ? Math.round(config.amountKES * 100) : null;
    const groups = new Map<string, VideoRecord[]>();

    for (const r of records) {
      const id = index.get(titleKey(r.content))!.id;
      const group = groups.get(id) || [];
      group.push(r);
      groups.set(id, group);
    }

    const groupEntries = [...groups].sort(([a], [b]) => a.localeCompare(b));
    const monthViews = records.reduce((n, r) => n + r.qualifiedViews, 0);
    const reconciliationIssue =
      configuredPoolCents !== null && configuredPoolCents > 0 && monthViews === 0
        ? ('positive-pool-without-qualified-views' as const)
        : undefined;

    // A positive pool cannot be allocated without qualifying views. Leave it pending
    // rather than presenting a misleading KES 0 result.
    const poolCents = reconciliationIssue ? null : configuredPoolCents;
    const grossByTitle =
      poolCents != null
        ? allocateCents(
            poolCents,
            groupEntries.map(([, rows]) => rows.reduce((n, r) => n + r.qualifiedViews, 0))
          )
        : null;

    let selectedGross = 0;
    let selectedViews = 0;
    let monthIncluded = false;

    for (let i = 0; i < groupEntries.length; i++) {
      const [, group] = groupEntries[i];
      const title = index.get(titleKey(group[0].content))!;
      const provider = title.providerId ? providers.get(title.providerId) : undefined;
      const share = provider ? (title.sharePct ?? provider.sharePct) : null;
      const gross = grossByTitle ? allocateCents(grossByTitle[i], group.map(r => r.qualifiedViews)) : null;
      const net = gross && share != null ? allocateCents(Math.round((grossByTitle![i] * share) / 100), gross) : null;

      for (let j = 0; j < group.length; j++) {
        const r = group[j];
        if (!selected(r)) continue;
        monthIncluded = true;
        selectedViews += r.qualifiedViews;
        selectedGross += gross?.[j] ?? 0;

        const a = aggregates.get(title.id) || {
          titleId: title.id,
          title: title.name,
          providerId: provider?.id ?? null,
          provider: provider?.name ?? 'Unassigned',
          totalViews: 0,
          qualifiedViews: 0,
          grossCents: 0,
          payoutCents: share == null ? null : 0,
          sharePct: share,
          missingMonths: [],
          months: [],
        };
        a.totalViews += r.totalViews;
        a.qualifiedViews += r.qualifiedViews;
        if (!a.months.includes(month)) a.months.push(month);
        if (gross === null) {
          a.grossCents = null;
          a.payoutCents = null;
          if (!a.missingMonths.includes(month)) a.missingMonths.push(month);
        } else {
          if (a.grossCents !== null) a.grossCents += gross[j];
          if (a.payoutCents !== null && net) a.payoutCents += net[j];
        }
        aggregates.set(title.id, a);
      }
    }

    if (monthIncluded) {
      months.push({
        month,
        qualifiedViews: monthViews,
        selectedViews,
        poolCents,
        selectedGrossCents: poolCents == null ? null : selectedGross,
        controlViews: config?.controlViews ?? null,
        complete: config?.complete ?? false,
        reconciliationIssue,
      });
    }
  }

  const rows = [...aggregates.values()].sort(
    (a, b) => (b.payoutCents ?? 0) - (a.payoutCents ?? 0) || a.title.localeCompare(b.title)
  );

  const visibleRows = rows.filter(
    r =>
      (!selection.providerId ||
        (selection.providerId === 'unassigned' ? !r.providerId : r.providerId === selection.providerId)) &&
      (!selection.query || `${r.title} ${r.provider}`.toLowerCase().includes(selection.query.toLowerCase()))
  );

  return {
    rows,
    visibleRows,
    months,
    catalog,
    records: all,
    totalViews: rows.reduce((n, r) => n + r.totalViews, 0),
    qualifiedViews: rows.reduce((n, r) => n + r.qualifiedViews, 0),
    missingMonths: months.filter(m => m.poolCents === null).map(m => m.month),
    unassigned: rows.filter(r => !r.providerId),
  };
}

export { generateCsvText as csvText } from '../utils/csv';
export { money } from '../utils/formatters';

export async function sha256(bytes: BufferSource): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}
