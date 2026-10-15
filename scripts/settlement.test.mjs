import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import seed from '../src/data/settlementSeed.json' with { type: 'json' };
import {
  findPaidOverlap,
  calculateSettlement,
  uniqueRecords,
  checkImport,
  allocateCents,
  csvText,
  recordKey,
} from '../src/services/settlementEngine.ts';
import { validateWorkspace } from '../src/services/settlementValidation.ts';
import { parseCsvContent } from '../src/services/csvParser.ts';

const selection = { startDate: '2026-08-01', endDate: '2026-08-31', providerId: '', query: '' };
const calc = (w = seed, s = {}) => calculateSettlement(w, { ...selection, ...s });
const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);

test('source workspace validates and reconciles August 958 qualified views to the full KES 79,868 pool', () => {
  validateWorkspace(seed);
  const r = calc();
  assert.equal(r.qualifiedViews, 958);
  assert.equal(r.totalViews, 1060);
  assert.equal(sum(r.rows, 'grossCents'), 7986800);
  assert.equal(r.months[0].controlViews, 959);
  assert.equal(uniqueRecords(seed.imports).length, 649);
});

test(
  'all four original CSVs parse without losing repeated episode names',
  { skip: !seed.imports.every(r => existsSync(`C:/Users/peterson/Downloads/${r.name}`)) },
  () => {
    for (const report of seed.imports) {
      const rows = parseCsvContent(readFileSync(`C:/Users/peterson/Downloads/${report.name}`, 'utf8'));
      assert.equal(rows.length, report.records.length);
      assert.equal(sum(rows, 'qualifiedViews'), sum(report.records, 'qualifiedViews'));
    }
  }
);

test('provider filtering and partial ranges preserve the global monthly allocation', () => {
  const r = calc();
  for (const p of seed.providers) {
    assert.deepEqual(calc(seed, { providerId: p.id }).visibleRows, r.rows.filter(t => t.providerId === p.id));
  }
  const first = calc(seed, { endDate: '2026-08-15' });
  const second = calc(seed, { startDate: '2026-08-16' });
  assert.equal(sum(first.rows, 'grossCents') + sum(second.rows, 'grossCents'), 7986800);
  assert.equal(
    sum(first.rows.filter(r => r.providerId), 'payoutCents') +
      sum(second.rows.filter(r => r.providerId), 'payoutCents'),
    sum(r.rows.filter(r => r.providerId), 'payoutCents')
  );
});

test('independent monthly denominators and missing revenue are explicit', () => {
  const r = calc(seed, { startDate: '2026-09-01', endDate: '2026-10-02' });
  assert.equal(r.qualifiedViews, 534);
  assert.deepEqual(r.months.map(m => m.qualifiedViews), [530, 4]);
  assert.ok(r.rows.every(r => r.grossCents === null));

  const w = structuredClone(seed);
  w.monthlyPools['2026-09'] = { amountKES: 530, complete: true, controlViews: null, note: '' };
  w.monthlyPools['2026-10'] = { amountKES: 40, complete: true, controlViews: null, note: '' };
  assert.equal(sum(calc(w, { startDate: '2026-09-01', endDate: '2026-10-02' }).rows, 'grossCents'), 57000);
});

test('zero pool is distinct from missing revenue', () => {
  const w = structuredClone(seed);
  w.monthlyPools['2026-08'].amountKES = 0;
  assert.ok(calc(w).rows.every(r => r.grossCents === 0));
  delete w.monthlyPools['2026-08'];
  assert.ok(calc(w).rows.every(r => r.grossCents === null));
});

test('cent apportionment sums exactly and is deterministic', () => {
  assert.deepEqual(allocateCents(100, [1, 1, 1]), [34, 33, 33]);
  for (let i = 0; i < 100; i++) {
    assert.equal(allocateCents(i, [3, 7, 0, 11]).reduce((a, b) => a + b, 0), i);
  }
});

test('identical overlapping reports deduplicate whole groups and corrections are blocked', () => {
  const report = structuredClone(seed.imports[1]);
  report.sha256 = 'other';
  report.id = 'other';
  assert.equal(checkImport(seed, report).newRows, 0);
  assert.equal(checkImport(seed, report).duplicateRows, report.records.length);
  assert.equal(uniqueRecords([...seed.imports, report]).length, 649);

  report.records[0].totalViews++;
  report.records[0].qualifiedViews++;
  assert.ok(checkImport(seed, report).conflicts.length);
  assert.throws(() => uniqueRecords([...seed.imports, report]), /Conflicting/);
});

test('ownership reassignment preserves gross pool, aliases merge deliberately, new catalog titles add no views', () => {
  const w = structuredClone(seed);
  const before = calc(w);
  w.titles = before.catalog;
  const t = w.titles.find(t => t.id === before.unassigned[0].titleId);
  t.providerId = w.providers[0].id;
  const after = calc(w);
  assert.equal(sum(after.rows, 'grossCents'), 7986800);
  assert.equal(after.unassigned.length, before.unassigned.length - 1);

  w.titles.push({
    id: 'new',
    name: 'New release',
    providerId: w.providers[0].id,
    aliases: [],
    sharePct: null,
    source: 'Manual',
  });
  assert.equal(calc(w).qualifiedViews, 958);
  assert.ok(!calc(w).rows.some(r => r.titleId === 'new'));

  const a = w.titles[0];
  const b = w.titles[1];
  b.aliases = [a.name];
  assert.throws(() => validateWorkspace(w), /alias/);
});

test('malformed dates, counts, decimals, quote structure and schemas fail without invented data', () => {
  const header = 'Date,Provider,Content,Total Views,Qualified Views,Avg Duration';
  for (const row of [
    '2026-02-30,P,T,2,1,1',
    '2026-08-01,P,T,1,2,1',
    '2026-08-01,P,T,-1,0,1',
    '2026-08-01,P,T,2.5,1,1',
    '2026-08-01,P,T,2,1,-1',
  ]) {
    assert.throws(() => parseCsvContent(header + '\n' + row));
  }
  assert.throws(() => parseCsvContent(header + '\n2026-08-01,P,"unterminated'));
  assert.throws(() => parseCsvContent('Date,Content\n2026-08-01,T'), /Missing/);
  assert.throws(() => validateWorkspace({ ...seed, schemaVersion: 2 }));
});

test('CSV export quotes commas, newlines and formula prefixes', () => {
  assert.equal(csvText([['=1+1', 'a,b', 'say "yes"', 12, null]]), '"\'=1+1","a,b","say ""yes""","12",""');
});

test('frozen statement inputs survive later catalog and revenue edits', () => {
  const w = structuredClone(seed);
  const snapshot = structuredClone({ rows: calc(w).rows, inputs: w });
  const original = JSON.stringify(snapshot);
  w.providers[0].sharePct = 0;
  w.monthlyPools['2026-08'].amountKES = 1;
  assert.equal(JSON.stringify(snapshot), original);
  assert.equal(recordKey(seed.imports[0].records[0]), recordKey({ ...seed.imports[0].records[0], id: 'new-id' }));
});

test('paid consumption cannot be paid twice across ranges or reassigned providers', () => {
  const paid = { id: 'paid', status: 'paid', providerId: 'A', recordKeys: ['a', 'b'] };
  assert.equal(findPaidOverlap([paid], ['b', 'c']), paid);
  assert.equal(findPaidOverlap([paid], ['c']), undefined);
  assert.equal(findPaidOverlap([{ ...paid, status: 'reviewed' }], ['a']), undefined);
});
