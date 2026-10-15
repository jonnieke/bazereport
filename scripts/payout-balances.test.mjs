import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaymentRows,
  buildProviderBalances,
  outstandingForRow,
  PAYOUT_THRESHOLD_CENTS,
  PAYOUT_START_MONTH,
} from '../src/services/payoutBalances.ts';

const row = (month, providerId, dueCents, paid) => ({
  month,
  providerId,
  provider: providerId.toUpperCase(),
  dueCents,
  paid: paid ? { month, providerId, amountCents: paid, paidAt: '2026-10-01', reference: 'M-PESA' } : undefined,
});

test('defaults: KES 1,000 minimum, accumulating from January 2026', () => {
  assert.equal(PAYOUT_THRESHOLD_CENTS, 100000);
  assert.equal(PAYOUT_START_MONTH, '2026-01');
});

test('small monthly amounts accumulate until the cumulative total reaches the threshold', () => {
  const rows = [row('2026-01', 'a', 30000), row('2026-02', 'a', 40000), row('2026-03', 'a', 29999)];
  const [balance] = buildProviderBalances(rows);
  assert.equal(balance.outstandingCents, 99999);
  assert.equal(balance.status, 'carry-forward');

  const [next] = buildProviderBalances([...rows, row('2026-04', 'a', 1)]);
  assert.equal(next.outstandingCents, 100000);
  assert.equal(next.status, 'payable', 'exactly KES 1,000 is payable');
  assert.deepEqual(next.unpaidMonths.map(m => m.month), ['2026-01', '2026-02', '2026-03', '2026-04']);
});

test('paid months leave the balance; unpaid months back to January still count', () => {
  const rows = [
    row('2026-01', 'a', 60000, 60000),
    row('2026-02', 'a', 70000),
    row('2026-03', 'a', 50000),
    row('2025-12', 'a', 999999), // before the start month: ignored
  ];
  const [balance] = buildProviderBalances(rows);
  assert.equal(balance.outstandingCents, 120000);
  assert.equal(balance.paidCents, 60000);
  assert.equal(balance.status, 'payable');
});

test('a short payment leaves the remainder owed; a full payment settles the provider', () => {
  assert.equal(outstandingForRow(row('2026-01', 'a', 50000, 20000)), 30000);
  assert.equal(outstandingForRow(row('2026-01', 'a', 50000, 70000)), 0);
  const [balance] = buildProviderBalances([row('2026-01', 'a', 50000, 50000)]);
  assert.equal(balance.status, 'settled');
  assert.equal(balance.outstandingCents, 0);
});

test('unavailable months never count as zero and are flagged', () => {
  const rows = [row('2026-01', 'a', 150000), row('2026-02', 'a', null)];
  const [balance] = buildProviderBalances(rows);
  assert.equal(balance.outstandingCents, 150000);
  assert.deepEqual(balance.unavailableMonths, ['2026-02']);
  assert.equal(outstandingForRow(row('2026-02', 'a', null)), null);
  assert.equal(outstandingForRow(row('2026-02', 'a', null, 500)), 0);
});

test('providers are independent, sorted by amount owed, and the threshold is configurable', () => {
  const rows = [row('2026-01', 'a', 20000), row('2026-01', 'b', 500000), row('2026-01', 'c', 0)];
  const balances = buildProviderBalances(rows);
  assert.deepEqual(balances.map(b => [b.providerId, b.status]), [
    ['b', 'payable'],
    ['a', 'carry-forward'],
    ['c', 'settled'],
  ]);
  const custom = buildProviderBalances(rows, { thresholdCents: 10000 });
  assert.equal(custom.find(b => b.providerId === 'a').status, 'payable');
});

test('title assignment spreads back to history months in buildPaymentRows', () => {
  const workspace = {
    providers: [{ id: 'p1', name: 'Provider One', sharePct: 60 }],
    titles: [{ id: 't1', name: 'My Series', providerId: 'p1', sharePct: 60, aliases: [] }],
    imports: [],
    monthlyPools: {},
    payouts: {},
  };
  const history = {
    providers: [],
    summaryRows: [
      { month: '2026-01', title: 'My Series', providerId: null, grossCents: 10000, ownerCents: 6000 },
      { month: '2026-02', title: 'My Series', providerId: null, grossCents: 20000, ownerCents: 12000 },
    ],
    summaryConflicts: [],
  };
  const rows = buildPaymentRows(workspace, history);
  assert.equal(rows.length, 2);
  const jan = rows.find(r => r.month === '2026-01');
  const feb = rows.find(r => r.month === '2026-02');
  assert.equal(jan?.providerId, 'p1');
  assert.equal(jan?.dueCents, 6000);
  assert.equal(feb?.providerId, 'p1');
  assert.equal(feb?.dueCents, 12000);

  const [balance] = buildProviderBalances(rows);
  assert.equal(balance.providerId, 'p1');
  assert.equal(balance.outstandingCents, 18000);
});

