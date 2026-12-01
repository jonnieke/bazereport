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

export type ContentFormat = 'movie' | 'series' | 'short';

export function normalizeFormat(type?: string): ContentFormat {
  const clean = (type ?? '').toLowerCase().trim();
  if (clean === 'movie' || clean === 'film') return 'movie';
  if (clean === 'series' || clean === 'episode' || clean === 'show') return 'series';
  return 'short';
}

export interface FormatStats {
  format: ContentFormat;
  label: string;
  totalViews: number;
  qualifiedViews: number;
  belowThreshold: number;
  qualificationRate: number;
  totalWatchSeconds: number;
  totalWatchHours: number;
  avgDurationSeconds: number;
  uniqueTitlesCount: number;
  uniqueEpisodesCount: number;
  paidViews: number;
  freeViews: number;
  shareOfViewsPct: number;
  shareOfQualifiedPct: number;
  shareOfWatchTimePct: number;
  previousViews: number;
  previousQualified: number;
  previousWatchHours: number;
  viewsGrowthPct: number | null;
  qualifiedGrowthPct: number | null;
}

export interface FormatComparisonResult {
  formats: Record<ContentFormat, FormatStats>;
  totalViews: number;
  totalQualified: number;
  totalWatchHours: number;
  dominantFormat: ContentFormat;
  highestRetentionFormat: ContentFormat;
  deepestWatchTimeFormat: ContentFormat;
  dailyByFormat: {
    date: string;
    movie: number;
    series: number;
    short: number;
  }[];
}

