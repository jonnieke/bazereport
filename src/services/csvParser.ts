import type { VideoRecord } from '../types/analytics';

/**
 * Robust CSV parser that handles quotes, escaped quotes, and commas within fields
 */
export function parseCsvContent(csvText: string): VideoRecord[] {
  if (!csvText || !csvText.trim()) return [];

  const lines = splitCsvRows(csvText.trim());
  if (lines.length < 2) return [];

  const headers = parseCsvRow(lines[0]).map((h) => String(h || '').trim().toLowerCase());

  // Find column indices
  const dateIdx = headers.findIndex((h) => String(h || '').includes('date'));
  const providerIdx = headers.findIndex((h) => String(h || '').includes('provider'));
  const typeIdx = headers.findIndex((h) => {
    const s = String(h || '');
    return s.includes('type') && !s.includes('pay');
  });
  const contentIdx = headers.findIndex((h) => {
    const s = String(h || '');
    return s.includes('content') || s.includes('show') || s.includes('series');
  });
  const payTypeIdx = headers.findIndex((h) => String(h || '').includes('pay'));
  const episodeIdx = headers.findIndex((h) => {
    const s = String(h || '');
    return s.includes('episode') || s.includes('title');
  });
  const totalViewsIdx = headers.findIndex((h) => {
    const s = String(h || '');
    return s.includes('total views') || s === 'views';
  });
  const qualifiedIdx = headers.findIndex((h) => {
    const s = String(h || '');
    return s.includes('qualified') || s.includes('>=10s');
  });
  const belowThresholdIdx = headers.findIndex((h) => {
    const s = String(h || '');
    return s.includes('below') || s.includes('<10s') || s.includes('threshold');
  });
  const avgDurationIdx = headers.findIndex((h) => {
    const s = String(h || '');
    return s.includes('avg duration') || s.includes('average duration');
  });
  const maxDurationIdx = headers.findIndex((h) => String(h || '').includes('max duration'));
  const engagementIdx = headers.findIndex((h) => {
    const s = String(h || '');
    return s.includes('engagement') || s.includes('rate');
  });

  const required = { Date: dateIdx, Provider: providerIdx, Content: contentIdx, 'Total Views': totalViewsIdx, 'Qualified Views': qualifiedIdx };
  const missing = Object.entries(required).filter(([, index]) => index < 0).map(([name]) => name);
  if (missing.length) throw new Error(`Missing required columns: ${missing.join(', ')}. Upload the original consumption report.`);

  const records: VideoRecord[] = [];

  for (let i = 1; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    const row = parseCsvRow(rawLine);
    if (row.length === 0) continue;
    if (row.length !== headers.length) throw new Error(`Row ${i + 1}: column count does not match the header.`);

    const dateVal = row[dateIdx]?.trim() || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateVal) || !Number.isFinite(Date.parse(dateVal)) || new Date(dateVal).toISOString().slice(0, 10) !== dateVal) throw new Error(`Row ${i + 1}: invalid date. Use YYYY-MM-DD.`);
    const providerVal = providerIdx >= 0 && row[providerIdx] ? row[providerIdx].trim() : 'Unknown Provider';
    const typeVal = typeIdx >= 0 && row[typeIdx] ? row[typeIdx].trim().toLowerCase() : 'short';
    const contentVal = contentIdx >= 0 && row[contentIdx] ? row[contentIdx].trim() : 'Untitled Content';
    const rawPayType = payTypeIdx >= 0 && row[payTypeIdx] ? row[payTypeIdx].trim() : 'Paid';
    const payTypeVal = rawPayType.toLowerCase().includes('free') ? 'Free' : 'Paid';
    const episodeVal = episodeIdx >= 0 && row[episodeIdx] ? row[episodeIdx].trim() : 'Full Episode';
    if (!row[contentIdx]?.trim() || !row[providerIdx]?.trim()) throw new Error(`Row ${i + 1}: content and source provider are required.`);

    const parseNum = (idx: number, fallback = 0) => {
      if (idx < 0 || !row[idx]) return fallback;
      const clean = row[idx].replace(/,/g, '').replace(/%$/, '').trim();
      if (!/^-?\d+(\.\d+)?$/.test(clean) || !Number.isFinite(Number(clean))) throw new Error(`Row ${i + 1}: invalid number in ${headers[idx]}.`);
      const val = parseFloat(clean);
      return isNaN(val) ? fallback : val;
    };

    // These two columns determine money allocation. A blank value must not become
    // a silent zero, because that would change every title's rate for the month.
    if (!row[totalViewsIdx]?.trim() || !row[qualifiedIdx]?.trim()) throw new Error(`Row ${i + 1}: Total Views and Qualified Views are required.`);
    const totalViews = Math.max(0, Math.round(parseNum(totalViewsIdx, 0)));
    let qualifiedViews = Math.max(0, Math.round(parseNum(qualifiedIdx, 0)));
    let belowThreshold = Math.max(0, Math.round(parseNum(belowThresholdIdx, 0)));
    if ([totalViewsIdx, qualifiedIdx, belowThresholdIdx].filter(idx => idx >= 0).some(idx => parseNum(idx) < 0 || !Number.isSafeInteger(parseNum(idx)))) throw new Error(`Row ${i + 1}: view counts must be non-negative whole numbers.`);
    if (qualifiedViews > totalViews || (belowThresholdIdx >= 0 && qualifiedViews + belowThreshold !== totalViews)) throw new Error(`Row ${i + 1}: qualified and below-threshold views must reconcile to total views.`);

    // Fallback sanity: if totalViews given but qualified/below missing
    if (qualifiedIdx < 0 && belowThresholdIdx < 0) {
      qualifiedViews = totalViews;
      belowThreshold = 0;
    } else if (belowThresholdIdx < 0 && totalViews >= qualifiedViews) {
      belowThreshold = Math.max(0, totalViews - qualifiedViews);
    } else if (qualifiedIdx < 0 && totalViews >= belowThreshold) {
      qualifiedViews = Math.max(0, totalViews - belowThreshold);
    }

    const avgDuration = Number(parseNum(avgDurationIdx, 0).toFixed(2));
    const maxDuration = Math.round(parseNum(maxDurationIdx, avgDuration));
    let engagementRate = parseNum(engagementIdx, 0);
    if (avgDuration < 0 || maxDuration < 0 || engagementRate < 0 || engagementRate > 100) throw new Error(`Row ${i + 1}: durations must be non-negative and engagement must be between 0 and 100.`);

    if (engagementIdx < 0 && totalViews > 0) {
      engagementRate = Number(((qualifiedViews / totalViews) * 100).toFixed(1));
    }

    records.push({
      id: `rec-${i}-${dateVal}-${Math.random().toString(36).substring(2, 7)}`,
      date: dateVal,
      provider: providerVal,
      type: typeVal,
      content: contentVal,
      payType: payTypeVal,
      episodeTitle: episodeVal,
      totalViews,
      qualifiedViews,
      belowThreshold,
      avgDuration,
      maxDuration,
      engagementRate: Number(engagementRate.toFixed(1)),
    });
  }

  return records;
}

