import type { WorkbookReview } from '../services/workbookReviews';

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
}

export interface SettlementProvider {
  id: string;
  name: string;
  sharePct: number;
  email: string;
  paymentDetails: string;
  deletedAt?: string | null;
  deletedAssignments?: {
    titleId: string;
    sharePct: number | null;
  }[];
}

export interface CatalogTitle {
  id: string;
  name: string;
  providerId: string | null;
  aliases: string[];
  sharePct: number | null;
  source: string;
}

export interface ImportedReport {
  id: string;
  name: string;
  sha256: string;
  importedAt: string;
  startDate: string;
  endDate: string;
  records: VideoRecord[];
}

export interface MonthlyPool {
  amountKES: number | null;
  controlViews: number | null;
  complete: boolean;
  note: string;
}

export interface ChangeEvent {
  id: string;
  at: string;
  message: string;
}

export interface TitleAllocation {
  titleId: string;
  title: string;
  providerId: string | null;
  provider: string;
  totalViews: number;
  qualifiedViews: number;
  grossCents: number | null;
  payoutCents: number | null;
  sharePct: number | null;
  missingMonths: string[];
  months: string[];
}

export interface MonthAllocation {
  month: string;
  qualifiedViews: number;
  selectedViews: number;
  poolCents: number | null;
  selectedGrossCents: number | null;
  controlViews: number | null;
  complete: boolean;
  reconciliationIssue?: 'positive-pool-without-qualified-views';
}

export interface ProviderStatement {
  id: string;
  createdAt: string;
  providerId: string;
  provider: string;
  startDate: string;
  endDate: string;
  grossCents: number;
  payoutCents: number;
  rows: TitleAllocation[];
  monthly: MonthAllocation[];
  sourceNames: string[];
  recordKeys: string[];
  inputDigest: string;
  inputs: {
    reports: ImportedReport[];
    providers: SettlementProvider[];
    titles: CatalogTitle[];
    monthlyPools: Record<string, MonthlyPool>;
  };
  status: 'reviewed' | 'paid';
  paymentReference: string;
  paidAt: string | null;
}

export interface ProviderPaymentRecord {
  month: string;
  providerId: string;
  amountCents: number;
  paidAt: string;
  reference: string;
}

export interface SettlementWorkspace {
  schemaVersion: 1;
  providers: SettlementProvider[];
  titles: CatalogTitle[];
  imports: ImportedReport[];
  monthlyPools: Record<string, MonthlyPool>;
  events: ChangeEvent[];
  statements: ProviderStatement[];
  workbookReviews?: WorkbookReview[];
  payments?: ProviderPaymentRecord[];
}

export interface ReportSelection {
  startDate: string;
  endDate: string;
  providerId: string;
  query: string;
}
