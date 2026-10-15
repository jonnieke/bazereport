import type { ImportedReport, ProviderStatement, SettlementWorkspace } from '../types/settlement';
import { calculateSettlement, recordKey, titleKey } from './settlementEngine.ts';
import { canonicalJson } from './canonicalJson.ts';
import { validateWorkbookReview } from './workbookReviews.ts';
import { isValidIsoDate, isValidMonthKey } from '../utils/dateUtils.ts';

export function validateWorkspace(value: unknown): asserts value is SettlementWorkspace {
  if (!value || typeof value !== 'object') {
    throw new Error('Invalid workspace backup.');
  }

  const w = value as SettlementWorkspace;

  // Validate optional workbook reviews
  if (w.workbookReviews !== undefined) {
    if (!Array.isArray(w.workbookReviews)) {
      throw new Error('Invalid workbook reviews in backup.');
    }
    const ids = new Set<string>();
    for (const review of w.workbookReviews) {
      validateWorkbookReview(review);
      if (ids.has(review.id)) {
        throw new Error('Duplicate workbook review in backup.');
      }
      ids.add(review.id);
    }
  }

  // Validate optional provider payment records
  if (w.payments !== undefined) {
    if (!Array.isArray(w.payments)) {
      throw new Error('Invalid provider payment records in backup.');
    }
    const paymentKeys = new Set<string>();
    for (const payment of w.payments) {
      const isValidPayment =
        Boolean(payment) &&
        isValidMonthKey(payment.month) &&
        typeof payment.providerId === 'string' &&
        Boolean(payment.providerId) &&
        Number.isSafeInteger(payment.amountCents) &&
        payment.amountCents >= 0 &&
        typeof payment.paidAt === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(payment.paidAt) &&
        Number.isFinite(Date.parse(payment.paidAt)) &&
        typeof payment.reference === 'string' &&
        Boolean(payment.reference.trim()) &&
        payment.reference.length <= 300;

      if (!isValidPayment) {
        throw new Error('Each payment record needs a month, provider, non-negative amount, date, and payment reference.');
      }

      const key = `${payment.month}/${payment.providerId}`;
      if (paymentKeys.has(key)) {
        throw new Error('Duplicate provider payment record for the same month.');
      }
      paymentKeys.add(key);
    }
  }

  // Validate core workspace structure
  const hasValidStructure =
    w.schemaVersion === 1 &&
    Array.isArray(w.providers) &&
    Array.isArray(w.titles) &&
    Array.isArray(w.imports) &&
    Array.isArray(w.events) &&
    Array.isArray(w.statements) &&
    Boolean(w.monthlyPools) &&
    typeof w.monthlyPools === 'object';

  if (!hasValidStructure) {
    throw new Error('This is not a supported Baze workspace backup.');
  }

  // Validate providers
  const providerIds = new Set<string>();
  for (const p of w.providers) {
    const isValidProvider =
      typeof p.id === 'string' &&
      Boolean(p.id) &&
      !providerIds.has(p.id) &&
      typeof p.name === 'string' &&
      Boolean(titleKey(p.name)) &&
      Number.isFinite(p.sharePct) &&
      p.sharePct >= 0 &&
      p.sharePct <= 100 &&
      typeof p.email === 'string' &&
      typeof p.paymentDetails === 'string';

    if (!isValidProvider) {
      throw new Error('Invalid or duplicate provider in backup.');
    }

    if (p.deletedAt != null && (typeof p.deletedAt !== 'string' || !Number.isFinite(Date.parse(p.deletedAt)))) {
      throw new Error('Invalid provider deletion date.');
    }

    if (p.deletedAssignments !== undefined) {
      const hasInvalidAssignments =
        !Array.isArray(p.deletedAssignments) ||
        p.deletedAssignments.some(
          a =>
            !a ||
            typeof a.titleId !== 'string' ||
            !a.titleId ||
            (a.sharePct !== null && (!Number.isFinite(a.sharePct) || a.sharePct < 0 || a.sharePct > 100))
        );
      if (hasInvalidAssignments) {
        throw new Error('Invalid deleted provider title assignments.');
      }
    }

    providerIds.add(p.id);
  }

  // Validate titles
  const titleIds = new Set<string>();
  for (const t of w.titles) {
    const isValidTitle =
      typeof t.id === 'string' &&
      Boolean(t.id) &&
      !titleIds.has(t.id) &&
      typeof t.name === 'string' &&
      Boolean(titleKey(t.name)) &&
      Array.isArray(t.aliases) &&
      t.aliases.every(a => typeof a === 'string' && Boolean(titleKey(a))) &&
      (t.providerId === null || providerIds.has(t.providerId)) &&
      (t.sharePct === null || (Number.isFinite(t.sharePct) && t.sharePct >= 0 && t.sharePct <= 100)) &&
      typeof t.source === 'string';

    if (!isValidTitle) {
      throw new Error('Invalid title, ownership, or percentage in backup.');
    }

    if (t.providerId && w.providers.find(p => p.id === t.providerId)?.deletedAt) {
      throw new Error('A current title cannot be linked to a deleted provider.');
    }

    titleIds.add(t.id);
  }

  // Validate imports and consumption rows
  const reportIds = new Set<string>();
  for (const report of w.imports) {
    const isValidReport =
      typeof report.id === 'string' &&
      !reportIds.has(report.id) &&
      typeof report.name === 'string' &&
      typeof report.sha256 === 'string' &&
      isValidIsoDate(report.startDate) &&
      isValidIsoDate(report.endDate) &&
      report.startDate <= report.endDate &&
      Array.isArray(report.records);

    if (!isValidReport) {
      throw new Error('Invalid imported report in backup.');
    }
    reportIds.add(report.id);

    for (const r of report.records) {
      const isValidRecord =
        isValidIsoDate(r.date) &&
        r.date >= report.startDate &&
        r.date <= report.endDate &&
        [r.provider, r.content, r.type, r.episodeTitle].every(s => typeof s === 'string' && Boolean(s.trim())) &&
        ['Paid', 'Free'].includes(r.payType) &&
        [r.totalViews, r.qualifiedViews, r.belowThreshold].every(n => Number.isSafeInteger(n) && n >= 0) &&
        r.qualifiedViews + r.belowThreshold === r.totalViews &&
        [r.avgDuration, r.maxDuration, r.engagementRate].every(n => Number.isFinite(n) && n >= 0);

      if (!isValidRecord) {
        throw new Error(`Invalid consumption row in ${report.name}.`);
      }
    }
  }

  // Validate monthly pools
  for (const [month, pool] of Object.entries(w.monthlyPools)) {
    const isValidPool =
      isValidMonthKey(month) &&
      Boolean(pool) &&
      (pool.amountKES === null || (Number.isFinite(pool.amountKES) && pool.amountKES >= 0 && pool.amountKES <= 1e12)) &&
      (pool.controlViews === null || (Number.isSafeInteger(pool.controlViews) && pool.controlViews >= 0)) &&
      typeof pool.complete === 'boolean' &&
      typeof pool.note === 'string';

    if (!isValidPool) {
      throw new Error('Invalid monthly revenue control in backup.');
    }
  }

  // Validate saved statements
  for (const s of w.statements) {
    const isValidStatementShape =
      typeof s.id === 'string' &&
      ['reviewed', 'paid'].includes(s.status) &&
      Array.isArray(s.rows) &&
      Array.isArray(s.recordKeys) &&
      s.recordKeys.every(k => typeof k === 'string') &&
      Boolean(s.inputs) &&
      Array.isArray(s.monthly) &&
      Array.isArray(s.sourceNames) &&
      typeof s.provider === 'string' &&
      isValidIsoDate(s.startDate) &&
      isValidIsoDate(s.endDate) &&
      Number.isSafeInteger(s.grossCents) &&
      Number.isSafeInteger(s.payoutCents) &&
      typeof s.inputDigest === 'string';

    if (!isValidStatementShape) {
      throw new Error('Invalid saved statement in backup.');
    }
  }

  const statementIds = new Set<string>();
  for (const s of w.statements) {
    const isIdentityValid =
      !statementIds.has(s.id) &&
      s.startDate <= s.endDate &&
      Array.isArray(s.sourceNames) &&
      s.sourceNames.every(n => typeof n === 'string') &&
      typeof s.paymentReference === 'string' &&
      (s.status !== 'paid' || (Boolean(s.paymentReference.trim()) && Boolean(s.paidAt)));

    if (!isIdentityValid) {
      throw new Error('Invalid saved statement identity or payment record.');
    }
    statementIds.add(s.id);

    const source: SettlementWorkspace = {
      schemaVersion: 1,
      providers: s.inputs.providers,
      titles: s.inputs.titles,
      imports: s.inputs.reports,
      monthlyPools: s.inputs.monthlyPools,
      statements: [],
      events: [],
    };
    validateWorkspace(source);

    const expected = calculateSettlement(source, {
      startDate: s.startDate,
      endDate: s.endDate,
      providerId: s.providerId,
      query: '',
    });
    const rows = expected.visibleRows;
    const titleIds = new Set(rows.map(r => r.titleId));
    const names = new Set(expected.catalog.filter(t => titleIds.has(t.id)).flatMap(t => [t.name, ...t.aliases].map(titleKey)));
    const expectedKeys = expected.records
      .filter(r => r.date >= s.startDate && r.date <= s.endDate && names.has(titleKey(r.content)))
      .map(recordKey);

    if (JSON.stringify(expectedKeys) !== JSON.stringify(s.recordKeys)) {
      throw new Error('Saved statement consumption identities do not match its source inputs.');
    }

    const reconcilesToFrozen =
      source.providers.some(p => p.id === s.providerId && p.name === s.provider) &&
      rows.length > 0 &&
      !rows.some(r => r.grossCents === null || r.payoutCents === null) &&
      canonicalJson(rows) === canonicalJson(s.rows) &&
      rows.reduce((n, r) => n + (r.grossCents ?? 0), 0) === s.grossCents &&
      rows.reduce((n, r) => n + (r.payoutCents ?? 0), 0) === s.payoutCents &&
      canonicalJson(expected.months) === canonicalJson(s.monthly);

    if (!reconcilesToFrozen) {
      throw new Error('Saved statement does not reconcile to its frozen inputs.');
    }
  }

  // Validate events
  for (const event of w.events) {
    if (!event || typeof event.id !== 'string' || typeof event.at !== 'string' || typeof event.message !== 'string') {
      throw new Error('Invalid change history in backup.');
    }
  }

  calculateSettlement(w, { startDate: '', endDate: '', providerId: '', query: '' });
}

