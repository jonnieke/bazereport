import type { ProviderStatement, SettlementWorkspace } from '../types/settlement';
import { calculateSettlement, recordKey, titleKey } from './settlementEngine.ts';
import { canonicalJson } from './canonicalJson.ts';
import { validateWorkbookReview } from './workbookReviews.ts';

export function validateWorkspace(value: unknown): asserts value is SettlementWorkspace {
  if (!value || typeof value !== 'object') throw new Error('Invalid workspace backup.');
  const w = value as SettlementWorkspace;
  if (w.workbookReviews !== undefined) {
    if (!Array.isArray(w.workbookReviews)) throw new Error('Invalid workbook reviews in backup.');
    const ids = new Set<string>();
    for (const review of w.workbookReviews) {
      validateWorkbookReview(review);
      if (ids.has(review.id)) throw new Error('Duplicate workbook review in backup.');
      ids.add(review.id);
    }
  }
  if (w.payments !== undefined) {
    if (!Array.isArray(w.payments)) throw new Error('Invalid provider payment records in backup.');
    const paymentKeys = new Set<string>();
    for (const payment of w.payments) {
      if (!payment || !/^\d{4}-(0[1-9]|1[0-2])$/.test(payment.month) || typeof payment.providerId !== 'string' || !payment.providerId || !Number.isSafeInteger(payment.amountCents) || payment.amountCents < 0 || typeof payment.paidAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(payment.paidAt) || !Number.isFinite(Date.parse(payment.paidAt)) || typeof payment.reference !== 'string' || !payment.reference.trim() || payment.reference.length > 300) throw new Error('Each payment record needs a month, provider, non-negative amount, date, and payment reference.');
      const key = `${payment.month}/${payment.providerId}`;
      if (paymentKeys.has(key)) throw new Error('Duplicate provider payment record for the same month.');
      paymentKeys.add(key);
    }
  }
  if (w.schemaVersion !== 1 || !Array.isArray(w.providers) || !Array.isArray(w.titles) || !Array.isArray(w.imports) || !Array.isArray(w.events) || !Array.isArray(w.statements) || !w.monthlyPools || typeof w.monthlyPools !== 'object') throw new Error('This is not a supported Baze workspace backup.');
  const providerIds = new Set<string>();
  for (const p of w.providers) {
    if (typeof p.id !== 'string' || providerIds.has(p.id) || !p.id || typeof p.name !== 'string' || !titleKey(p.name) || !Number.isFinite(p.sharePct) || p.sharePct < 0 || p.sharePct > 100 || typeof p.email !== 'string' || typeof p.paymentDetails !== 'string') throw new Error('Invalid or duplicate provider in backup.');
    if (p.deletedAt != null && (typeof p.deletedAt !== 'string' || !Number.isFinite(Date.parse(p.deletedAt)))) throw new Error('Invalid provider deletion date.');
    if (p.deletedAssignments !== undefined && (!Array.isArray(p.deletedAssignments) || p.deletedAssignments.some(a=>!a || typeof a.titleId!=='string' || !a.titleId || (a.sharePct!==null&&(!Number.isFinite(a.sharePct)||a.sharePct<0||a.sharePct>100))))) throw new Error('Invalid deleted provider title assignments.');
    providerIds.add(p.id);
  }
  const titleIds = new Set<string>();
  for (const t of w.titles) {
    if (typeof t.id !== 'string' || !t.id || titleIds.has(t.id) || typeof t.name !== 'string' || !titleKey(t.name) || !Array.isArray(t.aliases) || !t.aliases.every(a=>typeof a==='string'&&titleKey(a)) || (t.providerId !== null && !providerIds.has(t.providerId)) || (t.sharePct !== null && (!Number.isFinite(t.sharePct) || t.sharePct < 0 || t.sharePct > 100)) || typeof t.source !== 'string') throw new Error('Invalid title, ownership, or percentage in backup.');
    if (t.providerId && w.providers.find(p=>p.id===t.providerId)?.deletedAt) throw new Error('A current title cannot be linked to a deleted provider.');
    titleIds.add(t.id);
  }
  const validDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
  const reportIds = new Set<string>();
  for (const report of w.imports) {
    if (typeof report.id !== 'string' || reportIds.has(report.id) || typeof report.name !== 'string' || typeof report.sha256 !== 'string' || !validDate(report.startDate) || !validDate(report.endDate) || report.startDate>report.endDate || !Array.isArray(report.records)) throw new Error('Invalid imported report in backup.');
    reportIds.add(report.id);
    for (const r of report.records) {
      if (!validDate(r.date) || r.date<report.startDate || r.date>report.endDate || ![r.provider,r.content,r.type,r.episodeTitle].every(s=>typeof s==='string'&&s.trim()) || !['Paid','Free'].includes(r.payType) || ![r.totalViews,r.qualifiedViews,r.belowThreshold].every(n=>Number.isSafeInteger(n)&&n>=0) || r.qualifiedViews+r.belowThreshold!==r.totalViews || ![r.avgDuration,r.maxDuration,r.engagementRate].every(n=>Number.isFinite(n)&&n>=0)) throw new Error(`Invalid consumption row in ${report.name}.`);
    }
  }
  for (const [month,pool] of Object.entries(w.monthlyPools)) if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !pool || (pool.amountKES!==null&&(!Number.isFinite(pool.amountKES)||pool.amountKES<0||pool.amountKES>1e12)) || (pool.controlViews!==null&&(!Number.isSafeInteger(pool.controlViews)||pool.controlViews<0)) || typeof pool.complete!=='boolean' || typeof pool.note!=='string') throw new Error('Invalid monthly revenue control in backup.');
  for (const s of w.statements) if (typeof s.id!=='string' || !['reviewed','paid'].includes(s.status) || !Array.isArray(s.rows) || !Array.isArray(s.recordKeys) || !s.recordKeys.every(k=>typeof k==='string') || !s.inputs || !Array.isArray(s.monthly) || !Array.isArray(s.sourceNames) || typeof s.provider!=='string' || !validDate(s.startDate) || !validDate(s.endDate) || !Number.isSafeInteger(s.grossCents) || !Number.isSafeInteger(s.payoutCents) || typeof s.inputDigest!=='string') throw new Error('Invalid saved statement in backup.');
  const statementIds = new Set<string>();
  for (const s of w.statements) {
    if (statementIds.has(s.id) || s.startDate > s.endDate || !Array.isArray(s.sourceNames) || !s.sourceNames.every(n=>typeof n==='string') || typeof s.paymentReference !== 'string' || (s.status === 'paid' && (!s.paymentReference.trim() || !s.paidAt))) throw new Error('Invalid saved statement identity or payment record.');
    statementIds.add(s.id);
    const source = {schemaVersion: 1, providers:s.inputs.providers, titles:s.inputs.titles, imports:s.inputs.reports, monthlyPools:s.inputs.monthlyPools, statements:[], events:[]};
    validateWorkspace(source);
    const expected = calculateSettlement(source,{startDate:s.startDate,endDate:s.endDate,providerId:s.providerId,query:''});
    const rows = expected.visibleRows;
    const titleIds = new Set(rows.map(r=>r.titleId));
    const names = new Set(expected.catalog.filter(t=>titleIds.has(t.id)).flatMap(t=>[t.name,...t.aliases].map(titleKey)));
    const expectedKeys = expected.records.filter(r=>r.date>=s.startDate&&r.date<=s.endDate&&names.has(titleKey(r.content))).map(recordKey);
    if (JSON.stringify(expectedKeys)!==JSON.stringify(s.recordKeys)) throw new Error('Saved statement consumption identities do not match its source inputs.');
    if (!source.providers.some(p=>p.id===s.providerId&&p.name===s.provider) || !rows.length || rows.some(r=>r.grossCents===null||r.payoutCents===null) || canonicalJson(rows)!==canonicalJson(s.rows) || rows.reduce((n,r)=>n+(r.grossCents??0),0)!==s.grossCents || rows.reduce((n,r)=>n+(r.payoutCents??0),0)!==s.payoutCents || canonicalJson(expected.months)!==canonicalJson(s.monthly)) throw new Error('Saved statement does not reconcile to its frozen inputs.');
  }
  for (const event of w.events) if (!event || typeof event.id!=='string' || typeof event.at!=='string' || typeof event.message!=='string') throw new Error('Invalid change history in backup.');
  calculateSettlement(w,{startDate:'',endDate:'',providerId:'',query:''});
}

/** A reviewed statement becomes stale when the inputs that drive allocations change. */
export function statementIsStale(statement: ProviderStatement, workspace: SettlementWorkspace) {
  const current = { reports: workspace.imports, providers: workspace.providers, titles: workspace.titles, monthlyPools: workspace.monthlyPools };
  return canonicalJson(current) !== canonicalJson(statement.inputs);
}