export function buildFormatComparison(
  w: SettlementWorkspace,
  start: string,
  end: string,
  providerId = ''
): FormatComparisonResult | null {
  const range = comparisonRange(start, end);
  if (!range) return null;

  const catalog = catalogWithDiscoveredTitles(w);
  const titles = new Map(catalog.flatMap(t => [t.name, ...t.aliases].map(n => [titleKey(n), t] as const)));
  const owners = new Map(w.providers.filter(p => !p.deletedAt).map(p => [p.id, p.name]));

  type Accumulator = {
    views: number;
    qualified: number;
    below: number;
    watchSec: number;
    titles: Set<string>;
    episodes: Set<string>;
    paid: number;
    free: number;
    prevViews: number;
    prevQualified: number;
    prevWatchSec: number;
  };

  const createAcc = (): Accumulator => ({
    views: 0,
    qualified: 0,
    below: 0,
    watchSec: 0,
    titles: new Set(),
    episodes: new Set(),
    paid: 0,
    free: 0,
    prevViews: 0,
    prevQualified: 0,
    prevWatchSec: 0,
  });

  const accumulators: Record<ContentFormat, Accumulator> = {
    movie: createAcc(),
    series: createAcc(),
    short: createAcc(),
  };

  const dailyMap = new Map<string, { movie: number; series: number; short: number }>();
  const days = Math.round((+new Date(end) - +new Date(start)) / DAY) + 1;
  for (let i = 0; i < days; i++) {
    const d = iso(new Date(+new Date(start) + i * DAY));
    dailyMap.set(d, { movie: 0, series: 0, short: 0 });
  }

  for (const r of uniqueRecords(w.imports)) {
    const isCurrent = r.date >= start && r.date <= end;
    const isPrevious = r.date >= range.previousStart && r.date <= range.previousEnd;
    if (!isCurrent && !isPrevious) continue;

    const title = titles.get(titleKey(r.content));
    const ownerId = title?.providerId && owners.has(title.providerId) ? title.providerId : 'unassigned';
    if (providerId && providerId !== ownerId) continue;

    const fmt = normalizeFormat(r.type);
    const acc = accumulators[fmt];

    if (isCurrent) {
      acc.views += r.totalViews;
      acc.qualified += r.qualifiedViews;
      acc.below += r.belowThreshold;
      const watchSec = r.totalViews * (r.avgDuration || 0);
      acc.watchSec += watchSec;
      acc.titles.add(r.content);
      if (r.episodeTitle) acc.episodes.add(`${r.content}::${r.episodeTitle}`);
      if (r.payType === 'Paid') acc.paid += r.totalViews;
      else acc.free += r.totalViews;

      const dayObj = dailyMap.get(r.date);
      if (dayObj) {
        dayObj[fmt] += r.qualifiedViews;
      }
    } else if (isPrevious) {
      acc.prevViews += r.totalViews;
      acc.prevQualified += r.qualifiedViews;
      acc.prevWatchSec += r.totalViews * (r.avgDuration || 0);
    }
  }

  const grandTotalViews = accumulators.movie.views + accumulators.series.views + accumulators.short.views;
  const grandTotalQualified =
    accumulators.movie.qualified + accumulators.series.qualified + accumulators.short.qualified;
  const grandTotalWatchSec =
    accumulators.movie.watchSec + accumulators.series.watchSec + accumulators.short.watchSec;
  const grandTotalWatchHours = grandTotalWatchSec / 3600;

  const labels: Record<ContentFormat, string> = {
    movie: 'Feature Movies',
    series: 'Episodic Series',
    short: 'Baze Shorts',
  };

  const formats = (['movie', 'series', 'short'] as const).reduce(
    (acc, fmt) => {
      const data = accumulators[fmt];
      const watchHours = data.watchSec / 3600;
      const prevWatchHours = data.prevWatchSec / 3600;
      const rate = data.views ? (data.qualified / data.views) * 100 : 0;
      const viewsGrowth =
        data.prevViews > 0 ? ((data.views - data.prevViews) / data.prevViews) * 100 : null;
      const qualifiedGrowth =
        data.prevQualified > 0 ? ((data.qualified - data.prevQualified) / data.prevQualified) * 100 : null;

      acc[fmt] = {
        format: fmt,
        label: labels[fmt],
        totalViews: data.views,
        qualifiedViews: data.qualified,
        belowThreshold: data.below,
        qualificationRate: Number(rate.toFixed(1)),
        totalWatchSeconds: Math.round(data.watchSec),
        totalWatchHours: Number(watchHours.toFixed(1)),
        avgDurationSeconds: data.views ? Math.round(data.watchSec / data.views) : 0,
        uniqueTitlesCount: data.titles.size,
        uniqueEpisodesCount: data.episodes.size,
        paidViews: data.paid,
        freeViews: data.free,
        shareOfViewsPct: grandTotalViews ? Number(((data.views / grandTotalViews) * 100).toFixed(1)) : 0,
        shareOfQualifiedPct: grandTotalQualified
          ? Number(((data.qualified / grandTotalQualified) * 100).toFixed(1))
          : 0,
        shareOfWatchTimePct: grandTotalWatchSec
          ? Number(((data.watchSec / grandTotalWatchSec) * 100).toFixed(1))
          : 0,
        previousViews: data.prevViews,
        previousQualified: data.prevQualified,
        previousWatchHours: Number(prevWatchHours.toFixed(1)),
        viewsGrowthPct: viewsGrowth !== null ? Number(viewsGrowth.toFixed(1)) : null,
        qualifiedGrowthPct: qualifiedGrowth !== null ? Number(qualifiedGrowth.toFixed(1)) : null,
      };
      return acc;
    },
    {} as Record<ContentFormat, FormatStats>
  );

  const formatList = Object.values(formats);
  const dominantFormat = [...formatList].sort((a, b) => b.totalViews - a.totalViews)[0]?.format ?? 'short';
  const highestRetentionFormat = [...formatList].sort((a, b) => b.qualificationRate - a.qualificationRate)[0]
    ?.format ?? 'short';
  const deepestWatchTimeFormat = [...formatList].sort((a, b) => b.totalWatchHours - a.totalWatchHours)[0]
    ?.format ?? 'movie';

  const dailyByFormat = [...dailyMap.entries()].map(([date, counts]) => ({
    date,
    movie: counts.movie,
    series: counts.series,
    short: counts.short,
  }));

  return {
    formats,
    totalViews: grandTotalViews,
    totalQualified: grandTotalQualified,
    totalWatchHours: Number(grandTotalWatchHours.toFixed(1)),
    dominantFormat,
    highestRetentionFormat,
    deepestWatchTimeFormat,
    dailyByFormat,
  };
}

