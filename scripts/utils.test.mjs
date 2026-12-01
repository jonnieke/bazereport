import test from 'node:test';
import assert from 'node:assert/strict';
import { getMonthLastDay, getMonthDateRange, formatDisplayMonth, isValidMonthKey, isValidIsoDate } from '../src/utils/dateUtils.ts';
import { formatMoney, money, centsToDecimal, formatCount, formatPercent } from '../src/utils/formatters.ts';
import { escapeCsvCell, generateCsvText } from '../src/utils/csv.ts';

test('dateUtils calculates correct month boundaries and validates ISO dates', () => {
  // 31-day months
  assert.equal(getMonthLastDay('2026-01'), '2026-01-31');
  assert.equal(getMonthLastDay('2026-08'), '2026-08-31');

  // 30-day months
  assert.equal(getMonthLastDay('2026-09'), '2026-09-30');
  assert.equal(getMonthLastDay('2026-11'), '2026-11-30');

  // February leap year vs non-leap year
  assert.equal(getMonthLastDay('2024-02'), '2024-02-29'); // Leap year
  assert.equal(getMonthLastDay('2026-02'), '2026-02-28'); // Non-leap year

  // Date ranges
  assert.deepEqual(getMonthDateRange('2026-09'), { startDate: '2026-09-01', endDate: '2026-09-30' });

  // Display month formatting
  assert.equal(formatDisplayMonth('2026-09'), 'September 2026');
  assert.equal(formatDisplayMonth('2021-07'), 'July 2021');

  // Month key validation
  assert.equal(isValidMonthKey('2026-09'), true);
  assert.equal(isValidMonthKey('2026-12'), true);
  assert.equal(isValidMonthKey('2026-00'), false);
  assert.equal(isValidMonthKey('2026-13'), false);
  assert.equal(isValidMonthKey('invalid'), false);
  assert.equal(isValidMonthKey(null), false);

  // ISO date validation
  assert.equal(isValidIsoDate('2026-09-01'), true);
  assert.equal(isValidIsoDate('2024-02-29'), true);
  assert.equal(isValidIsoDate('2026-02-29'), false); // invalid non-leap Feb 29
  assert.equal(isValidIsoDate('2026-04-31'), false); // invalid April 31
  assert.equal(isValidIsoDate('not-a-date'), false);
});

test('formatters handle currency, cents, counts and percentage conversions safely', () => {
  // Format money (cents)
  assert.ok(formatMoney(123450).includes('1,234.50'));
  assert.ok(formatMoney(0).includes('0.00'));
  assert.equal(formatMoney(null), 'Pending revenue');
  assert.equal(formatMoney(null, 'unavailable'), 'Unavailable in workbook');
  assert.equal(formatMoney(null, 'dash'), '—');

  // Money (integer cents)
  assert.ok(money(123456).includes('1,234.56'));
  assert.equal(money(null), 'Pending revenue');

  // Cents to decimal
  assert.equal(centsToDecimal(123456), 1234.56);
  assert.equal(centsToDecimal(0), 0);
  assert.equal(centsToDecimal(null), null);
  assert.equal(centsToDecimal(undefined), null);

  // Format count
  assert.equal(formatCount(1234567), '1,234,567');
  assert.equal(formatCount(0), '0');

  // Format percent
  assert.equal(formatPercent(60), '60.0%');
  assert.equal(formatPercent(55.555), '55.6%');
  assert.equal(formatPercent(null), '—');
});

