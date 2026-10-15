import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildPerformance,
  comparisonRange,
  performanceChange,
  buildFormatComparison,
  buildProviderOverTime,
  buildContentTrajectory,
  generateProviderAdvisory,
  normalizeFormat,
} from '../src/services/performanceAnalytics.ts';
const seed = JSON.parse(readFileSync(new URL('../src/data/settlementSeed.json',import.meta.url),'utf8'));

test('calendar months compare with prior full month; custom ranges compare equal days, including leap years',()=>{
  assert.deepEqual(comparisonRange('2026-09-01','2026-09-30'),{start:'2026-09-01',end:'2026-09-30',previousStart:'2026-08-01',previousEnd:'2026-08-31',days:30,mode:'Previous calendar month'});
  assert.equal(comparisonRange('2024-03-01','2024-03-31').previousEnd,'2024-02-29');
  assert.equal(comparisonRange('2026-09-15','2026-09-20').previousStart,'2026-09-09');
  assert.equal(comparisonRange('2026-09-15','2026-09-20').previousEnd,'2026-09-14');
  assert.equal(comparisonRange('2026-09-21','2026-09-20'),null);
});
test('deduplicated analytics reconciles to sources, computes weighted qualification and preserves inputs',()=>{
  const w=structuredClone(seed); const before=JSON.stringify(w);
  w.imports.push(structuredClone(w.imports[0]));
  const data=buildPerformance(w,'2026-08-01','2026-08-31');
  assert.equal(data.current.qualified,958);assert.equal(data.current.views,1060);
  assert.equal(data.current.rate,958/1060*100);
  assert.equal(data.providers.reduce((s,p)=>s+p.current.qualified,0),958);
  assert.equal(data.titles.reduce((s,p)=>s+p.current.qualified,0),958);
  assert.equal(data.currentDays.reduce((s,p)=>s+p.current.qualified,0),958);
  assert.equal(data.currentComplete,true); assert.equal(data.previousComplete,false);
  w.imports.pop();assert.equal(JSON.stringify(w),before);
});
test('provider/title filters and unassigned totals reconcile without requiring revenues',()=>{
  const w=structuredClone(seed);w.monthlyPools={};
  const all=buildPerformance(w,'2026-08-01','2026-08-31');
  for(const p of all.providers){
    const scoped=buildPerformance(w,'2026-08-01','2026-08-31',p.id);
    assert.equal(scoped.current.qualified,p.current.qualified);
  }
  const title=all.titles.find(t=>t.current.qualified>0);
  const scoped=buildPerformance(w,'2026-08-01','2026-08-31','',title.id);
  assert.equal(scoped.current.qualified,title.current.qualified);assert.equal(scoped.titles.length,1);
  assert.equal(all.currentComplete,false);
});
test('zero baselines are explicit and missing title activity remains in the comparison',()=>{
  assert.equal(performanceChange(5,0),'No prior views');
  assert.equal(performanceChange(0,0),'No views');
  assert.equal(performanceChange(0,5),'-100.0%');
  const data=buildPerformance(seed,'2026-09-01','2026-09-30');
  assert.equal(data.previous.qualified,958);assert.equal(data.current.qualified,530);
  assert.ok(data.titles.some(t=>t.current.views===0&&t.previous.views>0));
  assert.equal(data.currentComplete,false);
});

test('format comparison breaks down movies, series and shorts with watch time and shares', () => {
  assert.equal(normalizeFormat('movie'), 'movie');
  assert.equal(normalizeFormat('series'), 'series');
  assert.equal(normalizeFormat('episode'), 'series');
  assert.equal(normalizeFormat('short'), 'short');
  assert.equal(normalizeFormat('unknown'), 'short');

  const comp = buildFormatComparison(seed, '2026-08-01', '2026-08-31');
  assert.ok(comp);
  assert.equal(comp.totalQualified, 958);
  assert.equal(comp.totalViews, 1060);
  assert.ok(comp.formats.movie.totalViews > 0);
  assert.ok(comp.formats.series.totalViews > 0);
  assert.ok(comp.formats.short.totalViews > 0);
  assert.equal(
    comp.formats.movie.qualifiedViews + comp.formats.series.qualifiedViews + comp.formats.short.qualifiedViews,
    958
  );
  assert.ok(comp.totalWatchHours > 0);
  assert.ok(['movie', 'series', 'short'].includes(comp.dominantFormat));
  assert.equal(comp.dailyByFormat.length, 31);
});

test('provider over time builds multi-month trajectory and platform benchmark', () => {
  const provider = seed.providers[0];
  const summary = buildProviderOverTime(seed, provider.id);
  assert.ok(summary);
  assert.equal(summary.providerId, provider.id);
  assert.ok(summary.monthlyTrend.length > 0);
  assert.ok(summary.platformBenchmarkComparison);
  assert.ok(Number.isFinite(summary.platformBenchmarkComparison.differencePp));
  assert.equal(summary.formatBreakdown.length, 3);
});

test('content trajectory tracks title timeline, episode funnel, and traction status', () => {
  const title = seed.titles[0];
  assert.ok(title);
  const traj = buildContentTrajectory(seed, title.id);
  assert.ok(traj);
  assert.equal(traj.titleId, title.id);
  assert.ok(traj.totalViews > 0);
  assert.ok(traj.dailyTrend.length > 0);
  assert.ok(['breakout', 'high-conversion', 'evergreen', 'hook-warning', 'dormant'].includes(traj.tractionBadge));
  if (traj.format === 'series') {
    assert.ok(traj.episodes.length > 0);
    assert.equal(traj.episodes[0].retentionFromEp1Pct, 100);
  }
});

test('provider advisory generates actionable insights from performance data', () => {
  const provider = seed.providers[0];
  const insights = generateProviderAdvisory(seed, provider.id, '2026-08-01', '2026-08-31');
  assert.ok(Array.isArray(insights));
  for (const item of insights) {
    assert.ok(item.headline);
    assert.ok(item.evidence);
    assert.ok(item.recommendation);
    assert.ok(item.actionableStep);
  }
});