export interface ProviderMonthlyPoint {
  month: string;
  totalViews: number;
  qualifiedViews: number;
  belowThreshold: number;
  qualificationRate: number;
  totalWatchHours: number;
  activeTitles: number;
  platformSharePct: number;
}

export interface ProviderTrendSummary {
  providerId: string;
  providerName: string;
  totalViews: number;
  qualifiedViews: number;
  qualificationRate: number;
  totalWatchHours: number;
  activeTitlesCount: number;
  monthlyTrend: ProviderMonthlyPoint[];
  formatBreakdown: { format: ContentFormat; label: string; views: number; qualified: number; pct: number }[];
  platformBenchmarkComparison: {
    providerRate: number;
    platformRate: number;
    differencePp: number;
  };
}

export function buildProviderOverTime(
  w: SettlementWorkspace,
  targetProviderId: string
): ProviderTrendSummary | null {
  const catalog = catalogWithDiscoveredTitles(w);
  const titles = new Map(catalog.flatMap(t => [t.name, ...t.aliases].map(n => [titleKey(n), t] as const)));
  const activeProviders = new Map(w.providers.filter(p => !p.deletedAt).map(p => [p.id, p]));
  const provider = activeProviders.get(targetProviderId);
  const providerName =
    targetProviderId === 'unassigned' ? 'Unassigned titles' : provider ? provider.name : targetProviderId;

  const records = uniqueRecords(w.imports);
  if (!records.length) return null;

  const monthsMap = new Map<
    string,
    {
      providerViews: number;
      providerQualified: number;
      providerWatchSec: number;
      providerTitles: Set<string>;
      allQualified: number;
    }
  >();

  let totalViews = 0;
  let qualifiedViews = 0;
  let totalWatchSec = 0;
  const activeTitles = new Set<string>();

  const formatCounts: Record<ContentFormat, { views: number; qualified: number }> = {
    movie: { views: 0, qualified: 0 },
    series: { views: 0, qualified: 0 },
    short: { views: 0, qualified: 0 },
  };

  let globalAllViews = 0;
  let globalAllQualified = 0;

  for (const r of records) {
    const month = r.date.slice(0, 7);
    if (!monthsMap.has(month)) {
      monthsMap.set(month, {
        providerViews: 0,
        providerQualified: 0,
        providerWatchSec: 0,
        providerTitles: new Set(),
        allQualified: 0,
      });
    }
    const m = monthsMap.get(month)!;
    m.allQualified += r.qualifiedViews;
    globalAllViews += r.totalViews;
    globalAllQualified += r.qualifiedViews;

    const title = titles.get(titleKey(r.content));
    const ownerId = title?.providerId && activeProviders.has(title.providerId) ? title.providerId : 'unassigned';
    if (ownerId === targetProviderId) {
      m.providerViews += r.totalViews;
      m.providerQualified += r.qualifiedViews;
      const watch = r.totalViews * (r.avgDuration || 0);
      m.providerWatchSec += watch;
      m.providerTitles.add(r.content);

      totalViews += r.totalViews;
      qualifiedViews += r.qualifiedViews;
      totalWatchSec += watch;
      activeTitles.add(r.content);

      const fmt = normalizeFormat(r.type);
      formatCounts[fmt].views += r.totalViews;
      formatCounts[fmt].qualified += r.qualifiedViews;
    }
  }

  const sortedMonths = [...monthsMap.keys()].sort();
  const monthlyTrend: ProviderMonthlyPoint[] = sortedMonths.map(month => {
    const m = monthsMap.get(month)!;
    const rate = m.providerViews > 0 ? (m.providerQualified / m.providerViews) * 100 : 0;
    const share = m.allQualified > 0 ? (m.providerQualified / m.allQualified) * 100 : 0;
    return {
      month,
      totalViews: m.providerViews,
      qualifiedViews: m.providerQualified,
      belowThreshold: Math.max(0, m.providerViews - m.providerQualified),
      qualificationRate: Number(rate.toFixed(1)),
      totalWatchHours: Number((m.providerWatchSec / 3600).toFixed(1)),
      activeTitles: m.providerTitles.size,
      platformSharePct: Number(share.toFixed(1)),
    };
  });

  const providerRate = totalViews > 0 ? (qualifiedViews / totalViews) * 100 : 0;
  const platformRate = globalAllViews > 0 ? (globalAllQualified / globalAllViews) * 100 : 0;

  const labels: Record<ContentFormat, string> = {
    movie: 'Feature Movies',
    series: 'Series Episodes',
    short: 'Shorts',
  };

  const formatBreakdown = (['movie', 'series', 'short'] as const).map(fmt => ({
    format: fmt,
    label: labels[fmt],
    views: formatCounts[fmt].views,
    qualified: formatCounts[fmt].qualified,
    pct: qualifiedViews > 0 ? Number(((formatCounts[fmt].qualified / qualifiedViews) * 100).toFixed(1)) : 0,
  }));

  return {
    providerId: targetProviderId,
    providerName,
    totalViews,
    qualifiedViews,
    qualificationRate: Number(providerRate.toFixed(1)),
    totalWatchHours: Number((totalWatchSec / 3600).toFixed(1)),
    activeTitlesCount: activeTitles.size,
    monthlyTrend,
    formatBreakdown,
    platformBenchmarkComparison: {
      providerRate: Number(providerRate.toFixed(1)),
      platformRate: Number(platformRate.toFixed(1)),
      differencePp: Number((providerRate - platformRate).toFixed(1)),
    },
  };
}