test('csv generator protects against formula injection and escapes special characters', () => {
  // Always quotes cells according to RFC 4180
  assert.equal(escapeCsvCell('hello world'), '"hello world"');
  assert.equal(escapeCsvCell('hello, world'), '"hello, world"');
  assert.equal(escapeCsvCell('hello "world"'), '"hello ""world"""');
  assert.equal(escapeCsvCell('line 1\nline 2'), '"line 1\nline 2"');

  // Formula injection defense (=, +, -, @ prefix)
  assert.equal(escapeCsvCell('=SUM(A1:A10)'), '"\'=SUM(A1:A10)"');
  assert.equal(escapeCsvCell('+cmd|...'), '"\'+cmd|..."');
  assert.equal(escapeCsvCell('-calc'), '"\'-calc"');
  assert.equal(escapeCsvCell('@exec'), '"\'@exec"');
  // Numbers with negative sign are NOT treated as formulas
  assert.equal(escapeCsvCell(-50), '"-50"');

  // Full CSV generation
  const rows = [
    ['Header 1', 'Header 2', 'Header 3'],
    ['Simple', 'With, comma', 100],
    ['=Formula', null, true],
  ];
  const csv = generateCsvText(rows);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], '"Header 1","Header 2","Header 3"');
  assert.equal(lines[1], '"Simple","With, comma","100"');
  assert.equal(lines[2], '"\'=Formula","","true"');
});

import { existsSync, readFileSync } from 'node:fs';
import {
  PLATFORM_FEATURES,
  ONBOARDING_TOUR_STEPS,
  PAGE_GUIDES,
  searchPlatformFeatures,
  answerAssistantQuery,
} from '../src/services/platformAssistant.ts';

const seedUrl = new URL('../src/data/settlementSeed.json', import.meta.url);
const seed = existsSync(seedUrl)
  ? JSON.parse(readFileSync(seedUrl, 'utf8'))
  : {
      schemaVersion: 1,
      providers: [
        { id: 'prov-1', name: 'Alpha Studios', sharePct: 60, email: '', paymentDetails: '' },
        { id: 'prov-2', name: 'Beta Films', sharePct: 70, email: '', paymentDetails: '' },
      ],
      titles: [
        { id: 't-1', name: 'City Nights', providerId: 'prov-1', aliases: [], sharePct: null, source: 'Synthetic' },
        { id: 't-2', name: 'Coastline', providerId: 'prov-2', aliases: [], sharePct: null, source: 'Synthetic' },
        { id: 't-3', name: 'Mystery Clip', providerId: null, aliases: [], sharePct: null, source: 'Synthetic' },
      ],
      imports: [
        {
          id: 'imp-1',
          name: 'synthetic-2026-09.csv',
          sha256: 'a'.repeat(64),
          importedAt: '2026-10-01T00:00:00Z',
          startDate: '2026-09-01',
          endDate: '2026-09-30',
          records: [
            {
              id: 'r1',
              date: '2026-09-01',
              provider: 'Baze',
              type: 'movie',
              content: 'City Nights',
              payType: 'Paid',
              episodeTitle: 'Full Episode',
              totalViews: 100,
              qualifiedViews: 85,
              belowThreshold: 15,
              avgDuration: 420,
              maxDuration: 900,
              engagementRate: 85,
            },
            {
              id: 'r2',
              date: '2026-09-02',
              provider: 'Baze',
              type: 'series',
              content: 'Coastline',
              payType: 'Paid',
              episodeTitle: 'Episode 1',
              totalViews: 50,
              qualifiedViews: 40,
              belowThreshold: 10,
              avgDuration: 300,
              maxDuration: 600,
              engagementRate: 80,
            },
            {
              id: 'r3',
              date: '2026-09-03',
              provider: 'Baze',
              type: 'short',
              content: 'Mystery Clip',
              payType: 'Free',
              episodeTitle: 'Clip',
              totalViews: 20,
              qualifiedViews: 10,
              belowThreshold: 10,
              avgDuration: 25,
              maxDuration: 45,
              engagementRate: 50,
            },
          ],
        },
      ],
      monthlyPools: {
        '2026-09': { amountKES: 50000, controlViews: 135, complete: true, note: 'Synthetic' },
      },
      events: [],
      statements: [],
    };

