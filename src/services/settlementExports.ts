import type { CatalogTitle, ProviderStatement, TitleAllocation, VideoRecord } from '../types/settlement';
import { csvText, titleKey } from './settlementEngine';

export interface TitleEngagementSummary {
  belowThreshold: number;
  qualificationRatePct: number;
  avgDurationSec: number;
  maxDurationSec: number;
  totalWatchSeconds: number;
  engagementRatePct: number;
  episodeCount: number;
  activeDays: number;
}

export function buildTitleEngagementSummary(
  records: VideoRecord[],
  catalog: CatalogTitle[],
  startDate: string,
  endDate: string
): Record<string, TitleEngagementSummary> {
  const titleIdByKey = new Map<string, string>();
  for (const title of catalog) {
    for (const name of [title.name, ...title.aliases]) {
      titleIdByKey.set(titleKey(name), title.id);
    }
  }

  const acc = new Map<
    string,
    {
      totalViews: number;
      qualifiedViews: number;
      belowThreshold: number;
      watchSeconds: number;
      maxDurationSec: number;
      weightedEngagement: number;
      episodes: Set<string>;
      dates: Set<string>;
    }
  >();

  for (const r of records) {
    if ((startDate && r.date < startDate) || (endDate && r.date > endDate)) continue;
    const tid = titleIdByKey.get(titleKey(r.content));
    if (!tid) continue;

    let entry = acc.get(tid);
    if (!entry) {
      entry = {
        totalViews: 0,
        qualifiedViews: 0,
        belowThreshold: 0,
        watchSeconds: 0,
        maxDurationSec: 0,
        weightedEngagement: 0,
        episodes: new Set(),
        dates: new Set(),
      };
      acc.set(tid, entry);
    }

    entry.totalViews += r.totalViews;
    entry.qualifiedViews += r.qualifiedViews;
    entry.belowThreshold += r.belowThreshold;
    entry.watchSeconds += r.totalViews * (r.avgDuration || 0);
    if ((r.maxDuration || 0) > entry.maxDurationSec) {
      entry.maxDurationSec = r.maxDuration || 0;
    }
    entry.weightedEngagement += r.totalViews * (r.engagementRate || 0);
    const epTrim = r.episodeTitle?.trim() || '';
    if (epTrim && epTrim.toLowerCase() !== 'full episode' && titleKey(epTrim) !== titleKey(r.content)) {
      entry.episodes.add(epTrim);
    }
    entry.dates.add(r.date);
  }

  const out: Record<string, TitleEngagementSummary> = {};
  for (const [tid, entry] of acc) {
    out[tid] = {
      belowThreshold: entry.belowThreshold,
      qualificationRatePct: entry.totalViews > 0 ? Number(((entry.qualifiedViews / entry.totalViews) * 100).toFixed(1)) : 0,
      avgDurationSec: entry.totalViews > 0 ? Number((entry.watchSeconds / entry.totalViews).toFixed(2)) : 0,
      maxDurationSec: entry.maxDurationSec,
      totalWatchSeconds: Math.round(entry.watchSeconds),
      engagementRatePct: entry.totalViews > 0 ? Number((entry.weightedEngagement / entry.totalViews).toFixed(1)) : 0,
      episodeCount: entry.episodes.size,
      activeDays: entry.dates.size,
    };
  }
  return out;
}