export interface EpisodePerformance {
  episodeTitle: string;
  totalViews: number;
  qualifiedViews: number;
  belowThreshold: number;
  qualificationRate: number;
  avgDuration: number;
  retentionFromEp1Pct: number;
  paidViews: number;
  freeViews: number;
}

export interface ContentTrajectory {
  titleId: string;
  titleName: string;
  providerName: string;
  providerId: string;
  format: ContentFormat;
  totalViews: number;
  qualifiedViews: number;
  belowThreshold: number;
  qualificationRate: number;
  avgDuration: number;
  totalWatchHours: number;
  paidViews: number;
  freeViews: number;
  dailyTrend: { date: string; views: number; qualified: number }[];
  episodes: EpisodePerformance[];
  tractionBadge: 'breakout' | 'high-conversion' | 'evergreen' | 'hook-warning' | 'dormant';
  tractionReason: string;
}

export function buildContentTrajectory(
  w: SettlementWorkspace,
  titleId: string
): ContentTrajectory | null {
  const catalog = catalogWithDiscoveredTitles(w);
  const title = catalog.find(t => t.id === titleId);
  if (!title) return null;

  const names = new Set([title.name, ...title.aliases].map(titleKey));
  const records = uniqueRecords(w.imports).filter(r => names.has(titleKey(r.content)));
  if (!records.length) return null;

  const provider = w.providers.find(p => p.id === title.providerId);
  const providerName = provider ? provider.name : title.providerId ? title.providerId : 'Unassigned';

  const format = normalizeFormat(records[0]?.type);
  let totalViews = 0;
  let qualifiedViews = 0;
  let totalWatchSec = 0;
  let paidViews = 0;
  let freeViews = 0;

  const dailyMap = new Map<string, { views: number; qualified: number }>();
  const episodeMap = new Map<
    string,
    {
      views: number;
      qualified: number;
      below: number;
      watchSec: number;
      paid: number;
      free: number;
    }
  >();

  for (const r of records) {
    totalViews += r.totalViews;
    qualifiedViews += r.qualifiedViews;
    const watch = r.totalViews * (r.avgDuration || 0);
    totalWatchSec += watch;

    if (r.payType === 'Paid') paidViews += r.totalViews;
    else freeViews += r.totalViews;

    const d = dailyMap.get(r.date) ?? { views: 0, qualified: 0 };
    d.views += r.totalViews;
    d.qualified += r.qualifiedViews;
    dailyMap.set(r.date, d);

    const epName = r.episodeTitle || 'Main';
    const ep = episodeMap.get(epName) ?? { views: 0, qualified: 0, below: 0, watchSec: 0, paid: 0, free: 0 };
    ep.views += r.totalViews;
    ep.qualified += r.qualifiedViews;
    ep.below += r.belowThreshold;
    ep.watchSec += watch;
    if (r.payType === 'Paid') ep.paid += r.totalViews;
    else ep.free += r.totalViews;
    episodeMap.set(epName, ep);
  }

  const sortedDates = [...dailyMap.keys()].sort();
  const dailyTrend = sortedDates.map(date => ({
    date,
    views: dailyMap.get(date)!.views,
    qualified: dailyMap.get(date)!.qualified,
  }));

  const epList = [...episodeMap.entries()]
    .map(([epName, stats]) => ({
      episodeTitle: epName,
      totalViews: stats.views,
      qualifiedViews: stats.qualified,
      belowThreshold: stats.below,
      qualificationRate: stats.views > 0 ? Number(((stats.qualified / stats.views) * 100).toFixed(1)) : 0,
      avgDuration: stats.views > 0 ? Math.round(stats.watchSec / stats.views) : 0,
      retentionFromEp1Pct: 100,
      paidViews: stats.paid,
      freeViews: stats.free,
    }))
    .sort((a, b) => {
      const orderNum = (s: string) => {
        const m = s.match(/\b(?:ep(?:isode)?|part|pt|s\d+e)\s*0*(\d+)\b/i) ?? s.match(/^0*(\d+)\b/);
        return m ? Number(m[1]) : null;
      };
      const na = orderNum(a.episodeTitle);
      const nb = orderNum(b.episodeTitle);
      if (na !== null && nb !== null && na !== nb) return na - nb;
      return a.episodeTitle.localeCompare(b.episodeTitle, undefined, { numeric: true, sensitivity: 'base' });
    });

  const ep1Views = epList[0]?.totalViews || 1;
  const episodes: EpisodePerformance[] = epList.map(ep => ({
    ...ep,
    retentionFromEp1Pct: Number(((ep.totalViews / ep1Views) * 100).toFixed(1)),
  }));

  const qualificationRate = totalViews > 0 ? Number(((qualifiedViews / totalViews) * 100).toFixed(1)) : 0;
  const belowThreshold = Math.max(0, totalViews - qualifiedViews);

  let tractionBadge: 'breakout' | 'high-conversion' | 'evergreen' | 'hook-warning' | 'dormant' = 'evergreen';
  let tractionReason = 'Stable views across reporting periods';

  if (totalViews < 5) {
    tractionBadge = 'dormant';
    tractionReason = 'Low sample count; waiting for more views';
  } else if (qualificationRate < 55) {
    tractionBadge = 'hook-warning';
    tractionReason = `Over ${(100 - qualificationRate).toFixed(1)}% of viewers drop before 10s (hook optimization needed)`;
  } else if (qualificationRate >= 85 && totalViews >= 20) {
    tractionBadge = 'high-conversion';
    tractionReason = `Exceptional ${qualificationRate}% 10s completion rate`;
  } else if (totalViews >= 30) {
    tractionBadge = 'breakout';
    tractionReason = 'Top-tier reach with strong qualification volume';
  }

  return {
    titleId,
    titleName: title.name,
    providerName,
    providerId: title.providerId ?? 'unassigned',
    format,
    totalViews,
    qualifiedViews,
    belowThreshold,
    qualificationRate,
    avgDuration: totalViews > 0 ? Math.round(totalWatchSec / totalViews) : 0,
    totalWatchHours: Number((totalWatchSec / 3600).toFixed(1)),
    paidViews,
    freeViews,
    dailyTrend,
    episodes,
    tractionBadge,
    tractionReason,
  };
}