test('platformAssistant covers all 13 workspace tabs, tour steps, feature search, and context-aware answers', () => {
  const allTabs = [
    'overview',
    'imports',
    'revenues',
    'reconcile',
    'reports',
    'statements',
    'payments',
    'close',
    'analytics',
    'summaries',
    'history',
    'catalog',
    'access',
  ];

  // Every tab has a page guide and a feature entry
  for (const tab of allTabs) {
    assert.ok(PAGE_GUIDES[tab], `Missing page guide for ${tab}`);
    assert.ok(PLATFORM_FEATURES.some(f => f.tab === tab), `Missing feature entry for ${tab}`);
  }

  assert.equal(ONBOARDING_TOUR_STEPS.length, 8);

  // Feature search finds relevant tabs
  const paymentMatches = searchPlatformFeatures('1000 threshold unpaid');
  assert.equal(paymentMatches[0].tab, 'payments');

  const formatMatches = searchPlatformFeatures('movies series shorts');
  assert.equal(formatMatches[0].tab, 'analytics');

  // Context-aware Q&A returns live workspace stats and navigation actions
  const welcomeReply = answerAssistantQuery('how do i start as a first time user', seed, 'overview');
  assert.ok(welcomeReply.actions.some(a => a.startTour));

  const thresholdReply = answerAssistantQuery('how does the 1000 threshold work?', seed, 'overview');
  assert.ok(thresholdReply.actions.some(a => a.tab === 'payments'));

  const reconcileReply = answerAssistantQuery('how many unassigned titles?', seed, 'overview');
  assert.ok(reconcileReply.actions.some(a => a.tab === 'reconcile'));

  const analyticsReply = answerAssistantQuery('compare movies vs series vs shorts', seed, 'overview');
  assert.ok(analyticsReply.actions.some(a => a.tab === 'analytics'));

  const topReply = answerAssistantQuery('who are the top performing providers & titles?', seed, 'overview');
  assert.ok(topReply.headline.includes('Top Performing'));

  const historyReply = answerAssistantQuery('tell me about workbook actuals and history', seed, 'overview');
  assert.ok(!JSON.stringify(historyReply).includes('73,205.44'));
});

import assistantHandler from '../api/assistant.js';

function mockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    end() { return this; },
  };
  return res;
}

test('assistant API handler rejects disallowed CORS origins and unauthenticated requests', async () => {
  const origUrl = process.env.SUPABASE_URL;
  const origKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  const origViteUrl = process.env.VITE_SUPABASE_URL;
  const origViteKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

  try {
    // Disallowed origin -> 403
    const corsRes = mockRes();
    await assistantHandler({ method: 'POST', headers: { origin: 'https://evil.example.com' }, body: {} }, corsRes);
    assert.equal(corsRes.statusCode, 403);

    // Missing Supabase server config -> 503 fail-closed
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_PUBLISHABLE_KEY;
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    const unconfiguredRes = mockRes();
    await assistantHandler({ method: 'POST', headers: { origin: 'https://bazereport.app' }, body: { prompt: 'hi' } }, unconfiguredRes);
    assert.equal(unconfiguredRes.statusCode, 503);

    // Configured Supabase env without Authorization header -> 401
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_PUBLISHABLE_KEY = 'anon-key';
    const unauthRes = mockRes();
    await assistantHandler({ method: 'POST', headers: { origin: 'https://bazereport.app' }, body: { prompt: 'hi' } }, unauthRes);
    assert.equal(unauthRes.statusCode, 401);
  } finally {
    if (origUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = origUrl;
    if (origKey === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY; else process.env.SUPABASE_PUBLISHABLE_KEY = origKey;
    if (origViteUrl === undefined) delete process.env.VITE_SUPABASE_URL; else process.env.VITE_SUPABASE_URL = origViteUrl;
    if (origViteKey === undefined) delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY; else process.env.VITE_SUPABASE_PUBLISHABLE_KEY = origViteKey;
  }
});

