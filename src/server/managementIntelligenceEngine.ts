/**
 * V19 Shared Management Intelligence & Retail/Wholesale Analytics Engine
 *
 * Single pure calculation layer invoked identically by BOTH MySQL and Firestore
 * authoritative backends so KPIs, margins, textile variant analytics, channel
 * splits, alerts, and RBAC redactions maintain 100% parity.
 *
 * Security invariants:
 * - Never trusts client-submitted profit, COGS, margin, channel, or totals.
 * - Missing historical saleChannel values are ALWAYS reported as 'UNKNOWN'
 *   (never silently labeled 'RETAIL').
 * - Unauthorized roles receive strictly redacted payloads (null/empty for
 *   restricted cost, profit, margin, supplier, treasury, and cross-branch fields).
 */

import { SaleChannel } from '../types';
import { normalizeStoredSaleChannel } from './saleSecurityEngine';

export type AnalyticsChannelFilter = 'ALL' | 'RETAIL' | 'WHOLESALE' | 'UNKNOWN';
export type AnalyticsGranularity = 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly';
export type AnalyticsTrendMetric = 'sales' | 'netSales' | 'profit' | 'units' | 'transactions';
export type AnalyticsProductSort = 'sales' | 'quantity' | 'grossProfit' | 'marginPercent';

export interface IntelligenceAlertThresholds {
  lowStockUnits: number;
  highReturnRatePct: number;
  highDiscountPct: number;
  lowMarginPct: number;
  slowMovingDays: number;
  deadStockDays: number;
  cashVarianceAmount: number;
  overdueDays: number;
  lowSalesDropPct: number;
}

export const DEFAULT_ALERT_THRESHOLDS: IntelligenceAlertThresholds = {
  lowStockUnits: 5,
  highReturnRatePct: 8,
  highDiscountPct: 12,
  lowMarginPct: 15,
  slowMovingDays: 60,
  deadStockDays: 90,
  cashVarianceAmount: 500,
  overdueDays: 30,
  lowSalesDropPct: 25,
};

export interface IntelligencePermissions {
  canViewSales: boolean;
  canViewProfitAndCost: boolean;
  canViewChannelBreakdown: boolean;
  canViewInventory: boolean;
  canViewInventoryValuation: boolean;
  canViewTreasuryAndSuppliers: boolean;
  canViewAccounting: boolean;
  canViewCustomerPii: boolean;
  canViewWholesaleCredit: boolean;
  canViewCashPos: boolean;
  canViewBranchComparison: boolean;
  canDrillDownTransactions: boolean;
}

export function resolveIntelligencePermissions(role: string): IntelligencePermissions {
  const r = String(role || '').toLowerCase();
  const isExecOrFinance = ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'].includes(r);
  const isManagerOrAdmin = ['super_admin', 'branch_admin', 'store_manager'].includes(r);
  return {
    canViewSales: isExecOrFinance || ['cashier', 'wholesale_manager'].includes(r),
    canViewProfitAndCost: isExecOrFinance,
    canViewChannelBreakdown: isExecOrFinance || r === 'wholesale_manager',
    canViewInventory: isExecOrFinance || ['inventory_manager', 'cutting_master', 'tailor_master'].includes(r),
    canViewInventoryValuation: isExecOrFinance || r === 'inventory_manager',
    canViewTreasuryAndSuppliers: ['super_admin', 'branch_admin', 'accountant', 'auditor'].includes(r),
    canViewAccounting: isExecOrFinance,
    canViewCustomerPii: isExecOrFinance || ['wholesale_manager', 'cashier'].includes(r),
    canViewWholesaleCredit: isExecOrFinance || r === 'wholesale_manager',
    canViewCashPos: isManagerOrAdmin || ['accountant', 'auditor', 'cashier'].includes(r),
    canViewBranchComparison: isExecOrFinance,
    canDrillDownTransactions: isExecOrFinance || ['cashier', 'wholesale_manager', 'inventory_manager'].includes(r),
  };
}

export interface IntelligenceFilterInput {
  fromDate: string;
  toDate: string;
  branchId: string; // '' means all authorized branches
  channel: AnalyticsChannelFilter;
  category?: string;
  brand?: string;
  customerId?: string;
  productId?: string;
  granularity?: AnalyticsGranularity;
  metric?: AnalyticsTrendMetric;
  sortBy?: AnalyticsProductSort;
  thresholds?: Partial<IntelligenceAlertThresholds>;
}

export interface IntelligenceDatasetInput {
  sales: Record<string, any>[];
  returns: Record<string, any>[];
  fabrics: Record<string, any>[];
  stockBalances?: Record<string, any>[];
  customers?: Record<string, any>[];
  customerCreditAccounts?: Record<string, any>[];
  suppliers?: Record<string, any>[];
  supplierInvoices?: Record<string, any>[];
  bankAccounts?: Record<string, any>[];
  cashTransactions?: Record<string, any>[];
  posShifts?: Record<string, any>[];
  locations?: Record<string, any>[];
  journalEntries?: Record<string, any>[];
  journalLines?: Record<string, any>[];
  cheques?: Record<string, any>[];
  storeSettings?: Record<string, any> | null;
}

export interface KpiMetricCard {
  key: string;
  label: string;
  value: number | null;
  previousValue: number | null;
  changeValue: number | null;
  changePercent: number | null;
  unit: 'currency' | 'percent' | 'count';
  drillDownTab: string;
  drillDownFilter?: string;
  restricted?: boolean;
}

export interface ChannelSummaryRow {
  channel: SaleChannel | 'TOTAL';
  grossSales: number;
  netSales: number;
  cogs: number | null;
  grossProfit: number | null;
  marginPercent: number | null;
  transactions: number;
  unitsSold: number;
  averageSale: number;
  returns: number;
  discounts: number;
  returnRatePercent: number;
  discountRatePercent: number;
}

export interface TrendBucket {
  key: string;
  label: string;
  sales: number;
  netSales: number;
  profit: number | null;
  units: number;
  transactions: number;
  previousSales: number;
  previousNetSales: number;
  previousProfit: number | null;
  retailSales: number;
  wholesaleSales: number;
  unknownSales: number;
  retailProfit: number | null;
  wholesaleProfit: number | null;
}

export interface TextileProductBreakdown {
  productId: string;
  name: string;
  code: string;
  category: string;
  brand: string;
  totalUnitsSold: number;
  totalStock: number;
  totalSales: number;
  totalProfit: number | null;
  colors: Array<{
    color: string;
    colorHex: string;
    unitsSold: number;
    stock: number;
    sales: number;
    profit: number | null;
    sizes: Array<{
      size: string;
      variantId: string;
      unitsSold: number;
      stock: number;
      sales: number;
      profit: number | null;
    }>;
  }>;
  unsoldVariants: Array<{
    variantId: string;
    color: string;
    size: string;
    stock: number;
  }>;
}

export interface IntelligenceAlertItem {
  id: string;
  type:
    | 'low_stock'
    | 'out_of_stock'
    | 'high_return_rate'
    | 'high_discount'
    | 'overdue_customer'
    | 'overdue_supplier'
    | 'low_margin_product'
    | 'slow_moving_stock'
    | 'cash_variance'
    | 'low_sales';
  severity: 'critical' | 'warning';
  title: string;
  detail: string;
  metricValue: number;
  thresholdValue: number;
  targetTab: string;
  targetFilter?: string;
}

function round2(n: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  const res = (num < 0 ? -1 : 1) * Math.round((Math.abs(num) + Number.EPSILON) * 100) / 100;
  return res === 0 ? 0 : res;
}

function round4(n: number): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 10000) / 10000;
}

