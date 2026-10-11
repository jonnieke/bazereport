import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSettlement, catalogWithDiscoveredTitles, checkImport, uniqueRecords, recordKey } from '../src/services/settlementEngine.ts';
import { canonicalJson } from '../src/services/canonicalJson.ts';
import { parseCsvContent } from '../src/services/csvParser.ts';
import { deleteProviderAccount, restoreProviderAccount } from '../src/services/providerLifecycle.ts';
import { buildPerformance } from '../src/services/performanceAnalytics.ts';
import { statementIsStale, validateWorkspace } from '../src/services/settlementValidation.ts';
import { reportingPeriod } from '../src/services/reportingPeriod.ts';
import { workbookRevenueMonths } from '../src/services/workbookHistory.ts';
import { selectWorkbookHistory } from '../src/services/workbookHistory.ts';
import { reviewedWorkbook, workbookReviewChoices, validateWorkbookReview } from '../src/services/workbookReviews.ts';
import { onboardOnfon } from '../src/services/onfonAccount.ts';
import { buildRevenueSummary, ONFON_ID } from '../src/services/revenueSummary.ts';
import { buildMonthlyCloseChecklist } from '../src/services/monthlyClose.ts';

test('Onfon requires manual ownership and separates 60% content earnings from company share without double counting',()=>{
  const w=fixture();const before=calculateSettlement(w,period);
  const next=onboardOnfon(w,'2026-10-11T00:00:00Z');validateWorkspace(next.workspace);
  assert.deepEqual(next.workspace.titles,w.titles);
  assert.equal(next.workspace.providers.find(p=>p.id===ONFON_ID).sharePct,60);
  assert.equal(calculateSettlement(next.workspace,period).unassigned.length,1);
  const history={providers:[],sections:[],summaryRows:[]};
  assert.equal(buildRevenueSummary(next.workspace,history,period.startDate,period.endDate).rows.find(r=>r.providerId===ONFON_ID).totalCents,null);
  // A user explicitly chooses Onfon for this fictional title.
  next.workspace.titles=catalogWithDiscoveredTitles(next.workspace).map(t=>t.name==='Example Beta'?{...t,providerId:ONFON_ID}:t);
  const after=calculateSettlement(next.workspace,period);
  assert.equal(after.rows.find(r=>r.providerId==='example-owner').payoutCents,before.rows.find(r=>r.providerId==='example-owner').payoutCents);
  assert.equal(after.rows.reduce((n,r)=>n+r.grossCents,0),10000);
  const summary=buildRevenueSummary(next.workspace,history,period.startDate,period.endDate);
  const company=summary.rows.find(r=>r.providerId===ONFON_ID);
  assert.equal(company.contentCents,2000);assert.equal(company.companyShareCents,4000);assert.equal(company.totalCents,6000);
  assert.equal(summary.rows.reduce((n,r)=>n+r.totalCents,0),10000);
  assert.deepEqual(next.workspace.statements,w.statements);assert.deepEqual(next.workspace.monthlyPools,w.monthlyPools);
  const incoming=structuredClone(next.workspace.imports[0]);incoming.id='new';incoming.sha256='b'.repeat(64);incoming.records=incoming.records.map(r=>({...r,date:'2026-10-01',content:'New unknown content'}));
  const future={...next.workspace,imports:[...next.workspace.imports,incoming]};
  assert.equal(catalogWithDiscoveredTitles(future).find(t=>t.name==='New unknown content').providerId,null);
  next.workspace.monthlyPools['2026-09'].amountKES=null;
  assert.equal(buildRevenueSummary(next.workspace,history,period.startDate,period.endDate).rows.find(r=>r.providerId===ONFON_ID).totalCents,null);
});

test('duration summaries use recorded Summary amounts and cut over to uploads only in September',()=>{
  const w=onboardOnfon(fixture(),'2026-10-11T00:00:00Z').workspace;
  const history={providers:[{id:'example-owner',name:'Example owner'}],sections:[],summaryRows:['2026-06','2026-07','2026-08'].map((month,i)=>({id:month,month,title:'Example title',providerId:'example-owner',grossCents:10000,ownerCents:6000,companyCents:4000,ownContent:false,poolCents:10000,dateNote:'',source:'Synthetic Summary'}))};
  const historical=buildRevenueSummary(w,history,'2026-06-01','2026-08-31','example-owner');
  assert.equal(historical.rows[0].companyShareCents,12000);assert.equal(historical.rows[0].totalCents,18000);assert.equal(historical.months.length,3);
  const mixed=buildRevenueSummary(w,history,'2026-08-01','2026-09-30','example-owner');
  assert.equal(mixed.rows[0].totalCents,10000);assert.deepEqual(mixed.months.map(r=>r.month),['2026-08','2026-09']);
  history.summaryConflicts=[{month:'2026-08',title:'Example title',providerIds:['example-owner'],sources:[]}];
  assert.equal(buildRevenueSummary(w,history,'2026-08-01','2026-08-31','example-owner').rows[0].totalCents,null);
});

