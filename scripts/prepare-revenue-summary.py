"""Read-only extraction of actual Summary allocations with explicit ownership and conflicts."""
import collections, datetime, hashlib, json, math, re, unicodedata, warnings
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
import openpyxl
warnings.simplefilter('ignore', UserWarning)
source=Path('C:/Users/peterson/Downloads/Video on Demand Reconciliation report August 2026.xlsx')
history=json.loads(Path('src/data/workbookHistory.json').read_text(encoding='utf-8'))
def key(v): return re.sub(r'[^a-z0-9]','',unicodedata.normalize('NFKD',str(v)).lower().replace('&','and'))
def cents(v): return int((Decimal(str(v))*100).quantize(Decimal('1'),rounding=ROUND_HALF_UP)) if isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v) and v>=0 else None
ownership=collections.defaultdict(set); evidence=collections.defaultdict(set)
for s in history['sections']:
 for r in s['rows']:
  k=(s['month'],key(r['title']))
  ownership[k].add(s['providerId']);evidence[k].add((r['grossCents'],r['payoutCents']))
w=openpyxl.load_workbook(source,data_only=True,read_only=True)
rows=list(w['Summary'].values);starts=[i for i,r in enumerate(rows) if r and str(r[0]).strip().lower()=='month'];groups=collections.defaultdict(list)
for pos,start in enumerate(starts):
 raw=rows[start][1]
 if not isinstance(raw,datetime.datetime):continue
 month=f"{raw.year}-{raw.day if raw.month==1 and 2<=raw.day<=12 else raw.month:02}"
 date_note='' if raw.day==1 else f'Month inferred from stored date {raw.date()}'
 end=starts[pos+1] if pos+1<len(starts) else len(rows)
 for idx in range(start+1,end):
  r=rows[idx]
  if not isinstance(r[0],str) or r[0].strip().lower() in ['title','total','month']:continue
  if len(r)<8 or not any(isinstance(r[c],(int,float)) or (isinstance(r[c],str) and r[c].startswith('#')) for c in [1,3,6,7]):continue
  title=r[0].strip();gross=cents(r[3]);company=cents(r[6]);owner=cents(r[7]);owners=ownership[(month,key(title))]
  onfon_own=gross is not None and gross>0 and owner==0 and company==gross
  pid='provider-onfonmedia' if onfon_own else next(iter(owners)) if len(owners)==1 else None
  entry={'id':f'summary-{idx+1}','month':month,'originalDate':str(raw.date()),'dateNote':date_note,'title':title,'providerId':pid,'grossCents':gross,'ownerCents':owner,'companyCents':company,'ownContent':onfon_own,'source':f'Summary!A{idx+1}:H{idx+1}','poolCents':cents(rows[start][5]),'duplicateSources':[]}
  groups[(month,key(title))].append(entry)
canonical=[];conflicts=[]
for k,group in groups.items():
 unique={}
 for r in group:
  sig=(r['grossCents'],r['ownerCents'],r['companyCents'],r['providerId'],r['ownContent'])
  if sig in unique:unique[sig]['duplicateSources'].append(r['source'])
  else:unique[sig]=r
 variants=list(unique.values())
 if len(variants)>1:
  matches=[r for r in variants if (r['grossCents'],r['ownerCents']) in evidence[k]]
  if len(matches)==1:
   chosen=matches[0];chosen['resolutionNote']='Agreement amount corroborated by provider worksheet; alternative Summary allocation excluded';canonical.append(chosen)
  else:conflicts.append({'month':k[0],'title':group[0]['title'],'providerIds':list(set(r['providerId'] for r in variants)),'sources':[r['source'] for r in variants]})
 else:canonical.extend(variants)
w.close()
sha=hashlib.sha256(source.read_bytes()).hexdigest()
if sha!=history['sha256']:raise ValueError('Workbook differs from imported source')
additions={'sourceSha256':sha,'summaryRows':canonical,'summaryConflicts':conflicts}
Path('verification/onfon-history-additions.json').write_text(json.dumps(additions,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
history.update(summaryRows=canonical,summaryConflicts=conflicts)
Path('src/data/workbookHistory.json').write_text(json.dumps(history,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
for month in ['2021-07','2026-06','2026-07','2026-08']:
 rs=[r for r in canonical if r['month']==month];adiel=[r for r in rs if r['providerId']=='provider-adiel']
 print(json.dumps({'month':month,'summaryRows':len(rs),'conflicts':sum(c['month']==month for c in conflicts),'grossCents':sum(r['grossCents'] or 0 for r in rs),'poolCents':list(set(r['poolCents'] for r in rs)),'adielOwnerCents':sum(r['ownerCents'] or 0 for r in adiel),'onfonOwnCents':sum(r['grossCents'] or 0 for r in rs if r['ownContent']),'onfonCompanyCents':sum(r['companyCents'] or 0 for r in rs if not r['ownContent'])}))
# Month selectors must include months that only the Summary sheet covers (no provider worksheet).
# history['months'] keeps its meaning: months that have provider worksheet sections.
months=sorted(set(history['months'])|{r['month'] for r in canonical if r['month']<='2026-08'})
Path('src/data/workbookHistoryMonths.json').write_text(json.dumps(months),encoding='utf-8')