export function downloadFile(name: string, body: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([type.startsWith('text/csv') ? '\ufeff' : '', body], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function titleReportCsv(
  rows: TitleAllocation[],
  startDate: string,
  endDate: string,
  engagementByTitleId?: Record<string, TitleEngagementSummary>
) {
  const statusFor = (r: TitleAllocation) =>
    !r.providerId
      ? 'Unassigned'
      : r.missingMonths.length
        ? `Pending revenue: ${r.missingMonths.join(', ')}`
        : 'Calculated';

  if (engagementByTitleId) {
    return csvText([
      [
        'Period start',
        'Period end',
        'Content title',
        'Content provider',
        'Total views',
        'Qualified views',
        'Below threshold (<10s)',
        '10s qualification rate (%)',
        'Avg duration (s)',
        'Max duration (s)',
        'Total watch time (min)',
        'Avg engagement rate (%)',
        'Episodes',
        'Active days',
        'Gross allocation KES',
        'Provider share percent',
        'Provider payout KES',
        'Status',
      ],
      ...rows.map(r => {
        const eng = engagementByTitleId[r.titleId];
        return [
          startDate,
          endDate,
          r.title,
          r.provider,
          r.totalViews,
          r.qualifiedViews,
          eng?.belowThreshold ?? Math.max(0, r.totalViews - r.qualifiedViews),
          eng?.qualificationRatePct ?? (r.totalViews > 0 ? Number(((r.qualifiedViews / r.totalViews) * 100).toFixed(1)) : 0),
          eng?.avgDurationSec ?? 0,
          eng?.maxDurationSec ?? 0,
          eng ? Number((eng.totalWatchSeconds / 60).toFixed(2)) : 0,
          eng?.engagementRatePct ?? 0,
          eng?.episodeCount ?? 0,
          eng?.activeDays ?? 0,
          r.grossCents === null ? null : r.grossCents / 100,
          r.sharePct,
          r.payoutCents === null ? null : r.payoutCents / 100,
          statusFor(r),
        ];
      }),
    ]);
  }

  return csvText([
    [
      'Period start',
      'Period end',
      'Content title',
      'Content provider',
      'Total views',
      'Qualified views',
      'Gross allocation KES',
      'Provider share percent',
      'Provider payout KES',
      'Status',
    ],
    ...rows.map(r => [
      startDate,
      endDate,
      r.title,
      r.provider,
      r.totalViews,
      r.qualifiedViews,
      r.grossCents === null ? null : r.grossCents / 100,
      r.sharePct,
      r.payoutCents === null ? null : r.payoutCents / 100,
      statusFor(r),
    ]),
  ]);
}

export function detailedEngagementReportCsv(
  records: VideoRecord[],
  rows: TitleAllocation[],
  catalog: CatalogTitle[],
  startDate: string,
  endDate: string
): string {
  const rowByTitleId = new Map(rows.map(r => [r.titleId, r]));
  const allocByContentKey = new Map<string, TitleAllocation>();
  for (const title of catalog) {
    const alloc = rowByTitleId.get(title.id);
    if (!alloc) continue;
    for (const name of [title.name, ...title.aliases]) {
      allocByContentKey.set(titleKey(name), alloc);
    }
  }

  const matched = records
    .filter(r => (!startDate || r.date >= startDate) && (!endDate || r.date <= endDate))
    .map(r => {
      const alloc = allocByContentKey.get(titleKey(r.content));
      return alloc ? { r, alloc } : null;
    })
    .filter((item): item is { r: VideoRecord; alloc: TitleAllocation } => item !== null)
    .sort(
      (a, b) =>
        a.alloc.title.localeCompare(b.alloc.title) ||
        a.r.episodeTitle.localeCompare(b.r.episodeTitle, undefined, { numeric: true, sensitivity: 'base' }) ||
        a.r.date.localeCompare(b.r.date)
    );

  return csvText([
    [
      'Date',
      'Content provider',
      'Content title',
      'Episode title',
      'Format',
      'Pay type',
      'Total views',
      'Qualified views (>=10s)',
      'Below threshold (<10s)',
      '10s qualification rate (%)',
      'Avg duration (s)',
      'Max duration (s)',
      'Total watch time (min)',
      'Engagement rate (%)',
    ],
    ...matched.map(({ r, alloc }) => [
      r.date,
      alloc.provider,
      alloc.title,
      r.episodeTitle,
      r.type,
      r.payType,
      r.totalViews,
      r.qualifiedViews,
      r.belowThreshold,
      r.totalViews > 0 ? Number(((r.qualifiedViews / r.totalViews) * 100).toFixed(1)) : 0,
      r.avgDuration,
      r.maxDuration,
      Number(((r.totalViews * (r.avgDuration || 0)) / 60).toFixed(2)),
      r.engagementRate,
    ]),
  ]);
}

export async function statementPdf(statement: ProviderStatement) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc = new jsPDF();

  doc.setFontSize(18);
  doc.text('BAZE | Provider statement', 14, 20);
  doc.setFontSize(11);
  doc.text(statement.provider, 14, 30);
  doc.text(`${statement.startDate} to ${statement.endDate}`, 14, 38);
  doc.setFontSize(9);
  doc.text(`Statement: ${statement.id}`, 14, 46);
  doc.text(`Status: ${statement.status === 'paid' ? 'Payment recorded' : 'Reviewed; payment not recorded'}`, 14, 53);

  autoTable(doc, {
    startY: 62,
    head: [['Title', 'Views', 'Qualified', 'Gross KES', 'Share', 'Provider KES']],
    body: statement.rows.map(r => [
      r.title,
      r.totalViews,
      r.qualifiedViews,
      ((r.grossCents ?? 0) / 100).toFixed(2),
      `${r.sharePct}%`,
      ((r.payoutCents ?? 0) / 100).toFixed(2),
    ]),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [14, 79, 65] },
  });

  doc.addPage();
  doc.setFontSize(14);
  doc.text('Allocation inputs & payment record', 14, 20);

  autoTable(doc, {
    startY: 29,
    head: [['Month', 'Uploaded qualified', 'Control views', 'Monthly pool KES', 'Reports complete']],
    body: statement.monthly.map(m => [
      m.month,
      m.qualifiedViews,
      m.controlViews ?? 'Not supplied',
      m.poolCents === null ? 'Pending' : (m.poolCents / 100).toFixed(2),
      m.complete ? 'Yes' : 'No',
    ]),
    styles: { fontSize: 9 },
  });

  const lines = [
    `Gross allocated: KES ${(statement.grossCents / 100).toFixed(2)}`,
    `Provider payout: KES ${(statement.payoutCents / 100).toFixed(2)}`,
    `Retained: KES ${((statement.grossCents - statement.payoutCents) / 100).toFixed(2)}`,
    `Payment reference: ${statement.paymentReference || 'Not recorded'}`,
    `Payment recorded at: ${statement.paidAt || 'Not recorded'}`,
    '',
    'Allocation uses all uploaded qualified views in each month. Selected dates and provider filters do not change monthly rates. Amounts are apportioned to cents. A saved statement freezes its source reports, title assignments, and share agreements.',
    '',
    `Input SHA-256: ${statement.inputDigest}`,
    '',
    ...statement.sourceNames,
  ];

  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;
  for (const line of lines) {
    const wrapped = doc.splitTextToSize(line, 180);
    const height = Math.max(wrapped.length * 4.5, 4.5);
    if (y + height > 280) {
      doc.addPage();
      y = 20;
    }
    doc.setFontSize(9);
    doc.text(wrapped, 14, y);
    y += height + 3;
  }

  doc.save(`baze-statement-${statement.id}.pdf`);
}
