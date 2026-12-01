import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleDollarSign,
  ClipboardCheck,
  FileCheck2,
  FileText,
  FolderOpen,
  LayoutDashboard,
  Link2,
  Plus,
  Search,
  ShieldCheck,
  TrendingUp,
  Upload,
  Users,
} from 'lucide-react';
import seed from './data/emptyWorkspace.json';
import historyMonths from './data/emptyMonths.json';
import type {
  CatalogTitle,
  ImportedReport,
  MonthlyPool,
  ProviderPaymentRecord,
  ProviderStatement,
  SettlementProvider,
  SettlementWorkspace,
  VideoRecord,
} from './types/settlement';
import {
  calculateSettlement,
  catalogWithDiscoveredTitles,
  checkImport,
  csvText,
  money,
  recordKey,
  sha256,
  titleKey,
  uniqueRecords,
} from './services/settlementEngine';
import { parseCsvContent } from './services/csvParser';
import { getWorkspaceAccessRole, loadWorkspace, saveWorkspace } from './services/settlementStorage';
import { statementIsStale, validateWorkspace } from './services/settlementValidation';
import { isOnfon } from './services/revenueSummary';
import { reportingPeriod, UPLOAD_WORKFLOW_START } from './services/reportingPeriod';
import { validateWorkbookReview, type WorkbookReview } from './services/workbookReviews';
import { canonicalJson } from './services/canonicalJson';
import { supabase, workspaceId } from './services/cloudClient';
import {
  buildTitleEngagementSummary,
  detailedEngagementReportCsv,
  downloadFile,
  statementPdf,
  titleReportCsv,
} from './services/settlementExports';
import { deleteProviderAccount, restoreProviderAccount } from './services/providerLifecycle';
import { CatalogManager } from './components/settlement/CatalogManager';
import { RevenueManager } from './components/settlement/RevenueManager';
import { MonthlyCloseChecklist } from './components/settlement/MonthlyCloseChecklist';
import { ProviderPaymentTracker } from './components/settlement/ProviderPaymentTracker';
import { PAYOUT_START_MONTH } from './services/payoutBalances';
import { WorkspaceAccessManager } from './components/settlement/WorkspaceAccessManager';
import { PlatformAssistant } from './components/settlement/PlatformAssistant';
import { Dialog, DownloadButton, Empty, Panel, StepLink, TitleTable, type EpisodeBreakdownItem } from './components/settlement/WorkspaceUI';
import { formatDisplayMonth, getMonthDateRange, getMonthLastDay, isValidIsoDate, isValidMonthKey } from './utils/dateUtils';

const WorkbookHistoryReport = lazy(() => import('./components/settlement/WorkbookHistoryReport'));
const RevenueSummaryReport = lazy(() => import('./components/settlement/RevenueSummaryReport'));
const PerformanceAnalytics = lazy(() => import('./components/settlement/PerformanceAnalytics'));

type Tab =
  | 'summaries'
  | 'analytics'
  | 'history'
  | 'overview'
  | 'reports'
  | 'reconcile'
  | 'catalog'
  | 'revenues'
  | 'close'
  | 'imports'
  | 'payments'
  | 'statements'
  | 'access';

interface NavItem {
  id: Tab;
  label: string;
  icon: typeof LayoutDashboard;
}

interface NavGroup {
  id: string;
  title: string;
  tabs: NavItem[];
}

const navGroups: NavGroup[] = [
  {
    id: 'workflow',
    title: 'Monthly Workflow',
    tabs: [
      { id: 'imports', label: '1. Uploaded reports', icon: FolderOpen },
      { id: 'revenues', label: '2. Monthly revenues', icon: CircleDollarSign },
      { id: 'reconcile', label: '3. Reconciliation', icon: Link2 },
      { id: 'reports', label: '4. Provider reports', icon: FileText },
      { id: 'statements', label: '5. Saved statements', icon: FileCheck2 },
      { id: 'payments', label: '6. Provider payments', icon: CircleDollarSign },
      { id: 'close', label: '7. Monthly close', icon: ClipboardCheck },
    ],
  },
  {
    id: 'analytics',
    title: 'Reports & Analytics',
    tabs: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'analytics', label: 'Performance analytics', icon: TrendingUp },
      { id: 'summaries', label: 'Revenue summaries', icon: CircleDollarSign },
      { id: 'history', label: 'Workbook actuals', icon: FileText },
    ],
  },
  {
    id: 'admin',
    title: 'Workspace Admin',
    tabs: [
      { id: 'catalog', label: 'Providers & titles', icon: Users },
      { id: 'access', label: 'Workspace access', icon: ShieldCheck },
    ],
  },
];

const labels: Record<Tab, string> = {
  summaries: 'Provider revenue summaries',
  analytics: 'Provider & title performance analytics',
  history: 'Recorded provider actuals',
  overview: 'Your provider payment workspace',
  reports: 'Provider performance & earnings',
  reconcile: 'Reconcile title ownership',
  catalog: 'Manage providers & titles',
  revenues: 'Enter actual monthly revenue',
  imports: 'Upload & manage consumption reports',
  close: 'Close a reporting month',
  payments: 'Provider payment tracker',
  statements: 'Reviewed statements & payment records',
  access: 'Workspace access',
};

const total = (rows: { grossCents: number | null; payoutCents: number | null }[], field: 'grossCents' | 'payoutCents') =>
  rows.some(r => r[field] === null) ? null : rows.reduce((n, r) => n + (r[field] ?? 0), 0);

function buildEpisodeMap(
  records: VideoRecord[],
  titleIdByContentKey: Map<string, string>,
  fromDate: string,
  toDate: string
): Record<string, EpisodeBreakdownItem[]> {
  type EpAcc = {
    title: string;
    totalViews: number;
    qualifiedViews: number;
    belowThreshold: number;
    watchSeconds: number;
    maxDurationSec: number;
    weightedEngagement: number;
    dates: Set<string>;
    firstDate: string;
    lastDate: string;
  };
  const byTitle = new Map<string, Map<string, EpAcc>>();
  for (const r of records) {
    if ((fromDate && r.date < fromDate) || (toDate && r.date > toDate)) continue;
    const tid = titleIdByContentKey.get(titleKey(r.content));
    if (!tid) continue;
    const epTrim = r.episodeTitle?.trim() || '';
    if (!epTrim || epTrim.toLowerCase() === 'full episode' || titleKey(epTrim) === titleKey(r.content)) continue;
    let epMap = byTitle.get(tid);
    if (!epMap) {
      epMap = new Map();
      byTitle.set(tid, epMap);
    }
    const existing = epMap.get(epTrim) ?? {
      title: epTrim,
      totalViews: 0,
      qualifiedViews: 0,
      belowThreshold: 0,
      watchSeconds: 0,
      maxDurationSec: 0,
      weightedEngagement: 0,
      dates: new Set<string>(),
      firstDate: r.date,
      lastDate: r.date,
    };
    existing.totalViews += r.totalViews;
    existing.qualifiedViews += r.qualifiedViews;
    existing.belowThreshold += r.belowThreshold;
    existing.watchSeconds += r.totalViews * (r.avgDuration || 0);
    if ((r.maxDuration || 0) > existing.maxDurationSec) existing.maxDurationSec = r.maxDuration || 0;
    existing.weightedEngagement += r.totalViews * (r.engagementRate || 0);
    existing.dates.add(r.date);
    if (r.date < existing.firstDate) existing.firstDate = r.date;
    if (r.date > existing.lastDate) existing.lastDate = r.date;
    epMap.set(epTrim, existing);
  }
  const out: Record<string, EpisodeBreakdownItem[]> = {};
  for (const [tid, epMap] of byTitle) {
    out[tid] = [...epMap.values()]
      .map(ep => ({
        title: ep.title,
        totalViews: ep.totalViews,
        qualifiedViews: ep.qualifiedViews,
        belowThreshold: ep.belowThreshold,
        avgDurationSec: ep.totalViews > 0 ? Number((ep.watchSeconds / ep.totalViews).toFixed(2)) : 0,
        maxDurationSec: ep.maxDurationSec,
        totalWatchSeconds: Math.round(ep.watchSeconds),
        engagementRatePct: ep.totalViews > 0 ? Number((ep.weightedEngagement / ep.totalViews).toFixed(1)) : 0,
        activeDays: ep.dates.size,
        firstDate: ep.firstDate,
        lastDate: ep.lastDate,
      }))
      .sort((a, b) => b.qualifiedViews - a.qualifiedViews || a.title.localeCompare(b.title));
  }
  return out;
}

