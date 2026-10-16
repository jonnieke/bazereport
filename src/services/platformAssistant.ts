import type { SettlementWorkspace } from '../types/settlement';
import { catalogWithDiscoveredTitles, calculateSettlement } from './settlementEngine';
import { PAYOUT_START_MONTH, PAYOUT_THRESHOLD_CENTS } from './payoutBalances';

export type AssistantTabId =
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

export interface AssistantAction {
  label: string;
  tab?: AssistantTabId;
  providerId?: string;
  startDate?: string;
  endDate?: string;
  startTour?: boolean;
  triggerUpload?: boolean;
}

export interface AssistantReply {
  id: string;
  headline: string;
  body: string;
  bullets?: string[];
  tip?: string;
  actions: AssistantAction[];
  aiModel?: string;
}

export interface PlatformFeatureItem {
  id: string;
  title: string;
  tab: AssistantTabId;
  category: 'workflow' | 'analytics' | 'payments' | 'admin';
  categoryLabel: string;
  summary: string;
  howToUse: string[];
  keywords: string[];
}

export interface TourStep {
  stepNumber: number;
  id: string;
  title: string;
  tab: AssistantTabId;
  eyebrow: string;
  description: string;
  checklist: string[];
  proTip: string;
}

export const PLATFORM_FEATURES: PlatformFeatureItem[] = [
  {
    id: 'feat-overview',
    title: 'Workspace Overview & Quick Start',
    tab: 'overview',
    category: 'workflow',
    categoryLabel: 'Monthly Workflow',
    summary: 'Executive summary of qualified views, gross revenue, provider payouts, and direct links to the 4 core settlement steps.',
    howToUse: [
      'Check top-level KPI cards for qualified views, gross pool, and unassigned revenue.',
      'Click any provider tile to filter statements to that specific partner.',
      'Use the numbered workflow links to step through the monthly settlement.',
    ],
    keywords: ['overview', 'home', 'dashboard', 'start', 'begin', 'summary', 'kpi', 'welcome'],
  },
  {
    id: 'feat-imports',
    title: '1. Upload & Manage Consumption Reports',
    tab: 'imports',
    category: 'workflow',
    categoryLabel: 'Monthly Workflow',
    summary: 'Import monthly VOD consumption CSV files, inspect SHA-256 file fingerprints, and automatically deduplicate overlapping records.',
    howToUse: [
      'Click "Upload report" in the top right to select a consumption CSV file.',
      'Review the staging dialog showing row counts, date ranges, and qualified views before confirming.',
      'Delete or audit previously imported CSV files in the report library.',
    ],
    keywords: ['upload', 'csv', 'import', 'file', 'consumption', 'views', 'report', 'deduplicate', 'step 1'],
  },
  {
    id: 'feat-revenues',
    title: '2. Enter Monthly Revenue Pools',
    tab: 'revenues',
    category: 'workflow',
    categoryLabel: 'Monthly Workflow',
    summary: 'Record the actual monthly Baze VOD revenue pool (in KES) and confirm when all consumption reports for a month are complete.',
    howToUse: [
      'Enter the total monthly revenue pool in KES for each reporting month.',
      'Optionally enter control view counts to cross-verify against uploaded CSVs.',
      'Check "All consumption reports for this month are uploaded" to unlock official statements.',
    ],
    keywords: ['revenue', 'pool', 'money', 'kes', 'ksh', 'monthly pool', 'earnings', 'complete', 'step 2'],
  },
  {
    id: 'feat-reconcile',
    title: '3. Reconcile Unassigned Content Ownership',
    tab: 'reconcile',
    category: 'workflow',
    categoryLabel: 'Monthly Workflow',
    summary: 'Assign unattributed video titles to their rightful content provider. Ownership automatically spreads retroactively back to January 2026.',
    howToUse: [
      'Switch between "All reporting periods (Jan 2026 – Present)" or "Selected period only".',
      'Select a provider from the dropdown next to any unassigned title, or merge it as an alias of an existing catalog title.',
      'Once assigned, earnings immediately credit the provider across all historical and uploaded months.',
    ],
    keywords: ['reconcile', 'unassigned', 'assign', 'ownership', 'owner', 'orphan', 'alias', 'spread', 'january', 'step 3'],
  },
  {
    id: 'feat-reports',
    title: '4. Provider Performance & Statements',
    tab: 'reports',
    category: 'workflow',
    categoryLabel: 'Monthly Workflow',
    summary: 'View title-by-title revenue allocations, filter by provider, export CSV/PDF statements, and save reviewed provider statements.',
    howToUse: [
      'Select a Content Provider from the filter bar to isolate their titles and payout share.',
      'Click "Save reviewed statement" to freeze an auditable snapshot for the provider.',
      'Click "Export CSV" or generate a formatted PDF statement for partner distribution.',
    ],
    keywords: ['provider report', 'statement', 'pdf', 'export', 'csv', 'allocation', 'share', 'step 4'],
  },
  {
    id: 'feat-statements',
    title: '5. Saved Statements Register',
    tab: 'statements',
    category: 'payments',
    categoryLabel: 'Payments & History',
    summary: 'Audit register of frozen provider statements with cryptographic input digests, stale-input detection, and PDF downloads.',
    howToUse: [
      'Inspect saved statements to verify whether underlying catalog or revenue inputs changed since review.',
      'Click "View / PDF" to open the printable statement modal and download an official PDF.',
      'Record payment references directly against reviewed statements.',
    ],
    keywords: ['saved statements', 'frozen', 'audit', 'digest', 'stale', 'pdf', 'reviewed', 'step 5'],
  },
  {
    id: 'feat-payments',
    title: '6. Provider Payment Tracker (KES 1,000 Threshold)',
    tab: 'payments',
    category: 'payments',
    categoryLabel: 'Payments & History',
    summary: 'Cumulative unpaid balance tracker backdating to January 2026 with a KES 1,000 minimum payout threshold and Paid/Unpaid toggles.',
    howToUse: [
      'Filter providers by "Payable (>= KES 1,000)", "Carry-forward (< KES 1,000)", or "Settled".',
      'Click "View months" on any provider to expand their month-by-month breakdown back to January 2026.',
      'Toggle individual months Paid/Unpaid or click "Mark all unpaid as paid" once disbursement is made.',
    ],
    keywords: ['payment', 'paid', 'unpaid', 'threshold', '1000', '1,000', 'carry-forward', 'cumulative', 'balance', 'settled', 'step 6'],
  },
  {
    id: 'feat-close',
    title: '7. Monthly Close Checklist',
    tab: 'close',
    category: 'workflow',
    categoryLabel: 'Monthly Workflow',
    summary: '5-step governance checklist ensuring imports, revenue pools, title ownership, statements, and payments are complete for every month.',
    howToUse: [
      'Review each month from January 2026 to present to see its 5-step completion score.',
      'Sort provider payment rows from High-to-Low, Low-to-High, or Alphabetical.',
      'Click any incomplete checklist item to jump directly to the screen needed to finish it.',
    ],
    keywords: ['close', 'checklist', 'month close', 'governance', 'complete', 'status', 'sort', 'step 7'],
  },
  {
    id: 'feat-analytics',
    title: 'State-of-the-Art Video Analytics & Creator Advisory',
    tab: 'analytics',
    category: 'analytics',
    categoryLabel: 'Analytics & Reports',
    summary: 'Interactive charts comparing Movies vs Series vs Shorts, multi-month provider tracking, episode retention funnels, and Creator Advisory playbooks.',
    howToUse: [
      'Use the 5 sub-tabs: Overview & Trends, Movies vs Series vs Shorts, Provider Tracking, Content & Episodes, and Provider Advisory Playbook.',
      'Hover over daily trajectory charts to compare selected vs prior period performance.',
      'Open "Provider Advisory Playbook" and click "Copy Partner Advisory Note" to send data-backed creative advice to providers.',
    ],
    keywords: ['analytics', 'charts', 'graphs', 'movies', 'series', 'shorts', 'format', 'advisory', 'trending', 'traction', 'funnel', 'episodes', '10s', 'hook'],
  },
  {
    id: 'feat-summaries',
    title: 'Monthly Revenue Summaries',
    tab: 'summaries',
    category: 'analytics',
    categoryLabel: 'Analytics & Reports',
    summary: 'Unified multi-month revenue table combining historical workbook actuals (through Aug 2026) and uploaded reports (Sep 2026+).',
    howToUse: [
      'Select any date range to view monthly gross revenue, provider shares, and Baze company retention.',
      'Export the multi-month summary table to CSV for finance reporting.',
    ],
    keywords: ['revenue summary', 'summaries', 'monthly table', 'company share', 'onfon', 'gross'],
  },
  {
    id: 'feat-history',
    title: 'Recorded Workbook Actuals (Jul 2021 – Aug 2026)',
    tab: 'history',
    category: 'payments',
    categoryLabel: 'Payments & History',
    summary: 'Authoritative archive of 60+ months of historical reconciliation actuals imported from the August 2026 Excel workbook.',
    howToUse: [
      'Browse or search 5,800+ historical title rows and provider sections from July 2021 to August 2026.',
      'Use "Items needing review" to resolve missing view counts or duplicate workbook sheet versions.',
      'Export historical actuals to CSV.',
    ],
    keywords: ['workbook', 'history', 'actuals', 'excel', '2021', '2022', '2023', '2024', '2025', 'august 2026', 'archive'],
  },
  {
    id: 'feat-catalog',
    title: 'Manage Providers & Titles Catalog',
    tab: 'catalog',
    category: 'admin',
    categoryLabel: 'Workspace Admin',
    summary: 'Add or edit content providers, configure revenue share percentages (e.g. 60%), manage title ownership, aliases, and recover deleted providers.',
    howToUse: [
      'Create new content providers with their default revenue share %, email, and payment details.',
      'Assign or reassign titles, set custom title-level revenue splits, or add spelling aliases.',
      'Safely remove or restore soft-deleted provider accounts without losing historical data.',
    ],
    keywords: ['catalog', 'providers', 'titles', 'add provider', 'share percentage', '60%', 'alias', 'delete provider', 'restore'],
  },
  {
    id: 'feat-access',
    title: 'Workspace Access & Team Roles',
    tab: 'access',
    category: 'admin',
    categoryLabel: 'Workspace Admin',
    summary: 'Provision accounts, invite team members, and manage role-based permissions (Admin, Editor, Viewer).',
    howToUse: [
      'Create or invite users by email and assign them Admin, Editor, or Viewer access.',
      'Update existing user roles or revoke workspace access.',
    ],
    keywords: ['access', 'users', 'roles', 'admin', 'editor', 'viewer', 'permissions', 'invite', 'account', 'login'],
  },
];

