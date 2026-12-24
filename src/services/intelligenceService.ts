import { getMySqlSessionToken, getSafeClientDbConfig } from '../lib/mysqlAdapter';
import { getActiveDatabaseProvider } from '../lib/databaseRouter';
import type {
  AnalyticsChannelFilter,
  AnalyticsGranularity,
  AnalyticsProductSort,
  AnalyticsTrendMetric,
  ChannelSummaryRow,
  IntelligenceAlertItem,
  IntelligenceAlertThresholds,
  IntelligencePermissions,
  KpiMetricCard,
  TextileProductBreakdown,
  TrendBucket,
} from '../server/managementIntelligenceEngine';

export type {
  AnalyticsChannelFilter,
  AnalyticsGranularity,
  AnalyticsProductSort,
  AnalyticsTrendMetric,
  ChannelSummaryRow,
  IntelligenceAlertItem,
  IntelligenceAlertThresholds,
  IntelligencePermissions,
  KpiMetricCard,
  TextileProductBreakdown,
  TrendBucket,
};

export type IntelligenceDatePreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'custom';

export interface IntelligenceFilterRequest {
  fromDate: string;
  toDate: string;
  branchId?: string;
  channel: AnalyticsChannelFilter;
  category?: string;
  brand?: string;
  customerId?: string;
  productId?: string;
  granularity?: AnalyticsGranularity;
  metric?: AnalyticsTrendMetric;
  sortBy?: AnalyticsProductSort;
}

export interface ManagementIntelligencePayload {
  success: boolean;
  meta: {
    fromDate: string;
    toDate: string;
    previousFromDate: string;
    previousToDate: string;
    spanDays: number;
    granularity: AnalyticsGranularity;
    channel: AnalyticsChannelFilter;
    branchId: string;
    authorizedBranchId: string;
    role: string;
    generatedAt: string;
    thresholds: IntelligenceAlertThresholds;
    completeness?: {
      isComplete: boolean;
      truncatedCollections: string[];
      counts: Record<string, number>;
    };
    historicalUnknownCount: number;
    historicalUnknownSales: number | null;
    historicalUnknownNetSales?: number | null;
  };
  reconciliation?: {
    isComplete: boolean;
    allEqualsChannelSum: boolean;
    channelSumGross: number;
    channelSumNet: number;
    channelSumProfit: number | null;
    glSource?: 'gl_ledger' | 'subledger_transactions';
    glDeltaRevenue?: number;
    glDeltaCogs?: number;
    glDeltaGrossProfit?: number;
  } | null;
  permissions: IntelligencePermissions;
  filterOptions: {
    categories: string[];
    brands: string[];
    branches: Array<{ id: string; name: string }>;
    customers: Array<{ id: string; name: string }>;
    products: Array<{ id: string; name: string; code: string }>;
  };
  kpis: KpiMetricCard[];
  retailVsWholesale: {
    retail: ChannelSummaryRow;
    wholesale: ChannelSummaryRow;
    unknown: ChannelSummaryRow;
    total: ChannelSummaryRow;
  } | null;
  salesTrend: TrendBucket[];
  profitIntelligence: {
    waterfall: {
      grossSales: number;
      discounts: number;
      returns: number;
      netSales: number;
      cogs: number;
      grossProfit: number;
      marginPercent: number;
    };
    byCategory: Array<{
      category: string;
      sales: number;
      cogs: number;
      profit: number;
      marginPercent: number;
      units: number;
      returns: number;
    }>;
    byBrand: Array<{
      brand: string;
      sales: number;
      cogs: number;
      profit: number;
      marginPercent: number;
      units: number;
      returns: number;
    }>;
  } | null;
  productPerformance: Array<{
    productId: string;
    name: string;
    code: string;
    category: string;
    brand: string;
    sales: number;
    quantity: number;
    returns: number;
    discounts: number;
    retailSales: number;
    wholesaleSales: number;
    cogs: number | null;
    grossProfit: number | null;
    marginPercent: number | null;
  }>;
  textileAnalytics: {
    bestSizes: Array<{ size: string; unitsSold: number; sales: number; profit: number | null }>;
    bestColors: Array<{ color: string; colorHex: string; unitsSold: number; sales: number; profit: number | null }>;
    products: TextileProductBreakdown[];
  } | null;
  branchPerformance: Array<{
    branchId: string;
    branchName: string;
    sales: number;
    netSales: number;
    cogs: number;
    profit: number;
    marginPercent: number;
    transactions: number;
    stockUnits: number;
    stockValue: number;
    returns: number;
    growthPercent: number | null;
  }>;
  inventoryIntelligence: {
    totalUnits: number;
    stockValue: number | null;
    lowStockCount: number;
    outOfStockCount: number;
    fastMovingCount: number;
    slowMovingCount: number;
    deadStockCount: number;
    fastMoving: Array<{ productId: string; name: string; stock: number; soldUnits: number; value: number | null }>;
    slowMoving: Array<{ productId: string; name: string; stock: number; daysSinceSale: number | null; value: number | null }>;
    deadStock: Array<{ productId: string; name: string; stock: number; daysSinceSale: number | null; value: number | null }>;
    byCategory: Array<{ category: string; units: number; value: number | null }>;
    ageing: { d0_30: number; d31_60: number; d61_90: number; d90plus: number };
  } | null;
  customerIntelligence: {
    retail: {
      newCustomers: number;
      returningCustomers: number;
      totalActiveCustomers: number;
      avgPurchaseFrequency: number;
      topCustomers: Array<{ customerId: string; name: string; retailSales: number; orders: number }>;
    } | null;
    wholesale: {
      wholesaleCustomers: number;
      creditCustomers: number;
      outstandingBalance: number;
      overdueBalance: number;
      overdueCount: number;
      creditLimitTotal: number;
      creditUtilizationPct: number;
      topWholesaleCustomers: Array<{
        customerId: string;
        name: string;
        wholesaleSales: number;
        orders: number;
        outstanding: number;
        creditLimit: number;
      }>;
    } | null;
  } | null;
  accountingOverview: {
    revenue: number;
    cogs: number;
    grossProfit: number;
    accountsReceivable: number;
    accountsPayable: number | null;
    cash: number;
    bank: number | null;
    customerReceivables: number;
    supplierPayables: number | null;
    source: 'gl_ledger' | 'subledger_transactions';
  } | null;
  cashPos: {
    paymentMix: {
      cash: number;
      card: number;
      bankUpi: number;
      cheque: number;
      credit: number;
      voucher: number;
    };
    cashReceived: number;
    cashPaid: number;
    expectedCash: number;
    actualCash: number;
    cashVariance: number;
    openShifts: number;
    closedShifts: number;
    hourlySales: Array<{ hour: string; sales: number; transactions: number }>;
    cashierPerformance: Array<{
      cashierName: string;
      sales: number;
      netSales: number;
      transactions: number;
      discounts: number;
      returns: number;
    }>;
  } | null;
  returnsAndDiscounts: {
    returnValue: number;
    returnPercent: number;
    discountValue: number;
    discountPercent: number;
    discountImpactOnProfit: number | null;
    retailReturns: number;
    wholesaleReturns: number;
    unknownReturns: number;
    retailDiscounts: number;
    wholesaleDiscounts: number;
    byUser: Array<{ user: string; discounts: number; returns: number; discountRatePercent: number }>;
  } | null;
  alerts: IntelligenceAlertItem[];
}