function reportsMatch(a: ImportedReport[], b: ImportedReport[]): boolean {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ra = a[i];
    const rb = b[i];
    if (ra === rb) continue;
    if (
      !ra ||
      !rb ||
      ra.id !== rb.id ||
      ra.name !== rb.name ||
      ra.sha256 !== rb.sha256 ||
      ra.startDate !== rb.startDate ||
      ra.endDate !== rb.endDate ||
      ra.records.length !== rb.records.length
    ) {
      return false;
    }
    if (ra.records === rb.records) continue;
    if (canonicalJson(ra.records) !== canonicalJson(rb.records)) return false;
  }
  return true;
}

/** A reviewed statement becomes stale when the inputs that drive allocations change. */
export function statementIsStale(statement: ProviderStatement, workspace: SettlementWorkspace): boolean {
  if (!statement?.inputs) return true;
  if (
    workspace.imports === statement.inputs.reports &&
    workspace.providers === statement.inputs.providers &&
    workspace.titles === statement.inputs.titles &&
    workspace.monthlyPools === statement.inputs.monthlyPools
  ) {
    return false;
  }
  // Fast scalar & smaller object checks before reports
  if (canonicalJson(workspace.monthlyPools) !== canonicalJson(statement.inputs.monthlyPools)) return true;
  if (canonicalJson(workspace.providers) !== canonicalJson(statement.inputs.providers)) return true;
  if (canonicalJson(workspace.titles) !== canonicalJson(statement.inputs.titles)) return true;
  if (!reportsMatch(workspace.imports, statement.inputs.reports)) return true;
  return false;
}