test('historical Onfon actuals retain their recorded agreement instead of being rerated',()=>{
  const w=onboardOnfon(fixture(),'2026-10-11T00:00:00Z').workspace;
  const history={providers:[],sections:[],summaryRows:[{month:'2021-07',title:'Example historical owned title',providerId:ONFON_ID,grossCents:10000,ownerCents:0,companyCents:10000,ownContent:true,poolCents:10000,dateNote:''}]};
  const r=buildRevenueSummary(w,history,'2021-07-01','2021-07-31',ONFON_ID).rows[0];
  assert.equal(r.contentCents,10000);assert.equal(r.companyShareCents,0);assert.equal(r.totalCents,10000);
  assert.equal(w.providers.find(p=>p.id===ONFON_ID).sharePct,60);
});

test('workbook reviews persist with backups, preserve source money, and can be reversed',()=>{
  const section={id:'s1',month:'2026-07',originalDate:'2026-07-01',providerId:'a',provider:'Example owner',source:'Sheet!A1:H2',dateNote:'',controlViews:10,poolCents:10000,workbookTotal:null,duplicateSources:[],rows:[{title:'Example title',views:null,grossCents:1000,payoutCents:600,sharePct:60,source:'Sheet!A2:H2',issues:['Missing or invalid workbook views']}]};
  const history={sha256:'a'.repeat(64),sections:[section,{...structuredClone(section),id:'s2'}]};
  const original=structuredClone(history);
  const base={id:'review-1',sourceSha256:history.sha256,note:'Confirmed against fictional source report',at:'2026-10-11T00:00:00Z'};
  const count={...base,kind:'views',sectionId:'s1',rowIndex:0,views:10};
  const choice={...base,id:'review-2',kind:'section',groupKey:'2026-07/a',sectionId:'s1',dateMode:'interpreted'};
  const w=fixture();w.workbookReviews=[count,choice];validateWorkspace(w);
  const restored=JSON.parse(JSON.stringify(w));validateWorkspace(restored);
  const selection={startDate:'2026-07-01',endDate:'2026-07-31',providerId:'',dateMode:'interpreted'};
  const choices=workbookReviewChoices(history,restored.workbookReviews,'interpreted');
  const r=selectWorkbookHistory(reviewedWorkbook(history,restored.workbookReviews),selection,choices);
  assert.equal(r.views,10);assert.equal(r.grossCents,1000);assert.equal(r.payoutCents,600);
  assert.deepEqual(history,original);
  assert.deepEqual(workbookReviewChoices(history,[choice],'stored'),{});
  assert.deepEqual(workbookReviewChoices({...history,sha256:'b'.repeat(64)},[choice],'interpreted'),{});
  assert.equal(reviewedWorkbook({...history,sha256:'b'.repeat(64)},[count]).sections[0].rows[0].views,null);
  assert.equal(reviewedWorkbook(history,[count,{...count,id:'review-3',views:null}]).sections[0].rows[0].views,null);
  assert.deepEqual(workbookReviewChoices(history,[choice,{...choice,id:'review-4',sectionId:null}],'interpreted'),{});
  const zero=reviewedWorkbook(history,[{...count,views:0}]);assert.equal(zero.sections[0].rows[0].views,0);
  for(const views of [-1,1.2,Number.MAX_SAFE_INTEGER+1,'10'])assert.throws(()=>validateWorkbookReview({...count,views}));
  assert.throws(()=>validateWorkbookReview({...count,note:' '}));
  w.workbookReviews.push(count);assert.throws(()=>validateWorkspace(w),/Duplicate workbook review/);
});