export const ONBOARDING_TOUR_STEPS: TourStep[] = [
  {
    stepNumber: 1,
    id: 'tour-overview',
    title: 'Welcome to Baze Settlement & Analytics',
    tab: 'overview',
    eyebrow: 'First-Timer Orientation',
    description:
      'Baze turns raw video-on-demand consumption logs and monthly revenue pools into accurate, auditable content provider payouts and creative performance insights.',
    checklist: [
      'Use the left sidebar to navigate between the 7-step Monthly Workflow, Analytics, and Admin tools.',
      'Use the top filter bar on any screen to switch Reporting Months or filter by a specific Content Provider.',
      'Your work saves automatically and can be backed up as a JSON file at any time.',
    ],
    proTip: 'You can click "Sync & View Screen" on any tour step to jump directly to that page while keeping this guide open!',
  },
  {
    stepNumber: 2,
    id: 'tour-imports',
    title: 'Step 1: Upload Consumption CSV Reports',
    tab: 'imports',
    eyebrow: 'Monthly Workflow · Step 1 of 7',
    description:
      'Every settlement cycle begins by uploading your raw VOD consumption CSV reports. The system validates every row and prevents duplicate counting.',
    checklist: [
      'Click "Upload report" in the top-right header to select a consumption CSV.',
      'Verify total views, qualified views (>= 10 seconds), and date boundaries in the preview dialog.',
      'Confirm import to add the report to your library.',
    ],
    proTip: 'Only Qualified Views (watched for 10 seconds or longer) count toward revenue allocation.',
  },
  {
    stepNumber: 3,
    id: 'tour-revenues',
    title: 'Step 2: Enter Actual Monthly Revenue',
    tab: 'revenues',
    eyebrow: 'Monthly Workflow · Step 2 of 7',
    description:
      'Once consumption reports are uploaded, enter the total monthly revenue pool (in KES) that will be apportioned across qualified views.',
    checklist: [
      'Locate the reporting month card (e.g., September 2026 or October 2026).',
      'Type the actual KES revenue pool amount.',
      'Tick "All consumption reports for this month are uploaded" when the month’s data is complete.',
    ],
    proTip: 'Each month uses its own independent qualified-view denominator so months never bleed into one another.',
  },
  {
    stepNumber: 4,
    id: 'tour-reconcile',
    title: 'Step 3: Reconcile Unassigned Content',
    tab: 'reconcile',
    eyebrow: 'Monthly Workflow · Step 3 of 7',
    description:
      'New shows or spelling variations in CSV reports appear here as Unassigned. Assigning a title to a provider automatically applies across all months back to January 2026.',
    checklist: [
      'Keep the scope set to "All reporting periods (Jan 2026 – Present)" to catch every unassigned title.',
      'Pick the owning provider from the dropdown, or link the title as an alias of an existing show.',
      'Watch the unassigned counter drop to zero.',
    ],
    proTip: 'Content ownership belongs to the title, not the single month—assigning once reconciles the entire timeline!',
  },
  {
    stepNumber: 5,
    id: 'tour-reports',
    title: 'Step 4 & 5: Provider Reports & Frozen Statements',
    tab: 'reports',
    eyebrow: 'Monthly Workflow · Step 4 & 5 of 7',
    description:
      'Review title-level gross and net payouts for each provider, then freeze an official statement snapshot or export to CSV/PDF.',
    checklist: [
      'Filter by a specific Content Provider to inspect their itemized earnings.',
      'Click "Save reviewed statement" to lock a verified statement in the Saved Statements register.',
      'Download PDF or CSV statements to share with the partner.',
    ],
    proTip: 'If someone later edits a revenue pool or catalog split, saved statements automatically flag if they become stale.',
  },
  {
    stepNumber: 6,
    id: 'tour-payments',
    title: 'Step 6: Track Payments & KES 1,000 Threshold',
    tab: 'payments',
    eyebrow: 'Monthly Workflow · Step 6 of 7',
    description:
      'Because providers are paid directly outside the platform, this tracker tallies cumulative unpaid earnings from January 2026 and enforces the KES 1,000 minimum payout threshold.',
    checklist: [
      'Providers with >= KES 1,000 unpaid are marked "Payable"; those under KES 1,000 show as "Carry-forward".',
      'Click "View months" on any provider row to expand their month-by-month ledger back to January.',
      'Toggle months between Paid and Unpaid as disbursements are completed.',
    ],
    proTip: 'Unpaid balances automatically roll forward month after month until they cross KES 1,000.',
  },
  {
    stepNumber: 7,
    id: 'tour-close',
    title: 'Step 7: Close a Reporting Month',
    tab: 'close',
    eyebrow: 'Monthly Workflow · Step 7 of 7',
    description:
      'The Monthly Close Checklist verifies that all 5 requirements (Reports, Revenue, Ownership, Statements, Payments) are satisfied for each month.',
    checklist: [
      'Filter months by In-Progress or Closed, and sort provider payment rows High-to-Low or Alphabetically.',
      'Historical months (Jan–Aug 2026) appear locked from the reconciliation workbook.',
      'Click any pending action link to jump straight to the unfinished step.',
    ],
    proTip: 'Use the sorting controls on each month card to prioritize your largest provider payouts first.',
  },
  {
    stepNumber: 8,
    id: 'tour-analytics',
    title: 'Explore Video Analytics & Creator Advisory',
    tab: 'analytics',
    eyebrow: 'Intelligence & Advisory',
    description:
      'Analyze view velocity, compare Movies vs Series vs Shorts, track providers over time, and generate actionable creative advice for your content partners.',
    checklist: [
      'Compare Feature Movies, Episodic Series, and Baze Shorts across watch hours and 10s pass rates.',
      'Inspect the Series Episode Retention Funnel to see where viewers drop off after Episode 1.',
      'Open "Provider Advisory Playbook" and click "Copy Partner Advisory Note" to share tailored recommendations.',
    ],
    proTip: 'Titles losing more than 40% of viewers before 10 seconds trigger an automatic Hook Optimization alert.',
  },
];

