export type ContentCategory = 'All' | 'Movies' | 'Series & Episodes' | 'Shorts';

export type PayTypeFilter = 'All' | 'Paid' | 'Free';

export type AllocationMethod = 'fixed_percentage' | 'performance_duration' | 'qualified_views_weight' | 'role_weighted';

export interface Contributor {
  id: string;
  name: string;
  role: 'Director' | 'Writer' | 'Actor' | 'Editor' | 'Animator' | 'Producer' | 'Other';
  splitPct: number; // percentage of the artist's share, e.g. 50%
  assignedViews?: number;
  assignedDuration?: number;
}

export interface VideoRecord {
  id: string;
  date: string; // YYYY-MM-DD
  provider: string;
  type: string; // 'short', 'movie', 'series', 'episode'
  content: string; // Show / Title name
  payType: 'Paid' | 'Free';
  episodeTitle: string;
  totalViews: number;
  qualifiedViews: number; // >= 10s
  belowThreshold: number; // < 10s
  avgDuration: number; // seconds
  maxDuration: number; // seconds
  engagementRate: number; // percentage
  artistSharePct?: number; // 60 or 70 or custom
  contributors?: Contributor[];
  artistName?: string;
}

export interface FilterState {
  startDate: string;
  endDate: string;
  presetRange: 'all' | '7d' | '30d' | 'sep2026' | 'oct2026' | 'custom';
  category: ContentCategory;
  payType: PayTypeFilter;
  provider: string;
  artistFilter: string;
  searchQuery: string;
  minEngagement: number;
  minPayoutThreshold: number; // e.g. 0, or 1000 shillings minimum
  sortByHighestPaid: boolean;
}

export interface ArtistProfile {
  id: string;
  name: string;
  phoneOrMpesa?: string;
  defaultSharePct: 60 | 70; // 60% or 70% toggle
  assignedTitles: string[]; // List of content titles assigned to this artist
}

export interface ProviderProfile {
  id: string;
  name: string;
  contactEmail?: string;
  commissionPct?: number; // e.g. aggregator fee %
  assignedTitles: string[];
}

export interface RevenueSettings {
  revenueModel: 'external_monthly_pool' | 'fixed_rate_per_view';
  monthlyExternalPoolsKES: Record<string, number>; // monthKey ("2026-09") -> entered KES amount
  durationLumpSumKES?: number | null; // optional lump-sum for multi-month duration
  ratePerQualifiedView: number; // fallback or computed KES rate
  currencySymbol: string; // e.g. 'KES '
  defaultArtistSharePct: 60 | 70 | number; // default 60% or 70% in favor of artist
  allocationMethod: AllocationMethod;
  contentShareOverrides: Record<string, number>; // content title -> share % (60 or 70)
  contributorOverrides: Record<string, Contributor[]>; // content title -> contributors
  artistProfiles: ArtistProfile[]; // Artists hierarchy
  providerProfiles: ProviderProfile[]; // Editable providers
  contentArtistMap: Record<string, string>; // contentTitle -> artistId
  contentProviderMap: Record<string, string>; // contentTitle -> providerName
  taxDeductionPct?: number;
}

export interface MonthlyRevenueSummary {
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. 'September 2026'
  totalViews: number;
  qualifiedViews: number;
  belowThreshold: number;
  grossRevenue: number;
  artistShareAmount: number;
  platformShareAmount: number;
  effectiveArtistPct: number;
  momGrowthPct: number | null; // Month-over-Month growth
  yoyGrowthPct: number | null; // Year-over-Year growth
  effectiveRatePerQualView: number; // KES per qualified view in this month
  isEstimatedPool?: boolean; // true if absent month was estimated
}

export interface ContentMonthlyAttribution {
  qualifiedViews: number;
  totalViews: number;
  grossRevenue: number;
  artistPayout: number;
  ratePerViewKES: number;
}

export interface ContentPerformanceAggregate {
  content: string;
  type: string;
  provider: string;
  artistName: string;
  artistId: string;
  payType: string;
  episodeCount: number;
  totalViews: number;
  qualifiedViews: number;
  belowThreshold: number;
  qualificationRate: number; // (qualifiedViews / totalViews) * 100
  avgDuration: number;
  maxDuration: number;
  avgEngagement: number;
  grossRevenue: number;
  artistSharePct: number; // 60 or 70
  artistPayout: number;
  platformPayout: number;
  contributors?: Contributor[];
  hookDropoffPct: number; // % dropoff < 10s
  monthlyBreakdown?: Record<string, ContentMonthlyAttribution>; // by monthKey
}