/**
 * Splits raw CSV text into rows, respecting multi-line quotes
 */
function splitCsvRows(text: string): string[] {
  const rows: string[] = [];
  let currentRow = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentRow += '""';
        i++; // skip escaped quote
      } else {
        inQuotes = !inQuotes;
        currentRow += char;
      }
    } else if ((char === '\r' && nextChar === '\n') || char === '\n') {
      if (inQuotes) {
        currentRow += char;
      } else {
        if (currentRow.trim()) {
          rows.push(currentRow);
        }
        currentRow = '';
        if (char === '\r') i++; // Skip \n in CRLF
      }
    } else {
      currentRow += char;
    }
  }

  if (inQuotes) throw new Error('The CSV contains an unclosed quoted field.');
  if (currentRow.trim()) {
    rows.push(currentRow);
  }

  return rows;
}

/**
 * Splits a single CSV line into an array of cell values
 */
function parseCsvRow(rowText: string): string[] {
  const cells: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < rowText.length; i++) {
    const char = rowText[i];
    const nextChar = rowText[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentCell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      cells.push(currentCell.trim());
      currentCell = '';
    } else {
      currentCell += char;
    }
  }

  cells.push(currentCell.trim());
  return cells;
}

/**
 * Convert VideoRecord array back to CSV string for export
 */
export function exportRecordsToCsv(records: VideoRecord[]): string {
  const headers = [
    'Date',
    'Provider',
    'Type',
    'Content',
    'Pay Type',
    'Episode Title',
    'Total Views',
    'Qualified Views (>=10s)',
    'Below Threshold (<10s)',
    'Avg Duration',
    'Max Duration',
    'Engagement Rate (%)',
  ];

  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    const safe = typeof val === 'string' && /^[\s]*[=+@-]/.test(str) ? `'${str}` : str;
    if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };

  const rows = records.map((r) => [
    escapeCell(r.date),
    escapeCell(r.provider),
    escapeCell(r.type),
    escapeCell(r.content),
    escapeCell(r.payType),
    escapeCell(r.episodeTitle),
    r.totalViews,
    r.qualifiedViews,
    r.belowThreshold,
    r.avgDuration,
    r.maxDuration,
    r.engagementRate,
  ].join(','));

  return [headers.join(','), ...rows].join('\n');
}
