import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSettlement, checkImport, uniqueRecords, recordKey } from '../src/services/settlementEngine.ts';
import { canonicalJson } from '../src/services/canonicalJson.ts';
import { parseCsvContent } from '../src/services/csvParser.ts';
import { deleteProviderAccount, restoreProviderAccount } from '../src/services/providerLifecycle.ts';
import { buildPerformance } from '../src/services/performanceAnalytics.ts';
import { validateWorkspace } from '../src/services/settlementValidation.ts';

// Fictional fixtures: no provider records, source titles or actual revenues.
function fixture() {
  const records = parseCsvContent('Date,Provider,Content,Total Views,Qualified Views,Avg Duration\n2026-08-01,Example distribution,Example Alpha,2,1,12\n2026-09-01,Example distribution,Example Alpha,4,2,12\n2026-09-02,Example distribution,Example Beta,2,1,12');
  return {
    schemaVersion: 1,
    providers: [{id:'example-owner',name:'Example owner',sharePct:60,email:'',paymentDetails:''}],
    titles: [{id:'example-alpha',name:'Example Alpha',providerId:'example-owner',aliases:[],sharePct:null,source:'Synthetic test'}],
    imports: [{id:'example-report',name:'synthetic.csv',sha256:'a'.repeat(64),importedAt:'2026-10-01T00:00:00.000Z',startDate:'2026-08-01',endDate:'2026-09-02',records}],
    monthlyPools: {'2026-09':{amountKES:100,complete:true,controlViews:null,note:'Synthetic test'}}, events:[],statements:[],
  };
}
const period={startDate:'2026-09-01',endDate:'2026-09-30',providerId:'',query:''};
test('saved statements validate after jsonb key reordering while rejecting altered amounts',()=>{
  const workspace=fixture();
  const selected={...period,providerId:'example-owner'};
  const result=calculateSettlement(workspace,selected);
  const rows=result.visibleRows;
  workspace.statements.push({id:'synthetic-statement',createdAt:'2026-10-01T00:00:00Z',providerId:'example-owner',provider:'Example owner',startDate:selected.startDate,endDate:selected.endDate,rows,monthly:result.months,sourceNames:['synthetic.csv'],recordKeys:result.records.filter(r=>r.date>=selected.startDate&&r.date<=selected.endDate&&r.content==='Example Alpha').map(recordKey),inputDigest:'synthetic-digest',inputs:{reports:structuredClone(workspace.imports),providers:structuredClone(workspace.providers),titles:structuredClone(result.catalog),monthlyPools:structuredClone(workspace.monthlyPools)},grossCents:rows.reduce((n,r)=>n+r.grossCents,0),payoutCents:rows.reduce((n,r)=>n+r.payoutCents,0),status:'reviewed',paymentReference:'',paidAt:null});
  validateWorkspace(workspace);
  const reordered=JSON.parse(canonicalJson(workspace));
  validateWorkspace(reordered);
  assert.equal(canonicalJson(workspace),canonicalJson(reordered));
  reordered.statements[0].rows[0].payoutCents++;
  assert.throws(()=>validateWorkspace(reordered),/does not reconcile/);
});
test('global monthly allocation includes unassigned content and is unchanged by provider filtering',()=>{
  const workspace=fixture();validateWorkspace(workspace);
  const all=calculateSettlement(workspace,period);
  assert.equal(all.rows.reduce((n,r)=>n+r.grossCents,0),10000);
  assert.equal(all.qualifiedViews,3); assert.equal(all.unassigned.length,1);
  const scoped=calculateSettlement(workspace,{...period,providerId:'example-owner'});
  assert.deepEqual(scoped.visibleRows,all.rows.filter(r=>r.providerId==='example-owner'));
  assert.equal(all.rows.find(r=>r.providerId)?.payoutCents,4000);
});
test('duplicate reports deduplicate and conflicting source totals require reconciliation',()=>{
  const workspace=fixture();const duplicate=structuredClone(workspace.imports[0]);duplicate.id='duplicate';duplicate.sha256='b'.repeat(64);
  assert.equal(checkImport(workspace,duplicate).duplicateRows,3);
  assert.equal(uniqueRecords([...workspace.imports,duplicate]).length,3);
  duplicate.records[0].totalViews++;
  assert.equal(checkImport(workspace,duplicate).conflicts.length,1);
  assert.throws(()=>uniqueRecords([...workspace.imports,duplicate]),/Conflicting/);
});
test('provider removal holds allocations, recovery restores ownership, and analytics work without revenue',()=>{
  const workspace=fixture();const removed=deleteProviderAccount(workspace,'example-owner','2026-10-01T00:00:00.000Z');
  assert.equal(calculateSettlement(removed,period).unassigned.length,2);
  assert.equal(restoreProviderAccount(removed,'example-owner').titles[0].providerId,'example-owner');
  workspace.monthlyPools={};const performance=buildPerformance(workspace,period.startDate,period.endDate);
  assert.equal(performance.current.qualified,3);assert.equal(performance.previous.qualified,1);
  assert.ok(calculateSettlement(workspace,period).rows.every(r=>r.grossCents===null));
});