export const PAGE_GUIDES: Record<
  AssistantTabId,
  { title: string; purpose: string; actions: string[]; nextStepTab?: AssistantTabId; nextStepLabel?: string }
> = {
  overview: {
    title: 'Workspace Overview',
    purpose: 'High-level command center showing total qualified views, revenue pools, provider payouts, and workflow shortcuts.',
    actions: [
      'Click any Provider card at the bottom to filter reports to that provider.',
      'Use the 4 numbered workflow cards on the right to jump into the settlement steps.',
      'Use the top date bar to switch between months or click "All dates".',
    ],
    nextStepTab: 'imports',
    nextStepLabel: 'Go to Step 1: Uploaded Reports →',
  },
  imports: {
    title: '1. Uploaded Consumption Reports',
    purpose: 'Manage raw CSV playback logs uploaded for September 2026 onward.',
    actions: [
      'Click "Upload report" in the top-right corner to import a new CSV.',
      'Verify SHA-256 hashes and record counts for each uploaded file.',
      'Remove erroneous uploads if needed.',
    ],
    nextStepTab: 'revenues',
    nextStepLabel: 'Next: 2. Monthly Revenues →',
  },
  revenues: {
    title: '2. Monthly Revenue Pools',
    purpose: 'Set the actual KES revenue pool for each month and mark report uploads complete.',
    actions: [
      'Type the monthly KES pool amount for each reporting month.',
      'Check "All consumption reports for this month are uploaded" once all CSVs are in.',
    ],
    nextStepTab: 'reconcile',
    nextStepLabel: 'Next: 3. Reconciliation →',
  },
  reconcile: {
    title: '3. Content Ownership Reconciliation',
    purpose: 'Map unassigned titles to providers so their views and earnings are properly credited back to January 2026.',
    actions: [
      'Use "All reporting periods (Jan 2026 – Present)" to see every unassigned title across the workspace.',
      'Assign a provider from the dropdown or merge a misspelled title as an alias.',
    ],
    nextStepTab: 'reports',
    nextStepLabel: 'Next: 4. Provider Reports →',
  },
  reports: {
    title: '4. Provider Performance & Earnings',
    purpose: 'Itemized title-by-title view and revenue statement for all or selected providers.',
    actions: [
      'Select a provider in the filter bar to view their individual statement.',
      'Click "Save reviewed statement" to freeze an official record.',
      'Export the table to CSV.',
    ],
    nextStepTab: 'statements',
    nextStepLabel: 'Next: 5. Saved Statements →',
  },
  statements: {
    title: '5. Saved Statements Register',
    purpose: 'Permanent register of reviewed provider statements and PDF downloads.',
    actions: [
      'Click "View / PDF" to preview or download a formatted provider statement.',
      'Check if any statement is flagged as stale after catalog or revenue edits.',
    ],
    nextStepTab: 'payments',
    nextStepLabel: 'Next: 6. Provider Payments →',
  },
  payments: {
    title: '6. Provider Payment Tracker',
    purpose: 'Track direct off-platform payments, cumulative unpaid balances from Jan 2026, and the KES 1,000 threshold.',
    actions: [
      'Filter by "Payable (>= KES 1,000)" to see who qualifies for payout right now.',
      'Click "View months" on any provider to expand their monthly ledger.',
      'Toggle individual months Paid or Unpaid and record payment references.',
    ],
    nextStepTab: 'close',
    nextStepLabel: 'Next: 7. Monthly Close →',
  },
  close: {
    title: '7. Monthly Close Checklist',
    purpose: 'Audit checklist tracking all 5 settlement steps per month from January 2026 to present.',
    actions: [
      'Sort provider results by Expected Payout (High-to-Low / Low-to-High) or Alphabetically.',
      'Click any incomplete checklist link to jump directly to the required step.',
    ],
    nextStepTab: 'analytics',
    nextStepLabel: 'Explore Performance Analytics →',
  },
  analytics: {
    title: 'Performance Analytics & Creator Advisory',
    purpose: 'Track providers and titles over time, compare Movies vs Series vs Shorts, and generate Creator Advisory notes.',
    actions: [
      'Switch between the 5 tabs: Overview, Movies vs Series vs Shorts, Provider Tracking, Content & Episodes, and Advisory Playbook.',
      'Hover over trend charts to inspect daily metrics.',
      'Copy the Executive Creator Briefing note to advise providers on what is working.',
    ],
  },
  summaries: {
    title: 'Provider Revenue Summaries',
    purpose: 'Combined monthly financial summary across workbook actuals and uploaded reports.',
    actions: [
      'Review gross revenue, provider share, and company retention by month.',
      'Export the summary to CSV.',
    ],
  },
  history: {
    title: 'Recorded Workbook Actuals (Jul 2021 – Aug 2026)',
    purpose: 'Historical archive from Video on Demand Reconciliation report August 2026.xlsx.',
    actions: [
      'Search any historical title or provider across 60+ months.',
      'Review and resolve any duplicate sheet versions in "Items needing review".',
    ],
  },
  catalog: {
    title: 'Providers & Titles Catalog',
    purpose: 'Master directory of content providers, revenue split percentages, titles, and aliases.',
    actions: [
      'Add new providers or update their default revenue share %.',
      'Reassign titles, configure title-specific splits, or restore deleted providers.',
    ],
  },
  access: {
    title: 'Workspace Access & Roles',
    purpose: 'Manage team accounts and role-based access control (Admin, Editor, Viewer).',
    actions: [
      'Provision new team accounts or update role permissions.',
    ],
  },
};