export type DrilldownType = 'sales' | 'returns' | 'inventory' | 'customers' | 'suppliers' | 'journal' | 'cash';

export interface IntelligenceDrilldownRequest {
  type: DrilldownType;
  fromDate: string;
  toDate: string;
  branchId?: string;
  channel?: AnalyticsChannelFilter;
  productId?: string;
  variantId?: string;
  limit?: number;
  offset?: number;
}

export interface IntelligenceDrilldownResponse {
  success: boolean;
  type: DrilldownType;
  rows: Array<Record<string, any>>;
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  isComplete?: boolean;
  summary?: Record<string, number>;
}

function buildHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  const token = getMySqlSessionToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

function buildConfigPayload(): Record<string, any> {
  const activeProvider = getActiveDatabaseProvider();
  if (activeProvider === 'firestore') {
    return { activeProvider: 'firestore' };
  }
  return { ...getSafeClientDbConfig(), activeProvider };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function resolveDatePresetRange(preset: IntelligenceDatePreset): { fromDate: string; toDate: string } {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (preset) {
    case 'today':
      return { fromDate: formatDateYmd(today), toDate: formatDateYmd(today) };
    case 'yesterday': {
      const y = new Date(today);
      y.setDate(y.getDate() - 1);
      return { fromDate: formatDateYmd(y), toDate: formatDateYmd(y) };
    }
    case 'this_week': {
      const day = today.getDay();
      const diff = day === 0 ? 6 : day - 1;
      const start = new Date(today);
      start.setDate(today.getDate() - diff);
      return { fromDate: formatDateYmd(start), toDate: formatDateYmd(today) };
    }
    case 'last_month': {
      const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const end = new Date(today.getFullYear(), today.getMonth(), 0);
      return { fromDate: formatDateYmd(start), toDate: formatDateYmd(end) };
    }
    case 'this_year': {
      const start = new Date(today.getFullYear(), 0, 1);
      return { fromDate: formatDateYmd(start), toDate: formatDateYmd(today) };
    }
    case 'this_month':
    default: {
      const start = new Date(today.getFullYear(), today.getMonth(), 1);
      return { fromDate: formatDateYmd(start), toDate: formatDateYmd(today) };
    }
  }
}

export async function fetchManagementIntelligence(
  filters: IntelligenceFilterRequest
): Promise<{ ok: boolean; status: number; data?: ManagementIntelligencePayload; error?: string }> {
  try {
    const res = await fetch('/api/erp/analytics/intelligence', {
      method: 'POST',
      headers: buildHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        ...filters,
        locationId: filters.branchId && filters.branchId !== 'all' ? filters.branchId : undefined,
        config: buildConfigPayload(),
      }),
      signal: AbortSignal.timeout(20000),
    });
    const parsed = await res.json().catch(() => ({}));
    if (res.ok && parsed?.success) {
      return { ok: true, status: res.status, data: parsed as ManagementIntelligencePayload };
    }
    return {
      ok: false,
      status: res.status,
      error: parsed?.error || `Unable to load management intelligence (${res.status}).`,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 503,
      error: err?.message || 'Intelligence service is unreachable.',
    };
  }
}

export async function fetchIntelligenceDrilldown(
  params: IntelligenceDrilldownRequest
): Promise<{ ok: boolean; status: number; data?: IntelligenceDrilldownResponse; error?: string }> {
  try {
    const res = await fetch('/api/erp/analytics/drilldown', {
      method: 'POST',
      headers: buildHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        ...params,
        locationId: params.branchId && params.branchId !== 'all' ? params.branchId : undefined,
        config: buildConfigPayload(),
      }),
      signal: AbortSignal.timeout(15000),
    });
    const parsed = await res.json().catch(() => ({}));
    if (res.ok && parsed?.success) {
      return { ok: true, status: res.status, data: parsed as IntelligenceDrilldownResponse };
    }
    return {
      ok: false,
      status: res.status,
      error: parsed?.error || `Unable to load drill-down records (${res.status}).`,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 503,
      error: err?.message || 'Drill-down service is unreachable.',
    };
  }
}