test('historical monthly revenue counts repeated global pools once and flags disagreement',()=>{
  const history={sections:[
    {month:'2026-06',originalDate:'2026-06-01',providerId:'a',poolCents:10000},
    {month:'2026-06',originalDate:'2026-06-01',providerId:'b',poolCents:10000},
    {month:'2026-07',originalDate:'2026-07-01',providerId:'a',poolCents:20000},
    {month:'2026-07',originalDate:'2026-07-01',providerId:'b',poolCents:30000},
  ]};
  assert.deepEqual(workbookRevenueMonths(history,{startDate:'2026-06-01',endDate:'2026-07-31',providerId:'a',dateMode:'interpreted'}),[
    {month:'2026-06',poolCents:10000,conflict:false},
    {month:'2026-07',poolCents:null,conflict:true},
  ]);
});

test('actuals cutover keeps historical CSVs out of the new-workflow allocation',()=>{
  const june=reportingPeriod('2026-06-01','2026-06-30');
  assert.equal(june.history,true); assert.equal(june.uploads,false);
  assert.equal(reportingPeriod('2026-08-31','2026-08-31').uploads,false);
  const september=reportingPeriod('2026-09-01','2026-09-30');
  assert.equal(september.history,false); assert.equal(september.uploads,true);
  const mixed=reportingPeriod('2021-07-01','2026-09-30');
  assert.equal(mixed.historyEnd,'2026-08-31');
  const result=calculateSettlement(fixture(),{...period,startDate:mixed.uploadsStart});
  assert.deepEqual(result.months.map(m=>m.month),['2026-09']);
  assert.equal(result.qualifiedViews,3);
  const unknown=fixture(); unknown.monthlyPools={};
  assert.equal(calculateSettlement(unknown,{...period,startDate:mixed.uploadsStart}).rows[0].payoutCents,null);
  assert.equal(reportingPeriod('2026-09-30','2026-06-01').history,false);
  assert.equal(reportingPeriod('','').uploadsStart,'2026-09-01');
});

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
test('blank qualified views and positive pools without qualified views cannot silently allocate money',()=>{
  assert.throws(()=>parseCsvContent('Date,Provider,Content,Total Views,Qualified Views\n2026-09-01,Example distribution,Example Alpha,10,'),/Total Views and Qualified Views are required/);
  const workspace=fixture();
  workspace.imports[0].records=workspace.imports[0].records.map(r=>r.date>='2026-09-01'?{...r,qualifiedViews:0,belowThreshold:r.totalViews}:r);
  const result=calculateSettlement(workspace,period);
  assert.equal(result.months[0].reconciliationIssue,'positive-pool-without-qualified-views');
  assert.equal(result.rows.every(r=>r.grossCents===null),true);
});
test('monthly close checklist only closes a month after reports, revenue, ownership, statements and payments are complete',()=>{
  const workspace=fixture();
  const close=buildMonthlyCloseChecklist(workspace,calculateSettlement(workspace,{startDate:'',endDate:'',providerId:'',query:''}).months).find(item=>item.month==='2026-09');
  assert.equal(close.complete,2);
  assert.equal(close.items.find(item=>item.step==='imports').complete,true);
  assert.equal(close.items.find(item=>item.step==='revenues').complete,true);
  assert.equal(close.items.find(item=>item.step==='reconcile').complete,false);
  assert.equal(close.items.find(item=>item.step==='statements').complete,false);
  assert.equal(close.items.find(item=>item.step==='payment').complete,false);
});
test('reviewed statements become stale when calculation inputs change',()=>{
  const workspace=fixture(); const selected={...period,providerId:'example-owner'}; const result=calculateSettlement(workspace,selected); const rows=result.visibleRows;
  const statement={id:'stale-test',createdAt:'2026-10-01T00:00:00Z',providerId:'example-owner',provider:'Example owner',startDate:selected.startDate,endDate:selected.endDate,rows,monthly:result.months,sourceNames:['synthetic.csv'],recordKeys:result.records.filter(r=>r.content==='Example Alpha'&&r.date>='2026-09-01').map(recordKey),inputDigest:'synthetic',inputs:{reports:structuredClone(workspace.imports),providers:structuredClone(workspace.providers),titles:structuredClone(catalogWithDiscoveredTitles(workspace)),monthlyPools:structuredClone(workspace.monthlyPools)},grossCents:rows.reduce((n,r)=>n+(r.grossCents??0),0),payoutCents:rows.reduce((n,r)=>n+(r.payoutCents??0),0),status:'reviewed',paymentReference:'',paidAt:null};
  workspace.titles=catalogWithDiscoveredTitles(workspace); workspace.statements=[statement]; validateWorkspace(workspace);
  assert.equal(statementIsStale(statement,workspace),false);
  workspace.monthlyPools['2026-09'].amountKES=101;
  assert.equal(statementIsStale(statement,workspace),true);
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
