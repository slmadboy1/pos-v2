import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  ArrowDownRight,
  ArrowUpRight,
  AlertTriangle,
  RefreshCw,
  Lock,
  ChevronRight,
  Info,
  Download,
  Printer,
} from 'lucide-react';
import { buildCsvRow, downloadCsvFile } from '../../../utils/csvHelpers';
import { printHtmlDocument } from '../../../utils/printReceipt';
import { escapeHtml } from '../../../utils/securityUtils';
import type { ActiveTab } from '../../../types';
import {
  AnalyticsChannelFilter,
  AnalyticsGranularity,
  AnalyticsProductSort,
  AnalyticsTrendMetric,
  fetchManagementIntelligence,
  IntelligenceDatePreset,
  ManagementIntelligencePayload,
  resolveDatePresetRange,
} from '../../../services/intelligenceService';
import { DrilldownContext, IntelligenceDrilldownDrawer } from './IntelligenceDrilldownDrawer';

interface ManagementIntelligenceDashboardProps {
  currency: string;
  defaultBranchId?: string;
  onNavigate: (tab: ActiveTab) => void;
  visibleTabs?: IntelTab[];
}

export type IntelTab = 'overview' | 'profit' | 'textile' | 'branches' | 'cash';

const DATE_PRESETS: Array<{ id: IntelligenceDatePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'this_week', label: 'This Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'this_year', label: 'This Year' },
  { id: 'custom', label: 'Custom' },
];

const CHANNEL_OPTIONS: Array<{ id: AnalyticsChannelFilter; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'RETAIL', label: 'Retail' },
  { id: 'WHOLESALE', label: 'Wholesale' },
  { id: 'UNKNOWN', label: 'Unclassified' },
];

const PIE_COLORS = ['#0f172a', '#2563eb', '#0d9488', '#d97706', '#64748b'];

