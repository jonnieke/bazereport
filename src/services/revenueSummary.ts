import type { SettlementWorkspace } from '../types/settlement';
import type { WorkbookHistory } from './workbookHistory';
import { calculateSettlement, titleKey } from './settlementEngine.ts';
import { reportingPeriod } from './reportingPeriod.ts';

export const ONFON_ID = 'provider-onfonmedia';
export const isOnfon = (p: {id:string;name:string}) => p.id === ONFON_ID || ['onfon','onfonmedia'].includes(titleKey(p.name));
export interface RevenueSummaryRow { providerId:string;provider:string;month:string;grossCents:number|null;companyShareCents:number|null;contentCents:number|null;totalCents:number|null;source:string;issues:string[] }
const plus=(a:number|null,b:number|null)=>a===null||b===null?null:a+b;
export function buildRevenueSummary(w: SettlementWorkspace, history: WorkbookHistory, startDate:string, endDate:string, providerId='') {
  const period=reportingPeriod(startDate,endDate);
  const company=w.providers.find(p=>!p.deletedAt&&isOnfon(p));
  const companyId=company?.id??ONFON_ID;
  const names=new Map([...history.providers.map(p=>[p.id,p.name] as const),...w.providers.map(p=>[p.id,p.name] as const),[companyId,'Onfon Media'] as const]);
  const monthly=new Map<string,RevenueSummaryRow>();
  const included=(month:string)=> (!startDate||`${month}-31`>=startDate)&&(!endDate||`${month}-01`<=endDate);
  function add(id:string,month:string,gross:number|null,content:number|null,share:number|null,source:string,issues:string[]=[]) {
    const k=`${id}/${month}`;
    const a=monthly.get(k)??{providerId:id,provider:names.get(id)??id,month,grossCents:0,contentCents:0,companyShareCents:0,totalCents:0,source,issues:[]};
    a.grossCents=plus(a.grossCents,gross);a.contentCents=plus(a.contentCents,content);a.companyShareCents=plus(a.companyShareCents,share);
    // A provider's total is their payable content earnings. The Onfon row combines
    // all retained company share with earnings from content it owns.
    a.totalCents=id===companyId?plus(a.contentCents,a.companyShareCents):a.contentCents;a.issues=[...new Set([...a.issues,...issues])];monthly.set(k,a);
  }
  const sourceRows=(history.summaryRows??[]).filter(r=>period.history&&r.month<='2026-08'&&included(r.month));
  for(const r of sourceRows) {
    const issues=r.grossCents===null||r.ownerCents===null||r.companyCents===null?['Some source amounts are unavailable']:[];
    if(r.dateNote)issues.push(r.dateNote);
    if(r.ownContent) add(companyId,r.month,r.grossCents,r.grossCents,0,'Workbook Summary actuals',issues);
    else {
      add(companyId,r.month,0,0,r.companyCents,'Workbook Summary actuals',issues);
      if(r.providerId) add(r.providerId,r.month,r.grossCents,r.ownerCents,r.companyCents,'Workbook Summary actuals',issues);
    }
  }
  for(const c of history.summaryConflicts??[]) if(period.history&&c.month<='2026-08'&&included(c.month)) {
    const issue=`Conflicting Summary allocations for ${c.title}`;
    add(companyId,c.month,null,null,null,'Workbook Summary actuals',[issue]);
    for(const id of c.providerIds)if(id&&id!==ONFON_ID)add(id,c.month,null,null,0,'Workbook Summary actuals',[issue]);
  }
  const uploads=calculateSettlement(w,{startDate:period.uploadsStart,endDate,providerId:'',query:''});
  if(period.uploads)for(const allocation of uploads.months) {
    const month=allocation.month;
    // Calculate once per month; provider filters never change the global rate.
    {
      const from=period.uploadsStart>`${month}-01`?period.uploadsStart:`${month}-01`;
      const to=endDate&&endDate<`${month}-31`?endDate:`${month}-31`;
      const monthlyRows=calculateSettlement(w,{startDate:from,endDate:to,providerId:'',query:''}).rows;
      for(const m of monthlyRows) {
      const issues=m.grossCents===null?['Revenue pending']:[];
      if(m.providerId===companyId) add(companyId,month,m.grossCents,m.payoutCents,m.grossCents===null||m.payoutCents===null?null:m.grossCents-m.payoutCents,'Uploaded qualified views',issues);
      else {
        if(m.providerId)add(m.providerId,month,m.grossCents,m.payoutCents,m.grossCents===null||m.payoutCents===null?null:m.grossCents-m.payoutCents,'Uploaded qualified views',issues);
        add(companyId,month,0,0,m.grossCents===null||m.payoutCents===null?null:m.grossCents-m.payoutCents,'Uploaded qualified views',!m.providerId?['Unassigned content needs an owner']:issues);
      }
      }
    }
  }
  const months=[...monthly.values()].filter(r=>!providerId||r.providerId===providerId).sort((a,b)=>a.month.localeCompare(b.month)||a.provider.localeCompare(b.provider));
  const totals=new Map<string,RevenueSummaryRow>();
  for(const m of months) {
    const t=totals.get(m.providerId)??{...m,month:'Selected period',grossCents:0,contentCents:0,companyShareCents:0,totalCents:0,source:'',issues:[]};
    for(const field of ['grossCents','contentCents','companyShareCents','totalCents'] as const)t[field]=plus(t[field],m[field]);
    t.issues=[...new Set([...t.issues,...m.issues])];t.source=[...new Set([t.source,m.source].filter(Boolean))].join(' + ');totals.set(m.providerId,t);
  }
  const coverage=[...new Set(sourceRows.map(r=>r.month))];
  const warnings:string[]=[];
  if(period.history&&!history.summaryRows)warnings.push('Historical revenue summaries have not been imported yet.');
  for(const month of coverage) {
    const rows=sourceRows.filter(r=>r.month===month);const pools=[...new Set(rows.map(r=>r.poolCents))];
    if(pools.length===1&&pools[0]!==null&&rows.every(r=>r.grossCents!==null)) {
      const difference=pools[0]-rows.reduce((n,r)=>n+(r.grossCents??0),0);
      if(Math.abs(difference)>rows.length)warnings.push(`${month}: Summary title allocations differ from the global pool by KES ${(difference/100).toFixed(2)}. No difference is added to Onfon or any provider.`);
    }
  }
  return {rows:[...totals.values()].sort((a,b)=>a.provider.localeCompare(b.provider)),months,warnings};
}
