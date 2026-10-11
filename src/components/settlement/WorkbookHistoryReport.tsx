import { useEffect, useMemo, useState } from 'react';
import historyData from '../../data/emptyHistory.json';
import { selectWorkbookHistory, workbookRevenueMonths, type WorkbookHistory } from '../../services/workbookHistory';
import { csvText, money } from '../../services/settlementEngine';
import { downloadFile } from '../../services/settlementExports';
import { DownloadButton, Empty, Panel } from './WorkspaceUI';
import { supabase, workspaceId } from '../../services/cloudClient';
const amount=(cents:number|null)=>cents===null?'Unavailable in workbook':money(cents);
export default function WorkbookHistoryReport({startDate,endDate,providerId}:{startDate:string;endDate:string;providerId:string}) {
  const [history,setHistory]=useState(historyData as WorkbookHistory);
  const [historyStatus,setHistoryStatus]=useState(__BAZE_CLOUD__?'Loading protected workbook history…':'');
  useEffect(()=>{
    if (!__BAZE_CLOUD__ || !supabase) return;
    let active=true;
    Promise.resolve(supabase.from('baze_workbook_history').select('payload').eq('workspace_id',workspaceId).single()).then(({data,error})=>{
      if(!active)return;
      if(error || !data?.payload || !Array.isArray(data.payload.sections))setHistoryStatus('Workbook history is unavailable or has not been migrated. Contact the workspace administrator.');
      else {setHistory(data.payload as WorkbookHistory);setHistoryStatus('');}
    }).catch(()=>{if(active)setHistoryStatus('Workbook history could not be loaded. Please reload to retry.');});
    return()=>{active=false;};
  },[]);
  const [dateMode,setDateMode]=useState<'interpreted'|'stored'>('interpreted');
  const [choices,setChoices]=useState<Record<string,string>>({});
  const [query,setQuery]=useState(''); const [page,setPage]=useState(1);
  const result=useMemo(()=>selectWorkbookHistory(history,{startDate,endDate,providerId,dateMode},choices),[history,startDate,endDate,providerId,dateMode,choices]);
  const revenueMonths=useMemo(()=>workbookRevenueMonths(history,{startDate,endDate,providerId:'',dateMode}),[history,startDate,endDate,dateMode]);
  const filtered=result.rows.filter(r=>`${r.title} ${r.provider}`.toLowerCase().includes(query.toLowerCase()));
  const pageCount=Math.max(1,Math.ceil(filtered.length/100)); const currentPage=Math.min(page,pageCount);
  const rows=filtered.slice((currentPage-1)*100,currentPage*100);
  const unresolved=result.conflicts.filter(g=>!g.sections.some(s=>s.id===choices[g.key]));
  function exportReport(){downloadFile(`baze-workbook-history-${startDate}-${endDate}.csv`,csvText([
    ['Source type','Month','Original date','Provider','Title','Workbook views','Workbook gross KES','Workbook owner KES','Share percent','Source cells','Date interpretation','Data issues'],
    ...result.rows.map(r=>['Recorded workbook actuals',r.month,r.originalDate,r.provider,r.title,r.views,r.grossCents===null?null:r.grossCents/100,r.payoutCents===null?null:r.payoutCents/100,r.sharePct,r.source,r.dateNote,r.issues.join('; ')]),
    ...unresolved.map(g=>['Excluded conflicting sections',g.sections[0].month,g.sections[0].originalDate,g.sections[0].provider,'',null,null,null,null,g.sections.map(s=>s.source).join('; '),'','Choose a source section before including these figures']),
  ]));}
  if(historyStatus) return <div className="alert warning" role="status">{historyStatus}</div>;
  return <div className="stack">
    {historyStatus&&<div className="alert warning" role="status">{historyStatus}</div>}
    <Panel title="Workbook actuals · July 2021–August 2026" eyebrow="Recorded monthly actuals" action={<DownloadButton onClick={exportReport} disabled={startDate>endDate&&!!endDate}>Export historical CSV</DownloadButton>}>
      <p className="panel-description">These are actual monthly figures from {history.sourceName}. They retain the provider and share recorded at the time. Current ownership changes and uploaded-view allocation rules do not rewrite this history. These are the authoritative views, revenues and owner allocations through August 2026. They do not need to be entered again. Payment status is not established by this workbook.</p>
      <div className="table-toolbar"><label className="form-stack">Workbook date interpretation<select value={dateMode} onChange={e=>{setDateMode(e.target.value as typeof dateMode);setPage(1);}}><option value="interpreted">Monthly sequence (inferred dates flagged)</option><option value="stored">Dates exactly as stored in Excel</option></select></label><label className="search-field"><input aria-label="Search historical titles" placeholder="Search title or provider…" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/></label></div>
      <p className="panel-description">{result.selected.length} included provider-month sections · {result.rows.length} title rows · {unresolved.length} conflicting groups excluded. Historical exports include all included rows for the period and provider, regardless of text search.</p>
      {result.partialMonths.length>0&&<div className="alert warning" role="status">The workbook has monthly totals only. Whole months are included for this date range; daily amounts cannot be inferred ({result.partialMonths.join(', ')}).</div>}
      {result.selected.some(s=>s.dateNote)&&<div className="alert warning" role="status">Some month labels require interpretation. January dates with day 2–12 are mapped to February–December and flagged below. Stored December 2026 labels remain unchanged and require review. Switch to stored dates to inspect the original grouping.</div>}
      {unresolved.length>0&&<div className="alert warning" role="status">Different versions of the same provider-month exist. Their amounts are excluded until you select a section below. These choices affect this history preview only.</div>}
      <div className="metric-grid"><div className="metric"><span>Workbook title views</span><strong>{result.views?.toLocaleString()??'Unavailable'}</strong><small>Not assumed to be qualified CSV views</small></div><div className="metric"><span>Recorded gross allocation</span><strong>{amount(result.grossCents)}</strong><small>Sum of included title rows</small></div><div className="metric"><span>Recorded owner amount</span><strong>{amount(result.payoutCents)}</strong><small>Actual owner allocation · payment unverified</small></div><div className="metric"><span>Provider-month sections</span><strong>{result.selected.length}</strong><small>{unresolved.length} conflicts excluded</small></div></div>
    </Panel>
    <Panel title="Recorded monthly revenues" eyebrow="Actual global pools · counted once per month">
      <p className="panel-description">These revenues are already in the workbook. Provider filters do not change the global monthly pool. Conflicting or missing amounts remain unavailable.</p>
      <div className="table-scroll"><table><thead><tr><th>Month</th><th>Actual revenue pool</th><th>Source check</th></tr></thead><tbody>{revenueMonths.map(m=><tr key={m.month}><td>{m.month}</td><td>{amount(m.poolCents)}</td><td>{m.conflict?'Different recorded pool amounts — review source':m.poolCents===null?'Amount unavailable in source':'Consistent across source sections'}</td></tr>)}</tbody></table></div>
    </Panel>
    {result.conflicts.length>0&&<Panel title="Choose between conflicting source sections" eyebrow="Source reconciliation"><div className="table-scroll"><table><thead><tr><th>Month</th><th>Provider</th><th>Source to include</th></tr></thead><tbody>{result.conflicts.map(g=><tr key={g.key}><td>{g.sections[0].month}</td><td>{g.sections[0].provider}</td><td><select aria-label={`Source section for ${g.sections[0].provider} ${g.sections[0].month}`} value={choices[g.key]??''} onChange={e=>setChoices({...choices,[g.key]:e.target.value})}><option value="">Exclude until reviewed</option>{g.sections.map(s=><option key={s.id} value={s.id}>{s.source} · {s.rows.length} titles</option>)}</select></td></tr>)}</tbody></table></div></Panel>}
    <Panel title="Monthly provider history" eyebrow="Source controls & coverage">
      {result.selected.length?<div className="table-scroll"><table><thead><tr><th>Month / provider</th><th>Title views</th><th>Recorded gross</th><th>Owner amount</th><th>Global workbook control</th><th>Global revenue pool</th><th>Source / checks</th></tr></thead><tbody>{result.selected.map(s=>{const views=s.rows.every(r=>r.views!==null)?s.rows.reduce((n,r)=>n+(r.views??0),0):null;const gross=s.rows.every(r=>r.grossCents!==null)?s.rows.reduce((n,r)=>n+(r.grossCents??0),0):null;const payout=s.rows.every(r=>r.payoutCents!==null)?s.rows.reduce((n,r)=>n+(r.payoutCents??0),0):null;return <tr key={s.id}><td><strong>{s.month}</strong><small>{s.provider}</small></td><td>{views??'Unavailable'}</td><td>{amount(gross)}</td><td>{amount(payout)}</td><td>{s.controlViews??'Unavailable'}<small>All providers; repeated here for reference</small></td><td>{amount(s.poolCents)}<small>Global pool; never summed across providers</small></td><td><small>{s.source}</small>{s.dateNote&&<small className="warning-text">{s.dateNote}</small>}{s.duplicateSources.length>0&&<small>Identical repeated sections skipped: {s.duplicateSources.join('; ')}</small>}{s.workbookTotal?.payoutCents!=null&&payout!==null&&s.workbookTotal.payoutCents!==payout&&<small className="warning-text">Workbook total {amount(s.workbookTotal.payoutCents)} differs from title-row sum {amount(payout)}.</small>}</td></tr>;})}</tbody></table></div>:<Empty>No included workbook sections for this period/provider. The source has gaps; conflicting versions need a selection above.</Empty>}
    </Panel>
    <Panel title="Historical title report" eyebrow={`${filtered.length} matching title rows`}>
      {rows.length?<><div className="table-scroll"><table><thead><tr><th>Month / title</th><th>Recorded provider</th><th>Workbook views</th><th>Gross allocation</th><th>Recorded share</th><th>Owner amount</th><th>Source / checks</th></tr></thead><tbody>{rows.map((r,i)=><tr key={`${r.sectionId}-${i}`}><td><small>{r.month}</small><strong>{r.title}</strong></td><td>{r.provider}</td><td>{r.views??'Unavailable'}</td><td>{amount(r.grossCents)}</td><td>{r.sharePct===null?'Unavailable':`${r.sharePct}%`}</td><td>{amount(r.payoutCents)}</td><td><small>{r.source}</small>{r.dateNote&&<small className="warning-text">Stored {r.originalDate}; inferred or questionable period</small>}{r.issues.map(issue=><small className="warning-text" key={issue}>{issue}</small>)}</td></tr>)}</tbody></table></div><div className="table-toolbar"><button className="button secondary" disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>Previous</button><span>Page {currentPage} of {pageCount}</span><button className="button secondary" disabled={currentPage===pageCount} onClick={()=>setPage(currentPage+1)}>Next</button></div></>:<Empty>No historical titles match the selected period and provider.</Empty>}
    </Panel>
    <p className="muted">Source workbook SHA-256: {history.sha256}. Formula results are read from the workbook's cached values; missing/error values remain unavailable. These actuals retain the original recorded allocations. September 2026 onward uses the new consumption-report workflow. Historical allocations do not create new payment records automatically.</p>
  </div>;
}
