"""Read-only extraction of historical workbook sections; preserves provenance and exceptions."""
import collections, datetime, hashlib, json, math, re, unicodedata, warnings
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
import openpyxl
warnings.simplefilter('ignore', UserWarning)
source = Path('C:/Users/peterson/Downloads/Video on Demand Reconciliation report August 2026.xlsx')
book = openpyxl.load_workbook(source, data_only=True, read_only=True)
excluded = {'Account details', 'PAYMENTS', 'Summary', 'Onfon retainer', 'company pay out'}
def key(value): return re.sub(r'[^a-z0-9]', '', unicodedata.normalize('NFKD', value).lower().replace('&', 'and'))
def number(value): return float(value) if isinstance(value, (int,float)) and not isinstance(value,bool) and math.isfinite(value) and value>=0 else None
def cents(value): return int((Decimal(str(value))*100).quantize(Decimal('1'),rounding=ROUND_HALF_UP)) if number(value) is not None else None
def cell(row,idx): return row[idx] if len(row)>idx else None
sections=[]; providers=[]; skipped=[]
for sheet in book:
 if sheet.title in excluded: continue
 rows=list(sheet.values); starts=[i for i,r in enumerate(rows) if r and str(r[0]).strip().lower()=='month']
 if not starts: continue
 pid='provider-'+key(sheet.title); providers.append({'id':pid,'name':sheet.title.strip()})
 for j,start in enumerate(starts):
  raw=cell(rows[start],1); end=starts[j+1] if j+1<len(starts) else len(rows)
  header_idx=next((k for k in range(start+1,end) if rows[k] and str(rows[k][0]).strip().lower()=='title'),None)
  if not isinstance(raw,datetime.datetime) or header_idx is None: skipped.append(f'{sheet.title}!A{start+1}'); continue
  month=raw.strftime('%Y-%m'); date_note=''
  if raw.month==1 and 2<=raw.day<=12:
   # Repeated monthly sequences and matching controls in other provider sheets support this interpretation.
   month=f'{raw.year}-{raw.day:02d}'; date_note=f'Inferred monthly period from stored date {raw.date()}; day {raw.day} interpreted as month. Verify against the source.'
  elif raw.day!=1: date_note=f'Stored date {raw.date()} is not a month-start date; period needs review.'
  if raw.year==2026 and raw.month==12: date_note='Stored December 2026 date appears before February–August 2026 sections; likely a date-entry error. Retained as stored; verify period.'
  header=rows[header_idx];share=number(cell(header,4));share=share*100 if share is not None and share<=1 else None
  entries=[]; total_row=None
  for k in range(header_idx+1,end):
   r=rows[k]; name=cell(r,0)
   if not isinstance(name,str) or not name.strip():continue
   if name.strip().lower()=='total': total_row={'source':f'{sheet.title}!A{k+1}:H{k+1}','views':number(cell(r,1)),'grossCents':cents(cell(r,3)),'payoutCents':cents(cell(r,7) if cell(r,7) is not None else cell(r,4))};continue
   if name.strip().lower() in {'title','month'}: continue
   values=[cell(r,c) for c in [1,3,4,7]]
   if not any(isinstance(v,(int,float)) or (isinstance(v,str) and v.startswith('#')) for v in values):continue
   payout_col=7 if cell(r,7) is not None else 4
   views=number(cell(r,1));gross=cents(cell(r,3));payout=cents(cell(r,payout_col));issues=[]
   if views is None:issues.append('Missing or invalid workbook views')
   if gross is None:issues.append(f'Missing or invalid gross allocation: {cell(r,3)}')
   if payout is None:issues.append(f'Missing or invalid owner amount: {cell(r,payout_col)}')
   if payout_col==4:issues.append('Owner amount uses cached provider-share column E; column H is blank')
   entries.append({'title':name.strip(),'views':views,'grossCents':gross,'payoutCents':payout,'sharePct':share,'source':f'{sheet.title}!A{k+1}:H{k+1}','issues':issues})
  sections.append({'id':f'history-{key(sheet.title)}-{start+1}','month':month,'originalDate':str(raw.date()),'dateNote':date_note,'providerId':pid,'provider':sheet.title.strip(),'source':f'{sheet.title}!A{start+1}:H{end}','controlViews':number(cell(rows[start],3)),'poolCents':cents(cell(rows[start],5)),'rows':entries,'workbookTotal':total_row,'duplicateSources':[]})
# Deduplicate identical repeated sections, never add them twice. Keep different versions for explicit selection.
unique={}
for section in sections:
 signature=json.dumps([section['month'],section['providerId'],section['controlViews'],section['poolCents'],[{k:v for k,v in r.items() if k not in {'source','issues'}} for r in section['rows']],{k:v for k,v in (section['workbookTotal'] or {}).items() if k!='source'}],sort_keys=True)
 if signature in unique:unique[signature]['duplicateSources'].append(section['source'])
 else:unique[signature]=section
sections=sorted(unique.values(),key=lambda s:(s['month'],s['provider'],s['id']))
months=sorted(set(s['month'] for s in sections))
out={'sourceName':source.name,'sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'providers':providers,'months':months,'sections':sections,'skippedSections':skipped}
Path('src/data/workbookHistory.json').write_text(json.dumps(out,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
Path('src/data/workbookHistoryMonths.json').write_text(json.dumps(months),encoding='utf-8')
print(json.dumps({'sections':len(sections),'rows':sum(len(s['rows']) for s in sections),'duplicateSections':sum(len(s['duplicateSources']) for s in sections),'dateInferences':sum(bool(s['dateNote']) for s in sections),'months':months,'july2021':[{k:s[k] for k in ['provider','rows','controlViews','poolCents']} for s in sections if s['month']=='2021-07']}))