const cloneSeed = () => structuredClone(seed) as SettlementWorkspace;

export default function SettlementApp() {
  const [workspace, setWorkspace] = useState<SettlementWorkspace | null>(null);
  const [canEdit, setCanEdit] = useState(!__BAZE_CLOUD__);
  const [canManageAccess, setCanManageAccess] = useState(!__BAZE_CLOUD__);
  const [tab, setTab] = useState<Tab>('overview');
  const [startDate, setStartDate] = useState('2026-09-01');
  const [endDate, setEndDate] = useState('2026-09-30');
  const [reportSource, setReportSource] = useState<'auto' | 'uploads'>('auto');
  const [providerId, setProviderId] = useState('');
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [storageBlocked, setStorageBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingImport, setPendingImport] = useState<ImportedReport | null>(null);
  const [pendingBackup, setPendingBackup] = useState<SettlementWorkspace | null>(null);
  const [removeImport, setRemoveImport] = useState<ImportedReport | null>(null);
  const [activeStatement, setActiveStatement] = useState<ProviderStatement | null>(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [reconcileScope, setReconcileScope] = useState<'all' | 'period'>('all');
  const [assistantOpen, setAssistantOpen] = useState<'chat' | 'tour' | 'directory' | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const backupRef = useRef<HTMLInputElement>(null);
  const saveQueue = useRef(Promise.resolve());
  const revision = useRef(0);
  const [availableHistoryMonths, setAvailableHistoryMonths] = useState<string[]>(historyMonths);

  useEffect(() => {
    if (!__BAZE_CLOUD__ || !supabase) return;
    let active = true;
    Promise.resolve(
      supabase.from('baze_workbook_history').select('months:payload->months').eq('workspace_id', workspaceId).single()
    )
      .then(({ data, error }) => {
        if (!active) return;
        if (
          error ||
          !Array.isArray(data?.months) ||
          !data.months.every(m => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m))
        ) {
          setError('Historical reporting months could not be loaded. Reload to retry.');
        } else {
          setAvailableHistoryMonths(data.months as string[]);
        }
      })
      .catch(() => {
        if (active) setError('Historical reporting months could not be loaded. Reload to retry.');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    loadWorkspace()
      .then(async saved => {
        const role = await getWorkspaceAccessRole();
        const w = saved ?? cloneSeed();
        validateWorkspace(w);
        if (active) {
          setCanEdit(role === 'admin' || role === 'editor');
          setCanManageAccess(role === 'admin');
          setWorkspace(w);
          const hasSept = w.imports.some(imp => imp.records.some(r => r.date.startsWith('2026-09')));
          if (!hasSept && w.imports.length > 0) {
            const months = w.imports.flatMap(imp => imp.records.map(r => r.date.slice(0, 7))).sort();
            const latestMonth = months.at(-1);
            if (latestMonth && isValidMonthKey(latestMonth)) {
              const range = getMonthDateRange(latestMonth);
              setStartDate(range.startDate);
              setEndDate(range.endDate);
            }
          }
        }
      })
      .catch(e => {
        if (active) {
          if (__BAZE_CLOUD__) {
            setError(`Cloud workspace could not be opened: ${e.message}`);
            setStorageBlocked(true);
            return;
          }
          setError(
            `Saved workspace could not be opened: ${e.message}. Automatic saving is disabled to preserve your existing data. The source workspace is available in memory; download a backup of any changes.`
          );
          setStorageBlocked(true);
          setSaveFailed(true);
          setWorkspace(cloneSeed());
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!workspace || storageBlocked) return;
    const rev = ++revision.current;
    setSaving(true);
    saveQueue.current = saveQueue.current
      .catch(() => {})
      .then(() => saveWorkspace(workspace))
      .then(() => {
        if (rev === revision.current) {
          setSaving(false);
          setSaveFailed(false);
        }
      })
      .catch(e => {
        setSaving(false);
        setSaveFailed(true);
        setError(`Changes are not saved: ${e.message}. Download a workspace backup.`);
      });
  }, [workspace, storageBlocked]);

  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (saving || saveFailed) e.preventDefault();
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [saving, saveFailed]);

  const allResult = useMemo(
    () => (workspace ? calculateSettlement(workspace, { startDate: '', endDate: '', providerId: '', query: '' }) : null),
    [workspace]
  );
  const period = reportingPeriod(startDate, endDate);
  // Analytics is based on uploaded viewing reports for every selected date range.
  // The historical workbook is financial/provider actuals and belongs on its own page.
  const sourceAware = tab === 'summaries' || (['overview', 'reports', 'revenues'].includes(tab) && reportSource === 'auto');
  const showHistory = tab === 'history' || (sourceAware && period.history);
  const showUploads = tab !== 'history' && (!sourceAware || period.uploads);
  const uploadStart = sourceAware ? period.uploadsStart : startDate;
  const result = useMemo(
    () =>
      workspace
        ? calculateSettlement(workspace, { startDate: uploadStart, endDate, providerId, query: '' })
        : null,
    [workspace, uploadStart, endDate, providerId]
  );

  const titleIdByContentKey = useMemo(() => {
    const map = new Map<string, string>();
    if (!allResult) return map;
    for (const t of allResult.catalog) {
      for (const n of [t.name, ...t.aliases]) {
        map.set(titleKey(n), t.id);
      }
    }
    return map;
  }, [allResult]);

  const episodesByTitleId = useMemo(
    () => (result ? buildEpisodeMap(result.records, titleIdByContentKey, uploadStart, endDate) : {}),
    [result, titleIdByContentKey, uploadStart, endDate]
  );

  const allEpisodesByTitleId = useMemo(
    () => (allResult ? buildEpisodeMap(allResult.records, titleIdByContentKey, '', '') : {}),
    [allResult, titleIdByContentKey]
  );

  const engagementByTitleId = useMemo(
    () => (result && allResult ? buildTitleEngagementSummary(result.records, allResult.catalog, uploadStart, endDate) : {}),
    [result, allResult, uploadStart, endDate]
  );

  const sortedProviders = useMemo(
    () => (workspace ? workspace.providers.filter(p => !p.deletedAt).sort((a, b) => a.name.localeCompare(b.name)) : []),
    [workspace]
  );

  const providerSummaries = useMemo(
    () =>
      result
        ? sortedProviders
            .map(p => {
              const rows = result.rows.filter(r => r.providerId === p.id);
              return {
                p,
                rows,
                views: rows.reduce((n, r) => n + r.qualifiedViews, 0),
                gross: total(rows, 'grossCents'),
                payout: total(rows, 'payoutCents'),
              };
            })
            .filter(p => p.rows.length)
            .sort((a, b) => (b.payout ?? 0) - (a.payout ?? 0))
        : [],
    [sortedProviders, result]
  );

  const reconciliationRequests = useMemo(() => {
    if (!workspace || !allResult) return [];
    return [
      ...new Set([...Object.keys(workspace.monthlyPools), ...allResult.months.map(m => m.month)]),
    ]
      .filter(month => month >= PAYOUT_START_MONTH)
      .sort()
      .flatMap(month => {
        const allocation = allResult.months.find(m => m.month === month);
        const pool = workspace.monthlyPools[month];
        const reasons: string[] = [];
        if (!allocation) {
          reasons.push('No consumption CSV has been uploaded for this reporting month.');
        } else {
          if (allocation.reconciliationIssue) {
            reasons.push('A positive revenue pool has no qualifying views in the uploaded CSVs.');
          }
          if (pool?.controlViews !== null && pool?.controlViews !== undefined && pool.controlViews !== allocation.qualifiedViews) {
            reasons.push(
              `Uploaded qualified views (${allocation.qualifiedViews.toLocaleString()}) do not match the control total (${pool.controlViews.toLocaleString()}).`
            );
          }
          if (!pool?.complete) {
            reasons.push('Consumption CSVs are uploaded but the monthly set has not yet been confirmed.');
          }
        }
        return reasons.length ? [{ month, reasons }] : [];
      });
  }, [workspace, allResult]);

  if (__BAZE_CLOUD__ && storageBlocked && !workspace) {
    return (
      <div className="loading-screen">
        <h1>Workspace access unavailable</h1>
        <p role="alert">{error}</p>
        <p>Your account must be added to this workspace before data can be loaded.</p>
        <button className="button secondary" onClick={() => window.location.reload()}>
          Retry
        </button>
      </div>
    );
  }

  if (!workspace || !result || !allResult) {
    return (
      <div className="loading-screen">
        <span className="brand-mark">b.</span>
        <h1>Opening your reconciliation workspace…</h1>
      </div>
    );
  }

  const w = workspace;
  const catalog = allResult.catalog;
  const reportProviders = showHistory ? [...w.providers].sort((a, b) => a.name.localeCompare(b.name)) : sortedProviders;
  const selectedRows = result.visibleRows;
  const displayedRows = selectedRows.filter(r => {
    const epNames = (episodesByTitleId[r.titleId] ?? []).map(ep => ep.title).join(' ');
    return `${r.title} ${r.provider} ${epNames}`.toLowerCase().includes(query.toLowerCase());
  });
  const selectedProvider = w.providers.find(p => p.id === providerId && !p.deletedAt);
  const selectedGross = total(selectedRows, 'grossCents');
  const selectedPayout = total(selectedRows.filter(r => r.providerId), 'payoutCents');
  const unassignedGross = total(result.unassigned, 'grossCents');
  const monthKeys = [
    ...new Set([...availableHistoryMonths, ...allResult.months.map(m => m.month), ...Object.keys(w.monthlyPools)]),
  ].sort((a, b) => b.localeCompare(a));
  const invalidRange = Boolean(startDate && endDate && startDate > endDate);
  const statementInputError = [
    result.months.some(m => m.poolCents === null) ? 'Enter the actual monthly revenue before saving a reviewed statement.' : '',
    result.months.some(m => !m.complete) ? 'Confirm that all consumption reports for the selected months are uploaded.' : '',
    result.months.some(m => m.reconciliationIssue === 'positive-pool-without-qualified-views')
      ? 'A positive revenue pool needs qualifying views. Upload the source CSV report before it can be allocated.'
      : '',
  ]
    .filter(Boolean)
    .join(' ');
  const selectedMonth =
    startDate.slice(0, 7) === endDate.slice(0, 7) &&
    startDate.endsWith('-01') &&
    endDate === getMonthLastDay(startDate.slice(0, 7))
      ? startDate.slice(0, 7)
      : 'custom';

  function selectReportingMonth(month: string) {
    if (!isValidMonthKey(month)) return;
    const range = getMonthDateRange(month);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
    setReportSource('auto');
    if (tab === 'history' && month >= '2026-09') setTab('reports');
  }

  function update(message: string, transform: (previous: SettlementWorkspace) => SettlementWorkspace) {
    if (!canEdit) {
      setError('This account has view-only access. Ask a workspace administrator to make changes.');
      return;
    }
    setSaving(true);
    setWorkspace(previous => {
      if (!previous) return previous;
      const next = transform(previous);
      return { ...next, events: [{ id: crypto.randomUUID(), at: new Date().toISOString(), message }, ...next.events] };
    });
    setNotice(message);
    setError('');
  }

  function saveWorkbookReview(review: WorkbookReview) {
    validateWorkbookReview(review);
    update(
      `Workbook review: ${review.kind === 'views' ? 'view count' : 'record choice'} · ${review.note}`,
      previous => ({ ...previous, workbookReviews: [...(previous.workbookReviews ?? []), review] })
    );
  }

  function saveTitle(title: CatalogTitle) {
    update(`Saved title: ${title.name}`, previous => ({
      ...previous,
      titles: [...catalogWithDiscoveredTitles(previous).filter(t => t.id !== title.id), title],
    }));
  }

  function assignTitle(id: string, owner: string | null) {
    saveTitle({ ...catalog.find(t => t.id === id)!, providerId: owner });
  }

  function matchAlias(sourceId: string, targetId: string) {
    const source = catalog.find(t => t.id === sourceId)!;
    const target = catalog.find(t => t.id === targetId)!;
    update(`Matched “${source.name}” to “${target.name}”`, previous => ({
      ...previous,
      titles: catalogWithDiscoveredTitles(previous)
        .filter(t => t.id !== sourceId)
        .map(t => (t.id === targetId ? { ...t, aliases: [...new Set([...t.aliases, source.name, ...source.aliases])] } : t)),
    }));
  }

  function deleteProvider(id: string) {
    const provider = w.providers.find(p => p.id === id)!;
    update(`Deleted provider account: ${provider.name}`, previous =>
      deleteProviderAccount(previous, id, new Date().toISOString())
    );
    if (providerId === id) setProviderId('');
  }

  function restoreProvider(id: string) {
    const provider = w.providers.find(p => p.id === id)!;
    update(`Restored provider account: ${provider.name}`, previous => restoreProviderAccount(previous, id));
  }

  function saveProvider(provider: SettlementProvider) {
    update(`Saved provider: ${provider.name}`, previous => ({
      ...previous,
      providers: [...previous.providers.filter(p => p.id !== provider.id), provider],
    }));
  }

  function savePool(month: string, pool: MonthlyPool) {
    update(`Updated revenue controls for ${month}`, previous => ({
      ...previous,
      monthlyPools: { ...previous.monthlyPools, [month]: pool },
    }));
  }

  function saveProviderPayment(payment: ProviderPaymentRecord) {
    const provider = w.providers.find(item => item.id === payment.providerId)?.name ?? payment.providerId;
    update(
      `Recorded ${provider} payment for ${payment.month}: KES ${(payment.amountCents / 100).toFixed(2)} · ${payment.reference}`,
      previous => ({
        ...previous,
        payments: [
          ...(previous.payments ?? []).filter(item => item.month !== payment.month || item.providerId !== payment.providerId),
          payment,
        ],
      })
    );
  }

  function saveManyProviderPayments(payments: ProviderPaymentRecord[], message?: string) {
    const summary =
      message ??
      (payments.length === 1
        ? `Recorded payment for ${payments[0].month}`
        : `Recorded ${payments.length} provider payments`);
    const keys = new Set(payments.map(p => `${p.month}/${p.providerId}`));
    update(summary, previous => ({
      ...previous,
      payments: [
        ...(previous.payments ?? []).filter(item => !keys.has(`${item.month}/${item.providerId}`)),
        ...payments,
      ],
    }));
  }

  function removeProviderPayment(month: string, providerId: string, providerName: string) {
    update(
      `Marked ${providerName} ${month} as unpaid`,
      previous => ({
        ...previous,
        payments: (previous.payments ?? []).filter(item => !(item.month === month && item.providerId === providerId)),
      })
    );
  }

  async function stageCsv(file: File) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (!file.name.toLowerCase().endsWith('.csv')) {
        throw new Error(
          'Choose a CSV consumption report. The reconciliation workbook supplies the starting catalog; it is not a consumption report.'
        );
      }
      if (file.size > 25 * 1024 * 1024) {
        throw new Error('This report is larger than 25 MB. Split it into monthly consumption reports.');
      }
      const bytes = await file.arrayBuffer();
      const records = parseCsvContent(new TextDecoder().decode(bytes));
      if (!records.length) throw new Error('The file has no consumption rows.');
      const dates = records.map(r => r.date).sort();
      const period = file.name.match(/(\d{4}-\d{2}-\d{2})-to-(\d{4}-\d{2}-\d{2})/);
      const parsedStart = period?.[1] && isValidIsoDate(period[1]) ? period[1] : dates[0];
      const parsedEnd = period?.[2] && isValidIsoDate(period[2]) ? period[2] : dates.at(-1)!;
      const report: ImportedReport = {
        id: crypto.randomUUID(),
        name: file.name,
        sha256: await sha256(bytes),
        importedAt: new Date().toISOString(),
        startDate: parsedStart,
        endDate: parsedEnd,
        records,
      };
      if (records.some(r => r.date < report.startDate || r.date > report.endDate)) {
        throw new Error('The report contains dates outside the period in its filename. Correct the report before importing.');
      }
      setPendingImport(report);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed.');
    } finally {
      setBusy(false);
    }
  }

  const importCheck = pendingImport ? checkImport(w, pendingImport) : null;

  async function saveStatement() {
    if (!selectedProvider || !selectedRows.length || invalidRange) return;
    setBusy(true);
    try {
      const monthly = result!.months;
      if (statementInputError) throw new Error(statementInputError);
      if (selectedRows.some(r => r.payoutCents === null)) {
        throw new Error('Resolve unavailable provider payouts before saving a reviewed statement.');
      }
      if (!startDate || startDate < UPLOAD_WORKFLOW_START) {
        throw new Error('Select a September 2026 or later period to review a new workflow statement. Workbook actuals are exported separately.');
      }
      const inputs = structuredClone({
        reports: w.imports,
        providers: w.providers,
        titles: catalog,
        monthlyPools: w.monthlyPools,
      });
      const serializedInputs = canonicalJson({ startDate, endDate, providerId, inputs });
      const inputDigest = await sha256(new TextEncoder().encode(serializedInputs));
      if (
        w.statements.some(
          s =>
            s.inputDigest === inputDigest ||
            canonicalJson({ startDate: s.startDate, endDate: s.endDate, providerId: s.providerId, inputs: s.inputs }) ===
              serializedInputs
        )
      ) {
        throw new Error('This exact provider statement has already been saved. Open it in Saved statements.');
      }
      const titleIds = new Set(selectedRows.map(r => r.titleId));
      const names = new Set(catalog.filter(t => titleIds.has(t.id)).flatMap(t => [t.name, ...t.aliases].map(titleKey)));
      const keys = result!.records
        .filter(r => (!startDate || r.date >= startDate) && (!endDate || r.date <= endDate) && names.has(titleKey(r.content)))
        .map(recordKey);
      const dates = result!.records.map(r => r.date).sort();
      const statement: ProviderStatement = {
        id: `BZ-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        createdAt: new Date().toISOString(),
        providerId: selectedProvider.id,
        provider: selectedProvider.name,
        startDate: startDate || dates[0],
        endDate: endDate || dates.at(-1)!,
        rows: structuredClone(selectedRows),
        monthly: structuredClone(monthly),
        sourceNames: w.imports.filter(i => i.records.some(r => keys.includes(recordKey(r)))).map(i => i.name),
        recordKeys: keys,
        inputDigest,
        inputs,
        grossCents: total(selectedRows, 'grossCents')!,
        payoutCents: total(selectedRows, 'payoutCents')!,
        status: 'reviewed',
        paymentReference: '',
        paidAt: null,
      };
      // Persist discovered titles too, so the frozen catalog is the same catalog
      // used by the server-side payment guard.
      update(`Saved reviewed statement ${statement.id}`, previous => ({
        ...previous,
        titles: catalogWithDiscoveredTitles(previous),
        statements: [statement, ...previous.statements],
      }));
      setActiveStatement(statement);
      setTab('statements');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save statement.');
    } finally {
      setBusy(false);
    }
  }

  const showReconciliationNotice =
    reconciliationRequests.length > 0 && ['overview', 'reports', 'reconcile', 'revenues', 'imports'].includes(tab);

  function exportRegister() {
    downloadFile(
      `baze-provider-register-${uploadStart || 'all'}-${endDate || 'all'}.csv`,
      csvText([
        ['Period start', 'Period end', 'Provider', 'Qualified views', 'Gross KES', 'Provider payout KES', 'Status'],
        ...providerSummaries.map(({ p, views, gross, payout }) => [
          uploadStart,
          endDate,
          p.name,
          views,
          gross === null ? null : gross / 100,
          payout === null ? null : payout / 100,
          payout === null ? 'Pending revenue' : 'Calculated; payment not recorded',
        ]),
      ])
    );
  }

  const exportCurrent = () =>
    downloadFile(
      `baze-${selectedProvider?.name ?? (providerId === 'unassigned' ? 'unassigned' : 'all-providers')}-${uploadStart}-${endDate}.csv`,
      titleReportCsv(selectedRows, uploadStart, endDate, engagementByTitleId)
    );

  const exportDetailedEngagement = () =>
    downloadFile(
      `baze-${selectedProvider?.name ?? (providerId === 'unassigned' ? 'unassigned' : 'all-providers')}-detailed-engagement-${uploadStart}-${endDate}.csv`,
      detailedEngagementReportCsv(result.records, selectedRows, catalog, uploadStart, endDate)
    );

  const activeGroupTitle = navGroups.find(g => g.tabs.some(t => t.id === tab))?.title ?? 'Monthly Workflow';

  return (
    <div className="workspace-shell">
      <aside className="sidebar">
        <a
          href="#"
          className="brand"
          onClick={e => {
            e.preventDefault();
            setTab('overview');
            setReportSource('auto');
          }}
        >
          <span className="brand-mark">b.</span>
          <span>
            baze<span className="brand-caption">PROVIDER WORKSPACE</span>
          </span>
        </a>

        <nav aria-label="Workspace navigation" className="sidebar-nav">
          {navGroups.map(group => {
            const visibleTabs = group.tabs.filter(item => item.id !== 'access' || canManageAccess);
            if (!visibleTabs.length) return null;
            return (
              <div key={group.id} className="nav-group">
                <div className="sidebar-section">{group.title}</div>
                <div className="nav-group-items">
                  {visibleTabs.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      onClick={() => {
                        setTab(id);
                        setReportSource('auto');
                        setQuery('');
                      }}
                      className={tab === id ? 'nav-item active' : 'nav-item'}
                      aria-current={tab === id ? 'page' : undefined}
                    >
                      <Icon size={16} />
                      <span>{label}</span>
                      {id === 'reconcile' && (allResult?.unassigned.length ?? 0) > 0 && (
                        <span className="nav-count">{allResult!.unassigned.length}</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <ShieldCheck size={20} />
          <strong>Source-backed calculations</strong>
          <p>
            Workbook actuals through August 2026. Uploaded qualified views from September. Every saved statement keeps its inputs.
          </p>
          <span className="local-pill">
            {__BAZE_CLOUD__ ? 'Shared cloud workspace' : 'Browser-local workspace'}
          </span>
        </div>
      </aside>

      <div className="workspace-main">
        <header className="topbar">
          <div className="breadcrumb">
            Baze Analytics <span>/</span> <span className="breadcrumb-group">{activeGroupTitle}</span> <span>/</span>{' '}
            <span className="breadcrumb-current">{labels[tab]}</span>
          </div>
          <div className="topbar-status">
            <span className={`status-dot ${saving || saveFailed ? 'pending' : ''}`} />
            {saveFailed
              ? 'Not saved — download backup'
              : saving
                ? 'Saving changes…'
                : __BAZE_CLOUD__
                  ? 'Saved to cloud'
                  : 'Saved on this browser'}
          </div>
        </header>

        <main className="workspace-content">
          {!canEdit && (
            <div className="alert info" role="status">
              <ShieldCheck size={18} />
              <span>
                <strong>View-only access.</strong> You can review and export reports. Uploading data, editing provider information,
                and recording payments are disabled.
              </span>
            </div>
          )}

          <div className="page-heading">
            <div>
              <span className="eyebrow">CONTENT PROVIDER OPERATIONS</span>
              <h1>{labels[tab]}</h1>
              <p>
                {tab === 'analytics'
                  ? 'Compare provider and title view performance over time to spot what is improving or declining.'
                  : 'Turn consumption reports into clear, traceable provider payments.'}
              </p>
            </div>
            <div className="heading-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => setAssistantOpen('tour')}
              >
                Guided Tour
              </button>
              <DownloadButton
                onClick={() =>
                  downloadFile(
                    `baze-workspace-${new Date().toISOString().slice(0, 10)}.json`,
                    JSON.stringify(w, null, 2),
                    'application/json'
                  )
                }
              >
                Backup workspace
              </DownloadButton>
              {canEdit && !['payments', 'statements'].includes(tab) && (
                <button className="button primary" disabled={busy} onClick={() => inputRef.current?.click()}>
                  <Upload size={16} />
                  {busy ? 'Processing…' : 'Upload report'}
                </button>
              )}
            </div>
          </div>

          {canEdit && (
            <input
              ref={inputRef}
              hidden
              type="file"
              accept=".csv,text/csv"
              aria-label="Upload consumption CSV"
              onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void stageCsv(file);
              }}
            />
          )}

          {canEdit && (
            <input
              ref={backupRef}
              hidden
              type="file"
              accept=".json,application/json"
              aria-label="Restore workspace backup"
              onChange={async e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  if (file.size > 100 * 1024 * 1024) throw new Error('Backup exceeds 100 MB.');
                  const value: unknown = JSON.parse(await file.text());
                  validateWorkspace(value);
                  setPendingBackup(value);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Invalid backup.');
                }
              }}
            />
          )}

          {error && (
            <div className="alert error" role="alert">
              <AlertTriangle size={18} />
              <span>{error}</span>
              <button className="text-button" onClick={() => setError('')}>
                Dismiss
              </button>
            </div>
          )}

          {notice && (
            <div className="alert success" role="status">
              <CheckCircle2 size={18} />
              <span>{notice}</span>
              <button className="text-button" onClick={() => setNotice('')}>
                Dismiss
              </button>
            </div>
          )}

          {!['payments', 'statements'].includes(tab) && (
            <section className="report-filters" aria-label="Reporting period">
              <label>
                Reporting month
                <select
                  aria-label="Reporting month"
                  value={monthKeys.includes(selectedMonth) ? selectedMonth : 'custom'}
                  onChange={e => selectReportingMonth(e.target.value)}
                >
                  <option value="custom" disabled>
                    Custom date range
                  </option>
                  {monthKeys.map(m => (
                    <option key={m} value={m}>
                      {formatDisplayMonth(m)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                From
                <input
                  type="date"
                  value={startDate}
                  onInput={e => {
                    setStartDate(e.currentTarget.value);
                    setReportSource('auto');
                  }}
                  onChange={e => {
                    setStartDate(e.target.value);
                    setReportSource('auto');
                  }}
                />
              </label>

              <label>
                To
                <input
                  type="date"
                  value={endDate}
                  onInput={e => {
                    setEndDate(e.currentTarget.value);
                    setReportSource('auto');
                  }}
                  onChange={e => {
                    setEndDate(e.target.value);
                    setReportSource('auto');
                  }}
                />
              </label>

              {tab !== 'analytics' && (
                <label className="provider-filter">
                  Content provider
                  <select value={providerId} onChange={e => setProviderId(e.target.value)}>
                    <option value="">All providers</option>
                    <option value="unassigned">Unassigned titles</option>
                    {reportProviders.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.deletedAt ? ' (deleted account)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <button
                className="text-button"
                onClick={() => {
                  const dates = [...availableHistoryMonths.map(m => `${m}-01`), ...allResult.records.map(r => r.date)].sort();
                  setStartDate(dates[0] ?? '');
                  setEndDate(dates.at(-1) ?? '');
                  setProviderId('');
                  setReportSource('auto');
                  if (tab === 'history') setTab('reports');
                }}
              >
                All dates
              </button>

              {['overview', 'reports'].includes(tab) && (
                <label>
                  Report source
                  <select
                    aria-label="Report source"
                    value={reportSource}
                    onChange={e => setReportSource(e.target.value as 'auto' | 'uploads')}
                  >
                    <option value="auto">Actuals by period (automatic)</option>
                    <option value="uploads">Uploaded CSV audit (all dates)</option>
                  </select>
                </label>
              )}
            </section>
          )}

          {showReconciliationNotice && (
            <div className="alert warning" role="status">
              <AlertTriangle size={18} />
              <span>
                <strong>CSV reconciliation needs attention.</strong>
                {reconciliationRequests.map(r => (
                  <span key={r.month}>
                    <br />
                    {r.month}: {r.reasons.join(' ')}
                  </span>
                ))}
              </span>
              <button
                className="text-button"
                onClick={() =>
                  setTab(
                    reconciliationRequests.some(r => r.reasons.some(reason => reason.startsWith('Consumption CSVs are uploaded')))
                      ? 'revenues'
                      : 'imports'
                  )
                }
              >
                {reconciliationRequests.some(r => r.reasons.some(reason => reason.startsWith('Consumption CSVs are uploaded')))
                  ? 'Confirm monthly set'
                  : 'Open uploaded reports'}
              </button>
            </div>
          )}

          {['overview', 'reports', 'history', 'summaries'].includes(tab) &&
            !invalidRange &&
            (tab === 'summaries' || reportSource === 'auto') && (
              <Suspense fallback={<Empty>Loading revenue summaries…</Empty>}>
                <RevenueSummaryReport workspace={w} startDate={startDate} endDate={endDate} providerId={providerId} />
              </Suspense>
            )}

          {showHistory && tab !== 'summaries' && !w.providers.some(p => p.id === providerId && isOnfon(p)) && !invalidRange && (
            <Suspense fallback={<Empty>Loading recorded workbook actuals…</Empty>}>
              <WorkbookHistoryReport
                workspace={w}
                startDate={startDate}
                endDate={tab === 'history' ? endDate : period.historyEnd}
                providerId={providerId}
                reviews={w.workbookReviews ?? []}
                onReview={saveWorkbookReview}
              />
            </Suspense>
          )}

          {sourceAware && period.history && period.uploads && (
            <div className="alert warning" role="status">
              This range spans two workflows. Workbook actuals above end in August 2026; uploaded-report figures below begin in
              September 2026. They are shown separately to avoid counting August twice. Months awaiting revenue keep their
              earnings pending.
            </div>
          )}

          {reportSource === 'uploads' && ['overview', 'reports'].includes(tab) && (
            <div className="alert warning" role="status">
              CSV audit view: pre-September calculations are for comparison only. Recorded workbook actuals remain the
              authoritative figures through August 2026.
            </div>
          )}

          {tab === 'analytics' && showUploads && (
            <Suspense fallback={<Empty>Loading performance analytics…</Empty>}>
              <PerformanceAnalytics
                workspace={w}
                startDate={uploadStart}
                endDate={endDate}
                providerId={providerId}
                onProvider={setProviderId}
                onDateRangeChange={(s, e) => {
                  setStartDate(s);
                  setEndDate(e);
                }}
              />
            </Suspense>
          )}

          {invalidRange && <div className="alert error" role="alert">The start date must be on or before the end date.</div>}

          {showUploads && ['overview', 'reports', 'reconcile'].includes(tab) && (
            <>
              <div className="metric-grid">
                <div className="metric">
                  <span>Qualified views</span>
                  <strong>{selectedRows.reduce((n, r) => n + r.qualifiedViews, 0).toLocaleString()}</strong>
                  <small>{selectedRows.reduce((n, r) => n + r.totalViews, 0).toLocaleString()} total views in selection</small>
                </div>
                <div className="metric">
                  <span>Gross allocation</span>
                  <strong>{money(selectedGross)}</strong>
                  <small>{result.months.length} monthly revenue pools in range</small>
                </div>
                <div className="metric accent">
                  <span>Provider payouts</span>
                  <strong>{money(selectedPayout)}</strong>
                  <small>Assigned titles · before payment recording</small>
                </div>
                <button className="metric metric-button" onClick={() => setTab('reconcile')}>
                  <span>Unassigned titles</span>
                  <strong>
                    {result.unassigned.length}
                    <ArrowRight size={22} />
                  </strong>
                  <small>{money(unassignedGross)} gross awaiting ownership</small>
                </button>
              </div>

              {result.missingMonths.length > 0 && (
                <div className="alert warning">
                  <AlertTriangle size={18} />
                  <span>
                    Revenue is missing for {result.missingMonths.join(', ')}. Payouts containing those months remain pending.
                  </span>
                  <button className="text-button" onClick={() => setTab('revenues')}>
                    Add revenue
                  </button>
                </div>
              )}
            </>
          )}

          {tab === 'overview' && showUploads && (
            <>
              <div className="overview-split">
                <section className="intro-card">
                  <span className="badge green">MONTHLY PAYMENT WORKFLOW</span>
                  <h2>
                    A clear path from views<br />to provider earnings.
                  </h2>
                  <p>
                    Upload all report categories, reconcile title ownership, and enter the month's actual revenue. Then review
                    and save a provider statement.
                  </p>
                  <button className="button primary" onClick={() => setTab('reports')}>
                    Open provider reports
                    <ArrowRight size={16} />
                  </button>
                </section>
                <div className="workflow-steps">
                  <StepLink
                    number="01"
                    title="Import consumption reports"
                    text={`${w.imports.length} reports · ${allResult.records.length} unique rows`}
                    onClick={() => setTab('imports')}
                  />
                  <StepLink
                    number="02"
                    title="Reconcile your catalog"
                    text={`${result.unassigned.length} active titles need a provider`}
                    onClick={() => setTab('reconcile')}
                  />
                  <StepLink
                    number="03"
                    title="Review revenue & statements"
                    text="Monthly pools, shares, and frozen payment records"
                    onClick={() => setTab('revenues')}
                  />
                </div>
              </div>

              <Panel
                title="Provider earnings in this period"
                eyebrow="PAYMENT OVERVIEW"
                action={<DownloadButton onClick={exportRegister} disabled={invalidRange}>Export register</DownloadButton>}
              >
                {providerSummaries.length ? (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Content provider</th>
                          <th className="numeric">Active titles</th>
                          <th className="numeric">Qualified views</th>
                          <th className="numeric">Gross allocation</th>
                          <th className="numeric">Provider payout</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {providerSummaries.map(({ p, rows, views, gross, payout }) => (
                          <tr key={p.id}>
                            <td>
                              <strong>{p.name}</strong>
                              <small>{p.sharePct}% default agreement</small>
                            </td>
                            <td className="numeric">{rows.length}</td>
                            <td className="numeric">{views.toLocaleString()}</td>
                            <td className="numeric">{money(gross)}</td>
                            <td className="numeric payout">{money(payout)}</td>
                            <td>
                              <button
                                className="text-button"
                                onClick={() => {
                                  setProviderId(p.id);
                                  setTab('reports');
                                }}
                              >
                                View report
                                <ArrowRight size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                        {result.unassigned.length > 0 && (
                          <tr key="unassigned-summary">
                            <td>
                              <strong>Unassigned titles ({result.unassigned.length})</strong>
                              <small>
                                {result.unassigned
                                  .slice(0, 4)
                                  .map(u => u.title)
                                  .join(', ')}
                                {result.unassigned.length > 4 ? ` +${result.unassigned.length - 4} more` : ''}
                              </small>
                            </td>
                            <td className="numeric">{result.unassigned.length}</td>
                            <td className="numeric">
                              {result.unassigned.reduce((n, r) => n + r.qualifiedViews, 0).toLocaleString()}
                            </td>
                            <td className="numeric">{money(unassignedGross)}</td>
                            <td className="numeric payout">Held unassigned</td>
                            <td>
                              <button
                                className="text-button"
                                onClick={() => {
                                  setProviderId('unassigned');
                                  setTab('reports');
                                }}
                              >
                                View titles
                                <ArrowRight size={14} />
                              </button>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                ) : result.unassigned.length ? (
                  <div className="form-stack">
                    <p className="panel-description">
                      No assigned providers have consumption in this period, but <strong>{result.unassigned.length}</strong> unassigned title{result.unassigned.length === 1 ? '' : 's'} ({result.unassigned.map(u => u.title).join(', ')}) recorded views.
                    </p>
                    <div>
                      <button
                        className="button secondary"
                        onClick={() => {
                          setReconcileScope('period');
                          setTab('reconcile');
                        }}
                      >
                        Assign in Reconcile
                      </button>
                    </div>
                  </div>
                ) : (
                  <Empty>No assigned titles have consumption in this period.</Empty>
                )}
              </Panel>

              <Panel title="Monthly allocation controls" eyebrow="RECONCILIATION">
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th>Uploaded qualified views</th>
                        <th>Workbook control</th>
                        <th>Revenue pool</th>
                        <th>Report completeness</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.months.map(m => (
                        <tr key={m.month}>
                          <td>{m.month}</td>
                          <td>{m.qualifiedViews}</td>
                          <td>
                            {m.controlViews ?? 'Not entered'}
                            {m.controlViews !== null && m.controlViews !== m.qualifiedViews && (
                              <small className="warning-text">Difference: {m.qualifiedViews - m.controlViews}</small>
                            )}
                          </td>
                          <td>{money(m.poolCents)}</td>
                          <td>
                            <span className={`badge ${m.complete ? 'green' : 'amber'}`}>
                              {m.complete ? 'Confirmed complete' : 'Needs confirmation'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="panel-description">
                  Each monthly pool is divided by all uploaded qualified views, including unassigned titles. Filters never
                  redistribute the full pool to a single provider.
                </p>
              </Panel>
            </>
          )}

          {tab === 'reports' && showUploads && (
            <Panel
              title={selectedProvider ? `${selectedProvider.name} statement` : 'Title performance & revenue'}
              eyebrow={`${uploadStart || 'First date'} to ${endDate || 'Latest date'}`}
              action={
                <div className="heading-actions">
                  <DownloadButton onClick={exportCurrent} disabled={invalidRange}>
                    Summary CSV
                  </DownloadButton>
                  <DownloadButton onClick={exportDetailedEngagement} disabled={invalidRange || !selectedRows.length}>
                    Detailed Engagement CSV
                  </DownloadButton>
                  <button
                    className="button primary"
                    disabled={
                      !canEdit ||
                      !startDate ||
                      startDate < UPLOAD_WORKFLOW_START ||
                      !selectedProvider ||
                      !selectedRows.length ||
                      invalidRange ||
                      busy ||
                      Boolean(statementInputError) ||
                      selectedRows.some(r => r.payoutCents === null)
                    }
                    onClick={() => void saveStatement()}
                  >
                    <FileCheck2 size={16} />
                    Save reviewed statement
                  </button>
                </div>
              }
            >
              <div className="table-toolbar">
                <label className="search-field">
                  <Search size={16} />
                  <input
                    placeholder="Find a title or episode…"
                    aria-label="Search report titles"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                  />
                </label>
                <span className="muted">
                  {selectedRows.length} titles · Exports include all titles for the selected provider and dates
                </span>
              </div>
              {!selectedProvider && (
                <p className="panel-description">
                  Select a content provider to save a statement with frozen source inputs. CSV exports can also include all
                  providers or unassigned titles.
                </p>
              )}
              {sourceAware && period.history && period.uploads && (
                <p className="panel-description">
                  Select a period starting in September 2026 or later to save a new workflow statement. Export the historical
                  actuals separately above.
                </p>
              )}
              {selectedProvider && statementInputError && (
                <p className="panel-description" role="status">
                  {statementInputError}
                </p>
              )}
              <TitleTable
                rows={displayedRows}
                providers={sortedProviders}
                catalog={catalog}
                episodesByTitleId={episodesByTitleId}
                engagementByTitleId={engagementByTitleId}
                searchQuery={query}
              />
            </Panel>
          )}

          {tab === 'reconcile' && (() => {
            const unassignedRows = reconcileScope === 'all' ? (allResult?.unassigned ?? []) : (result?.unassigned ?? []);
            const exportFilename =
              reconcileScope === 'all'
                ? `baze-unassigned-all-periods-from-${PAYOUT_START_MONTH}.csv`
                : `baze-unassigned-${startDate}-${endDate}.csv`;
            const exportStart = reconcileScope === 'all' ? `${PAYOUT_START_MONTH}-01` : startDate;
            const exportEnd = reconcileScope === 'all' ? '' : endDate;

            return (
              <Panel
                title="Titles awaiting provider assignment"
                eyebrow="UNASSIGNED EARNINGS"
                action={
                  <DownloadButton
                    onClick={() =>
                      downloadFile(exportFilename, titleReportCsv(unassignedRows, exportStart, exportEnd))
                    }
                  >
                    Export unassigned
                  </DownloadButton>
                }
              >
                <p className="panel-description">
                  Content ownership is consistent to the provider across all reporting months. Once you assign a title to a
                  provider, that reconciliation spreads through to every month back to January.
                </p>

                <div className="table-toolbar" style={{ flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '11px', fontWeight: 650, color: '#526959' }}>
                    Reconciliation scope:
                    <select
                      value={reconcileScope}
                      onChange={e => setReconcileScope(e.target.value as 'all' | 'period')}
                      style={{ border: '1px solid #dce4dd', borderRadius: '6px', background: '#fff', padding: '6px 10px', fontSize: '11px', color: '#354b3b' }}
                    >
                      <option value="all">
                        All reporting periods (Jan 2026 – Present · {allResult?.unassigned.length ?? 0} titles)
                      </option>
                      <option value="period">
                        Selected period only ({startDate} to {endDate} · {result?.unassigned.length ?? 0} titles)
                      </option>
                    </select>
                  </label>
                  <span className="muted" style={{ fontSize: '10px' }}>
                    {unassignedRows.length} title{unassignedRows.length === 1 ? '' : 's'} awaiting ownership
                  </span>
                </div>

                <TitleTable
                  rows={unassignedRows}
                  onProvider={canEdit ? assignTitle : undefined}
                  onAlias={canEdit ? matchAlias : undefined}
                  providers={sortedProviders}
                  catalog={catalog}
                  episodesByTitleId={reconcileScope === 'all' ? allEpisodesByTitleId : episodesByTitleId}
                />
              </Panel>
            );
          })()}

          {tab === 'catalog' && (
            <CatalogManager
              readOnly={!canEdit}
              titles={catalog}
              providers={w.providers}
              onSaveTitle={saveTitle}
              onSaveProvider={saveProvider}
              onDeleteProvider={deleteProvider}
              onRestoreProvider={restoreProvider}
            />
          )}

          {tab === 'revenues' && (
            <>
              <p className="panel-description">
                Historical revenues through August 2026 are already recorded in Workbook actuals. Enter new workflow revenues from
                September 2026 onward here. Blank revenue remains pending until the actual amount is provided.
              </p>
              <RevenueManager
                readOnly={!canEdit}
                months={allResult.months.filter(m => m.month >= PAYOUT_START_MONTH)}
                pools={Object.fromEntries(Object.entries(w.monthlyPools).filter(([m]) => m >= PAYOUT_START_MONTH))}
                onSave={savePool}
              />
            </>
          )}

          {tab === 'close' && (
            <MonthlyCloseChecklist
              workspace={w}
              allocations={allResult.months.filter(m => m.month >= PAYOUT_START_MONTH)}
              historyMonths={availableHistoryMonths.filter(m => m >= PAYOUT_START_MONTH)}
              onNavigate={step => {
                setTab(step === 'payment' ? 'payments' : step);
                setProviderId('');
                setQuery('');
              }}
            />
          )}

          {tab === 'imports' && (
            <>
              <Panel
                title="Consumption report library"
                eyebrow="SOURCE DATA"
                action={
                  canEdit && (
                    <button className="button primary" onClick={() => inputRef.current?.click()} disabled={busy}>
                      <Plus size={16} />
                      Upload CSV
                    </button>
                  )
                }
              >
                <p className="panel-description">
                  Upload each category report for the month. Identical rows are counted once across overlapping reports.
                  Conflicting revisions require removal of the superseded report before import. Removing a report does not
                  alter saved statements.
                </p>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Report filename</th>
                        <th>Reporting period</th>
                        <th className="numeric">Source rows</th>
                        <th className="numeric">Qualified views</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {w.imports.map(i => {
                        const distinctContents = [...new Set(i.records.map(r => r.content.trim()))].sort((a, b) => a.localeCompare(b));
                        const distinctEpisodes = [
                          ...new Set(
                            i.records
                              .map(r => ({ c: r.content.trim(), e: r.episodeTitle?.trim() || '' }))
                              .filter(x => x.e && x.e.toLowerCase() !== 'full episode' && titleKey(x.e) !== titleKey(x.c))
                              .map(x => `${x.e} (${x.c})`)
                          ),
                        ].sort((a, b) => a.localeCompare(b));
                        return (
                        <tr key={i.id}>
                          <td>
                            <strong>{i.name}</strong>
                            <small>SHA-256 {i.sha256.slice(0, 16)}…</small>
                            <details style={{ marginTop: '4px', fontSize: '11px', color: '#526959' }}>
                              <summary style={{ cursor: 'pointer', userSelect: 'none' }}>
                                {distinctContents.length} content title{distinctContents.length === 1 ? '' : 's'}
                                {distinctEpisodes.length > 0 ? ` · ${distinctEpisodes.length} episode${distinctEpisodes.length === 1 ? '' : 's'}` : ''}
                              </summary>
                              <div style={{ marginTop: '4px', paddingLeft: '8px', borderLeft: '2px solid #dce4dd', maxHeight: '140px', overflowY: 'auto' }}>
                                <div>
                                  <strong>Content:</strong> {distinctContents.join(', ')}
                                </div>
                                {distinctEpisodes.length > 0 && (
                                  <div style={{ marginTop: '4px' }}>
                                    <strong>Episodes:</strong> {distinctEpisodes.join(', ')}
                                  </div>
                                )}
                              </div>
                            </details>
                          </td>
                          <td>
                            {i.startDate}
                            <small>to {i.endDate}</small>
                          </td>
                          <td className="numeric">{i.records.length}</td>
                          <td className="numeric">{i.records.reduce((n, r) => n + r.qualifiedViews, 0).toLocaleString()}</td>
                          <td>
                            <div className="row-actions">
                              <button
                                className="text-button"
                                onClick={() => {
                                  if (i.startDate.slice(0, 7) === i.endDate.slice(0, 7)) {
                                    const range = getMonthDateRange(i.startDate.slice(0, 7));
                                    setStartDate(range.startDate);
                                    setEndDate(range.endDate);
                                  } else {
                                    setStartDate(i.startDate);
                                    setEndDate(i.endDate);
                                  }
                                  setReportSource(i.endDate < UPLOAD_WORKFLOW_START ? 'uploads' : 'auto');
                                  setProviderId('');
                                  setQuery('');
                                  setTab('reports');
                                }}
                              >
                                View in reports
                              </button>
                              {canEdit && (
                                <button className="text-button danger" onClick={() => setRemoveImport(i)}>
                                  Remove
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="source-footer">
                  <span>
                    <strong>{allResult.records.length}</strong> unique consumption rows in the workspace
                  </span>
                  {canEdit && (
                    <button className="text-button" onClick={() => backupRef.current?.click()}>
                      Restore workspace backup
                    </button>
                  )}
                </div>
              </Panel>
              <Panel title="Change history" eyebrow="RECENT WORKSPACE CHANGES">
                {w.events.length ? (
                  <div className="event-list">
                    {w.events.slice((historyPage - 1) * 15, historyPage * 15).map(e => (
                      <div key={e.id}>
                        <CheckCircle2 size={16} />
                        <span>
                          {e.message}
                          <small>{new Date(e.at).toLocaleString('en-KE')}</small>
                        </span>
                      </div>
                    ))}
                    <div className="pagination">
                      <button disabled={historyPage === 1} onClick={() => setHistoryPage(p => p - 1)}>
                        Previous
                      </button>
                      <span>Page {historyPage}</span>
                      <button disabled={historyPage * 15 >= w.events.length} onClick={() => setHistoryPage(p => p + 1)}>
                        Next
                      </button>
                    </div>
                  </div>
                ) : (
                  <Empty>
                    Your changes will appear here. The four supplied reports and workbook catalog are loaded as the starting
                    workspace.
                  </Empty>
                )}
              </Panel>
            </>
          )}

          {tab === 'payments' && (
            <ProviderPaymentTracker
              readOnly={!canEdit}
              workspace={w}
              onSave={saveProviderPayment}
              onSaveMany={saveManyProviderPayments}
              onRemove={removeProviderPayment}
            />
          )}

          {tab === 'statements' && (
            <Panel title="Saved provider statements" eyebrow="FINANCE PAYMENT REGISTER">
              <p className="panel-description">
                Statements preserve the reports, title ownership, monthly revenue, and provider shares used when they were
                reviewed. To record whether Finance paid a provider for a month, use <strong>Provider payments</strong>.
              </p>
              {w.statements.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Statement / provider</th>
                        <th>Period</th>
                        <th className="numeric">Payout</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {w.statements.map(s => {
                        const stale = s.status === 'reviewed' && statementIsStale(s, w);
                        return (
                          <tr key={s.id}>
                            <td>
                              <strong>{s.provider}</strong>
                              <small>{s.id}</small>
                            </td>
                            <td>
                              {s.startDate}
                              <small>to {s.endDate}</small>
                            </td>
                            <td className="numeric payout">{money(s.payoutCents)}</td>
                            <td>
                              <span className={`badge ${s.status === 'paid' ? 'green' : 'amber'}`}>
                                {s.status === 'paid'
                                  ? 'Payment recorded on statement'
                                  : stale
                                    ? 'Re-review required'
                                    : 'Reviewed'}
                              </span>
                              <small>{stale ? 'Inputs changed after review' : s.paymentReference}</small>
                            </td>
                            <td>
                              <div className="row-actions">
                                <button className="text-button" onClick={() => setActiveStatement(s)}>
                                  Open
                                </button>
                                <button
                                  className="text-button"
                                  onClick={() => void statementPdf(s).catch(e => setError(e.message))}
                                >
                                  PDF
                                </button>
                                {stale && (
                                  <button
                                    className="text-button"
                                    onClick={() => {
                                      setStartDate(s.startDate);
                                      setEndDate(s.endDate);
                                      setProviderId(s.providerId);
                                      setReportSource('auto');
                                      setQuery('');
                                      setTab('reports');
                                    }}
                                  >
                                    Re-review statement
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>No statements saved yet. Choose a provider report and save a reviewed statement.</Empty>
              )}
            </Panel>
          )}

          {tab === 'access' && canManageAccess && <WorkspaceAccessManager />}

          <footer className="workspace-footer">
            <span>Baze · Content provider reconciliation</span>
            <span>
              {__BAZE_CLOUD__
                ? 'Shared workspace. Keep regular backups and check save status.'
                : 'Data stays in this browser. Keep regular workspace backups.'}
            </span>
            <small>Created by Peterson for Onfon Baze reconciliation</small>
          </footer>
        </main>
      </div>

      {pendingImport && importCheck && (
        <Dialog title="Review consumption import" onClose={() => setPendingImport(null)}>
          <div className="form-stack">
            <p className="filename">{pendingImport.name}</p>
            <div className="import-stats">
              <div>
                <strong>{importCheck.newRows}</strong>
                <small>New rows</small>
              </div>
              <div>
                <strong>{importCheck.duplicateRows}</strong>
                <small>Duplicate rows skipped</small>
              </div>
              <div>
                <strong>{importCheck.conflicts.length}</strong>
                <small>Conflicting rows</small>
              </div>
            </div>
            <p>
              {pendingImport.startDate} to {pendingImport.endDate}
            </p>
            <div style={{ fontSize: '11px', color: '#354b3b', background: '#f5f8f5', padding: '8px 10px', borderRadius: '6px', maxHeight: '110px', overflowY: 'auto' }}>
              <strong>Content titles in file ({new Set(pendingImport.records.map(r => r.content.trim())).size}):</strong>{' '}
              {[...new Set(pendingImport.records.map(r => r.content.trim()))].sort((a, b) => a.localeCompare(b)).join(', ')}
            </div>
            {importCheck.duplicateFile && <div className="alert warning">This exact file is already in the workspace.</div>}
            {importCheck.conflicts.length > 0 && (
              <div className="alert error">
                <span>
                  Import blocked. These records differ from a previously imported report:
                  <br />
                  {importCheck.conflicts.slice(0, 6).join('; ')}. Remove the superseded source report first.
                </span>
              </div>
            )}
            <p className="muted">
              The report is added to the existing library and the active reporting period will switch to match this report. New titles appear in Reconciliation unless they match a catalog name
              or alias. Affected months must be reconfirmed complete.
            </p>
            <button
              className="button primary"
              disabled={importCheck.duplicateFile || importCheck.conflicts.length > 0 || importCheck.newRows === 0}
              onClick={() => {
                const incoming = pendingImport;
                update(`Imported ${incoming.name}`, previous => {
                  const checked = checkImport(previous, incoming);
                  if (checked.conflicts.length || checked.duplicateFile) return previous;
                  const pools = { ...previous.monthlyPools };
                  for (const month of new Set(incoming.records.map(r => r.date.slice(0, 7)))) {
                    pools[month] = {
                      ...(pools[month] ?? { amountKES: null, controlViews: null, note: '' }),
                      complete: false,
                    };
                  }
                  return { ...previous, imports: [...previous.imports, incoming], monthlyPools: pools };
                });
                if (incoming.startDate.slice(0, 7) === incoming.endDate.slice(0, 7)) {
                  const range = getMonthDateRange(incoming.startDate.slice(0, 7));
                  setStartDate(range.startDate);
                  setEndDate(range.endDate);
                } else {
                  setStartDate(incoming.startDate);
                  setEndDate(incoming.endDate);
                }
                setReportSource(incoming.endDate < UPLOAD_WORKFLOW_START ? 'uploads' : 'auto');
                setProviderId('');
                setQuery('');
                setPendingImport(null);
                setTab('reports');
              }}
            >
              Import {importCheck.newRows} new rows
            </button>
          </div>
        </Dialog>
      )}

      {removeImport && (
        <Dialog title="Remove consumption report?" onClose={() => setRemoveImport(null)}>
          <div className="form-stack">
            <p>{removeImport.name}</p>
            <p>Live calculations will update. Saved statements retain their source data. Rows also present in another report remain available.</p>
            <button
              className="button danger-button"
              onClick={() => {
                const report = removeImport;
                update(`Removed ${report.name}`, previous => {
                  const pools = { ...previous.monthlyPools };
                  for (const month of new Set(report.records.map(r => r.date.slice(0, 7)))) {
                    if (pools[month]) pools[month] = { ...pools[month], complete: false };
                  }
                  return { ...previous, imports: previous.imports.filter(i => i.id !== report.id), monthlyPools: pools };
                });
                setRemoveImport(null);
              }}
            >
              Remove report
            </button>
          </div>
        </Dialog>
      )}

      {pendingBackup && (
        <Dialog title="Restore this workspace backup?" onClose={() => setPendingBackup(null)}>
          <div className="form-stack">
            <p>
              This backup contains {pendingBackup.providers.length} providers, {pendingBackup.imports.length} reports, and{' '}
              {pendingBackup.statements.length} saved statements.
            </p>
            <p>
              Restoring replaces the current workspace for everyone using it. Download the current backup first if you need to
              keep both.
            </p>
            <DownloadButton
              onClick={() => downloadFile('baze-before-restore.json', JSON.stringify(w, null, 2), 'application/json')}
            >
              Download current backup
            </DownloadButton>
            <button
              className="button primary"
              disabled={!canEdit}
              onClick={() => {
                if (!canEdit) return;
                const incomingIds = new Set(pendingBackup.statements.map(s => s.id));
                const missingStatements = w.statements.filter(s => !incomingIds.has(s.id));
                if (missingStatements.length > 0) {
                  setError(
                    `Backup restore blocked: ${missingStatements.length} saved statement(s) in the current workspace are missing from this backup (${missingStatements.map(s => s.id).join(', ')}). Saved statements cannot be removed.`
                  );
                  setPendingBackup(null);
                  return;
                }
                update('Restored workspace from backup', () => pendingBackup);
                setPendingBackup(null);
                setProviderId('');
                setActiveStatement(null);
              }}
            >
              Restore workspace
            </button>
          </div>
        </Dialog>
      )}

      {activeStatement && (
        <Dialog title={`${activeStatement.provider} · ${activeStatement.id}`} onClose={() => setActiveStatement(null)}>
          <div className="form-stack">
            <p>
              {activeStatement.startDate} to {activeStatement.endDate}
              <br />
              Reviewed {new Date(activeStatement.createdAt).toLocaleString('en-KE')}
            </p>
            <div className="statement-total">
              <span>Provider payout</span>
              <strong>{money(activeStatement.payoutCents)}</strong>
            </div>
            <p className="muted">
              {activeStatement.rows.length} titles ·{' '}
              {activeStatement.rows.reduce((n, r) => n + r.qualifiedViews, 0)} qualified views ·{' '}
              {money(activeStatement.grossCents)} gross
            </p>
            <small className="digest">Input SHA-256: {activeStatement.inputDigest}</small>
            <div className="heading-actions">
              <DownloadButton
                onClick={() => {
                  const statementEngagement = buildTitleEngagementSummary(
                    uniqueRecords(activeStatement.inputs.reports),
                    activeStatement.inputs.titles,
                    activeStatement.startDate,
                    activeStatement.endDate
                  );
                  downloadFile(
                    `${activeStatement.id}.csv`,
                    titleReportCsv(
                      activeStatement.rows,
                      activeStatement.startDate,
                      activeStatement.endDate,
                      statementEngagement
                    )
                  );
                }}
              >
                Summary CSV
              </DownloadButton>
              <DownloadButton
                onClick={() =>
                  downloadFile(
                    `${activeStatement.id}-detailed-engagement.csv`,
                    detailedEngagementReportCsv(
                      uniqueRecords(activeStatement.inputs.reports),
                      activeStatement.rows,
                      activeStatement.inputs.titles,
                      activeStatement.startDate,
                      activeStatement.endDate
                    )
                  )
                }
              >
                Detailed Engagement CSV
              </DownloadButton>
              <DownloadButton onClick={() => void statementPdf(activeStatement).catch(e => setError(e.message))}>
                PDF
              </DownloadButton>
              <DownloadButton
                onClick={() =>
                  downloadFile(`${activeStatement.id}-inputs.json`, JSON.stringify(activeStatement, null, 2), 'application/json')
                }
              >
                Full inputs
              </DownloadButton>
            </div>
          </div>
        </Dialog>
      )}

      <PlatformAssistant
        workspace={w}
        currentTab={tab}
        onNavigate={nextTab => setTab(nextTab)}
        onSelectProvider={id => setProviderId(id)}
        onTriggerUpload={canEdit ? () => inputRef.current?.click() : undefined}
        externalOpen={assistantOpen}
        onExternalOpenHandled={() => setAssistantOpen(null)}
      />
    </div>
  );
}