export interface ArtistSummary {
  id: string;
  name: string;
  sharePct: number; // 60 or 70
  titles: ContentPerformanceAggregate[];
  totalViews: number;
  qualifiedViews: number;
  grossRevenueKES: number;
  totalArtistPayoutKES: number;
  qualifiesForPayout: boolean; // payout >= 1000 KES
}

export interface ProviderSummary {
  name: string;
  assignedTitleCount: number;
  totalViews: number;
  qualifiedViews: number;
  grossRevenueKES: number;
  totalArtistPayoutKES: number;
  providerNetPayoutKES: number;
}

export interface CalculationSnapshot {
  id: string;
  timestamp: string;
  dateCreated: string;
  title: string;
  dateRangeStr: string;
  totalQualifiedViews: number;
  totalGrossKES: number;
  totalArtistPayoutKES: number;
  defaultShareTier: number;
  effectiveRateKES: number;
  artistCount: number;
  contentCount: number;
  monthlyPoolsKES: Record<string, number>;
  notes?: string;
}

export interface DayOfWeekPattern {
  dayName: string;
  dayIndex: number; // 0 (Sun) to 6 (Sat)
  totalViews: number;
  qualifiedViews: number;
  belowThreshold: number;
  qualificationRate: number;
  avgDuration: number;
  grossRevenue: number;
}

export interface NonObviousPattern {
  id: string;
  category: 'Temporal Velocity' | 'Duration Hook Friction' | 'Paywall Elasticity' | 'Category Divergence';
  title: string;
  finding: string;
  statisticalEvidence: string;
  actionableDirective: string;
  confidenceScore: number; // 0-100%
  expectedRevenueUplift: string;
  level: 'critical' | 'strategic' | 'optimization';
}

export interface ContributorAuditRecord {
  id: string;
  contentTitle: string;
  contributorName: string;
  role: string;
  qualifiedViews: number;
  grossContentPool: number;
  artistSharePct: number;
  artistContentPool: number;
  contributorSplitWeight: number; // %
  calculatedPayout: number;
  formulaString: string;
  isAudited: boolean;
}

export interface MilestoneItem {
  id: string;
  title: string;
  metric: 'qualifiedViews' | 'totalViews' | 'revenue' | 'episodes' | 'avgRetention' | 'momGrowth';
  targetValue: number;
  currentValue: number;
  unit: string;
  achieved: boolean;
  achievedDate?: string;
  category: string;
  notificationSent?: boolean;
}

export interface NotificationAlert {
  id: string;
  timestamp: string;
  title: string;
  message: string;
  associatedMetrics: { label: string; value: string | number }[];
  milestoneId: string;
  read: boolean;
  channel: 'in_app' | 'email';
  emailRecipient?: string;
  delivered: boolean;
}

export interface StrategyInsight {
  id: string;
  type: 'success' | 'warning' | 'opportunity' | 'action';
  title: string;
  description: string;
  impact: 'High' | 'Medium' | 'Low';
  metricHighlight?: string;
}

export interface ForecastDataPoint {
  monthIndex: number;
  monthKey: string;
  monthLabel: string;
  shortLabel: string;
  isProjected: boolean;
  grossRevenue: number;
  artistPayout: number;
  platformShare: number;
  qualifiedViews: number;
  growthRatePct: number;
  lowerBoundGross?: number;
  upperBoundGross?: number;
  lowerBoundArtist?: number;
  upperBoundArtist?: number;
}

export interface PredictiveGrowthForecast {
  modelType: 'linear_trend' | 'exponential_smoothing' | 'conservative_retention';
  horizonMonths: number;
  historyPoints: ForecastDataPoint[];
  projectedPoints: ForecastDataPoint[];
  allPoints: ForecastDataPoint[];
  cumulativeHistoricalGross: number;
  cumulativeProjectedGross: number;
  cumulativeProjectedArtistPayout: number;
  cumulativeProjectedPlatformShare: number;
  cumulativeProjectedQualifiedViews: number;
  avgHistoricalGrowthPct: number;
  avgProjectedGrowthPct: number;
  cagrPct: number;
  confidenceScore: number; // e.g. 91.5%
  trendSlopeKES: number;
  milestoneProjectedMonth?: string;
}
