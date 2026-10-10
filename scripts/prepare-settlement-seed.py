"""Extract operational seed data from the user-provided sources; no bank/PII tabs."""
import csv, json, hashlib, warnings
from pathlib import Path
import openpyxl

warnings.simplefilter('ignore', UserWarning)
downloads = Path('C:/Users/peterson/Downloads')
workbook = openpyxl.load_workbook(downloads / 'Video on Demand Reconciliation report August 2026.xlsx', data_only=True, read_only=True)
excluded = {'Account details', 'PAYMENTS', 'Summary', 'Onfon retainer', 'company pay out'}
providers, titles, evidence = [], {}, []
def key(value):
    import re, unicodedata
    return re.sub(r'[^a-z0-9]', '', unicodedata.normalize('NFKD', value).lower().replace('&', 'and'))
for sheet in workbook:
    if sheet.title in excluded: continue
    rows = list(sheet.iter_rows(values_only=True))
    starts = [i for i, row in enumerate(rows) if row and str(row[0]).strip().lower() == 'month']
    if not starts: continue
    august = [i for i in starts if hasattr(rows[i][1], 'year') and rows[i][1].year == 2026 and rows[i][1].month == 8]
    start = august[-1] if august else starts[-1]
    section = rows[start+1:]
    header = next((r for r in section if r and str(r[0]).strip().lower() == 'title'), None)
    if not header: continue
    share = header[4] * 100 if isinstance(header[4], (float, int)) and 0 <= header[4] <= 1 else 60
    pid = 'provider-' + key(sheet.title)
    providers.append({'id': pid, 'name': sheet.title.strip(), 'sharePct': share, 'email': '', 'paymentDetails': ''})
    for offset, row in enumerate(section, start+2):
        if not row or not isinstance(row[0], str): continue
        title = row[0].strip()
        if title.lower() in {'title', 'total', 'month'} or not title: continue
        title_key = key(title)
        entry = {'id': 'title-' + title_key, 'name': title, 'providerId': pid, 'aliases': [], 'sharePct': None, 'source': f'{sheet.title}!A{offset}'}
        if title_key in titles and titles[title_key]['providerId'] != pid:
            titles[title_key]['providerId'] = None
            titles[title_key]['source'] += f'; {sheet.title}!A{offset} (ownership conflict)'
        else: titles[title_key] = entry

imports = []
for suffix in ['20261002224239', '20261002224444', '20261002224657', '20261002210529']:
    path = next(downloads.glob(f'cp-video-consumption-report-*{suffix}.csv'))
    with path.open(encoding='utf-8-sig', newline='') as stream: data = list(csv.DictReader(stream))
    records = []
    for row in data:
        rec = {'id': '', 'date': row['Date'], 'provider': row['Provider'], 'type': row['Type'], 'content': row['Content'], 'payType': row['Pay Type'], 'episodeTitle': row['Episode Title'], 'totalViews': int(row['Total Views']), 'qualifiedViews': int(row['Qualified Views (>=10s)']), 'belowThreshold': int(row['Below Threshold (<10s)']), 'avgDuration': float(row['Avg Duration']), 'maxDuration': float(row['Max Duration']), 'engagementRate': float(row['Engagement Rate (%)'])}
        rec['id'] = json.dumps([rec[x].strip().lower() for x in ['date', 'provider', 'type', 'content', 'payType', 'episodeTitle']], separators=(',', ':'))
        records.append(rec)
    period = path.name.split('report-')[1]
    imports.append({'id': 'source-' + suffix, 'name': path.name, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(), 'importedAt': '2026-10-10T00:00:00.000Z', 'startDate': period[:10], 'endDate': period[14:24], 'records': records})

seed = {'schemaVersion': 1, 'providers': providers, 'titles': list(titles.values()), 'imports': imports, 'monthlyPools': {'2026-08': {'amountKES': 79868, 'controlViews': 959, 'complete': True, 'note': 'August workbook: uploaded qualified views determine allocation; workbook control retained for comparison.'}}, 'events': [], 'statements': []}
out = Path('src/data/settlementSeed.json')
out.write_text(json.dumps(seed, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({'providers': len(providers), 'titles': len(titles), 'imports': len(imports), 'records': sum(len(i['records']) for i in imports), 'output': str(out)}))