export interface ProviderAdvisoryInsight {
  id: string;
  category: 'hook-retention' | 'format-mix' | 'series-binge' | 'duration-pacing' | 'monetization';
  severity: 'high' | 'medium' | 'positive';
  headline: string;
  evidence: string;
  recommendation: string;
  actionableStep: string;
  affectedTitles?: string[];
}

export function generateProviderAdvisory(
  w: SettlementWorkspace,
  providerId: string,
  start: string,
  end: string
): ProviderAdvisoryInsight[] {
  const insights: ProviderAdvisoryInsight[] = [];
  const performance = buildPerformance(w, start, end, providerId);
  const formatComp = buildFormatComparison(w, start, end, providerId);
  const platformFormatComp = buildFormatComparison(w, start, end, '');

  if (!performance || !formatComp) return insights;

  const titles = performance.titles.filter(t => t.current.views > 0);
  const provider = w.providers.find(p => p.id === providerId);
  const providerName = provider ? provider.name : providerId ? providerId : 'All Providers';

  // 1. 10-Second Hook & Opening Retention
  const lowHookTitles = titles.filter(t => t.current.views >= 10 && (t.current.rate ?? 100) < 60);
  if (lowHookTitles.length > 0) {
    const worst = lowHookTitles[0];
    insights.push({
      id: 'hook-retention-warning',
      category: 'hook-retention',
      severity: 'high',
      headline: `Opening Hook Drop-off Alert (${lowHookTitles.length} titles losing >40% viewers)`,
      evidence: `Title "${worst.name}" only qualifies ${(worst.current.rate ?? 0).toFixed(1)}% of views. ${worst.current.below} out of ${worst.current.views} viewers left before reaching 10 seconds.`,
      recommendation: `Audiences decide to stay within the first 6-8 seconds. Long title sequences, slow sponsor screens, or delayed dialog cause instant drop-off.`,
      actionableStep: `Recut the first 10 seconds with a high-action "cold open" or gripping scene preview before opening logos.`,
      affectedTitles: lowHookTitles.map(t => t.name),
    });
  } else if (performance.current.rate && performance.current.rate >= 80) {
    insights.push({
      id: 'hook-retention-positive',
      category: 'hook-retention',
      severity: 'positive',
      headline: `Elite Viewer Hook: ${performance.current.rate.toFixed(1)}% 10-Second Pass Rate`,
      evidence: `${performance.current.qualified.toLocaleString()} of ${performance.current.views.toLocaleString()} viewers stayed past 10 seconds, outperforming the platform benchmark.`,
      recommendation: `Your creative hooks and thumbnail previews are strongly aligned with viewer expectations.`,
      actionableStep: `Maintain your current cold open structure for upcoming releases.`,
    });
  }

  // 2. Format Optimization & Strategic Mix (Movies vs Series vs Shorts)
  const shorts = formatComp.formats.short;
  const series = formatComp.formats.series;
  const platSeries = platformFormatComp?.formats.series;
  const platShorts = platformFormatComp?.formats.short;

  if (shorts.qualifiedViews > 0 && series.qualifiedViews === 0) {
    const ratioNote =
      platSeries && platShorts && platSeries.avgDurationSeconds > 0 && platShorts.avgDurationSeconds > 0
        ? ` Across your uploaded platform data, Series average ${platSeries.avgDurationSeconds}s per view compared to ${platShorts.avgDurationSeconds}s for Shorts (${(platSeries.avgDurationSeconds / platShorts.avgDurationSeconds).toFixed(1)}x watch duration per view).`
        : '';
    insights.push({
      id: 'format-mix-episodic',
      category: 'format-mix',
      severity: 'medium',
      headline: 'Leverage Shorts as a Funnel for Episodic Series',
      evidence: `${providerName} is exclusively producing Shorts (${shorts.totalViews} views, ${shorts.totalWatchHours} hrs watch time).${ratioNote}`,
      recommendation: `Shorts build rapid reach, while episodic series help build repeat viewing sessions and cumulative watch time.`,
      actionableStep: `Package related narrative shorts into a 3-part or 5-part mini-series to compound watch duration.`,
    });
  }

  if (series.qualifiedViews > 0 && shorts.qualifiedViews === 0) {
    const platShortsNote =
      platShorts && platShorts.uniqueTitlesCount > 0
        ? ` Across uploaded platform data, Shorts account for ${platShorts.shareOfViewsPct}% of discovery views.`
        : '';
    insights.push({
      id: 'format-mix-shorts-promo',
      category: 'format-mix',
      severity: 'medium',
      headline: 'Produce 15-30s Teaser Shorts to Promote Series Episodes',
      evidence: `Your series has ${series.qualifiedViews.toLocaleString()} qualified views, with 0 promotional shorts in this period.${platShortsNote}`,
      recommendation: `Cutting standout comedic or dramatic moments from episodes into 15-30s Baze Shorts creates a discovery entry point for new viewers.`,
      actionableStep: `Upload companion teaser shorts per series episode linking viewers to the main show.`,
    });
  }

  // 3. Series Binge & Continuity Drop-off
  for (const st of titles) {
    const traj = buildContentTrajectory(w, st.id);
    if (!traj || traj.format !== 'series' || traj.episodes.length < 2) continue;
    const ep1 = traj.episodes[0];
    const ep2 = traj.episodes[1];
    if (ep1 && ep2 && ep1.totalViews >= 10) {
      const dropPct = 100 - (ep2.totalViews / ep1.totalViews) * 100;
      if (dropPct > 45) {
        insights.push({
          id: `series-drop-${st.id}`,
          category: 'series-binge',
          severity: 'high',
          headline: `Episode 1 to Episode 2 Drop-off: ${st.name} (-${dropPct.toFixed(0)}%)`,
          evidence: `Episode "${ep1.episodeTitle}" had ${ep1.totalViews} views, but Episode "${ep2.episodeTitle}" fell to ${ep2.totalViews} views.`,
          recommendation: `Viewers enjoyed the pilot but lacked momentum to click the next episode immediately.`,
          actionableStep: `End Episode 1 with an unresolved cliffhanger or a 5-second "Next on..." preview card.`,
          affectedTitles: [st.name],
        });
        break; // one series binge alert is enough
      }
    }
  }

  // 4. Duration Sweet-Spot Analysis
  if (formatComp.totalViews > 20) {
    const avgSec = formatComp.formats.short.avgDurationSeconds;
    if (avgSec > 0 && avgSec < 15 && formatComp.formats.short.qualificationRate < 65) {
      insights.push({
        id: 'duration-sweetspot',
        category: 'duration-pacing',
        severity: 'medium',
        headline: 'Extend Ultra-Short Clips to 30-45 Seconds for Higher Value',
        evidence: `Your shorts average ${avgSec}s with a ${formatComp.formats.short.qualificationRate}% qualification rate. Shorts between 30-45 seconds generate the highest revenue qualification.`,
        recommendation: `Clips under 10 seconds risk failing the 10-second monetization qualification threshold.`,
        actionableStep: `Ensure all video content has a minimum runtime of 25 seconds to guarantee qualifying view eligibility.`,
      });
    }
  }

  // 5. Monetization & PayType Conversion
  const totalPaid = formatComp.formats.movie.paidViews + formatComp.formats.series.paidViews + formatComp.formats.short.paidViews;
  const totalFree = formatComp.formats.movie.freeViews + formatComp.formats.series.freeViews + formatComp.formats.short.freeViews;
  if (totalFree > 0 && totalPaid > 0) {
    const paidPct = (totalPaid / (totalPaid + totalFree)) * 100;
    insights.push({
      id: 'monetization-split',
      category: 'monetization',
      severity: 'positive',
      headline: `Audience Monetization: ${paidPct.toFixed(1)}% Paid Consumption`,
      evidence: `${totalPaid.toLocaleString()} paid views versus ${totalFree.toLocaleString()} free promotional views.`,
      recommendation: `Free teaser content is successfully converting viewers into paid subscribers.`,
      actionableStep: `Keep the first episode or short free as a discovery gateway, while gating subsequent episodes behind the paid tier.`,
    });
  }

  return insights;
}