function safeJsonArray(val: unknown): any[] {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function safeJsonObj(val: unknown): Record<string, any> {
  if (val && typeof val === 'object' && !Array.isArray(val)) return val as Record<string, any>;
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function extractDateKey(raw: unknown): string {
  if (!raw) return '';
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
}

function extractHourKey(raw: unknown): string {
  if (!raw) return '00';
  const s = String(raw).trim();
  const isoMatch = s.match(/T(\d{2}):/);
  if (isoMatch) return isoMatch[1];
  const spaceMatch = s.match(/\s(\d{2}):/);
  if (spaceMatch) return spaceMatch[1];
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? '00' : String(parsed.getHours()).padStart(2, '0');
}

function computePreviousPeriod(fromDate: string, toDate: string): { prevFrom: string; prevTo: string; spanDays: number } {
  const f = new Date(`${fromDate}T00:00:00Z`);
  const t = new Date(`${toDate}T00:00:00Z`);
  const diffMs = Math.max(0, t.getTime() - f.getTime());
  const spanDays = Math.max(1, Math.floor(diffMs / 86400000) + 1);
  const prevTo = new Date(f.getTime() - 86400000);
  const prevFrom = new Date(prevTo.getTime() - (spanDays - 1) * 86400000);
  return {
    prevFrom: prevFrom.toISOString().slice(0, 10),
    prevTo: prevTo.toISOString().slice(0, 10),
    spanDays,
  };
}

function calcChange(current: number, previous: number): { delta: number; pct: number | null } {
  const delta = round2(current - previous);
  if (Math.abs(previous) < 0.0001) {
    return { delta, pct: current === 0 ? 0 : null };
  }
  return { delta, pct: round2(((current - previous) / Math.abs(previous)) * 100) };
}

function getBucketKey(dateKey: string, rawTimestamp: unknown, granularity: AnalyticsGranularity): { key: string; label: string } {
  if (granularity === 'hourly') {
    const h = extractHourKey(rawTimestamp);
    return { key: h, label: `${h}:00` };
  }
  if (granularity === 'monthly') {
    const m = dateKey.slice(0, 7);
    return { key: m, label: m };
  }
  if (granularity === 'yearly') {
    const y = dateKey.slice(0, 4);
    return { key: y, label: y };
  }
  if (granularity === 'weekly') {
    const d = new Date(`${dateKey}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) {
      const day = d.getUTCDay() || 7;
      d.setUTCDate(d.getUTCDate() - (day - 1));
      const wk = d.toISOString().slice(0, 10);
      return { key: wk, label: `Wk ${wk.slice(5)}` };
    }
  }
  return { key: dateKey, label: dateKey.slice(5) || dateKey };
}

export function isSaleVoided(sale: Record<string, any>): boolean {
  const s = String(sale.status || '').toUpperCase();
  const ps = String(sale.paymentStatus || '').toUpperCase();
  return s === 'VOIDED' || s === 'CANCELLED' || ps === 'VOIDED' || Boolean(sale.isVoided);
}

function resolveAuthoritativeItemCost(
  item: Record<string, any>,
  fabric: Record<string, any> | undefined
): number {
  const costAtSale = Number(item?.costAtSale);
  if (Number.isFinite(costAtSale) && costAtSale > 0) return costAtSale;
  const lineCost = Number(item?.unitCostAtSale);
  if (Number.isFinite(lineCost) && lineCost > 0) return lineCost;
  const unitCost = Number(item?.unitCost);
  if (Number.isFinite(unitCost) && unitCost > 0) return unitCost;
  const fabCost = Number(fabric?.costPrice ?? 0);
  if (Number.isFinite(fabCost) && fabCost > 0) return fabCost;
  return 0;
}

function resolveFabricBrand(fabric: Record<string, any> | undefined): string {
  if (!fabric) return 'Unspecified';
  const b = String(fabric.brand || '').trim();
  if (b) return b;
  const w = String(fabric.weave || '').trim();
  return w || 'Unspecified';
}

function resolveItemChannel(sale: Record<string, any>): SaleChannel {
  return normalizeStoredSaleChannel(sale.saleChannel);
}

export function resolveReturnChannel(
  ret: Record<string, any>,
  salesById: Map<string, Record<string, any>>,
  salesByInvoice?: Map<string, Record<string, any>>
): SaleChannel {
  if (ret.originalSaleId) {
    const orig = salesById.get(String(ret.originalSaleId));
    if (orig) return normalizeStoredSaleChannel(orig.saleChannel);
  }
  if (ret.originalInvoiceNumber && salesByInvoice) {
    const origByInv = salesByInvoice.get(String(ret.originalInvoiceNumber).trim().toUpperCase());
    if (origByInv) return normalizeStoredSaleChannel(origByInv.saleChannel);
  }
  return normalizeStoredSaleChannel(ret.saleChannel);
}

function makeEmptyChannelAccum() {
  return {
    grossSales: 0,
    discounts: 0,
    returns: 0,
    tax: 0,
    soldCogs: 0,
    returnedCogs: 0,
    transactions: 0,
    unitsSold: 0,
  };
}

function finalizeChannelRow(channel: SaleChannel | 'TOTAL', acc: ReturnType<typeof makeEmptyChannelAccum>, canViewProfit: boolean): ChannelSummaryRow {
  const grossSales = round2(acc.grossSales);
  const discounts = round2(acc.discounts);
  const returns = round2(acc.returns);
  const netSales = round2(grossSales - discounts - returns);
  const netCogs = round2(acc.soldCogs - acc.returnedCogs);
  const grossProfit = round2(netSales - netCogs);
  const marginPercent = netSales > 0 ? round2((grossProfit / netSales) * 100) : 0;
  const averageSale = acc.transactions > 0 ? round2(netSales / acc.transactions) : 0;
  const returnRatePercent = grossSales > 0 ? round2((returns / grossSales) * 100) : 0;
  const discountRatePercent = grossSales > 0 ? round2((discounts / grossSales) * 100) : 0;
  return {
    channel,
    grossSales,
    netSales,
    cogs: canViewProfit ? netCogs : null,
    grossProfit: canViewProfit ? grossProfit : null,
    marginPercent: canViewProfit ? marginPercent : null,
    transactions: acc.transactions,
    unitsSold: round4(acc.unitsSold),
    averageSale,
    returns,
    discounts,
    returnRatePercent,
    discountRatePercent,
  };
}

function pickGranularity(requested: AnalyticsGranularity | undefined, spanDays: number): AnalyticsGranularity {
  if (requested && ['hourly', 'daily', 'weekly', 'monthly', 'yearly'].includes(requested)) {
    return requested;
  }
  if (spanDays <= 1) return 'hourly';
  if (spanDays <= 35) return 'daily';
  if (spanDays <= 120) return 'weekly';
  if (spanDays <= 730) return 'monthly';
  return 'yearly';
}

export interface IntelligenceCompleteness {
  isComplete: boolean;
  truncatedCollections: string[];
  counts: Record<string, number>;
}

export function computeManagementIntelligence(params: {
  dataset: IntelligenceDatasetInput;
  filters: IntelligenceFilterInput;
  role: string;
  authorizedBranchId: string; // '' if user can access all branches
  nowIso?: string;
  completeness?: IntelligenceCompleteness;
}): Record<string, any> {
  const { dataset, filters, role, authorizedBranchId } = params;
  const completeness: IntelligenceCompleteness = params.completeness || {
    isComplete: true,
    truncatedCollections: [],
    counts: {
      sales: (dataset.sales || []).length,
      returns: (dataset.returns || []).length,
      fabrics: (dataset.fabrics || []).length,
      journalEntries: (dataset.journalEntries || []).length,
      journalLines: (dataset.journalLines || []).length,
    },
  };
  const perms = resolveIntelligencePermissions(role);
  const nowDate = params.nowIso ? new Date(params.nowIso) : new Date();
  const todayKey = nowDate.toISOString().slice(0, 10);

  const fromDate = /^\d{4}-\d{2}-\d{2}$/.test(filters.fromDate || '')
    ? filters.fromDate
    : `${todayKey.slice(0, 7)}-01`;
  const toDate = /^\d{4}-\d{2}-\d{2}$/.test(filters.toDate || '')
    ? filters.toDate
    : todayKey;
  const { prevFrom, prevTo, spanDays } = computePreviousPeriod(fromDate, toDate);
  const granularity = pickGranularity(filters.granularity, spanDays);
  const channelFilter: AnalyticsChannelFilter =
    filters.channel === 'RETAIL' || filters.channel === 'WHOLESALE' || filters.channel === 'UNKNOWN'
      ? filters.channel
      : 'ALL';
  const categoryFilter = String(filters.category || '').trim().toLowerCase();
  const brandFilter = String(filters.brand || '').trim().toLowerCase();
  const customerFilter = String(filters.customerId || '').trim();
  const productFilter = String(filters.productId || '').trim();
  const sortBy: AnalyticsProductSort =
    filters.sortBy === 'quantity' || filters.sortBy === 'grossProfit' || filters.sortBy === 'marginPercent'
      ? filters.sortBy
      : 'sales';
  const effectiveBranch = authorizedBranchId || String(filters.branchId || '').trim();

  const thresholds: IntelligenceAlertThresholds = {
    ...DEFAULT_ALERT_THRESHOLDS,
    ...(dataset.storeSettings?.defaultLowStockThreshold
      ? { lowStockUnits: Math.max(1, Number(dataset.storeSettings.defaultLowStockThreshold) || 5) }
      : {}),
    ...(dataset.storeSettings?.intelligenceAlertThresholds || {}),
    ...(filters.thresholds || {}),
  };

  // Build lookups strictly from authoritative catalog & locations
  const fabricsById = new Map<string, Record<string, any>>();
  for (const fab of dataset.fabrics || []) {
    if (fab?.id) fabricsById.set(String(fab.id), fab);
  }
  const locationNames = new Map<string, string>();
  for (const loc of dataset.locations || []) {
    if (loc?.id) locationNames.set(String(loc.id), String(loc.name || loc.code || loc.id));
  }
  const allSalesById = new Map<string, Record<string, any>>();
  const allSalesByInvoice = new Map<string, Record<string, any>>();
  for (const sale of dataset.sales || []) {
    if (sale?.id) allSalesById.set(String(sale.id), sale);
    if (sale?.invoiceNumber) allSalesByInvoice.set(String(sale.invoiceNumber).trim().toUpperCase(), sale);
  }

  // Filter options strictly scoped to authorized data
  const catSet = new Set<string>();
  const brandSet = new Set<string>();
  const productOptions: Array<{ id: string; name: string; code: string; category: string; brand: string }> = [];
  for (const fab of dataset.fabrics || []) {
    if (!fab?.id) continue;
    const cat = String(fab.category || 'General').trim();
    const br = resolveFabricBrand(fab);
    if (cat) catSet.add(cat);
    if (br) brandSet.add(br);
    productOptions.push({
      id: String(fab.id),
      name: String(fab.name || fab.code || fab.id),
      code: String(fab.code || ''),
      category: cat,
      brand: br,
    });
  }

  const branchOptions = (dataset.locations || [])
    .filter((l) => !authorizedBranchId || String(l.id) === authorizedBranchId)
    .map((l) => ({ id: String(l.id), name: String(l.name || l.code || l.id) }));

  const customerOptions = perms.canViewCustomerPii
    ? (dataset.customers || []).slice(0, 300).map((c) => ({
        id: String(c.id),
        name: String(c.name || c.id),
      }))
    : [];

  // Helper matching branch, channel, customer filters
  const matchesBranch = (locId: unknown) => {
    const b = String(locId || '').trim();
    if (!effectiveBranch) return true;
    return b === effectiveBranch;
  };
  const matchesChannel = (ch: SaleChannel) => {
    if (channelFilter === 'ALL') return true;
    return ch === channelFilter;
  };
  const matchesProductMeta = (fabricId: string, fab: Record<string, any> | undefined) => {
    if (productFilter && fabricId !== productFilter) return false;
    if (categoryFilter && String(fab?.category || '').trim().toLowerCase() !== categoryFilter) return false;
    if (brandFilter && resolveFabricBrand(fab).toLowerCase() !== brandFilter) return false;
    return true;
  };
  const hasLineLevelFilter = Boolean(categoryFilter || brandFilter || productFilter);

  // Accumulators
  const curChannels = {
    RETAIL: makeEmptyChannelAccum(),
    WHOLESALE: makeEmptyChannelAccum(),
    UNKNOWN: makeEmptyChannelAccum(),
  };
  const prevChannels = {
    RETAIL: makeEmptyChannelAccum(),
    WHOLESALE: makeEmptyChannelAccum(),
    UNKNOWN: makeEmptyChannelAccum(),
  };

  const trendMap = new Map<string, TrendBucket>();
  const ensureTrendBucket = (key: string, label: string): TrendBucket => {
    let b = trendMap.get(key);
    if (!b) {
      b = {
        key,
        label,
        sales: 0,
        netSales: 0,
        profit: perms.canViewProfitAndCost ? 0 : null,
        units: 0,
        transactions: 0,
        previousSales: 0,
        previousNetSales: 0,
        previousProfit: perms.canViewProfitAndCost ? 0 : null,
        retailSales: 0,
        wholesaleSales: 0,
        unknownSales: 0,
        retailProfit: perms.canViewProfitAndCost ? 0 : null,
        wholesaleProfit: perms.canViewProfitAndCost ? 0 : null,
      };
      trendMap.set(key, b);
    }
    return b;
  };

  const branchStats = new Map<string, {
    branchId: string;
    branchName: string;
    sales: number;
    netSales: number;
    discounts: number;
    returns: number;
    cogs: number;
    transactions: number;
    prevNetSales: number;
    stockUnits: number;
    stockValue: number;
  }>();
  const ensureBranch = (bId: string) => {
    const key = bId || 'unassigned';
    let s = branchStats.get(key);
    if (!s) {
      s = {
        branchId: key,
        branchName: locationNames.get(key) || key,
        sales: 0,
        netSales: 0,
        discounts: 0,
        returns: 0,
        cogs: 0,
        transactions: 0,
        prevNetSales: 0,
        stockUnits: 0,
        stockValue: 0,
      };
      branchStats.set(key, s);
    }
    return s;
  };

  const categoryStats = new Map<string, { category: string; sales: number; cogs: number; units: number; returns: number }>();
  const brandStats = new Map<string, { brand: string; sales: number; cogs: number; units: number; returns: number }>();
  const productStats = new Map<string, {
    productId: string;
    name: string;
    code: string;
    category: string;
    brand: string;
    sales: number;
    cogs: number;
    units: number;
    returns: number;
    discounts: number;
    lastSoldDate: string;
    retailSales: number;
    wholesaleSales: number;
  }>();

  // Textile Color × Size aggregation
  const textileMap = new Map<string, {
    productId: string;
    name: string;
    code: string;
    category: string;
    brand: string;
    totalUnitsSold: number;
    totalSales: number;
    totalCogs: number;
    variantSales: Map<string, { variantId: string; color: string; colorHex: string; size: string; unitsSold: number; sales: number; cogs: number }>;
  }>();
  const globalSizeStats = new Map<string, { size: string; unitsSold: number; sales: number; cogs: number }>();
  const globalColorStats = new Map<string, { color: string; colorHex: string; unitsSold: number; sales: number; cogs: number }>();

  // Payment methods, hourly sales, cashier performance
  const paymentMix = { cash: 0, card: 0, bankUpi: 0, cheque: 0, credit: 0, voucher: 0 };
  const hourlyMap = new Map<string, { hour: string; sales: number; transactions: number }>();
  for (let h = 0; h < 24; h += 1) {
    const k = String(h).padStart(2, '0');
    hourlyMap.set(k, { hour: `${k}:00`, sales: 0, transactions: 0 });
  }
  const cashierStats = new Map<string, {
    cashierName: string;
    sales: number;
    netSales: number;
    discounts: number;
    returns: number;
    transactions: number;
  }>();
  const customerSaleStats = new Map<string, {
    customerId: string;
    name: string;
    phone: string;
    sales: number;
    transactions: number;
    wholesaleSales: number;
    retailSales: number;
    firstDate: string;
    lastDate: string;
  }>();

  const lastSaleDateByFabric = new Map<string, string>();
  let currentPeriodSalesCount = 0;
  let currentPeriodTotalUnits = 0;

  // Build map for quick all-time customer history (for new vs returning detection)
  const customerEarliestDate = new Map<string, string>();
  for (const sale of dataset.sales || []) {
    if (!sale || isSaleVoided(sale)) continue;
    if (!matchesBranch(sale.locationId)) continue;
    const cid = String(sale.customerId || '').trim();
    const d = extractDateKey(sale.date);
    if (cid && d) {
      const prev = customerEarliestDate.get(cid);
      if (!prev || d < prev) customerEarliestDate.set(cid, d);
    }
  }

  // Process ALL sales in both current and previous period (deduplicated by id)
  const seenSaleIds = new Set<string>();
  for (const sale of dataset.sales || []) {
    if (!sale || isSaleVoided(sale)) continue;
    const saleIdKey = sale.id ? String(sale.id) : '';
    if (saleIdKey) {
      if (seenSaleIds.has(saleIdKey)) continue;
      seenSaleIds.add(saleIdKey);
    }
    const saleLoc = String(sale.locationId || '').trim();
    if (!matchesBranch(saleLoc)) continue;
    const dateKey = extractDateKey(sale.date);
    if (!dateKey) continue;

    const inCurrent = dateKey >= fromDate && dateKey <= toDate;
    const inPrev = dateKey >= prevFrom && dateKey <= prevTo;

    const items = safeJsonArray(sale.items);
    // Track last sold date across all fetched sales for inventory velocity/ageing
    for (const it of items) {
      const fId = String(it?.fabricId || it?.fabric?.id || '').trim();
      if (fId && !it?.isReturn) {
        const prev = lastSaleDateByFabric.get(fId);
        if (!prev || dateKey > prev) lastSaleDateByFabric.set(fId, dateKey);
      }
    }

    if (!inCurrent && !inPrev) continue;
    if (customerFilter && String(sale.customerId || '') !== customerFilter) continue;

    const ch = resolveItemChannel(sale);

    // Track line-level matched revenue/cost/units
    let matchedGross = 0;
    let matchedReturns = 0;
    let matchedDiscounts = 0;
    let matchedSoldCogs = 0;
    let matchedReturnedCogs = 0;
    let matchedUnits = 0;
    let anyItemMatched = false;

    const rawSaleSubtotal = Number(sale.subtotal || 0);
    const rawSaleDiscount = Number(sale.discountTotal || 0) + Number(sale.loyaltyDiscount || 0);
    const rawSaleCogs = Number(sale.costOfGoodsSold || 0);

    for (const it of items) {
      const fId = String(it?.fabricId || it?.fabric?.id || '').trim();
      const fab = fabricsById.get(fId);
      if (!matchesProductMeta(fId, fab)) continue;
      anyItemMatched = true;

      const qty = Math.max(0, Number(it?.quantity ?? it?.qty ?? 0));
      const unitPrice = Math.max(0, Number(it?.unitPrice ?? it?.price ?? fab?.retailPrice ?? 0));
      const lineGross = round2(qty * unitPrice);
      const lineDisc = round2(
        Number(it?.discountAmount ?? 0) ||
          (Number(it?.discountPercent ?? 0) > 0 ? lineGross * (Number(it.discountPercent) / 100) : 0) +
            Number(it?.allocatedAdditionalDiscount ?? 0)
      );
      const unitCost = resolveAuthoritativeItemCost(it, fab);
      const lineCogs = round2(qty * unitCost);

      if (it?.isReturn) {
        matchedReturns = round2(matchedReturns + Math.max(0, lineGross - lineDisc));
        matchedReturnedCogs = round2(matchedReturnedCogs + lineCogs);
      } else {
        matchedGross = round2(matchedGross + lineGross);
        matchedDiscounts = round2(matchedDiscounts + lineDisc);
        matchedSoldCogs = round2(matchedSoldCogs + lineCogs);
        matchedUnits = round4(matchedUnits + qty);
      }

      if (inCurrent && matchesChannel(ch) && !it?.isReturn) {
        const cat = String(fab?.category || it?.fabric?.category || 'General').trim() || 'General';
        const br = resolveFabricBrand(fab || it?.fabric);
        const netLine = Math.max(0, lineGross - lineDisc);

        const cAcc = categoryStats.get(cat) || { category: cat, sales: 0, cogs: 0, units: 0, returns: 0 };
        cAcc.sales = round2(cAcc.sales + netLine);
        cAcc.cogs = round2(cAcc.cogs + lineCogs);
        cAcc.units = round4(cAcc.units + qty);
        categoryStats.set(cat, cAcc);

        const bAcc = brandStats.get(br) || { brand: br, sales: 0, cogs: 0, units: 0, returns: 0 };
        bAcc.sales = round2(bAcc.sales + netLine);
        bAcc.cogs = round2(bAcc.cogs + lineCogs);
        bAcc.units = round4(bAcc.units + qty);
        brandStats.set(br, bAcc);

        const pKey = fId || String(it?.fabric?.code || it?.name || 'unknown');
        const pAcc = productStats.get(pKey) || {
          productId: pKey,
          name: String(fab?.name || it?.fabric?.name || pKey),
          code: String(fab?.code || it?.fabric?.code || ''),
          category: cat,
          brand: br,
          sales: 0,
          cogs: 0,
          units: 0,
          returns: 0,
          discounts: 0,
          lastSoldDate: dateKey,
          retailSales: 0,
          wholesaleSales: 0,
        };
        pAcc.sales = round2(pAcc.sales + netLine);
        pAcc.cogs = round2(pAcc.cogs + lineCogs);
        pAcc.units = round4(pAcc.units + qty);
        pAcc.discounts = round2(pAcc.discounts + lineDisc);
        if (dateKey > pAcc.lastSoldDate) pAcc.lastSoldDate = dateKey;
        if (ch === 'RETAIL') pAcc.retailSales = round2(pAcc.retailSales + netLine);
        if (ch === 'WHOLESALE') pAcc.wholesaleSales = round2(pAcc.wholesaleSales + netLine);
        productStats.set(pKey, pAcc);

        // Textile Color × Size breakdown
        const vId = String(it?.selectedVariantId || '').trim();
        const fabVariants = safeJsonArray(fab?.variants);
        const matchedVariant = vId ? fabVariants.find((v: any) => String(v?.id) === vId) : undefined;
        const vColor =
          String(it?.selectedVariantColor || it?.color || matchedVariant?.color || fab?.color || it?.fabric?.color || 'Standard').trim() ||
          'Standard';
        const vSize =
          String(it?.selectedVariantSize || it?.size || matchedVariant?.size || fab?.size || it?.fabric?.size || 'Free Size').trim() ||
          'Free Size';
        const resolvedVariantId = vId || `${vColor}__${vSize}`;
        const vHex = String(
          matchedVariant?.colorHex ||
            fabVariants.find((v: any) => v?.color === vColor)?.colorHex ||
            fab?.colorHex ||
            '#64748b'
        );

        let tx = textileMap.get(pKey);
        if (!tx) {
          tx = {
            productId: pKey,
            name: pAcc.name,
            code: pAcc.code,
            category: cat,
            brand: br,
            totalUnitsSold: 0,
            totalSales: 0,
            totalCogs: 0,
            variantSales: new Map(),
          };
          textileMap.set(pKey, tx);
        }
        tx.totalUnitsSold = round4(tx.totalUnitsSold + qty);
        tx.totalSales = round2(tx.totalSales + netLine);
        tx.totalCogs = round2(tx.totalCogs + lineCogs);
        const vKey = `${vColor}|||${vSize}`;
        const vs = tx.variantSales.get(vKey) || { variantId: resolvedVariantId, color: vColor, colorHex: vHex, size: vSize, unitsSold: 0, sales: 0, cogs: 0 };
        vs.unitsSold = round4(vs.unitsSold + qty);
        vs.sales = round2(vs.sales + netLine);
        vs.cogs = round2(vs.cogs + lineCogs);
        tx.variantSales.set(vKey, vs);

        const sz = globalSizeStats.get(vSize) || { size: vSize, unitsSold: 0, sales: 0, cogs: 0 };
        sz.unitsSold = round4(sz.unitsSold + qty);
        sz.sales = round2(sz.sales + netLine);
        sz.cogs = round2(sz.cogs + lineCogs);
        globalSizeStats.set(vSize, sz);

        const cl = globalColorStats.get(vColor) || { color: vColor, colorHex: vHex, unitsSold: 0, sales: 0, cogs: 0 };
        cl.unitsSold = round4(cl.unitsSold + qty);
        cl.sales = round2(cl.sales + netLine);
        cl.cogs = round2(cl.cogs + lineCogs);
        globalColorStats.set(vColor, cl);
      }
    }

    if (hasLineLevelFilter && !anyItemMatched) continue;

    // When no line-level filter is active, prefer authoritative header totals to avoid rounding drift
    const effGross = hasLineLevelFilter ? matchedGross : Math.max(0, rawSaleSubtotal || matchedGross);
    const effDiscount = hasLineLevelFilter ? matchedDiscounts : Math.max(0, rawSaleDiscount);
    const effReturns = matchedReturns;
    const effSoldCogs =
      !hasLineLevelFilter && rawSaleCogs > 0 ? Math.max(0, rawSaleCogs) : matchedSoldCogs;
    const effReturnedCogs = matchedReturnedCogs;
    const effNetSales = round2(Math.max(0, effGross - effDiscount - effReturns));
    const effNetCogs = round2(Math.max(0, effSoldCogs - effReturnedCogs));
    const effProfit = round2(effNetSales - effNetCogs);

    // Channel matrix always computes across RETAIL/WHOLESALE/UNKNOWN independently of channel filter
    if (inCurrent) {
      curChannels[ch].grossSales = round2(curChannels[ch].grossSales + effGross);
      curChannels[ch].discounts = round2(curChannels[ch].discounts + effDiscount);
      curChannels[ch].returns = round2(curChannels[ch].returns + effReturns);
      curChannels[ch].tax = round2(curChannels[ch].tax + Number(sale.taxTotal || 0));
      curChannels[ch].soldCogs = round2(curChannels[ch].soldCogs + effSoldCogs);
      curChannels[ch].returnedCogs = round2(curChannels[ch].returnedCogs + effReturnedCogs);
      curChannels[ch].transactions += 1;
      curChannels[ch].unitsSold = round4(curChannels[ch].unitsSold + matchedUnits);
    } else if (inPrev) {
      prevChannels[ch].grossSales = round2(prevChannels[ch].grossSales + effGross);
      prevChannels[ch].discounts = round2(prevChannels[ch].discounts + effDiscount);
      prevChannels[ch].returns = round2(prevChannels[ch].returns + effReturns);
      prevChannels[ch].tax = round2(prevChannels[ch].tax + Number(sale.taxTotal || 0));
      prevChannels[ch].soldCogs = round2(prevChannels[ch].soldCogs + effSoldCogs);
      prevChannels[ch].returnedCogs = round2(prevChannels[ch].returnedCogs + effReturnedCogs);
      prevChannels[ch].transactions += 1;
      prevChannels[ch].unitsSold = round4(prevChannels[ch].unitsSold + matchedUnits);
    }

    if (!matchesChannel(ch)) continue;

    // Trend bucket (current & previous)
    if (inCurrent) {
      currentPeriodSalesCount += 1;
      currentPeriodTotalUnits = round4(currentPeriodTotalUnits + matchedUnits);
      const bk = getBucketKey(dateKey, sale.date, granularity);
      const tb = ensureTrendBucket(bk.key, bk.label);
      tb.sales = round2(tb.sales + effGross);
      tb.netSales = round2(tb.netSales + effNetSales);
      tb.units = round4(tb.units + matchedUnits);
      tb.transactions += 1;
      if (ch === 'RETAIL') tb.retailSales = round2(tb.retailSales + effNetSales);
      else if (ch === 'WHOLESALE') tb.wholesaleSales = round2(tb.wholesaleSales + effNetSales);
      else tb.unknownSales = round2(tb.unknownSales + effNetSales);
      if (perms.canViewProfitAndCost) {
        tb.profit = round2((tb.profit || 0) + effProfit);
        if (ch === 'RETAIL') tb.retailProfit = round2((tb.retailProfit || 0) + effProfit);
        if (ch === 'WHOLESALE') tb.wholesaleProfit = round2((tb.wholesaleProfit || 0) + effProfit);
      }

      const br = ensureBranch(saleLoc);
      br.sales = round2(br.sales + effGross);
      br.netSales = round2(br.netSales + effNetSales);
      br.discounts = round2(br.discounts + effDiscount);
      br.returns = round2(br.returns + effReturns);
      br.cogs = round2(br.cogs + effNetCogs);
      br.transactions += 1;

      const hr = extractHourKey(sale.date);
      const hAcc = hourlyMap.get(hr) || { hour: `${hr}:00`, sales: 0, transactions: 0 };
      hAcc.sales = round2(hAcc.sales + effNetSales);
      hAcc.transactions += 1;
      hourlyMap.set(hr, hAcc);

      const payments = safeJsonObj(sale.payments);
      const balGiven = Math.max(0, Number(sale.balanceGiven || 0));
      paymentMix.cash = round2(paymentMix.cash + Math.max(0, Number(payments.cash || 0) - balGiven));
      paymentMix.card = round2(paymentMix.card + Math.max(0, Number(payments.card || 0)));
      paymentMix.bankUpi = round2(paymentMix.bankUpi + Math.max(0, Number(payments.upiOnline || 0)));
      paymentMix.cheque = round2(paymentMix.cheque + Math.max(0, Number(payments.cheque || 0)));
      paymentMix.credit = round2(paymentMix.credit + Math.max(0, Number(payments.creditHandExchange || 0)));
      paymentMix.voucher = round2(
        paymentMix.voucher + Math.max(0, Number(payments.returnVoucher || sale.returnVoucherCreditUsed || 0))
      );

      const cName = String(sale.cashierName || sale.cashierId || 'Unknown').trim() || 'Unknown';
      const cs = cashierStats.get(cName) || { cashierName: cName, sales: 0, netSales: 0, discounts: 0, returns: 0, transactions: 0 };
      cs.sales = round2(cs.sales + effGross);
      cs.netSales = round2(cs.netSales + effNetSales);
      cs.discounts = round2(cs.discounts + effDiscount);
      cs.returns = round2(cs.returns + effReturns);
      cs.transactions += 1;
      cashierStats.set(cName, cs);

      const custId = String(sale.customerId || '').trim();
      if (custId && perms.canViewCustomerPii) {
        const cust = customerSaleStats.get(custId) || {
          customerId: custId,
          name: String(sale.customerName || 'Customer'),
          phone: String(sale.customerPhone || ''),
          sales: 0,
          transactions: 0,
          wholesaleSales: 0,
          retailSales: 0,
          firstDate: customerEarliestDate.get(custId) || dateKey,
          lastDate: dateKey,
        };
        cust.sales = round2(cust.sales + effNetSales);
        cust.transactions += 1;
        if (ch === 'WHOLESALE') cust.wholesaleSales = round2(cust.wholesaleSales + effNetSales);
        if (ch === 'RETAIL') cust.retailSales = round2(cust.retailSales + effNetSales);
        if (dateKey > cust.lastDate) cust.lastDate = dateKey;
        customerSaleStats.set(custId, cust);
      }
    } else if (inPrev) {
      const bk = getBucketKey(dateKey, sale.date, granularity);
      const tb = ensureTrendBucket(bk.key, bk.label);
      tb.previousSales = round2(tb.previousSales + effGross);
      tb.previousNetSales = round2(tb.previousNetSales + effNetSales);
      if (perms.canViewProfitAndCost) {
        tb.previousProfit = round2((tb.previousProfit || 0) + effProfit);
      }
      const br = ensureBranch(saleLoc);
      br.prevNetSales = round2(br.prevNetSales + effNetSales);
    }
  }

  // Process standalone returns (inheriting channel from persisted field or original sale; deduplicated by id)
  const seenReturnIds = new Set<string>();
  for (const ret of dataset.returns || []) {
    if (!ret) continue;
    const retIdKey = ret.id ? String(ret.id) : '';
    if (retIdKey) {
      if (seenReturnIds.has(retIdKey)) continue;
      seenReturnIds.add(retIdKey);
    }
    const retLoc = String(ret.locationId || '').trim();
    if (!matchesBranch(retLoc)) continue;
    const dateKey = extractDateKey(ret.date);
    if (!dateKey) continue;
    const inCurrent = dateKey >= fromDate && dateKey <= toDate;
    const inPrev = dateKey >= prevFrom && dateKey <= prevTo;
    if (!inCurrent && !inPrev) continue;

    const ch = resolveReturnChannel(ret, allSalesById, allSalesByInvoice);
    const retItems = safeJsonArray(ret.returnedItems);
    let matchedRef = 0;
    let matchedRetCogs = 0;
    let anyMatched = false;

    for (const ri of retItems) {
      const fId = String(ri?.fabricId || '').trim();
      const fab = fabricsById.get(fId);
      if (!matchesProductMeta(fId, fab)) continue;
      anyMatched = true;
      const qty = Math.max(0, Number(ri?.quantity || 0));
      const amt = Math.max(0, Number(ri?.refundAmount || qty * Number(ri?.unitPrice || 0)));
      const cost = round2(qty * resolveAuthoritativeItemCost(ri, fab));
      matchedRef = round2(matchedRef + amt);
      matchedRetCogs = round2(matchedRetCogs + cost);

      if (inCurrent && matchesChannel(ch)) {
        const pAcc = productStats.get(fId);
        if (pAcc) pAcc.returns = round2(pAcc.returns + amt);
        const cat = String(fab?.category || 'General').trim() || 'General';
        const cAcc = categoryStats.get(cat);
        if (cAcc) cAcc.returns = round2(cAcc.returns + amt);
        const br = resolveFabricBrand(fab);
        const bAcc = brandStats.get(br);
        if (bAcc) bAcc.returns = round2(bAcc.returns + amt);
      }
    }

    if (hasLineLevelFilter && !anyMatched) continue;
    // Match GL sales_return (account 4xxx): netReturnExTax = totalRefundValue - taxReversedTotal
    const taxRev = Math.max(0, Number(ret.taxReversedTotal || 0));
    const rawRefundHeader = round2(Math.max(0, Number(ret.totalRefundValue || matchedRef)));
    const refundTotal = hasLineLevelFilter
      ? round2(Math.max(0, matchedRef))
      : round2(Math.max(0, rawRefundHeader - taxRev));
    // Prefer server-computed restockedCostTotal when present on the return record
    const authoritativeRetCogs =
      !hasLineLevelFilter && Number.isFinite(Number(ret.restockedCostTotal)) && Number(ret.restockedCostTotal) > 0
        ? round2(Number(ret.restockedCostTotal))
        : matchedRetCogs;

    if (inCurrent) {
      curChannels[ch].returns = round2(curChannels[ch].returns + refundTotal);
      curChannels[ch].returnedCogs = round2(curChannels[ch].returnedCogs + authoritativeRetCogs);
      if (matchesChannel(ch)) {
        const br = ensureBranch(retLoc);
        br.returns = round2(br.returns + refundTotal);
        br.netSales = round2(br.netSales - refundTotal);
        br.cogs = round2(br.cogs - authoritativeRetCogs);
      }
    } else if (inPrev) {
      prevChannels[ch].returns = round2(prevChannels[ch].returns + refundTotal);
      prevChannels[ch].returnedCogs = round2(prevChannels[ch].returnedCogs + authoritativeRetCogs);
      if (matchesChannel(ch)) {
        const br = ensureBranch(retLoc);
        br.prevNetSales = round2(br.prevNetSales - refundTotal);
      }
    }
  }

  // Filter totals respecting selected channel
  const selectedCur =
    channelFilter === 'ALL'
      ? {
          grossSales: curChannels.RETAIL.grossSales + curChannels.WHOLESALE.grossSales + curChannels.UNKNOWN.grossSales,
          discounts: curChannels.RETAIL.discounts + curChannels.WHOLESALE.discounts + curChannels.UNKNOWN.discounts,
          returns: curChannels.RETAIL.returns + curChannels.WHOLESALE.returns + curChannels.UNKNOWN.returns,
          tax: curChannels.RETAIL.tax + curChannels.WHOLESALE.tax + curChannels.UNKNOWN.tax,
          soldCogs: curChannels.RETAIL.soldCogs + curChannels.WHOLESALE.soldCogs + curChannels.UNKNOWN.soldCogs,
          returnedCogs: curChannels.RETAIL.returnedCogs + curChannels.WHOLESALE.returnedCogs + curChannels.UNKNOWN.returnedCogs,
          transactions: curChannels.RETAIL.transactions + curChannels.WHOLESALE.transactions + curChannels.UNKNOWN.transactions,
          unitsSold: curChannels.RETAIL.unitsSold + curChannels.WHOLESALE.unitsSold + curChannels.UNKNOWN.unitsSold,
        }
      : curChannels[channelFilter];

  const selectedPrev =
    channelFilter === 'ALL'
      ? {
          grossSales: prevChannels.RETAIL.grossSales + prevChannels.WHOLESALE.grossSales + prevChannels.UNKNOWN.grossSales,
          discounts: prevChannels.RETAIL.discounts + prevChannels.WHOLESALE.discounts + prevChannels.UNKNOWN.discounts,
          returns: prevChannels.RETAIL.returns + prevChannels.WHOLESALE.returns + prevChannels.UNKNOWN.returns,
          tax: prevChannels.RETAIL.tax + prevChannels.WHOLESALE.tax + prevChannels.UNKNOWN.tax,
          soldCogs: prevChannels.RETAIL.soldCogs + prevChannels.WHOLESALE.soldCogs + prevChannels.UNKNOWN.soldCogs,
          returnedCogs: prevChannels.RETAIL.returnedCogs + prevChannels.WHOLESALE.returnedCogs + prevChannels.UNKNOWN.returnedCogs,
          transactions: prevChannels.RETAIL.transactions + prevChannels.WHOLESALE.transactions + prevChannels.UNKNOWN.transactions,
          unitsSold: prevChannels.RETAIL.unitsSold + prevChannels.WHOLESALE.unitsSold + prevChannels.UNKNOWN.unitsSold,
        }
      : prevChannels[channelFilter];

  const curSummary = finalizeChannelRow('TOTAL', selectedCur, perms.canViewProfitAndCost);
  const prevSummary = finalizeChannelRow('TOTAL', selectedPrev, perms.canViewProfitAndCost);

  // Inventory intelligence (stock value, low/out of stock, velocity, ageing)
  let totalStockUnits = 0;
  let totalStockValue = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  const stockByCategory = new Map<string, { category: string; units: number; value: number }>();
  const stockAgeing = { d0_30: 0, d31_60: 0, d61_90: 0, d90plus: 0 };
  const fastMovingProducts: Array<Record<string, any>> = [];
  const slowMovingProducts: Array<Record<string, any>> = [];
  const deadStockProducts: Array<Record<string, any>> = [];

  for (const fab of dataset.fabrics || []) {
    if (!fab?.id) continue;
    const fId = String(fab.id);
    if (!matchesProductMeta(fId, fab)) continue;
    const stockMap = safeJsonObj(fab.stockByLocation);
    let qtyForScope = 0;

    if (effectiveBranch) {
      qtyForScope = Math.max(0, Number(stockMap[effectiveBranch] ?? 0));
    } else {
      for (const [locId, q] of Object.entries(stockMap)) {
        const qNum = Math.max(0, Number(q || 0));
        qtyForScope += qNum;
        const br = ensureBranch(locId);
        br.stockUnits = round4(br.stockUnits + qNum);
        br.stockValue = round2(br.stockValue + qNum * Math.max(0, Number(fab.costPrice || 0)));
      }
    }
    if (effectiveBranch) {
      const br = ensureBranch(effectiveBranch);
      br.stockUnits = round4(br.stockUnits + qtyForScope);
      br.stockValue = round2(br.stockValue + qtyForScope * Math.max(0, Number(fab.costPrice || 0)));
    }

    const cost = Math.max(0, Number(fab.costPrice || 0));
    const val = round2(qtyForScope * cost);
    totalStockUnits = round4(totalStockUnits + qtyForScope);
    totalStockValue = round2(totalStockValue + val);

    const cat = String(fab.category || 'General').trim() || 'General';
    const sc = stockByCategory.get(cat) || { category: cat, units: 0, value: 0 };
    sc.units = round4(sc.units + qtyForScope);
    sc.value = round2(sc.value + val);
    stockByCategory.set(cat, sc);

    const minAlert = Math.max(1, Number(fab.minStockAlert ?? thresholds.lowStockUnits));
    if (qtyForScope <= 0) outOfStockCount += 1;
    else if (qtyForScope <= minAlert) lowStockCount += 1;

    // Velocity & ageing based on last sale date or addedDate
    const refDateStr = lastSaleDateByFabric.get(fId) || extractDateKey(fab.addedDate);
    const refMs = refDateStr ? new Date(`${refDateStr}T00:00:00Z`).getTime() : NaN;
    const daysSince = Number.isNaN(refMs)
      ? 999
      : Math.max(0, Math.floor((nowDate.getTime() - refMs) / 86400000));
    if (qtyForScope > 0) {
      if (daysSince <= 30) stockAgeing.d0_30 = round2(stockAgeing.d0_30 + (perms.canViewInventoryValuation ? val : qtyForScope));
      else if (daysSince <= 60) stockAgeing.d31_60 = round2(stockAgeing.d31_60 + (perms.canViewInventoryValuation ? val : qtyForScope));
      else if (daysSince <= 90) stockAgeing.d61_90 = round2(stockAgeing.d61_90 + (perms.canViewInventoryValuation ? val : qtyForScope));
      else stockAgeing.d90plus = round2(stockAgeing.d90plus + (perms.canViewInventoryValuation ? val : qtyForScope));
    }

    const pStat = productStats.get(fId);
    const soldQty = pStat?.units || 0;
    const rowInfo = {
      productId: fId,
      name: String(fab.name || fab.code || fId),
      code: String(fab.code || ''),
      category: cat,
      stock: round4(qtyForScope),
      stockValue: perms.canViewInventoryValuation ? val : null,
      soldUnits: round4(soldQty),
      daysSinceLastSale: daysSince === 999 ? null : daysSince,
    };
    if (soldQty > 0 && daysSince <= 30) fastMovingProducts.push(rowInfo);
    else if (qtyForScope > 0 && daysSince >= thresholds.deadStockDays) deadStockProducts.push(rowInfo);
    else if (qtyForScope > 0 && daysSince >= thresholds.slowMovingDays) slowMovingProducts.push(rowInfo);

    // Enrich textile variant unsold stock
    const variants = safeJsonArray(fab.variants);
    if (variants.length > 0 && !textileMap.has(fId)) {
      textileMap.set(fId, {
        productId: fId,
        name: String(fab.name || fab.code || fId),
        code: String(fab.code || ''),
        category: cat,
        brand: resolveFabricBrand(fab),
        totalUnitsSold: 0,
        totalSales: 0,
        totalCogs: 0,
        variantSales: new Map(),
      });
    }
  }

  // Build final Textile Analytics array with Product -> Color -> Size tree + unsold variants
  const textileProducts: TextileProductBreakdown[] = [];
  for (const [pId, tx] of textileMap.entries()) {
    const fab = fabricsById.get(pId);
    const variants = safeJsonArray(fab?.variants);
    const colorMap = new Map<string, {
      color: string;
      colorHex: string;
      unitsSold: number;
      stock: number;
      sales: number;
      cogs: number;
      sizes: Map<string, { size: string; variantId: string; unitsSold: number; stock: number; sales: number; cogs: number }>;
    }>();
    const unsoldVariants: TextileProductBreakdown['unsoldVariants'] = [];
    let totalFabVariantStock = 0;

    for (const vs of tx.variantSales.values()) {
      const cEntry = colorMap.get(vs.color) || {
        color: vs.color,
        colorHex: vs.colorHex || '#64748b',
        unitsSold: 0,
        stock: 0,
        sales: 0,
        cogs: 0,
        sizes: new Map(),
      };
      cEntry.unitsSold = round4(cEntry.unitsSold + vs.unitsSold);
      cEntry.sales = round2(cEntry.sales + vs.sales);
      cEntry.cogs = round2(cEntry.cogs + vs.cogs);
      cEntry.sizes.set(vs.size, {
        size: vs.size,
        variantId: vs.variantId,
        unitsSold: vs.unitsSold,
        stock: 0,
        sales: vs.sales,
        cogs: vs.cogs,
      });
      colorMap.set(vs.color, cEntry);
    }

    for (const v of variants) {
      const vColor = String(v?.color || 'Standard').trim() || 'Standard';
      const vSize = String(v?.size || 'Free Size').trim() || 'Free Size';
      const vId = String(v?.id || `${vColor}__${vSize}`);
      const vHex = String(v?.colorHex || fab?.colorHex || '#64748b');
      const vStockMap = safeJsonObj(v?.stockByLocation);
      const vStock = effectiveBranch
        ? Math.max(0, Number(vStockMap[effectiveBranch] ?? 0))
        : Object.values(vStockMap).reduce<number>((a, b) => a + Math.max(0, Number(b || 0)), 0);
      totalFabVariantStock = round4(totalFabVariantStock + vStock);

      const cEntry = colorMap.get(vColor) || {
        color: vColor,
        colorHex: vHex,
        unitsSold: 0,
        stock: 0,
        sales: 0,
        cogs: 0,
        sizes: new Map(),
      };
      cEntry.stock = round4(cEntry.stock + vStock);
      const sEntry = cEntry.sizes.get(vSize) || {
        size: vSize,
        variantId: vId,
        unitsSold: 0,
        stock: 0,
        sales: 0,
        cogs: 0,
      };
      sEntry.stock = round4(sEntry.stock + vStock);
      cEntry.sizes.set(vSize, sEntry);
      colorMap.set(vColor, cEntry);

      if (vStock > 0 && sEntry.unitsSold <= 0) {
        unsoldVariants.push({ variantId: vId, color: vColor, size: vSize, stock: round4(vStock) });
      }
    }

    textileProducts.push({
      productId: pId,
      name: tx.name,
      code: tx.code,
      category: tx.category,
      brand: tx.brand,
      totalUnitsSold: tx.totalUnitsSold,
      totalStock: totalFabVariantStock > 0
        ? totalFabVariantStock
        : effectiveBranch
        ? Math.max(0, Number(safeJsonObj(fab?.stockByLocation)[effectiveBranch] ?? 0))
        : Object.values(safeJsonObj(fab?.stockByLocation)).reduce<number>((a, b) => a + Math.max(0, Number(b || 0)), 0),
      totalSales: tx.totalSales,
      totalProfit: perms.canViewProfitAndCost ? round2(tx.totalSales - tx.totalCogs) : null,
      colors: Array.from(colorMap.values()).map((c) => ({
        color: c.color,
        colorHex: c.colorHex,
        unitsSold: c.unitsSold,
        stock: c.stock,
        sales: c.sales,
        profit: perms.canViewProfitAndCost ? round2(c.sales - c.cogs) : null,
        sizes: Array.from(c.sizes.values()).map((s) => ({
          size: s.size,
          variantId: s.variantId,
          unitsSold: s.unitsSold,
          stock: s.stock,
          sales: s.sales,
          profit: perms.canViewProfitAndCost ? round2(s.sales - s.cogs) : null,
        })),
      })),
      unsoldVariants,
    });
  }
  textileProducts.sort((a, b) => b.totalSales - a.totalSales);

  // Customers & Wholesale Credit
  let totalCustomerOutstanding = 0;
  let overdueCustomerCount = 0;
  let overdueCustomerAmount = 0;
  let totalCreditLimit = 0;
  let creditCustomerCount = 0;
  const creditAccountsById = new Map<string, Record<string, any>>();
  for (const acc of dataset.customerCreditAccounts || []) {
    if (acc?.customerId) creditAccountsById.set(String(acc.customerId), acc);
  }
  for (const c of dataset.customers || []) {
    const cid = String(c?.id || '');
    const acc = creditAccountsById.get(cid);
    const out = Math.max(0, Number(acc?.outstandingBalance ?? c?.outstandingBalance ?? 0));
    const lim = Math.max(0, Number(acc?.creditLimit ?? c?.creditLimit ?? 0));
    if (out > 0) {
      totalCustomerOutstanding = round2(totalCustomerOutstanding + out);
      creditCustomerCount += 1;
      const lastPay = extractDateKey(acc?.lastPaymentDate);
      const periodDays = Math.max(1, Number(acc?.creditPeriodDays ?? thresholds.overdueDays));
      if (lastPay) {
        const dSince = Math.floor((nowDate.getTime() - new Date(`${lastPay}T00:00:00Z`).getTime()) / 86400000);
        if (dSince > periodDays) {
          overdueCustomerCount += 1;
          overdueCustomerAmount = round2(overdueCustomerAmount + out);
        }
      }
    }
    if (lim > 0) totalCreditLimit = round2(totalCreditLimit + lim);
  }

  let totalSupplierOutstanding = 0;
  let overdueSupplierCount = 0;
  let overdueSupplierAmount = 0;
  for (const s of dataset.suppliers || []) {
    if (effectiveBranch && s.locationId && String(s.locationId) !== effectiveBranch) continue;
    totalSupplierOutstanding = round2(totalSupplierOutstanding + Math.max(0, Number(s?.outstandingPayable ?? 0)));
  }
  for (const inv of dataset.supplierInvoices || []) {
    if (effectiveBranch && inv.locationId && String(inv.locationId) !== effectiveBranch) continue;
    const due = Math.max(0, Number(inv?.balanceDue ?? 0));
    const dueDate = extractDateKey(inv?.dueDate);
    if (due > 0 && dueDate && dueDate < todayKey) {
      overdueSupplierCount += 1;
      overdueSupplierAmount = round2(overdueSupplierAmount + due);
    }
  }

  // Cash, Bank & Shift variances
  let cashReceived = 0;
  let cashPaid = 0;
  for (const tx of dataset.cashTransactions || []) {
    if (!matchesBranch(tx.locationId)) continue;
    const dk = extractDateKey(tx.date || tx.timestamp);
    if (dk && (dk < fromDate || dk > toDate)) continue;
    const amt = Math.max(0, Number(tx.amount || 0));
    if (String(tx.type || '').toLowerCase() === 'cash_in') cashReceived = round2(cashReceived + amt);
    else if (String(tx.type || '').toLowerCase() === 'cash_out') cashPaid = round2(cashPaid + amt);
  }
  let bankBalance = 0;
  for (const b of dataset.bankAccounts || []) {
    if (effectiveBranch && b.locationId && String(b.locationId) !== effectiveBranch) continue;
    bankBalance = round2(bankBalance + Number(b.currentBalance ?? b.balance ?? 0));
  }
  let openShifts = 0;
  let closedShifts = 0;
  let expectedCashTotal = 0;
  let actualCashTotal = 0;
  let cashVarianceTotal = 0;
  let maxCashVariance = 0;
  for (const sh of dataset.posShifts || []) {
    if (!matchesBranch(sh.locationId)) continue;
    const isClosed = String(sh.status || '').toLowerCase() === 'closed';
    if (isClosed) closedShifts += 1;
    else openShifts += 1;
    const exp = Number(sh.expectedCashAtClose ?? sh.expectedCash ?? 0);
    const act = Number(sh.closingCashCounted ?? sh.closingCash ?? exp);
    expectedCashTotal = round2(expectedCashTotal + exp);
    actualCashTotal = round2(actualCashTotal + act);
    if (isClosed) {
      const v = round2(act - exp);
      cashVarianceTotal = round2(cashVarianceTotal + v);
      if (Math.abs(v) > Math.abs(maxCashVariance)) maxCashVariance = v;
    }
  }

  // Accounting overview from existing double-entry journalEntries + journalLines
  let glRevenue = 0;
  let glCogs = 0;
  let glAr = 0;
  let glAp = 0;
  let glCash = 0;
  let glBank = 0;
  const entryChannelById = new Map<string, SaleChannel>();
  const entryInPeriodById = new Map<string, boolean>();
  const validGlIds = new Set<string>();
  for (const je of dataset.journalEntries || []) {
    if (!je?.id || je.status === 'reversed') continue;
    if (!matchesBranch(je.locationId)) continue;
    const ch = normalizeStoredSaleChannel(je.saleChannel);
    const idStr = String(je.id);
    entryChannelById.set(idStr, ch);
    const pd = extractDateKey(je.postingDate || je.createdAt);
    const inPeriod = Boolean(pd) && pd >= fromDate && pd <= toDate;
    entryInPeriodById.set(idStr, inPeriod);
    if (inPeriod && !matchesChannel(ch)) continue;
    validGlIds.add(idStr);
  }
  const seenJournalLineIds = new Set<string>();
  for (const jl of dataset.journalLines || []) {
    const jlId = jl?.id ? String(jl.id) : '';
    if (jlId) {
      if (seenJournalLineIds.has(jlId)) continue;
      seenJournalLineIds.add(jlId);
    }
    const jId = String(jl?.journalEntryId || '');
    if (!validGlIds.has(jId)) continue;
    const code = String(jl.accountCode || '');
    const dr = Number(jl.debit || 0);
    const cr = Number(jl.credit || 0);
    const inPeriod = entryInPeriodById.get(jId) !== false;
    if (code.startsWith('4') && inPeriod) glRevenue = round2(glRevenue + (cr - dr));
    else if (code.startsWith('5') && inPeriod) glCogs = round2(glCogs + (dr - cr));
    else if (code === '1100') glAr = round2(glAr + (dr - cr));
    else if (code === '2010') glAp = round2(glAp + (cr - dr));
    else if (code === '1010') glCash = round2(glCash + (dr - cr));
    else if (code === '1020') glBank = round2(glBank + (dr - cr));
  }

  // Top 8 KPIs with period-over-period delta
  const salesChg = calcChange(curSummary.grossSales, prevSummary.grossSales);
  const netSalesChg = calcChange(curSummary.netSales, prevSummary.netSales);
  const profitChg = calcChange(curSummary.grossProfit || 0, prevSummary.grossProfit || 0);
  const marginChg = calcChange(curSummary.marginPercent || 0, prevSummary.marginPercent || 0);
  const txChg = calcChange(curSummary.transactions, prevSummary.transactions);
  const avgChg = calcChange(curSummary.averageSale, prevSummary.averageSale);

  const kpis: KpiMetricCard[] = [
    {
      key: 'totalSales',
      label: 'Total Sales',
      value: perms.canViewSales ? curSummary.grossSales : null,
      previousValue: perms.canViewSales ? prevSummary.grossSales : null,
      changeValue: perms.canViewSales ? salesChg.delta : null,
      changePercent: perms.canViewSales ? salesChg.pct : null,
      unit: 'currency',
      drillDownTab: 'reports',
      drillDownFilter: 'sales',
      restricted: !perms.canViewSales,
    },
    {
      key: 'netSales',
      label: 'Net Sales',
      value: perms.canViewSales ? curSummary.netSales : null,
      previousValue: perms.canViewSales ? prevSummary.netSales : null,
      changeValue: perms.canViewSales ? netSalesChg.delta : null,
      changePercent: perms.canViewSales ? netSalesChg.pct : null,
      unit: 'currency',
      drillDownTab: 'reports',
      drillDownFilter: 'net_sales',
      restricted: !perms.canViewSales,
    },
    {
      key: 'grossProfit',
      label: 'Gross Profit',
      value: perms.canViewProfitAndCost ? curSummary.grossProfit : null,
      previousValue: perms.canViewProfitAndCost ? prevSummary.grossProfit : null,
      changeValue: perms.canViewProfitAndCost ? profitChg.delta : null,
      changePercent: perms.canViewProfitAndCost ? profitChg.pct : null,
      unit: 'currency',
      drillDownTab: 'analyse',
      drillDownFilter: 'profit',
      restricted: !perms.canViewProfitAndCost,
    },
    {
      key: 'grossMargin',
      label: 'Gross Margin',
      value: perms.canViewProfitAndCost ? curSummary.marginPercent : null,
      previousValue: perms.canViewProfitAndCost ? prevSummary.marginPercent : null,
      changeValue: perms.canViewProfitAndCost ? marginChg.delta : null,
      changePercent: perms.canViewProfitAndCost ? marginChg.pct : null,
      unit: 'percent',
      drillDownTab: 'analyse',
      drillDownFilter: 'margin',
      restricted: !perms.canViewProfitAndCost,
    },
    {
      key: 'transactions',
      label: 'Transactions',
      value: perms.canViewSales ? curSummary.transactions : null,
      previousValue: perms.canViewSales ? prevSummary.transactions : null,
      changeValue: perms.canViewSales ? txChg.delta : null,
      changePercent: perms.canViewSales ? txChg.pct : null,
      unit: 'count',
      drillDownTab: 'reports',
      drillDownFilter: 'transactions',
      restricted: !perms.canViewSales,
    },
    {
      key: 'averageSale',
      label: 'Average Sale',
      value: perms.canViewSales ? curSummary.averageSale : null,
      previousValue: perms.canViewSales ? prevSummary.averageSale : null,
      changeValue: perms.canViewSales ? avgChg.delta : null,
      changePercent: perms.canViewSales ? avgChg.pct : null,
      unit: 'currency',
      drillDownTab: 'reports',
      drillDownFilter: 'average_sale',
      restricted: !perms.canViewSales,
    },
    {
      key: 'stockValue',
      label: 'Stock Value',
      value: perms.canViewInventoryValuation ? totalStockValue : null,
      previousValue: null,
      changeValue: null,
      changePercent: null,
      unit: 'currency',
      drillDownTab: 'inventory',
      drillDownFilter: 'valuation',
      restricted: !perms.canViewInventoryValuation,
    },
    {
      key: 'customerOutstanding',
      label: 'Customer Outstanding',
      value: perms.canViewWholesaleCredit ? totalCustomerOutstanding : null,
      previousValue: null,
      changeValue: null,
      changePercent: null,
      unit: 'currency',
      drillDownTab: 'credit_ledger',
      drillDownFilter: 'outstanding',
      restricted: !perms.canViewWholesaleCredit,
    },
  ];

  // Attention Required alerts driven strictly by documented thresholds
  const alerts: IntelligenceAlertItem[] = [];
  if (perms.canViewInventory && outOfStockCount > 0) {
    alerts.push({
      id: 'alert_out_of_stock',
      type: 'out_of_stock',
      severity: 'critical',
      title: `${outOfStockCount} out-of-stock item${outOfStockCount === 1 ? '' : 's'}`,
      detail: `Active catalog products with 0 stock remaining`,
      metricValue: outOfStockCount,
      thresholdValue: 1,
      targetTab: 'inventory',
      targetFilter: 'out_of_stock',
    });
  }
  if (perms.canViewInventory && lowStockCount > 0) {
    alerts.push({
      id: 'alert_low_stock',
      type: 'low_stock',
      severity: 'warning',
      title: `${lowStockCount} low-stock item${lowStockCount === 1 ? '' : 's'}`,
      detail: `At or below ${thresholds.lowStockUnits} units threshold`,
      metricValue: lowStockCount,
      thresholdValue: thresholds.lowStockUnits,
      targetTab: 'inventory',
      targetFilter: 'low_stock',
    });
  }
  if (perms.canViewSales && curSummary.returnRatePercent >= thresholds.highReturnRatePct) {
    alerts.push({
      id: 'alert_high_return_rate',
      type: 'high_return_rate',
      severity: 'warning',
      title: `High return rate (${curSummary.returnRatePercent.toFixed(1)}%)`,
      detail: `Exceeds ${thresholds.highReturnRatePct}% threshold`,
      metricValue: curSummary.returnRatePercent,
      thresholdValue: thresholds.highReturnRatePct,
      targetTab: 'reports',
      targetFilter: 'returns',
    });
  }
  if (perms.canViewSales && curSummary.discountRatePercent >= thresholds.highDiscountPct) {
    alerts.push({
      id: 'alert_high_discount',
      type: 'high_discount',
      severity: 'warning',
      title: `High discount rate (${curSummary.discountRatePercent.toFixed(1)}%)`,
      detail: `Exceeds ${thresholds.highDiscountPct}% threshold`,
      metricValue: curSummary.discountRatePercent,
      thresholdValue: thresholds.highDiscountPct,
      targetTab: 'reports',
      targetFilter: 'discounts',
    });
  }
  if (perms.canViewWholesaleCredit && overdueCustomerCount > 0) {
    alerts.push({
      id: 'alert_overdue_customers',
      type: 'overdue_customer',
      severity: 'critical',
      title: `${overdueCustomerCount} overdue customer account${overdueCustomerCount === 1 ? '' : 's'}`,
      detail: `Past ${thresholds.overdueDays}-day credit term`,
      metricValue: overdueCustomerAmount,
      thresholdValue: thresholds.overdueDays,
      targetTab: 'credit_ledger',
      targetFilter: 'overdue',
    });
  }
  if (perms.canViewTreasuryAndSuppliers && overdueSupplierCount > 0) {
    alerts.push({
      id: 'alert_overdue_suppliers',
      type: 'overdue_supplier',
      severity: 'critical',
      title: `${overdueSupplierCount} overdue supplier bill${overdueSupplierCount === 1 ? '' : 's'}`,
      detail: `Past invoice due date`,
      metricValue: overdueSupplierAmount,
      thresholdValue: 1,
      targetTab: 'vendors',
      targetFilter: 'overdue',
    });
  }
  if (perms.canViewProfitAndCost) {
    const lowMarginCount = Array.from(productStats.values()).filter((p) => {
      const m = p.sales > 0 ? ((p.sales - p.cogs) / p.sales) * 100 : 0;
      return p.sales > 0 && m < thresholds.lowMarginPct;
    }).length;
    if (lowMarginCount > 0) {
      alerts.push({
        id: 'alert_low_margin_products',
        type: 'low_margin_product',
        severity: 'warning',
        title: `${lowMarginCount} low-margin product${lowMarginCount === 1 ? '' : 's'}`,
        detail: `Gross margin below ${thresholds.lowMarginPct}%`,
        metricValue: lowMarginCount,
        thresholdValue: thresholds.lowMarginPct,
        targetTab: 'analyse',
        targetFilter: 'low_margin',
      });
    }
  }
  if (perms.canViewInventory && (slowMovingProducts.length + deadStockProducts.length) > 0) {
    alerts.push({
      id: 'alert_slow_stock',
      type: 'slow_moving_stock',
      severity: 'warning',
      title: `${slowMovingProducts.length + deadStockProducts.length} slow or dead stock item${slowMovingProducts.length + deadStockProducts.length === 1 ? '' : 's'}`,
      detail: `No sale in ${thresholds.slowMovingDays}+ days`,
      metricValue: slowMovingProducts.length + deadStockProducts.length,
      thresholdValue: thresholds.slowMovingDays,
      targetTab: 'inventory',
      targetFilter: 'slow_moving',
    });
  }
  if (perms.canViewCashPos && Math.abs(maxCashVariance) >= thresholds.cashVarianceAmount) {
    alerts.push({
      id: 'alert_cash_variance',
      type: 'cash_variance',
      severity: 'critical',
      title: `Cash variance detected (${maxCashVariance.toFixed(2)})`,
      detail: `Exceeds ±${thresholds.cashVarianceAmount} shift threshold`,
      metricValue: maxCashVariance,
      thresholdValue: thresholds.cashVarianceAmount,
      targetTab: 'day_closing',
      targetFilter: 'variance',
    });
  }
  if (
    perms.canViewSales &&
    prevSummary.netSales > 0 &&
    netSalesChg.pct !== null &&
    netSalesChg.pct <= -thresholds.lowSalesDropPct
  ) {
    alerts.push({
      id: 'alert_low_sales',
      type: 'low_sales',
      severity: 'warning',
      title: `Sales down ${Math.abs(netSalesChg.pct).toFixed(1)}% vs prior period`,
      detail: `Drop exceeds ${thresholds.lowSalesDropPct}% alert threshold`,
      metricValue: netSalesChg.pct,
      thresholdValue: -thresholds.lowSalesDropPct,
      targetTab: 'reports',
      targetFilter: 'sales',
    });
  }

  // Sort product performance rows
  const productPerformance = Array.from(productStats.values())
    .map((p) => {
      const gp = round2(p.sales - p.cogs);
      const mp = p.sales > 0 ? round2((gp / p.sales) * 100) : 0;
      return {
        productId: p.productId,
        name: p.name,
        code: p.code,
        category: p.category,
        brand: p.brand,
        sales: p.sales,
        quantity: p.units,
        returns: p.returns,
        discounts: p.discounts,
        retailSales: p.retailSales,
        wholesaleSales: p.wholesaleSales,
        cogs: perms.canViewProfitAndCost ? p.cogs : null,
        grossProfit: perms.canViewProfitAndCost ? gp : null,
        marginPercent: perms.canViewProfitAndCost ? mp : null,
      };
    })
    .sort((a, b) => {
      if (sortBy === 'quantity') return b.quantity - a.quantity;
      if (sortBy === 'grossProfit' && perms.canViewProfitAndCost) return (b.grossProfit || 0) - (a.grossProfit || 0);
      if (sortBy === 'marginPercent' && perms.canViewProfitAndCost) return (b.marginPercent || 0) - (a.marginPercent || 0);
      return b.sales - a.sales;
    });

  // Customer segmentation
  const custList = Array.from(customerSaleStats.values());
  const newCustomersCount = custList.filter((c) => c.firstDate >= fromDate && c.firstDate <= toDate).length;
  const returningCustomersCount = custList.length - newCustomersCount;
  const topRetailCustomers = perms.canViewCustomerPii
    ? [...custList].filter((c) => c.retailSales > 0).sort((a, b) => b.retailSales - a.retailSales).slice(0, 10)
    : [];
  const topWholesaleCustomers = perms.canViewWholesaleCredit
    ? [...custList]
        .filter((c) => c.wholesaleSales > 0)
        .map((c) => {
          const acc = creditAccountsById.get(c.customerId);
          return {
            ...c,
            outstanding: round2(Number(acc?.outstandingBalance ?? 0)),
            creditLimit: round2(Number(acc?.creditLimit ?? 0)),
          };
        })
        .sort((a, b) => b.wholesaleSales - a.wholesaleSales)
        .slice(0, 10)
    : [];

  const finalizedRetail = finalizeChannelRow('RETAIL', curChannels.RETAIL, perms.canViewProfitAndCost);
  const finalizedWholesale = finalizeChannelRow('WHOLESALE', curChannels.WHOLESALE, perms.canViewProfitAndCost);
  const finalizedUnknown = finalizeChannelRow('UNKNOWN', curChannels.UNKNOWN, perms.canViewProfitAndCost);
  const allChannelsRow = finalizeChannelRow(
    'TOTAL',
    {
      grossSales: curChannels.RETAIL.grossSales + curChannels.WHOLESALE.grossSales + curChannels.UNKNOWN.grossSales,
      discounts: curChannels.RETAIL.discounts + curChannels.WHOLESALE.discounts + curChannels.UNKNOWN.discounts,
      returns: curChannels.RETAIL.returns + curChannels.WHOLESALE.returns + curChannels.UNKNOWN.returns,
      tax: curChannels.RETAIL.tax + curChannels.WHOLESALE.tax + curChannels.UNKNOWN.tax,
      soldCogs: curChannels.RETAIL.soldCogs + curChannels.WHOLESALE.soldCogs + curChannels.UNKNOWN.soldCogs,
      returnedCogs: curChannels.RETAIL.returnedCogs + curChannels.WHOLESALE.returnedCogs + curChannels.UNKNOWN.returnedCogs,
      transactions: curChannels.RETAIL.transactions + curChannels.WHOLESALE.transactions + curChannels.UNKNOWN.transactions,
      unitsSold: curChannels.RETAIL.unitsSold + curChannels.WHOLESALE.unitsSold + curChannels.UNKNOWN.unitsSold,
    },
    perms.canViewProfitAndCost
  );

  const hasGlActivity = glRevenue !== 0 || glCogs !== 0;
  const channelSumGross = round2(finalizedRetail.grossSales + finalizedWholesale.grossSales + finalizedUnknown.grossSales);
  const channelSumNet = round2(finalizedRetail.netSales + finalizedWholesale.netSales + finalizedUnknown.netSales);
  const channelSumProfit = perms.canViewProfitAndCost
    ? round2((finalizedRetail.grossProfit || 0) + (finalizedWholesale.grossProfit || 0) + (finalizedUnknown.grossProfit || 0))
    : null;

  return {
    meta: {
      fromDate,
      toDate,
      previousFromDate: prevFrom,
      previousToDate: prevTo,
      spanDays,
      granularity,
      channel: channelFilter,
      branchId: effectiveBranch || 'all',
      authorizedBranchId: authorizedBranchId || 'all',
      role,
      generatedAt: nowDate.toISOString(),
      thresholds,
      completeness,
      historicalUnknownCount: finalizedUnknown.transactions,
      historicalUnknownSales: perms.canViewSales ? finalizedUnknown.grossSales : null,
      historicalUnknownNetSales: perms.canViewSales ? finalizedUnknown.netSales : null,
    },
    reconciliation: perms.canViewChannelBreakdown
      ? {
          isComplete: completeness.isComplete,
          allEqualsChannelSum:
            Math.abs(allChannelsRow.grossSales - channelSumGross) <= 0.01 &&
            Math.abs(allChannelsRow.netSales - channelSumNet) <= 0.01 &&
            (!perms.canViewProfitAndCost || Math.abs((allChannelsRow.grossProfit || 0) - (channelSumProfit || 0)) <= 0.02),
          channelSumGross,
          channelSumNet,
          channelSumProfit,
          ...(perms.canViewAccounting
            ? {
                glSource: hasGlActivity ? 'gl_ledger' : 'subledger_transactions',
                glDeltaRevenue: hasGlActivity ? round2(glRevenue - curSummary.netSales) : 0,
                glDeltaCogs: hasGlActivity ? round2(glCogs - (curSummary.cogs || 0)) : 0,
                glDeltaGrossProfit: hasGlActivity
                  ? round2((glRevenue - glCogs) - (curSummary.grossProfit || 0))
                  : 0,
              }
            : {}),
        }
      : null,
    permissions: perms,
    filterOptions: {
      categories: Array.from(catSet).sort(),
      brands: Array.from(brandSet).sort(),
      branches: branchOptions,
      customers: customerOptions,
      products: productOptions.slice(0, 250),
    },
    kpis,
    retailVsWholesale: perms.canViewChannelBreakdown
      ? {
          retail: finalizedRetail,
          wholesale: finalizedWholesale,
          unknown: finalizedUnknown,
          total: allChannelsRow,
        }
      : null,
    salesTrend: Array.from(trendMap.values()).sort((a, b) => a.key.localeCompare(b.key)),
    profitIntelligence: perms.canViewProfitAndCost
      ? {
          waterfall: {
            grossSales: curSummary.grossSales,
            discounts: curSummary.discounts,
            returns: curSummary.returns,
            netSales: curSummary.netSales,
            cogs: curSummary.cogs,
            grossProfit: curSummary.grossProfit,
            marginPercent: curSummary.marginPercent,
          },
          byCategory: Array.from(categoryStats.values())
            .map((c) => ({
              category: c.category,
              sales: c.sales,
              cogs: c.cogs,
              profit: round2(c.sales - c.cogs),
              marginPercent: c.sales > 0 ? round2(((c.sales - c.cogs) / c.sales) * 100) : 0,
              units: c.units,
              returns: c.returns,
            }))
            .sort((a, b) => b.profit - a.profit),
          byBrand: Array.from(brandStats.values())
            .map((b) => ({
              brand: b.brand,
              sales: b.sales,
              cogs: b.cogs,
              profit: round2(b.sales - b.cogs),
              marginPercent: b.sales > 0 ? round2(((b.sales - b.cogs) / b.sales) * 100) : 0,
              units: b.units,
              returns: b.returns,
            }))
            .sort((a, b) => b.profit - a.profit),
        }
      : null,
    productPerformance: productPerformance.slice(0, 50),
    textileAnalytics: perms.canViewInventory || perms.canViewSales
      ? {
          bestSizes: Array.from(globalSizeStats.values())
            .map((s) => ({
              size: s.size,
              unitsSold: s.unitsSold,
              sales: s.sales,
              profit: perms.canViewProfitAndCost ? round2(s.sales - s.cogs) : null,
            }))
            .sort((a, b) => b.unitsSold - a.unitsSold),
          bestColors: Array.from(globalColorStats.values())
            .map((c) => ({
              color: c.color,
              colorHex: c.colorHex,
              unitsSold: c.unitsSold,
              sales: c.sales,
              profit: perms.canViewProfitAndCost ? round2(c.sales - c.cogs) : null,
            }))
            .sort((a, b) => b.unitsSold - a.unitsSold),
          products: textileProducts.slice(0, 25),
        }
      : null,
    branchPerformance: perms.canViewBranchComparison
      ? Array.from(branchStats.values())
          .map((b) => {
            const prof = round2(b.netSales - b.cogs);
            const g = calcChange(b.netSales, b.prevNetSales);
            return {
              branchId: b.branchId,
              branchName: b.branchName,
              sales: b.sales,
              netSales: b.netSales,
              cogs: b.cogs,
              profit: prof,
              marginPercent: b.netSales > 0 ? round2((prof / b.netSales) * 100) : 0,
              transactions: b.transactions,
              stockUnits: b.stockUnits,
              stockValue: b.stockValue,
              returns: b.returns,
              growthPercent: g.pct,
            };
          })
          .sort((a, b) => b.netSales - a.netSales)
      : [],
    inventoryIntelligence: perms.canViewInventory
      ? {
          totalUnits: totalStockUnits,
          stockValue: perms.canViewInventoryValuation ? totalStockValue : null,
          lowStockCount,
          outOfStockCount,
          fastMovingCount: fastMovingProducts.length,
          slowMovingCount: slowMovingProducts.length,
          deadStockCount: deadStockProducts.length,
          fastMoving: fastMovingProducts.sort((a, b) => b.soldUnits - a.soldUnits).slice(0, 15),
          slowMoving: slowMovingProducts.slice(0, 15),
          deadStock: deadStockProducts.slice(0, 15),
          byCategory: Array.from(stockByCategory.values())
            .map((c) => ({
              category: c.category,
              units: c.units,
              value: perms.canViewInventoryValuation ? c.value : null,
            }))
            .sort((a, b) => (b.value ?? b.units) - (a.value ?? a.units)),
          ageing: stockAgeing,
        }
      : null,
    customerIntelligence: perms.canViewCustomerPii || perms.canViewWholesaleCredit
      ? {
          retail: perms.canViewCustomerPii
            ? {
                newCustomers: newCustomersCount,
                returningCustomers: returningCustomersCount,
                totalActiveCustomers: custList.length,
                avgPurchaseFrequency:
                  custList.length > 0 ? round2(currentPeriodSalesCount / custList.length) : 0,
                topCustomers: topRetailCustomers,
              }
            : null,
          wholesale: perms.canViewWholesaleCredit
            ? {
                wholesaleCustomers: topWholesaleCustomers.length,
                creditCustomers: creditCustomerCount,
                outstandingBalance: totalCustomerOutstanding,
                overdueBalance: overdueCustomerAmount,
                overdueCount: overdueCustomerCount,
                creditLimitTotal: totalCreditLimit,
                creditUtilizationPct:
                  totalCreditLimit > 0 ? round2((totalCustomerOutstanding / totalCreditLimit) * 100) : 0,
                topWholesaleCustomers,
              }
            : null,
        }
      : null,
    accountingOverview: perms.canViewAccounting
      ? {
          revenue: glRevenue !== 0 ? glRevenue : curSummary.netSales,
          cogs: glCogs !== 0 ? glCogs : curSummary.cogs,
          grossProfit:
            glRevenue !== 0 || glCogs !== 0
              ? round2(glRevenue - glCogs)
              : curSummary.grossProfit,
          accountsReceivable: glAr !== 0 ? glAr : totalCustomerOutstanding,
          accountsPayable: perms.canViewTreasuryAndSuppliers
            ? glAp !== 0
              ? glAp
              : totalSupplierOutstanding
            : null,
          cash: glCash !== 0 ? glCash : round2(Math.max(0, cashReceived - cashPaid)),
          bank: perms.canViewTreasuryAndSuppliers ? (glBank !== 0 ? glBank : bankBalance) : null,
          customerReceivables: totalCustomerOutstanding,
          supplierPayables: perms.canViewTreasuryAndSuppliers ? totalSupplierOutstanding : null,
          source: glRevenue !== 0 || glCogs !== 0 ? 'gl_ledger' : 'subledger_transactions',
        }
      : null,
    cashPos: perms.canViewCashPos
      ? {
          paymentMix,
          cashReceived,
          cashPaid,
          expectedCash: expectedCashTotal,
          actualCash: actualCashTotal,
          cashVariance: cashVarianceTotal,
          openShifts,
          closedShifts,
          hourlySales: Array.from(hourlyMap.values()),
          cashierPerformance: Array.from(cashierStats.values()).sort((a, b) => b.netSales - a.netSales),
        }
      : null,
    returnsAndDiscounts: perms.canViewSales
      ? {
          returnValue: curSummary.returns,
          returnPercent: curSummary.returnRatePercent,
          discountValue: curSummary.discounts,
          discountPercent: curSummary.discountRatePercent,
          discountImpactOnProfit: perms.canViewProfitAndCost ? curSummary.discounts : null,
          retailReturns: curChannels.RETAIL.returns,
          wholesaleReturns: curChannels.WHOLESALE.returns,
          unknownReturns: curChannels.UNKNOWN.returns,
          retailDiscounts: curChannels.RETAIL.discounts,
          wholesaleDiscounts: curChannels.WHOLESALE.discounts,
          byUser: Array.from(cashierStats.values())
            .map((c) => ({
              user: c.cashierName,
              discounts: c.discounts,
              returns: c.returns,
              discountRatePercent: c.sales > 0 ? round2((c.discounts / c.sales) * 100) : 0,
            }))
            .sort((a, b) => b.discounts - a.discounts),
        }
      : null,
    alerts,
  };
}