export function searchPlatformFeatures(query: string): PlatformFeatureItem[] {
  const clean = query.trim().toLowerCase();
  if (!clean) return PLATFORM_FEATURES;
  const terms = clean.split(/\s+/);
  return PLATFORM_FEATURES.map(feature => {
    const haystack = `${feature.title} ${feature.summary} ${feature.categoryLabel} ${feature.keywords.join(' ')} ${feature.howToUse.join(' ')}`.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (feature.title.toLowerCase().includes(term)) score += 5;
      if (feature.keywords.some(k => k.includes(term))) score += 4;
      if (haystack.includes(term)) score += 2;
    }
    return { feature, score };
  })
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(item => item.feature);
}

export function answerAssistantQuery(
  rawQuery: string,
  workspace: SettlementWorkspace,
  currentTab: AssistantTabId
): AssistantReply {
  const q = rawQuery.trim().toLowerCase();
  const activeProviders = workspace.providers.filter(p => !p.deletedAt);
  const catalog = catalogWithDiscoveredTitles(workspace);
  const assignedCatalogCount = catalog.filter(t => !!t.providerId).length;
  const allCalc = calculateSettlement(workspace, { startDate: '', endDate: '', providerId: '', query: '' });
  const unassignedList = allCalc.unassigned;
  const thresholdKES = (PAYOUT_THRESHOLD_CENTS / 100).toLocaleString();

  // Check if user mentioned a specific provider name anywhere in their question
  const matchedProvider = activeProviders.find(
    p => p.name.trim().length > 2 && q.includes(p.name.trim().toLowerCase())
  );

  // Check if user mentioned a specific catalog/uploaded title name
  const matchedTitleRow = allCalc.rows.find(
    r => r.title.trim().length > 2 && q.includes(r.title.trim().toLowerCase())
  );

  // 1. Specific Provider Lookup (if they ask about a provider by name)
  if (matchedProvider && !q.includes('how do i start')) {
    const providerTitles = catalog.filter(t => t.providerId === matchedProvider.id);
    const providerRows = allCalc.rows.filter(r => r.providerId === matchedProvider.id);
    const totalQualViews = providerRows.reduce((s, r) => s + r.qualifiedViews, 0);
    const totalPayoutCents = providerRows.reduce((s, r) => s + (r.payoutCents ?? 0), 0);

    return {
      id: `reply-${Date.now()}`,
      headline: `Provider Profile: ${matchedProvider.name}`,
      body: `${matchedProvider.name} has a ${matchedProvider.sharePct}% revenue share and owns ${providerTitles.length} assigned catalog title${providerTitles.length === 1 ? '' : 's'}.`,
      bullets: [
        `Uploaded qualified views: ${totalQualViews.toLocaleString()} views across ${providerRows.length} active titles.`,
        `Calculated uploaded payout: KES ${(totalPayoutCents / 100).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (plus historical workbook actuals back to January 2026).`,
        `Use the buttons below to filter Provider Reports, Performance Analytics, or Payment Tracker directly to ${matchedProvider.name}.`,
      ],
      actions: [
        { label: `View ${matchedProvider.name} Reports →`, tab: 'reports', providerId: matchedProvider.id },
        { label: `Analyze ${matchedProvider.name} Trends →`, tab: 'analytics', providerId: matchedProvider.id },
        { label: 'Open Payment Tracker →', tab: 'payments', providerId: matchedProvider.id },
      ],
    };
  }

  // 2. Specific Title Lookup (if they ask about a title by name)
  if (matchedTitleRow && !q.includes('how do i start')) {
    const payoutStr =
      matchedTitleRow.payoutCents != null
        ? `KES ${(matchedTitleRow.payoutCents / 100).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : 'Pending monthly revenue pool';
    return {
      id: `reply-${Date.now()}`,
      headline: `Title Lookup: ${matchedTitleRow.title}`,
      body: `"${matchedTitleRow.title}" is currently ${
        matchedTitleRow.providerId ? `assigned to ${matchedTitleRow.provider}` : 'Unassigned (needs reconciliation)'
      }.`,
      bullets: [
        `Qualified Views (>= 10s): ${matchedTitleRow.qualifiedViews.toLocaleString()} (${matchedTitleRow.totalViews.toLocaleString()} total plays).`,
        `Revenue Share: ${matchedTitleRow.sharePct}% · Provider Payout: ${payoutStr}.`,
        matchedTitleRow.providerId
          ? 'Ownership applies consistently across all historical and uploaded months back to January 2026.'
          : 'Assign this title in 3. Reconciliation so its earnings credit the provider back to January 2026.',
      ],
      actions: matchedTitleRow.providerId
        ? [
            { label: `View ${matchedTitleRow.provider} Report →`, tab: 'reports', providerId: matchedTitleRow.providerId },
            { label: 'Inspect in Video Analytics →', tab: 'analytics', providerId: matchedTitleRow.providerId },
          ]
        : [{ label: 'Assign in 3. Reconciliation →', tab: 'reconcile' }],
    };
  }

  // 3. Top Performing Providers & Titles / Rankings / Leaderboards
  if (
    q.includes('top') ||
    q.includes('best') ||
    q.includes('highest') ||
    q.includes('most view') ||
    q.includes('leader') ||
    q.includes('ranking') ||
    q.includes('who is winning') ||
    q.includes('performing')
  ) {
    const topTitles = [...allCalc.rows]
      .sort((a, b) => b.qualifiedViews - a.qualifiedViews)
      .slice(0, 5);
    const byProv = new Map<string, { name: string; views: number; id: string }>();
    for (const r of allCalc.rows) {
      if (!r.providerId) continue;
      const cur = byProv.get(r.providerId) ?? { name: r.provider, views: 0, id: r.providerId };
      cur.views += r.qualifiedViews;
      byProv.set(r.providerId, cur);
    }
    const topProvs = [...byProv.values()].sort((a, b) => b.views - a.views).slice(0, 3);

    return {
      id: `reply-${Date.now()}`,
      headline: 'Top Performing Providers & Titles in Workspace',
      body: topProvs.length
        ? `Leading providers by uploaded qualified views: ${topProvs
            .map((p, i) => `#${i + 1} ${p.name} (${p.views.toLocaleString()} views)`)
            .join(' · ')}.`
        : 'Upload consumption CSVs or open Performance Analytics to inspect top performers.',
      bullets: topTitles.length
        ? topTitles.map(
            (t, idx) =>
              `#${idx + 1} "${t.title}" (${t.provider}) — ${t.qualifiedViews.toLocaleString()} qualified views`
          )
        : ['Open Performance Analytics to compare Movies vs Series vs Shorts and track traction over time.'],
      actions: [
        { label: 'Open Performance Analytics →', tab: 'analytics' },
        { label: 'Open 4. Provider Reports →', tab: 'reports' },
      ],
    };
  }

  // 4. First-timer / Getting Started / Guided Tour
  if (
    q.includes('first time') ||
    q.includes('first-time') ||
    q.includes('new user') ||
    q.includes('how do i start') ||
    q.includes('where do i start') ||
    q.includes('guided tour') ||
    q.includes('start tour') ||
    q === 'start' ||
    q === 'tour' ||
    q === 'help' ||
    q === 'hi' ||
    q === 'hello' ||
    q === 'workflow'
  ) {
    return {
      id: `reply-${Date.now()}`,
      headline: 'Welcome! Here is how the Baze Platform works end-to-end',
      body: `The platform is organized into a 7-step Monthly Workflow in the left sidebar, plus Analytics and Admin tools. Currently your workspace has ${activeProviders.length} active providers, ${assignedCatalogCount} reconciled catalog titles, and ${workspace.imports.length} uploaded consumption reports.`,
      bullets: [
        '1. Uploaded reports: Import monthly consumption CSV files.',
        '2. Monthly revenues: Enter the actual monthly KES revenue pool.',
        '3. Reconciliation: Assign any unattributed titles (automatically spreads back to January 2026).',
        '4 & 5. Provider reports & Saved statements: Review earnings and freeze PDF/CSV statements.',
        `6 & 7. Provider payments & Monthly close: Track cumulative balances (KES ${thresholdKES} minimum threshold) and close the month.`,
      ],
      tip: 'Click "Start Interactive Tour" below to walk through each screen step-by-step!',
      actions: [
        { label: 'Start Interactive Tour', startTour: true },
        { label: 'Go to Overview', tab: 'overview' },
        { label: '1. Uploaded Reports', tab: 'imports' },
      ],
    };
  }

  // 5. Payment Threshold / KES 1,000 / Paid & Unpaid / Carry-forward
  if (
    q.includes('1000') ||
    q.includes('1,000') ||
    q.includes('threshold') ||
    q.includes('pay') ||
    q.includes('unpaid') ||
    q.includes('carry') ||
    q.includes('cumulative') ||
    q.includes('balance')
  ) {
    return {
      id: `reply-${Date.now()}`,
      headline: `Cumulative Payment Tracker & KES ${thresholdKES} Minimum Threshold`,
      body: `Because provider disbursements happen directly outside the platform, the Provider Payment Tracker tallies all unpaid monthly earnings starting from ${PAYOUT_START_MONTH} (January 2026) through the present.`,
      bullets: [
        `Payable (>= KES ${thresholdKES}): Providers whose cumulative unpaid balance from January 2026 meets or exceeds KES ${thresholdKES}.`,
        `Carry-forward (< KES ${thresholdKES}): Providers below KES ${thresholdKES} whose balance rolls over to the next month.`,
        'Click "View months" on any provider row to expand their month-by-month ledger and toggle individual months Paid or Unpaid.',
      ],
      tip: 'Assigning a title in Reconciliation automatically updates the provider’s cumulative balance across all historical and uploaded months back to January 2026.',
      actions: [
        { label: 'Open 6. Provider Payments →', tab: 'payments' },
        { label: 'Open 7. Monthly Close →', tab: 'close' },
      ],
    };
  }

  // 6. Unassigned Titles / Reconciliation / Spread to January
  if (
    q.includes('unassigned') ||
    q.includes('reconcil') ||
    q.includes('assign') ||
    q.includes('orphan') ||
    q.includes('owner') ||
    q.includes('spread')
  ) {
    const sampleNames = unassignedList.slice(0, 4).map(u => u.title).join(', ');
    return {
      id: `reply-${Date.now()}`,
      headline:
        unassignedList.length === 0
          ? `All Uploaded Titles Reconciled (${assignedCatalogCount} catalog titles assigned)`
          : `Content Ownership Reconciliation (${unassignedList.length} unassigned titles remaining)`,
      body:
        unassignedList.length > 0
          ? `You have reconciled ${assignedCatalogCount} titles in the catalog. There ${
              unassignedList.length === 1 ? 'is 1 unassigned title' : `are ${unassignedList.length} unassigned titles`
            } remaining (including: ${sampleNames}${unassignedList.length > 4 ? '…' : ''}).`
          : `All viewed titles in your uploaded reports are reconciled! Your ${assignedCatalogCount} catalog assignments are active across all months.`,
      bullets: [
        'Content ownership is consistent to the provider across all months—not isolated to a single month.',
        'Any title you reconcile automatically updates Workbook Actuals (Jul 2021 – Aug 2026), Revenue Summaries, and Provider Payments back to January 2026.',
        'You can also merge spelling variations as aliases in 3. Reconciliation or Providers & Titles.',
      ],
      actions: [
        { label: `Open 3. Reconciliation (${unassignedList.length}) →`, tab: 'reconcile' },
        { label: 'Open Workbook Actuals →', tab: 'history' },
        { label: 'Manage Providers & Titles Catalog →', tab: 'catalog' },
      ],
    };
  }

  // 7. Analytics / Movies vs Series vs Shorts / Advisory / Trending
  if (
    q.includes('analytic') ||
    q.includes('chart') ||
    q.includes('graph') ||
    q.includes('movie') ||
    q.includes('series') ||
    q.includes('short') ||
    q.includes('advisor') ||
    q.includes('advise') ||
    q.includes('trend') ||
    q.includes('traction') ||
    q.includes('10s') ||
    q.includes('hook') ||
    q.includes('format') ||
    q.includes('funnel')
  ) {
    return {
      id: `reply-${Date.now()}`,
      headline: 'Video Analytics, Format Matrix & Creator Advisory Playbook',
      body: 'The Performance Analytics suite gives you interactive charts and deep tracking across providers, content formats, and time:',
      bullets: [
        'Overview & Trends: Interactive daily trajectory charts comparing selected vs previous periods.',
        'Movies vs Series vs Shorts: Side-by-side format comparison across Qualified Views, 10s Pass Rate %, Watch Hours, and Average Duration.',
        'Provider Tracking: Multi-month trajectory for any provider benchmarked against the platform average.',
        'Content & Episodes: Title deep-dives and Series Episode Retention Funnels (Episode 1 drop-off analysis).',
        'Provider Advisory Playbook: Automated creative advice (10s hook alerts, companion shorts strategy) with a one-click copyable Partner Briefing Note.',
      ],
      actions: [
        { label: 'Open Performance Analytics →', tab: 'analytics' },
      ],
    };
  }

  // 8. Workbook History / Actuals / Months Coverage
  if (
    q.includes('workbook') ||
    q.includes('history') ||
    q.includes('actual') ||
    q.includes('august') ||
    q.includes('two months') ||
    q.includes('2 months') ||
    q.includes('2021') ||
    q.includes('january') ||
    q.includes('month')
  ) {
    return {
      id: `reply-${Date.now()}`,
      headline: 'Unified Timeline: Historical Workbook Actuals & Live CSV Uploads',
      body: `Your workspace connects 60+ months of recorded actuals with live monthly CSV uploads, syncing all ${assignedCatalogCount} reconciled catalog titles across the entire timeline:`,
      bullets: [
        'July 2021 – August 2026 (Workbook Actuals): Loaded from the historical reconciliation workbook, automatically incorporating any unassigned summary titles you have reconciled in your catalog.',
        'September 2026 – Present (Uploaded Reports): Calculated from raw monthly consumption CSV uploads.',
        `Reconciliation Sync: Assigning a title to a provider in step 3 immediately credits that provider across Workbook Actuals, Revenue Summaries, and Provider Payments back to ${PAYOUT_START_MONTH}.`,
      ],
      actions: [
        { label: 'Open Workbook Actuals →', tab: 'history' },
        { label: 'Open Revenue Summaries →', tab: 'summaries' },
        { label: 'Open 7. Monthly Close →', tab: 'close' },
      ],
    };
  }

  // 9. Uploading CSVs / Revenue Pool
  if (q.includes('upload') || q.includes('csv') || q.includes('import') || q.includes('pool') || q.includes('revenue')) {
    return {
      id: `reply-${Date.now()}`,
      headline: 'Uploading Consumption CSVs & Entering Monthly Revenue Pools',
      body: `You currently have ${workspace.imports.length} uploaded CSV reports and ${Object.keys(workspace.monthlyPools).length} configured monthly revenue pools.`,
      bullets: [
        'To upload a consumption report: Click "Upload report" in the top-right corner or go to 1. Uploaded reports.',
        'To enter monthly Baze revenue: Go to 2. Monthly revenues, enter the KES pool for the month, and tick "All consumption reports for this month are uploaded".',
      ],
      actions: [
        { label: 'Open 1. Uploaded Reports →', tab: 'imports' },
        { label: 'Open 2. Monthly Revenues →', tab: 'revenues' },
        { label: 'Upload CSV File Now', triggerUpload: true },
      ],
    };
  }

  // 10. Statements / PDF / Export
  if (q.includes('statement') || q.includes('pdf') || q.includes('export') || q.includes('download')) {
    return {
      id: `reply-${Date.now()}`,
      headline: `Provider Statements, PDFs & Exports (${workspace.statements.length} saved statements)`,
      body: 'You can export CSV tables from every report screen or generate official frozen PDF statements for providers:',
      bullets: [
        'In 4. Provider reports: Filter to a provider and click "Save reviewed statement" or "Export CSV".',
        'In 5. Saved statements: Click "View / PDF" on any saved statement to open the printable statement and download a formatted PDF.',
      ],
      actions: [
        { label: 'Open 4. Provider Reports →', tab: 'reports' },
        { label: 'Open 5. Saved Statements →', tab: 'statements' },
      ],
    };
  }

  // 11. Admin: Providers, Catalog, Share %, Access, Users, Roles
  if (
    q.includes('provider') ||
    q.includes('catalog') ||
    q.includes('share') ||
    q.includes('60%') ||
    q.includes('user') ||
    q.includes('role') ||
    q.includes('admin') ||
    q.includes('access') ||
    q.includes('account')
  ) {
    return {
      id: `reply-${Date.now()}`,
      headline: 'Managing Providers, Revenue Splits & Workspace Access',
      body: 'Use the Workspace Admin section in the bottom-left sidebar to manage catalog settings and team accounts:',
      bullets: [
        `Providers & Titles (${activeProviders.length} active providers, ${assignedCatalogCount} assigned titles): Add providers, adjust revenue share percentages (e.g., 60%), manage title aliases, or restore deleted providers.`,
        'Workspace Access: Create or invite team accounts and assign Admin, Editor, or Viewer roles.',
      ],
      actions: [
        { label: 'Open Providers & Titles Catalog →', tab: 'catalog' },
        { label: 'Open Workspace Access →', tab: 'access' },
      ],
    };
  }

  // 12. Fallback: Search features & show smart answer
  const matchedFeatures = searchPlatformFeatures(rawQuery).slice(0, 3);
  const currentGuide = PAGE_GUIDES[currentTab];

  return {
    id: `reply-${Date.now()}`,
    headline: matchedFeatures.length
      ? `Results for "${rawQuery}"`
      : `Baze Navigator Answer for "${rawQuery}"`,
    body: matchedFeatures.length
      ? matchedFeatures.map(f => `• ${f.title}: ${f.summary}`).join('\n')
      : `You are currently on ${currentGuide.title}. ${currentGuide.purpose} You can ask me about any provider name, title name, top performers, uploading CSVs, reconciling titles, the KES 1,000 payout threshold, or video analytics.`,
    bullets: matchedFeatures.length
      ? matchedFeatures[0].howToUse
      : currentGuide.actions,
    actions: matchedFeatures.length
      ? matchedFeatures.map(f => ({ label: `Open ${f.title} →`, tab: f.tab }))
      : [
          { label: 'Start Interactive Tour', startTour: true },
          { label: 'Open Performance Analytics →', tab: 'analytics' },
          { label: 'Open Provider Payments →', tab: 'payments' },
        ],
    aiModel: 'Workspace Engine',
  };
}

