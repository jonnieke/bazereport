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

import { readFileSync } from 'node:fs';
import {
  PLATFORM_FEATURES,
  ONBOARDING_TOUR_STEPS,
  PAGE_GUIDES,
  searchPlatformFeatures,
  answerAssistantQuery,
} from '../src/services/platformAssistant.ts';

const seed = JSON.parse(readFileSync(new URL('../src/data/settlementSeed.json', import.meta.url), 'utf8'));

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

