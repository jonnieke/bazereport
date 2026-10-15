import type { ProviderStatement, TitleAllocation } from '../types/settlement';
import { csvText } from './settlementEngine';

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

export function titleReportCsv(rows: TitleAllocation[], startDate: string, endDate: string) {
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
      !r.providerId
        ? 'Unassigned'
        : r.missingMonths.length
          ? `Pending revenue: ${r.missingMonths.join(', ')}`
          : 'Calculated',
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