const GEMINI_KEY_STORAGE = 'baze_gemini_api_key';

export function getStoredGeminiKey(): string {
  try {
    const envKey = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GEMINI_API_KEY;
    if (envKey && envKey.trim()) return envKey.trim();
    if (typeof window !== 'undefined' && window.localStorage) {
      return (window.localStorage.getItem(GEMINI_KEY_STORAGE) ?? '').trim();
    }
  } catch {
    // Ignore storage errors
  }
  return '';
}

export function setStoredGeminiKey(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const cleaned = key.trim();
      if (cleaned) {
        window.localStorage.setItem(GEMINI_KEY_STORAGE, cleaned);
      } else {
        window.localStorage.removeItem(GEMINI_KEY_STORAGE);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

export function hasGeminiKey(): boolean {
  return getStoredGeminiKey().length > 10;
}

const VALID_TABS = new Set<AssistantTabId>([
  'overview',
  'imports',
  'revenues',
  'reconcile',
  'reports',
  'statements',
  'payments',
  'close',
  'analytics',
  'summaries',
  'history',
  'catalog',
  'access',
]);

function buildGeminiSystemPrompt(workspace: SettlementWorkspace, currentTab: AssistantTabId): string {
  const activeProviders = workspace.providers.filter(p => !p.deletedAt);
  const catalog = catalogWithDiscoveredTitles(workspace);
  const assignedCount = catalog.filter(t => !!t.providerId).length;
  const allCalc = calculateSettlement(workspace, { startDate: '', endDate: '', providerId: '', query: '' });
  const topTitles = [...allCalc.rows]
    .sort((a, b) => b.qualifiedViews - a.qualifiedViews)
    .slice(0, 12)
    .map(r => ({
      title: r.title,
      provider: r.provider,
      providerId: r.providerId,
      qualifiedViews: r.qualifiedViews,
      totalViews: r.totalViews,
      sharePct: r.sharePct,
      payoutKES: r.payoutCents != null ? Number((r.payoutCents / 100).toFixed(2)) : null,
    }));

  const providerSummary = activeProviders.slice(0, 25).map(p => ({
    id: p.id,
    name: p.name,
    sharePct: p.sharePct,
    titlesCount: catalog.filter(t => t.providerId === p.id).length,
  }));

  const pools = Object.entries(workspace.monthlyPools).map(([month, pool]) => ({
    month,
    poolKES: (pool.revenueCents ?? 0) / 100,
    complete: !!pool.reportsComplete,
  }));

  return `You are the Baze Platform Navigator & AI Analyst for Baze Video Analytics & Revenue Share Dashboard.
Your job is to guide users (including first-time users) through all features of the platform, answer questions using LIVE workspace data below, and provide clickable navigation actions.

LIVE WORKSPACE SNAPSHOT:
- Current Screen user is viewing: ${currentTab} (${PAGE_GUIDES[currentTab]?.title})
- Active Providers (${activeProviders.length}): ${JSON.stringify(providerSummary)}
- Catalog Titles: ${catalog.length} total (${assignedCount} assigned to providers, ${allCalc.unassigned.length} unassigned in uploaded reports)
- Unassigned Titles Sample: ${JSON.stringify(allCalc.unassigned.slice(0, 8).map(u => u.title))}
- Top Titles by Qualified Views: ${JSON.stringify(topTitles)}
- Uploaded CSV Reports Count: ${workspace.imports.length}
- Configured Monthly Revenue Pools: ${JSON.stringify(pools)}
- Saved Statements Count: ${workspace.statements.length}
- Payout Rules: Minimum payout threshold is KES ${(PAYOUT_THRESHOLD_CENTS / 100).toLocaleString()} cumulative unpaid from ${PAYOUT_START_MONTH} (January 2026) onward. Content ownership assigned to a provider applies consistently across all months back to January 2026 (both Workbook Actuals Jul 2021–Aug 2026 and Uploaded CSVs Sep 2026+).

AVAILABLE PLATFORM SCREENS (use exact 'tab' IDs in actions):
- "overview": Workspace Overview
- "imports": 1. Uploaded Consumption Reports (upload CSVs)
- "revenues": 2. Monthly Revenue Pools (enter KES pool)
- "reconcile": 3. Content Ownership Reconciliation (assign unassigned titles)
- "reports": 4. Provider Performance & Statements (itemized earnings, save statement, export CSV)
- "statements": 5. Saved Statements Register (frozen statements, download PDF)
- "payments": 6. Provider Payment Tracker (KES 1,000 threshold, mark months Paid/Unpaid)
- "close": 7. Monthly Close Checklist (5-step governance checklist, sort High-to-Low/Alphabetical)
- "analytics": Performance Analytics & Creator Advisory (Movies vs Series vs Shorts, Provider Tracking, Episode Funnels, Advisory Playbook)
- "summaries": Monthly Revenue Summaries
- "history": Recorded Workbook Actuals (Jul 2021 – Aug 2026)
- "catalog": Manage Providers & Titles Catalog (add providers, share %, aliases)
- "access": Workspace Access & Team Roles (Admin, Editor, View only)

Return ONLY a valid JSON object with this exact shape:
{
  "headline": "Short, direct answer headline",
  "body": "Clear, helpful explanation referencing exact numbers and screen names",
  "bullets": ["Actionable step or insight 1", "Actionable step or insight 2"],
  "tip": "Optional helpful pro-tip",
  "actions": [
    { "label": "Button text (e.g. Open Performance Analytics →)", "tab": "analytics", "providerId": "optional-provider-id" }
  ]
}`;
}

function parseGeminiJsonReply(rawText: string, fallback: AssistantReply, modelLabel: string): AssistantReply {
  try {
    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned);
    const headline = typeof parsed.headline === 'string' && parsed.headline.trim() ? parsed.headline.trim() : fallback.headline;
    const body = typeof parsed.body === 'string' && parsed.body.trim() ? parsed.body.trim() : fallback.body;
    const bullets = Array.isArray(parsed.bullets)
      ? parsed.bullets.filter((b: unknown): b is string => typeof b === 'string' && b.trim().length > 0)
      : fallback.bullets;
    const tip = typeof parsed.tip === 'string' && parsed.tip.trim() ? parsed.tip.trim() : undefined;
    const actions: AssistantAction[] = Array.isArray(parsed.actions)
      ? parsed.actions
          .filter((a: any) => a && typeof a.label === 'string' && (!a.tab || VALID_TABS.has(a.tab)))
          .slice(0, 4)
          .map((a: any) => ({
            label: a.label,
            tab: a.tab && VALID_TABS.has(a.tab) ? (a.tab as AssistantTabId) : undefined,
            providerId: typeof a.providerId === 'string' ? a.providerId : undefined,
            startTour: !!a.startTour,
          }))
      : fallback.actions;

    return {
      id: `gemini-${Date.now()}`,
      headline,
      body,
      bullets,
      tip,
      actions: actions.length > 0 ? actions : fallback.actions,
      aiModel: modelLabel,
    };
  } catch {
    return {
      ...fallback,
      body: rawText.trim() || fallback.body,
      aiModel: modelLabel,
    };
  }
}

export async function askGeminiAssistant(
  rawQuery: string,
  workspace: SettlementWorkspace,
  currentTab: AssistantTabId
): Promise<AssistantReply> {
  const trimmed = rawQuery.trim();

  // If the user pasted a Google Gemini API key (starts with AIza...) right into the chat box, save it!
  if (/^AIza[0-9A-Za-z_-]{30,}$/.test(trimmed)) {
    setStoredGeminiKey(trimmed);
    return {
      id: `key-saved-${Date.now()}`,
      headline: '✨ Google Gemini AI Connected Successfully!',
      body: 'Your Google Gemini API key has been saved in your browser. Every question you ask is now powered live by Google Gemini with full context of your Baze providers, titles, revenues, and analytics.',
      bullets: [
        'Ask natural-language questions about any provider, title, revenue trend, or platform workflow.',
        'Ask for custom creative advice or comparisons across Movies, Series, and Shorts.',
      ],
      actions: [
        { label: 'Open Performance Analytics →', tab: 'analytics' },
        { label: 'Start Interactive Tour', startTour: true },
      ],
      aiModel: 'Gemini 2.5 Flash',
    };
  }

  const localFallback = answerAssistantQuery(trimmed, workspace, currentTab);
  const systemInstruction = buildGeminiSystemPrompt(workspace, currentTab);
  const apiKey = getStoredGeminiKey();

  // 1. Direct call with configured Gemini API key (browser or VITE_GEMINI_API_KEY)
  if (apiKey) {
    for (const model of ['gemini-2.5-flash', 'gemini-2.0-flash']) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents: [{ role: 'user', parts: [{ text: trimmed }] }],
              generationConfig: {
                temperature: 0.25,
                responseMimeType: 'application/json',
              },
            }),
          }
        );

        if (res.ok) {
          const data = await res.json();
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (text) {
            return parseGeminiJsonReply(text, localFallback, 'Google Gemini');
          }
        }
      } catch {
        // Try fallback model
      }
    }
  }

  // 2. Try Supabase Edge Function (if GEMINI_API_KEY secret is set on Supabase project)
  try {
    const supabaseUrl = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SUPABASE_URL;
    const anonKey = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (supabaseUrl && anonKey) {
      const res = await fetch(`${supabaseUrl}/functions/v1/baze-ai-assistant`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
        body: JSON.stringify({
          prompt: trimmed,
          systemInstruction,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.text) {
          return parseGeminiJsonReply(data.text, localFallback, 'Google Gemini');
        }
      }
    }
  } catch {
    // Fallback to local engine if Edge Function isn't deployed or has no key yet
  }

  return {
    ...localFallback,
    aiModel: 'Workspace Engine',
  };
}

