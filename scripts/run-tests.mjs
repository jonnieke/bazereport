import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const tests = ['scripts/core.test.mjs', 'scripts/utils.test.mjs', 'scripts/payout-balances.test.mjs'];
if (existsSync('src/data/settlementSeed.json') && existsSync('src/data/workbookHistory.json')) {
  tests.push('scripts/settlement.test.mjs', 'scripts/workbook-history.test.mjs', 'scripts/provider-lifecycle.test.mjs', 'scripts/performance-analytics.test.mjs');
} else {
  console.log('Private source fixtures are absent: running synthetic tests only. Original-report regression tests require local fixtures.');
}
const result = spawnSync(process.execPath, ['--import', 'tsx', '--test', ...tests], { stdio: 'inherit' });
process.exit(result.status ?? 1);
