import type { SettlementWorkspace } from '../types/settlement';
import { catalogWithDiscoveredTitles, titleKey, uniqueRecords } from './settlementEngine.ts';
import { getMonthLastDay } from '../utils/dateUtils';

const DAY = 86400000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function comparisonRange(start: string, end: string) {
  const from = new Date(`${start}T00:00:00Z`);
  const to = new Date(`${end}T00:00:00Z`);
  const days = Math.round((+to - +from) / DAY) + 1;
  if (!Number.isFinite(days) || days < 1 || days > 3660) return null;

  const monthEnd = getMonthLastDay(start.slice(0, 7));
  const previousEnd = new Date(+from - DAY);
  const previousStart = new Date(+from - days * DAY);
  const fullMonth = start.endsWith('-01') && end === monthEnd;

  if (fullMonth) {
    previousStart.setTime(Date.UTC(previousEnd.getUTCFullYear(), previousEnd.getUTCMonth(), 1));
  }

  return {
    start,
    end,
    previousStart: iso(previousStart),
    previousEnd: iso(previousEnd),
    days,
    mode: fullMonth ? 'Previous calendar month' : 'Previous equal-length period',
  };
}

export type PerformanceMetric = 'qualified' | 'views' | 'rate';
export type PerformanceStats = { views: number; qualified: number; below: number; rate: number | null };
export type PerformanceRow = {
  id: string;
  name: string;
  provider: string;
  current: PerformanceStats;
  previous: PerformanceStats;
};

const empty = (): PerformanceStats => ({ views: 0, qualified: 0, below: 0, rate: null });

export function performanceChange(current: number, previous: number) {
  if (!previous) return current ? 'No prior views' : 'No views';
  const diff = ((current - previous) / previous) * 100;
  return `${diff >= 0 ? '+' : ''}${diff.toFixed(1)}%`;
}

export function buildPerformance(
  w: SettlementWorkspace,
  start: string,
  end: string,
  providerId = '',
  titleId = ''
) {
  const range = comparisonRange(start, end);
  if (!range) return null;

  const catalog = catalogWithDiscoveredTitles(w);
  const titles = new Map(catalog.flatMap(t => [t.name, ...t.aliases].map(n => [titleKey(n), t] as const)));
  const owners = new Map(w.providers.filter(p => !p.deletedAt).map(p => [p.id, p.name]));
  const providerRows = new Map<string, PerformanceRow>();
  const titleRows = new Map<string, PerformanceRow>();
  const current = empty();
  const previous = empty();

  const daily = (a: string, b: string) =>
    Array.from({ length: Math.round((+new Date(b) - +new Date(a)) / DAY) + 1 }, (_, i) => ({
      date: iso(new Date(+new Date(a) + i * DAY)),
      current: empty(),
    }));

  const currentDays = daily(start, end);
  const previousDays = daily(range.previousStart, range.previousEnd);
  const dayMap = new Map([...currentDays, ...previousDays].map(d => [d.date, d.current]));

  const add = (
    s: PerformanceStats,
    r: { totalViews: number; qualifiedViews: number; belowThreshold: number }
  ) => {
    s.views += r.totalViews;
    s.qualified += r.qualifiedViews;
    s.below += r.belowThreshold;
    s.rate = s.views ? (s.qualified / s.views) * 100 : null;
  };

  for (const r of uniqueRecords(w.imports)) {
    const period =
      r.date >= start && r.date <= end
        ? 'current'
        : r.date >= range.previousStart && r.date <= range.previousEnd
          ? 'previous'
          : null;
    if (!period) continue;

    const title = titles.get(titleKey(r.content))!;
    const ownerId = title.providerId && owners.has(title.providerId) ? title.providerId : 'unassigned';
    if ((providerId && providerId !== ownerId) || (titleId && titleId !== title.id)) continue;

    const owner = owners.get(ownerId) ?? 'Unassigned';
    for (const [map, id, name] of [
      [providerRows, ownerId, owner],
      [titleRows, title.id, title.name],
    ] as const) {
      if (!map.has(id)) {
        map.set(id, { id, name, provider: owner, current: empty(), previous: empty() });
      }
      add(map.get(id)![period], r);
    }
    add(period === 'current' ? current : previous, r);
    add(dayMap.get(r.date)!, r);
  }

  const coverage = (a: string, b: string) => {
    const months = new Set(daily(a, b).map(d => d.date.slice(0, 7)));
    return [...months].every(
      m => w.monthlyPools[m]?.complete && w.imports.some(i => i.records.some(r => r.date.startsWith(m)))
    );
  };

  return {
    range,
    current,
    previous,
    providers: [...providerRows.values()],
    titles: [...titleRows.values()],
    currentDays,
    previousDays,
    currentComplete: coverage(start, end),
    previousComplete: coverage(range.previousStart, range.previousEnd),
  };
}