function fmtCompactMoney(currency: string, val: number | null | undefined): string {
  if (val === null || val === undefined) return '—';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${currency} ${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${currency} ${(abs / 1_000).toFixed(1)}k`;
  return `${sign}${currency} ${abs.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function fmtMoney(currency: string, val: number | null | undefined): string {
  if (val === null || val === undefined) return '—';
  return `${currency} ${Number(val).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const ManagementIntelligenceDashboard: React.FC<ManagementIntelligenceDashboardProps> = ({
  currency,
  defaultBranchId = 'all',
  onNavigate,
  visibleTabs,
}) => {
  const initialRange = useMemo(() => resolveDatePresetRange('this_month'), []);
  const [preset, setPreset] = useState<IntelligenceDatePreset>('this_month');
  const [fromDate, setFromDate] = useState(initialRange.fromDate);
  const [toDate, setToDate] = useState(initialRange.toDate);
  const [branchId, setBranchId] = useState<string>(defaultBranchId || 'all');
  useEffect(() => {
    setBranchId(defaultBranchId || 'all');
  }, [defaultBranchId]);
  const [channel, setChannel] = useState<AnalyticsChannelFilter>('ALL');
  const [category, setCategory] = useState('');
  const [brand, setBrand] = useState('');
  const [productId, setProductId] = useState('');
  const [granularity, setGranularity] = useState<AnalyticsGranularity | undefined>(undefined);
  const [metric, setMetric] = useState<AnalyticsTrendMetric>('netSales');
  const [sortBy, setSortBy] = useState<AnalyticsProductSort>('sales');
  const [showCompare, setShowCompare] = useState(true);
  const [activeTab, setActiveTab] = useState<IntelTab>('overview');
  const [selectedTextileProductId, setSelectedTextileProductId] = useState<string>('');

  const [data, setData] = useState<ManagementIntelligencePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drilldown, setDrilldown] = useState<DrilldownContext | null>(null);

  const loadIntelligence = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetchManagementIntelligence({
      fromDate,
      toDate,
      branchId,
      channel,
      category: category || undefined,
      brand: brand || undefined,
      productId: productId || undefined,
      granularity,
      metric,
      sortBy,
    });
    setLoading(false);
    if (res.ok && res.data) {
      setData(res.data);
      if (
        res.data.textileAnalytics?.products?.length &&
        !selectedTextileProductId
      ) {
        setSelectedTextileProductId(res.data.textileAnalytics.products[0].productId);
      }
    } else {
      setError(res.error || 'Failed to load executive dashboard.');
    }
  }, [fromDate, toDate, branchId, channel, category, brand, productId, granularity, metric, sortBy, selectedTextileProductId]);

  useEffect(() => {
    loadIntelligence();
  }, [loadIntelligence]);

  const handlePresetChange = (next: IntelligenceDatePreset) => {
    setPreset(next);
    if (next !== 'custom') {
      const range = resolveDatePresetRange(next);
      setFromDate(range.fromDate);
      setToDate(range.toDate);
      setGranularity(undefined);
    }
  };

  const openDrilldownForKpi = (key: string) => {
    if (!data) return;
    const chLabel = channel === 'ALL' ? 'All Channels' : channel === 'UNKNOWN' ? 'Unclassified' : channel;
    if (key === 'customerOutstanding') {
      setDrilldown({
        title: 'Customer Outstanding Balances',
        subtitle: 'Active receivables & credit accounts',
        breadcrumbs: ['Dashboard', chLabel, 'Customer Receivables'],
        type: 'customers',
        fromDate,
        toDate,
        branchId,
        channel,
        targetTab: 'credit_ledger',
      });
      return;
    }
    if (key === 'stockValue') {
      setDrilldown({
        title: 'Inventory Stock Valuation',
        subtitle: 'Current catalog stock by branch',
        breadcrumbs: ['Dashboard', 'Inventory', 'Stock Value'],
        type: 'inventory',
        fromDate,
        toDate,
        branchId,
        targetTab: 'inventory',
      });
      return;
    }
    setDrilldown({
      title: key === 'grossProfit' || key === 'grossMargin' ? `${chLabel} Profit Transactions` : `${chLabel} Sales Transactions`,
      subtitle: `${fromDate} to ${toDate}`,
      breadcrumbs: ['Dashboard', chLabel, key],
      type: 'sales',
      fromDate,
      toDate,
      branchId,
      channel,
      productId: productId || undefined,
      targetTab: 'reports',
    });
  };

  const perms = data?.permissions;
  const rvw = data?.retailVsWholesale;

  const channelChartData = useMemo(() => {
    if (!rvw) return [];
    const rows = [
      { name: 'Retail', sales: rvw.retail.netSales, profit: rvw.retail.grossProfit ?? 0, margin: rvw.retail.marginPercent ?? 0 },
      { name: 'Wholesale', sales: rvw.wholesale.netSales, profit: rvw.wholesale.grossProfit ?? 0, margin: rvw.wholesale.marginPercent ?? 0 },
    ];
    if (rvw.unknown.transactions > 0 || rvw.unknown.grossSales > 0) {
      rows.push({
        name: 'Unclassified',
        sales: rvw.unknown.netSales,
        profit: rvw.unknown.grossProfit ?? 0,
        margin: rvw.unknown.marginPercent ?? 0,
      });
    }
    return rows;
  }, [rvw]);

  const paymentMixData = useMemo(() => {
    if (!data?.cashPos?.paymentMix) return [];
    const pm = data.cashPos.paymentMix;
    return [
      { name: 'Cash', value: pm.cash },
      { name: 'Card', value: pm.card },
      { name: 'Bank / UPI', value: pm.bankUpi },
      { name: 'Cheque', value: pm.cheque },
      { name: 'Credit', value: pm.credit },
      { name: 'Voucher', value: pm.voucher },
    ].filter((d) => d.value > 0);
  }, [data?.cashPos]);

  const ageingData = useMemo(() => {
    const a = data?.inventoryIntelligence?.ageing;
    if (!a) return [];
    return [
      { bucket: '0–30d', count: a.d0_30 },
      { bucket: '31–60d', count: a.d31_60 },
      { bucket: '61–90d', count: a.d61_90 },
      { bucket: '90+d', count: a.d90plus },
    ];
  }, [data?.inventoryIntelligence]);

  const activeTextileProduct = useMemo(() => {
    const list = data?.textileAnalytics?.products || [];
    return list.find((p) => p.productId === selectedTextileProductId) || list[0] || null;
  }, [data?.textileAnalytics, selectedTextileProductId]);

  const allIntelTabs: Array<{ id: IntelTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'profit', label: 'Profit & Products' },
    { id: 'textile', label: 'Textile & Inventory' },
    { id: 'branches', label: 'Branches & People' },
    { id: 'cash', label: 'Cash & Accounting' },
  ];
  const availableTabs = visibleTabs
    ? allIntelTabs.filter((t) => visibleTabs.includes(t.id))
    : allIntelTabs;

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some((t) => t.id === activeTab)) {
      setActiveTab(availableTabs[0].id);
    }
  }, [availableTabs, activeTab]);

  const trendMetricKey: keyof NonNullable<ManagementIntelligencePayload['salesTrend'][number]> =
    metric === 'sales'
      ? 'sales'
      : metric === 'profit'
      ? 'profit'
      : metric === 'units'
      ? 'units'
      : metric === 'transactions'
      ? 'transactions'
      : 'netSales';

  const prevMetricKey: keyof NonNullable<ManagementIntelligencePayload['salesTrend'][number]> | null =
    metric === 'sales'
      ? 'previousSales'
      : metric === 'profit'
      ? 'previousProfit'
      : metric === 'netSales'
      ? 'previousNetSales'
      : null;

  const isBranchLocked = Boolean(data?.meta?.authorizedBranchId && data.meta.authorizedBranchId !== 'all');

  const handleExportExecutiveCsv = () => {
    if (!data) return;
    const lines: string[] = [
      buildCsvRow(['Management Intelligence Executive Export', `${fromDate} to ${toDate}`, `Channel: ${channel}`, `Branch: ${branchId}`]),
      '',
      buildCsvRow(['KPI Metric', 'Value', 'Previous Value', 'Delta %']),
      ...data.kpis.map((k) =>
        buildCsvRow([
          k.label,
          k.formattedValue ?? (k.value ?? 'Restricted'),
          k.previousValue ?? '',
          typeof k.changePercent === 'number' ? `${k.changePercent.toFixed(1)}%` : '',
        ])
      ),
    ];

    if (data.retailVsWholesale) {
      lines.push('', buildCsvRow(['Channel', 'Gross Sales', 'Discounts', 'Returns', 'Net Sales', 'Gross Profit', 'Margin %', 'Transactions', 'Units']));
      for (const [label, row] of [
        ['Retail', data.retailVsWholesale.retail],
        ['Wholesale', data.retailVsWholesale.wholesale],
        ['Unclassified', data.retailVsWholesale.unknown],
        ['Total', data.retailVsWholesale.total],
      ] as const) {
        lines.push(
          buildCsvRow([
            label,
            Number(row.grossSales || 0).toFixed(2),
            Number(row.discounts || 0).toFixed(2),
            Number(row.returns || 0).toFixed(2),
            Number(row.netSales || 0).toFixed(2),
            row.grossProfit === null ? 'Restricted' : Number(row.grossProfit || 0).toFixed(2),
            row.marginPercent === null ? 'Restricted' : `${Number(row.marginPercent || 0).toFixed(1)}%`,
            row.transactions || 0,
            row.units || 0,
          ])
        );
      }
    }

    if (data.productPerformance?.length) {
      lines.push('', buildCsvRow(['Product', 'Code', 'Category', 'Brand', 'Units', 'Sales', 'Returns', 'Discounts', 'COGS', 'Gross Profit', 'Margin %']));
      data.productPerformance.forEach((p) => {
        lines.push(
          buildCsvRow([
            p.name,
            p.code,
            p.category,
            p.brand,
            p.quantity,
            Number(p.sales || 0).toFixed(2),
            Number(p.returns || 0).toFixed(2),
            Number(p.discounts || 0).toFixed(2),
            p.cogs === null ? 'Restricted' : Number(p.cogs || 0).toFixed(2),
            p.grossProfit === null ? 'Restricted' : Number(p.grossProfit || 0).toFixed(2),
            p.marginPercent === null ? 'Restricted' : `${Number(p.marginPercent || 0).toFixed(1)}%`,
          ])
        );
      });
    }

    if (data.branchPerformance?.length) {
      lines.push('', buildCsvRow(['Branch', 'Gross Sales', 'Net Sales', 'COGS', 'Profit', 'Margin %', 'Transactions', 'Stock Units', 'Stock Value']));
      data.branchPerformance.forEach((b) => {
        lines.push(
          buildCsvRow([
            b.branchName,
            Number(b.sales || 0).toFixed(2),
            Number(b.netSales || 0).toFixed(2),
            Number(b.cogs || 0).toFixed(2),
            Number(b.profit || 0).toFixed(2),
            `${Number(b.marginPercent || 0).toFixed(1)}%`,
            b.transactions,
            b.stockUnits,
            Number(b.stockValue || 0).toFixed(2),
          ])
        );
      });
    }

    if (data.cashPos) {
      lines.push('', buildCsvRow(['Cash & POS Reconciliation', 'Amount (' + currency + ')']));
      lines.push(
        buildCsvRow(['Cash Received', Number(data.cashPos.cashReceived || 0).toFixed(2)]),
        buildCsvRow(['Cash Paid', Number(data.cashPos.cashPaid || 0).toFixed(2)]),
        buildCsvRow(['Expected Cash', Number(data.cashPos.expectedCash || 0).toFixed(2)]),
        buildCsvRow(['Actual Cash', Number(data.cashPos.actualCash || 0).toFixed(2)]),
        buildCsvRow(['Cash Variance', Number(data.cashPos.cashVariance || 0).toFixed(2)]),
        buildCsvRow(['Open Shifts', data.cashPos.openShifts]),
        buildCsvRow(['Closed Shifts', data.cashPos.closedShifts])
      );
    }

    downloadCsvFile(`Management_Intelligence_${fromDate}_to_${toDate}.csv`, lines);
  };

  const handlePrintExecutiveSummary = () => {
    if (!data) return;
    const kpiRows = data.kpis
      .map(
        (k) =>
          `<tr><td>${escapeHtml(k.label)}</td><td class="num">${escapeHtml(String(k.formattedValue ?? k.value ?? 'Restricted'))}</td><td class="num">${typeof k.changePercent === 'number' ? `${k.changePercent >= 0 ? '+' : ''}${k.changePercent.toFixed(1)}%` : '—'}</td></tr>`
      )
      .join('');
    const branchRows = (data.branchPerformance || [])
      .map(
        (b) =>
          `<tr><td>${escapeHtml(b.branchName)}</td><td class="num">${escapeHtml(currency)} ${Number(b.netSales || 0).toFixed(2)}</td><td class="num">${escapeHtml(currency)} ${Number(b.profit || 0).toFixed(2)}</td><td class="num">${Number(b.marginPercent || 0).toFixed(1)}%</td><td class="num">${b.transactions}</td></tr>`
      )
      .join('');
    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Management Intelligence Summary (${escapeHtml(fromDate)} to ${escapeHtml(toDate)})</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    body { font-family: Inter, system-ui, sans-serif; color: #0f172a; font-size: 11px; }
    h1 { font-size: 16px; margin: 0 0 4px; }
    .meta { color: #475569; margin-bottom: 14px; }
    h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; margin: 14px 0 6px; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    th, td { text-align: left; padding: 5px 6px; border-bottom: 1px solid #e2e8f0; }
    th.num, td.num { text-align: right; font-family: monospace; }
  </style>
</head>
<body>
  <h1>Management Intelligence Executive Summary</h1>
  <div class="meta">Period: ${escapeHtml(fromDate)} to ${escapeHtml(toDate)} · Channel: ${escapeHtml(channel)} · Generated: ${escapeHtml(new Date().toLocaleString())}</div>
  <h2>Key Performance Indicators</h2>
  <table>
    <thead><tr><th>Metric</th><th class="num">Value</th><th class="num">Change</th></tr></thead>
    <tbody>${kpiRows}</tbody>
  </table>
  ${
    branchRows
      ? `<h2>Branch Performance</h2>
         <table>
           <thead><tr><th>Branch</th><th class="num">Net Sales</th><th class="num">Profit</th><th class="num">Margin</th><th class="num">Txns</th></tr></thead>
           <tbody>${branchRows}</tbody>
         </table>`
      : ''
  }
</body>
</html>`;
    printHtmlDocument(html, `Management_Intelligence_${fromDate}_to_${toDate}`);
  };

  return (
    <div className="space-y-5">
      {/* Global Filter Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 tracking-tight">
              Management Intelligence
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Authoritative server-side analytics · {fromDate} to {toDate}
              {data?.meta?.previousFromDate ? ` · vs ${data.meta.previousFromDate} to ${data.meta.previousToDate}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* Channel segmented filter */}
            <div className="inline-flex border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 bg-slate-50 dark:bg-slate-800/70">
              {CHANNEL_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setChannel(opt.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                    channel === opt.id
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportExecutiveCsv}
              disabled={loading || !data}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={handlePrintExecutiveSummary}
              disabled={loading || !data}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={loadIntelligence}
              disabled={loading}
              aria-label="Refresh analytics"
              className="p-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <select
            aria-label="Date preset"
            value={preset}
            onChange={(e) => handlePresetChange(e.target.value as IntelligenceDatePreset)}
            className="text-xs border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
          >
            {DATE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>

          {preset === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="text-xs border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="text-xs border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
              />
            </div>
          )}

          <select
            aria-label="Branch filter"
            value={isBranchLocked ? data!.meta.authorizedBranchId : branchId}
            disabled={isBranchLocked}
            onChange={(e) => setBranchId(e.target.value)}
            className="text-xs border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 disabled:opacity-60"
          >
            {!isBranchLocked && <option value="all">All Branches</option>}
            {(data?.filterOptions?.branches || []).map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>

          <select
            aria-label="Category filter"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="text-xs border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
          >
            <option value="">All Categories</option>
            {(data?.filterOptions?.categories || []).map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            aria-label="Brand filter"
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            className="text-xs border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
          >
            <option value="">All Brands</option>
            {(data?.filterOptions?.brands || []).map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>

          <select
            aria-label="Product filter"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            className="text-xs border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 max-w-[200px]"
          >
            <option value="">All Products</option>
            {(data?.filterOptions?.products || []).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          {(category || brand || productId || channel !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setCategory('');
                setBrand('');
                setProductId('');
                setChannel('ALL');
              }}
              className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 underline underline-offset-2 ml-auto cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      {/* Incomplete Aggregation Safety Warning */}
      {data && data.meta.completeness && !data.meta.completeness.isComplete && (
        <div className="px-4 py-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-lg flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <span>
            <strong className="font-semibold">Data incomplete — results exceed the maximum safe processing range.</strong>{' '}
            Affected datasets: <span className="font-mono">{data.meta.completeness.truncatedCollections.join(', ')}</span>. Narrow the date range or filter by branch before relying on totals.
          </span>
        </div>
      )}

      {/* Historical Unknown Notice */}
      {data && data.meta.historicalUnknownCount > 0 && (
        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-lg flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
          <Info className="w-4 h-4 text-slate-500 shrink-0" />
          <span>
            {data.meta.historicalUnknownCount.toLocaleString()} historical transaction
            {data.meta.historicalUnknownCount === 1 ? '' : 's'} lack a recorded sale channel and are grouped strictly as{' '}
            <strong className="font-semibold">Unclassified</strong>
            {data.meta.historicalUnknownSales !== null ? ` (${fmtMoney(currency, data.meta.historicalUnknownSales)})` : ''}.
            They are never assumed to be Retail.
          </span>
        </div>
      )}

      {/* Error State */}
      {error && (
        <div className="p-4 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadIntelligence}
            className="px-3 py-1 border border-rose-300 dark:border-rose-700 rounded-md font-medium hover:bg-rose-100 dark:hover:bg-rose-900/40 whitespace-nowrap cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Top 8 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {loading && !data
          ? Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 h-[98px] animate-pulse"
              />
            ))
          : (data?.kpis || []).map((kpi) => {
              const isPositive = (kpi.changePercent ?? 0) >= 0;
              const formattedVal = kpi.restricted
                ? 'Restricted'
                : kpi.unit === 'currency'
                ? fmtCompactMoney(currency, kpi.value)
                : kpi.unit === 'percent'
                ? `${Number(kpi.value || 0).toFixed(1)}%`
                : Number(kpi.value || 0).toLocaleString();

              return (
                <button
                  key={kpi.key}
                  type="button"
                  disabled={kpi.restricted}
                  onClick={() => openDrilldownForKpi(kpi.key)}
                  className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 disabled:hover:border-slate-200 dark:disabled:hover:border-slate-800 rounded-xl p-4 transition-colors cursor-pointer disabled:cursor-default"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="truncate font-medium">{kpi.label}</span>
                    {kpi.restricted ? (
                      <Lock className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-300 dark:text-slate-600" />
                    )}
                  </div>
                  <div
                    className={`mt-1.5 text-xl font-semibold tabular-nums font-mono tracking-tight ${
                      kpi.restricted
                        ? 'text-slate-400 dark:text-slate-500 text-sm'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {formattedVal}
                  </div>
                  {!kpi.restricted && kpi.changePercent !== null ? (
                    <div
                      className={`mt-1 inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums ${
                        isPositive
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {isPositive ? (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5" />
                      )}
                      {Math.abs(kpi.changePercent).toFixed(1)}% vs prior period
                    </div>
                  ) : (
                    <div className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                      {kpi.restricted ? 'Role restricted' : 'Current snapshot'}
                    </div>
                  )}
                </button>
              );
            })}
      </div>

      {/* Attention Required Alert Strip */}
      {data && data.alerts.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Attention Required ({data.alerts.length})
              </h3>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Threshold-driven operational signals
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {data.alerts.map((alert) => (
              <button
                key={alert.id}
                type="button"
                onClick={() => onNavigate(alert.targetTab as ActiveTab)}
                className="flex items-start justify-between gap-3 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-900 dark:text-slate-100">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        alert.severity === 'critical' ? 'bg-rose-600' : 'bg-amber-500'
                      }`}
                    />
                    <span className="truncate">{alert.title}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 pl-3 truncate">
                    {alert.detail}
                  </p>
                </div>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Sub-view Navigation Tabs */}
      <div className="border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto">
        {availableTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-3.5 py-2 text-xs font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
              activeTab === t.id
                ? 'border-slate-900 dark:border-slate-100 text-slate-900 dark:text-slate-100'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW (Retail vs Wholesale + Sales Trend) */}
      {activeTab === 'overview' && data && (
        <div className="space-y-5">
          {rvw ? (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 overflow-x-auto">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Retail vs Wholesale
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setDrilldown({
                        title: 'Wholesale & Retail Transactions',
                        subtitle: `${fromDate} to ${toDate}`,
                        breadcrumbs: ['Dashboard', 'Retail vs Wholesale', 'Transactions'],
                        type: 'sales',
                        fromDate,
                        toDate,
                        branchId,
                        channel,
                        targetTab: 'reports',
                      })
                    }
                    className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    Drill down <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3 text-left font-medium">Metric</th>
                      <th className="py-2 px-2 text-right font-medium">Retail</th>
                      <th className="py-2 px-2 text-right font-medium">Wholesale</th>
                      {(rvw.unknown.transactions > 0 || rvw.unknown.grossSales > 0) && (
                        <th className="py-2 px-2 text-right font-medium">Unclassified</th>
                      )}
                      <th className="py-2 pl-2 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                    {[
                      { label: 'Sales', fmt: (r: typeof rvw.retail) => fmtMoney(currency, r.grossSales) },
                      { label: 'Net Sales', fmt: (r: typeof rvw.retail) => fmtMoney(currency, r.netSales) },
                      { label: 'COGS', fmt: (r: typeof rvw.retail) => (r.cogs === null ? '—' : fmtMoney(currency, r.cogs)) },
                      { label: 'Gross Profit', fmt: (r: typeof rvw.retail) => (r.grossProfit === null ? '—' : fmtMoney(currency, r.grossProfit)) },
                      { label: 'Margin %', fmt: (r: typeof rvw.retail) => (r.marginPercent === null ? '—' : `${r.marginPercent.toFixed(1)}%`) },
                      { label: 'Transactions', fmt: (r: typeof rvw.retail) => r.transactions.toLocaleString() },
                      { label: 'Units Sold', fmt: (r: typeof rvw.retail) => r.unitsSold.toLocaleString() },
                      { label: 'Average Sale', fmt: (r: typeof rvw.retail) => fmtMoney(currency, r.averageSale) },
                      { label: 'Returns', fmt: (r: typeof rvw.retail) => fmtMoney(currency, r.returns) },
                      { label: 'Discounts', fmt: (r: typeof rvw.retail) => fmtMoney(currency, r.discounts) },
                    ].map((row) => (
                      <tr key={row.label}>
                        <td className="py-2 pr-3 text-left font-sans font-medium text-slate-700 dark:text-slate-300">
                          {row.label}
                        </td>
                        <td className="py-2 px-2 text-right text-slate-900 dark:text-slate-100">{row.fmt(rvw.retail)}</td>
                        <td className="py-2 px-2 text-right text-slate-900 dark:text-slate-100">{row.fmt(rvw.wholesale)}</td>
                        {(rvw.unknown.transactions > 0 || rvw.unknown.grossSales > 0) && (
                          <td className="py-2 px-2 text-right text-slate-500">{row.fmt(rvw.unknown)}</td>
                        )}
                        <td className="py-2 pl-2 text-right font-semibold text-slate-900 dark:text-slate-100">
                          {row.fmt(rvw.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="xl:col-span-5 grid grid-cols-1 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">
                    Net Sales & Gross Profit by Channel
                  </h4>
                  <div className="h-[180px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={channelChartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 10 }} width={48} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                        <Tooltip formatter={(v: any) => fmtMoney(currency, Number(v))} />
                        <Bar dataKey="sales" name="Net Sales" fill="#0f172a" radius={[3, 3, 0, 0]} />
                        {perms?.canViewProfitAndCost && (
                          <Bar dataKey="profit" name="Gross Profit" fill="#0d9488" radius={[3, 3, 0, 0]} />
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {perms?.canViewProfitAndCost && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">
                      Gross Margin % by Channel
                    </h4>
                    <div className="h-[140px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={channelChartData} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
                          <XAxis type="number" tick={{ fontSize: 10 }} unit="%" />
                          <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={76} />
                          <Tooltip formatter={(v: any) => `${Number(v).toFixed(1)}%`} />
                          <Bar dataKey="margin" name="Margin %" fill="#2563eb" radius={[0, 3, 3, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-500">
              Channel comparison is restricted for your role.
            </div>
          )}

          {/* Sales Trend */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Sales Trend</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Interactive comparison · {data.meta.granularity} buckets
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Trend granularity"
                  value={granularity || data.meta.granularity}
                  onChange={(e) => setGranularity(e.target.value as AnalyticsGranularity)}
                  className="text-xs border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                >
                  <option value="hourly">Hourly</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
                <select
                  aria-label="Trend metric"
                  value={metric}
                  onChange={(e) => setMetric(e.target.value as AnalyticsTrendMetric)}
                  className="text-xs border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                >
                  <option value="netSales">Net Sales</option>
                  <option value="sales">Gross Sales</option>
                  {perms?.canViewProfitAndCost && <option value="profit">Gross Profit</option>}
                  <option value="units">Units</option>
                  <option value="transactions">Transactions</option>
                </select>
                {prevMetricKey && (
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showCompare}
                      onChange={(e) => setShowCompare(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Compare prior
                  </label>
                )}
              </div>
            </div>
            <div className="h-[260px]">
              {data.salesTrend.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  No transactions recorded in this range.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.salesTrend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} width={54} />
                    <Tooltip
                      formatter={(v: any) =>
                        metric === 'units' || metric === 'transactions'
                          ? Number(v).toLocaleString()
                          : fmtMoney(currency, Number(v))
                      }
                    />
                    <Line
                      type="monotone"
                      dataKey={trendMetricKey}
                      name="Current"
                      stroke="#0f172a"
                      strokeWidth={2}
                      dot={{ r: 2 }}
                    />
                    {showCompare && prevMetricKey && (
                      <Line
                        type="monotone"
                        dataKey={prevMetricKey}
                        name="Previous Period"
                        stroke="#94a3b8"
                        strokeWidth={1.5}
                        strokeDasharray="4 4"
                        dot={false}
                      />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PROFIT INTELLIGENCE & PRODUCT PERFORMANCE */}
      {activeTab === 'profit' && data && (
        <div className="space-y-5">
          {data.profitIntelligence ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  Profit Waterfall
                </h3>
                <div className="space-y-2 text-xs font-mono tabular-nums">
                  {[
                    { label: 'Gross Sales', val: data.profitIntelligence.waterfall.grossSales, bold: false, neg: false },
                    { label: '− Discounts', val: -data.profitIntelligence.waterfall.discounts, bold: false, neg: true },
                    { label: '− Returns', val: -data.profitIntelligence.waterfall.returns, bold: false, neg: true },
                    { label: '= Net Sales', val: data.profitIntelligence.waterfall.netSales, bold: true, neg: false },
                    { label: '− COGS', val: -data.profitIntelligence.waterfall.cogs, bold: false, neg: true },
                    { label: '= Gross Profit', val: data.profitIntelligence.waterfall.grossProfit, bold: true, neg: false },
                  ].map((line) => (
                    <div
                      key={line.label}
                      className={`flex items-center justify-between py-1.5 ${
                        line.bold ? 'border-t border-slate-200 dark:border-slate-700 font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <span className="font-sans">{line.label}</span>
                      <span className={line.neg ? 'text-rose-700 dark:text-rose-400' : ''}>
                        {fmtMoney(currency, Math.abs(line.val))}
                      </span>
                    </div>
                  ))}
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                    <span className="font-sans">Gross Margin</span>
                    <span>{data.profitIntelligence.waterfall.marginPercent.toFixed(1)}%</span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  Profit by Category
                </h3>
                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.profitIntelligence.byCategory.slice(0, 8)} layout="vertical" margin={{ left: 8, right: 12 }}>
                      <XAxis type="number" tick={{ fontSize: 10 }} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                      <YAxis type="category" dataKey="category" tick={{ fontSize: 10 }} width={82} />
                      <Tooltip formatter={(v: any) => fmtMoney(currency, Number(v))} />
                      <Bar dataKey="profit" name="Profit" fill="#0d9488" radius={[0, 3, 3, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  Profit by Brand
                </h3>
                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.profitIntelligence.byBrand.slice(0, 8)} layout="vertical" margin={{ left: 8, right: 12 }}>
                      <XAxis type="number" tick={{ fontSize: 10 }} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                      <YAxis type="category" dataKey="brand" tick={{ fontSize: 10 }} width={82} />
                      <Tooltip formatter={(v: any) => fmtMoney(currency, Number(v))} />
                      <Bar dataKey="profit" name="Profit" fill="#2563eb" radius={[0, 3, 3, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-500">
              Cost, COGS, and margin analytics are restricted for your role.
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Top-Selling Products
              </h3>
              <select
                aria-label="Sort products"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as AnalyticsProductSort)}
                className="text-xs border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
              >
                <option value="sales">Sort by Sales</option>
                <option value="quantity">Sort by Quantity</option>
                {perms?.canViewProfitAndCost && <option value="grossProfit">Sort by Gross Profit</option>}
                {perms?.canViewProfitAndCost && <option value="marginPercent">Sort by Margin %</option>}
              </select>
            </div>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3 text-left font-medium">#</th>
                  <th className="py-2 pr-3 text-left font-medium">Product</th>
                  <th className="py-2 px-2 text-right font-medium">Qty</th>
                  <th className="py-2 px-2 text-right font-medium">Sales</th>
                  {perms?.canViewProfitAndCost && <th className="py-2 px-2 text-right font-medium">Gross Profit</th>}
                  {perms?.canViewProfitAndCost && <th className="py-2 pl-2 text-right font-medium">Margin %</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {data.productPerformance.map((p, idx) => (
                  <tr
                    key={p.productId}
                    onClick={() =>
                      setDrilldown({
                        title: p.name,
                        subtitle: `${p.code} · ${p.category}`,
                        breadcrumbs: ['Dashboard', 'Products', p.name, 'Transactions'],
                        type: 'sales',
                        fromDate,
                        toDate,
                        branchId,
                        channel,
                        productId: p.productId,
                        targetTab: 'inventory',
                      })
                    }
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <td className="py-2 pr-3 text-slate-400 font-mono">{idx + 1}</td>
                    <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                      <div>{p.name}</div>
                      <div className="text-[11px] text-slate-500">{p.category} · {p.brand}</div>
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums">{p.quantity.toLocaleString()}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums">{fmtMoney(currency, p.sales)}</td>
                    {perms?.canViewProfitAndCost && (
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {fmtMoney(currency, p.grossProfit)}
                      </td>
                    )}
                    {perms?.canViewProfitAndCost && (
                      <td className="py-2 pl-2 text-right font-mono tabular-nums">
                        {p.marginPercent !== null ? `${p.marginPercent.toFixed(1)}%` : '—'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: TEXTILE ANALYTICS & INVENTORY INTELLIGENCE */}
      {activeTab === 'textile' && data && (
        <div className="space-y-5">
          {data.textileAnalytics && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  Size Performance
                </h3>
                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.textileAnalytics.bestSizes.slice(0, 10)} layout="vertical" margin={{ left: 4, right: 12 }}>
                      <XAxis type="number" tick={{ fontSize: 10 }} />
                      <YAxis type="category" dataKey="size" tick={{ fontSize: 11 }} width={56} />
                      <Tooltip />
                      <Bar dataKey="unitsSold" name="Units Sold" fill="#0f172a" radius={[0, 3, 3, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  Color Performance
                </h3>
                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.textileAnalytics.bestColors.slice(0, 10)} layout="vertical" margin={{ left: 4, right: 12 }}>
                      <XAxis type="number" tick={{ fontSize: 10 }} />
                      <YAxis type="category" dataKey="color" tick={{ fontSize: 11 }} width={76} />
                      <Tooltip />
                      <Bar dataKey="unitsSold" name="Units Sold" fill="#2563eb" radius={[0, 3, 3, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {data.textileAnalytics && data.textileAnalytics.products.length > 0 && activeTextileProduct && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Product → Color → Size Breakdown
                  </h3>
                  <p className="text-xs text-slate-500">
                    {activeTextileProduct.totalUnitsSold.toLocaleString()} sold · {activeTextileProduct.totalStock.toLocaleString()} in stock
                    {activeTextileProduct.unsoldVariants.length > 0
                      ? ` · ${activeTextileProduct.unsoldVariants.length} unsold variants`
                      : ''}
                  </p>
                </div>
                <select
                  aria-label="Select textile product"
                  value={activeTextileProduct.productId}
                  onChange={(e) => setSelectedTextileProductId(e.target.value)}
                  className="text-xs border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                >
                  {data.textileAnalytics.products.map((p) => (
                    <option key={p.productId} value={p.productId}>{p.name}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-3">
                {activeTextileProduct.colors.map((c) => {
                  const maxUnits = Math.max(1, ...c.sizes.map((s) => s.unitsSold));
                  return (
                    <div key={c.color} className="border-t border-slate-100 dark:border-slate-800 pt-3">
                      <div className="flex items-center justify-between text-xs mb-2">
                        <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                          <span
                            className="w-3 h-3 rounded-full border border-slate-300"
                            style={{ backgroundColor: c.colorHex || '#64748b' }}
                          />
                          {c.color}
                        </div>
                        <span className="text-slate-500 font-mono tabular-nums">
                          Sold {c.unitsSold} · Stock {c.stock}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {c.sizes.map((s) => (
                          <button
                            key={s.variantId}
                            type="button"
                            onClick={() =>
                              setDrilldown({
                                title: `${activeTextileProduct.name} · ${c.color} / ${s.size}`,
                                subtitle: `${s.unitsSold} units sold · ${s.stock} in stock`,
                                breadcrumbs: ['Textile', activeTextileProduct.name, `${c.color} / ${s.size}`],
                                type: 'sales',
                                fromDate,
                                toDate,
                                branchId,
                                channel,
                                productId: activeTextileProduct.productId,
                                variantId: s.variantId,
                                targetTab: 'inventory',
                              })
                            }
                            className="w-full flex items-center gap-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded px-1 py-0.5 cursor-pointer"
                          >
                            <span className="w-12 text-left font-mono text-slate-700 dark:text-slate-300">{s.size}</span>
                            <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded overflow-hidden">
                              <div
                                className="h-full bg-slate-900 dark:bg-slate-200 rounded"
                                style={{ width: `${Math.max(s.unitsSold > 0 ? 4 : 0, (s.unitsSold / maxUnits) * 100)}%` }}
                              />
                            </div>
                            <span className="w-16 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {s.unitsSold} sold
                            </span>
                            <span className="w-16 text-right font-mono tabular-nums text-slate-500">
                              {s.stock} left
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {data.inventoryIntelligence && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-2 gap-3 text-xs">
                {[
                  { label: 'Total Units', val: data.inventoryIntelligence.totalUnits.toLocaleString() },
                  { label: 'Stock Value', val: data.inventoryIntelligence.stockValue !== null ? fmtCompactMoney(currency, data.inventoryIntelligence.stockValue) : 'Restricted' },
                  { label: 'Low Stock', val: data.inventoryIntelligence.lowStockCount.toLocaleString() },
                  { label: 'Out of Stock', val: data.inventoryIntelligence.outOfStockCount.toLocaleString() },
                  { label: 'Fast Moving', val: data.inventoryIntelligence.fastMovingCount.toLocaleString() },
                  { label: 'Slow / Dead', val: `${data.inventoryIntelligence.slowMovingCount} / ${data.inventoryIntelligence.deadStockCount}` },
                ].map((m) => (
                  <div key={m.label} className="p-2.5 border border-slate-100 dark:border-slate-800 rounded-lg">
                    <div className="text-slate-500 dark:text-slate-400">{m.label}</div>
                    <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {m.val}
                    </div>
                  </div>
                ))}
              </div>
              <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">Stock Ageing (Items)</h4>
                <div className="h-[180px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={ageingData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="bucket" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} width={32} />
                      <Tooltip />
                      <Bar dataKey="count" name="Products" fill="#64748b" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">By Category</h4>
                <div className="space-y-2 text-xs">
                  {data.inventoryIntelligence.byCategory.slice(0, 6).map((c) => (
                    <div key={c.category} className="flex items-center justify-between gap-2">
                      <span className="truncate text-slate-700 dark:text-slate-300">{c.category}</span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {c.value !== null ? fmtCompactMoney(currency, c.value) : `${c.units} u`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: BRANCHES & CUSTOMER / WHOLESALE INTELLIGENCE */}
      {activeTab === 'branches' && data && (
        <div className="space-y-5">
          {data.branchPerformance.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 overflow-x-auto">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  Branch Performance
                </h3>
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3 text-left font-medium">Branch</th>
                      <th className="py-2 px-2 text-right font-medium">Sales</th>
                      <th className="py-2 px-2 text-right font-medium">Profit</th>
                      <th className="py-2 px-2 text-right font-medium">Margin</th>
                      <th className="py-2 pl-2 text-right font-medium">Stock Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                    {data.branchPerformance.map((b) => (
                      <tr key={b.branchId}>
                        <td className="py-2 pr-3 font-sans font-medium text-slate-900 dark:text-slate-100">
                          {b.branchName}
                          <div className="text-[11px] font-normal text-slate-500">
                            {b.transactions} bills {b.growthPercent !== null ? `· ${b.growthPercent >= 0 ? '+' : ''}${b.growthPercent.toFixed(1)}%` : ''}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right">{fmtMoney(currency, b.netSales)}</td>
                        <td className="py-2 px-2 text-right text-emerald-700 dark:text-emerald-400">{fmtMoney(currency, b.profit)}</td>
                        <td className="py-2 px-2 text-right">{b.marginPercent.toFixed(1)}%</td>
                        <td className="py-2 pl-2 text-right">{fmtMoney(currency, b.stockValue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">
                  Sales & Profit by Branch
                </h4>
                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.branchPerformance}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="branchName" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} width={46} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                      <Tooltip formatter={(v: any) => fmtMoney(currency, Number(v))} />
                      <Bar dataKey="netSales" name="Net Sales" fill="#0f172a" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="profit" name="Profit" fill="#0d9488" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {data.customerIntelligence?.retail && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Retail Customers
                </h3>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 border border-slate-100 dark:border-slate-800 rounded-lg">
                    <div className="text-slate-500">New</div>
                    <div className="font-mono font-semibold text-base mt-0.5">{data.customerIntelligence.retail.newCustomers}</div>
                  </div>
                  <div className="p-2.5 border border-slate-100 dark:border-slate-800 rounded-lg">
                    <div className="text-slate-500">Returning</div>
                    <div className="font-mono font-semibold text-base mt-0.5">{data.customerIntelligence.retail.returningCustomers}</div>
                  </div>
                  <div className="p-2.5 border border-slate-100 dark:border-slate-800 rounded-lg">
                    <div className="text-slate-500">Avg Visits</div>
                    <div className="font-mono font-semibold text-base mt-0.5">{data.customerIntelligence.retail.avgPurchaseFrequency.toFixed(1)}</div>
                  </div>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {data.customerIntelligence.retail.topCustomers.slice(0, 5).map((c) => (
                    <div key={c.customerId} className="py-2 flex items-center justify-between">
                      <span className="text-slate-800 dark:text-slate-200">{c.name}</span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {fmtMoney(currency, c.retailSales)} · {c.orders} bills
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {data.customerIntelligence?.wholesale && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Wholesale & Credit Intelligence
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setDrilldown({
                        title: 'Wholesale Credit Accounts',
                        breadcrumbs: ['Dashboard', 'Wholesale', 'Credit'],
                        type: 'customers',
                        fromDate,
                        toDate,
                        branchId,
                        targetTab: 'credit_ledger',
                      })
                    }
                    className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                  >
                    View all <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 border border-slate-100 dark:border-slate-800 rounded-lg">
                    <div className="text-slate-500">Outstanding</div>
                    <div className="font-mono font-semibold text-sm mt-0.5">{fmtCompactMoney(currency, data.customerIntelligence.wholesale.outstandingBalance)}</div>
                  </div>
                  <div className="p-2.5 border border-slate-100 dark:border-slate-800 rounded-lg">
                    <div className="text-slate-500">Overdue</div>
                    <div className="font-mono font-semibold text-sm mt-0.5 text-rose-700 dark:text-rose-400">
                      {fmtCompactMoney(currency, data.customerIntelligence.wholesale.overdueBalance)}
                    </div>
                  </div>
                  <div className="p-2.5 border border-slate-100 dark:border-slate-800 rounded-lg">
                    <div className="text-slate-500">Utilization</div>
                    <div className="font-mono font-semibold text-sm mt-0.5">
                      {data.customerIntelligence.wholesale.creditUtilizationPct.toFixed(1)}%
                    </div>
                  </div>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {data.customerIntelligence.wholesale.topWholesaleCustomers.slice(0, 5).map((c) => (
                    <div key={c.customerId} className="py-2 flex items-center justify-between gap-2">
                      <span className="text-slate-800 dark:text-slate-200 truncate">{c.name}</span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                        {fmtMoney(currency, c.wholesaleSales)}
                        {c.outstanding > 0 ? ` · Due ${fmtCompactMoney(currency, c.outstanding)}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: CASH / POS, RETURNS & DISCOUNTS, ACCOUNTING OVERVIEW */}
      {activeTab === 'cash' && data && (
        <div className="space-y-5">
          {data.cashPos && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  Sales by Payment Method
                </h3>
                <div className="h-[200px]">
                  {paymentMixData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-slate-500">No payments yet</div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={paymentMixData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={76} paddingAngle={2}>
                          {paymentMixData.map((_, idx) => (
                            <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(v: any) => fmtMoney(currency, Number(v))} />
                      </PieChart>
                    </ResponsiveContainer>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px] mt-2">
                  {paymentMixData.map((d, idx) => (
                    <div key={d.name} className="flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }} />
                        {d.name}
                      </span>
                      <span className="font-mono tabular-nums">{fmtCompactMoney(currency, d.value)}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  Hourly Sales
                </h3>
                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.cashPos.hourlySales}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="hour" tick={{ fontSize: 9 }} />
                      <YAxis tick={{ fontSize: 10 }} width={40} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                      <Tooltip formatter={(v: any) => fmtMoney(currency, Number(v))} />
                      <Bar dataKey="sales" name="Sales" fill="#0f172a" radius={[2, 2, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between mb-1">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Cash & Shifts</h3>
                  <button
                    type="button"
                    onClick={() =>
                      setDrilldown({
                        title: 'Cash Drawer Transactions',
                        breadcrumbs: ['Dashboard', 'Cash & POS', 'Movements'],
                        type: 'cash',
                        fromDate,
                        toDate,
                        branchId,
                        targetTab: 'day_closing',
                      })
                    }
                    className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Logs →
                  </button>
                </div>
                {[
                  { label: 'Cash Received', val: fmtMoney(currency, data.cashPos.cashReceived) },
                  { label: 'Cash Paid Out', val: fmtMoney(currency, data.cashPos.cashPaid) },
                  { label: 'Expected Cash', val: fmtMoney(currency, data.cashPos.expectedCash) },
                  { label: 'Actual Cash', val: fmtMoney(currency, data.cashPos.actualCash) },
                  { label: 'Cash Variance', val: fmtMoney(currency, data.cashPos.cashVariance) },
                  { label: 'Open / Closed Shifts', val: `${data.cashPos.openShifts} / ${data.cashPos.closedShifts}` },
                ].map((r) => (
                  <div key={r.label} className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/70">
                    <span className="text-slate-500">{r.label}</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">{r.val}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {data.returnsAndDiscounts && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Returns & Discounts
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setDrilldown({
                        title: 'Returns & Exchanges',
                        breadcrumbs: ['Dashboard', 'Returns', 'Records'],
                        type: 'returns',
                        fromDate,
                        toDate,
                        branchId,
                        channel,
                        targetTab: 'reports',
                      })
                    }
                    className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Drill down →
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                  <div className="p-2.5 border border-slate-100 dark:border-slate-800 rounded-lg">
                    <div className="font-sans text-slate-500">Returns ({data.returnsAndDiscounts.returnPercent.toFixed(1)}%)</div>
                    <div className="text-sm font-semibold mt-0.5">{fmtMoney(currency, data.returnsAndDiscounts.returnValue)}</div>
                    <div className="font-sans text-[11px] text-slate-500 mt-1">
                      R: {fmtCompactMoney(currency, data.returnsAndDiscounts.retailReturns)} · W: {fmtCompactMoney(currency, data.returnsAndDiscounts.wholesaleReturns)}
                    </div>
                  </div>
                  <div className="p-2.5 border border-slate-100 dark:border-slate-800 rounded-lg">
                    <div className="font-sans text-slate-500">Discounts ({data.returnsAndDiscounts.discountPercent.toFixed(1)}%)</div>
                    <div className="text-sm font-semibold mt-0.5">{fmtMoney(currency, data.returnsAndDiscounts.discountValue)}</div>
                    <div className="font-sans text-[11px] text-slate-500 mt-1">
                      R: {fmtCompactMoney(currency, data.returnsAndDiscounts.retailDiscounts)} · W: {fmtCompactMoney(currency, data.returnsAndDiscounts.wholesaleDiscounts)}
                    </div>
                  </div>
                </div>
                {data.returnsAndDiscounts.byUser.length > 0 && (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.returnsAndDiscounts.byUser.slice(0, 5).map((u) => (
                      <div key={u.user} className="py-1.5 flex items-center justify-between">
                        <span className="text-slate-700 dark:text-slate-300">{u.user}</span>
                        <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          Disc {fmtCompactMoney(currency, u.discounts)} ({u.discountRatePercent.toFixed(1)}%)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {data.accountingOverview && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between mb-1">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Accounting Overview
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Source: {data.accountingOverview.source === 'gl_ledger' ? 'Authoritative General Ledger' : 'Subledger Transactions'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDrilldown({
                        title: 'General Ledger Journal Entries',
                        breadcrumbs: ['Dashboard', 'Accounting', 'Journal Entries'],
                        type: 'journal',
                        fromDate,
                        toDate,
                        branchId,
                        channel,
                        targetTab: 'accounting',
                      })
                    }
                    className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Ledger →
                  </button>
                </div>
                {[
                  { label: 'Revenue', val: data.accountingOverview.revenue },
                  { label: 'COGS', val: data.accountingOverview.cogs },
                  { label: 'Gross Profit', val: data.accountingOverview.grossProfit },
                  { label: 'Accounts Receivable', val: data.accountingOverview.accountsReceivable },
                  { label: 'Accounts Payable', val: data.accountingOverview.accountsPayable },
                  { label: 'Cash', val: data.accountingOverview.cash },
                  { label: 'Bank', val: data.accountingOverview.bank },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/70">
                    <span className="text-slate-600 dark:text-slate-400">{row.label}</span>
                    <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {row.val === null ? 'Restricted' : fmtMoney(currency, row.val)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <IntelligenceDrilldownDrawer
        context={drilldown}
        currency={currency}
        onClose={() => setDrilldown(null)}
        onOpenModule={(tab) => onNavigate(tab)}
      />
    </div>
  );
};
