import React, { useMemo, useState } from 'react';
import {
  Globe,
  Clock,
  Eye,
  TrendingUp,
  TrendingDown,
  Search,
  Download,
  ExternalLink,
  Trash2,
  Monitor,
  Smartphone,
  Tablet,
  Users,
  MessageSquare,
} from 'lucide-react';
import { FabricItem, StorefrontProductViewStat, StorefrontVisitorSession } from '../../types';
import {
  aggregateWebsiteAnalytics,
  buildWebsiteAnalyticsCsv,
  formatDuration,
  WebsiteAnalyticsRange,
} from '../../utils/websiteAnalyticsUtils';

interface WebsiteAnalyticsSectionProps {
  sessions: StorefrontVisitorSession[];
  fabrics: FabricItem[];
  currency: string;
  canClearAnalytics?: boolean;
  onClearAnalytics?: () => Promise<void>;
  onOpenStorefront: () => void;
}

type ProductTabMode = 'most_viewed' | 'least_viewed' | 'unviewed';

export const WebsiteAnalyticsSection: React.FC<WebsiteAnalyticsSectionProps> = ({
  sessions,
  fabrics,
  currency,
  canClearAnalytics = false,
  onClearAnalytics,
  onOpenStorefront,
}) => {
  const [range, setRange] = useState<WebsiteAnalyticsRange>('7d');
  const [includeStaffPreviews, setIncludeStaffPreviews] = useState<boolean>(false);
  const [productMode, setProductMode] = useState<ProductTabMode>('most_viewed');
  const [productSearch, setProductSearch] = useState<string>('');
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [showAllSessions, setShowAllSessions] = useState<boolean>(false);
  const [searchFilterMode, setSearchFilterMode] = useState<'all' | 'unmatched'>('all');
  const [searchQueryFilter, setSearchQueryFilter] = useState<string>('');

  const report = useMemo(
    () =>
      aggregateWebsiteAnalytics({
        sessions,
        fabrics,
        range,
        includeStaffPreviews,
      }),
    [sessions, fabrics, range, includeStaffPreviews]
  );

  const mostViewedProducts = useMemo(() => {
    return report.productRankings.filter((p) => p.views > 0);
  }, [report.productRankings]);

  const leastViewedProducts = useMemo(() => {
    return [...mostViewedProducts].sort((a, b) => {
      if (a.views !== b.views) return a.views - b.views;
      if (a.durationSeconds !== b.durationSeconds) return a.durationSeconds - b.durationSeconds;
      return a.fabricName.localeCompare(b.fabricName);
    });
  }, [mostViewedProducts]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    let baseList = mostViewedProducts;

    if (productMode === 'least_viewed') {
      baseList = leastViewedProducts;
    } else if (productMode === 'unviewed') {
      baseList = report.zeroViewProducts;
    }

    if (!q) return baseList;
    return baseList.filter(
      (p) =>
        p.fabricName.toLowerCase().includes(q) ||
        p.fabricCode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [mostViewedProducts, leastViewedProducts, report.zeroViewProducts, productMode, productSearch]);

  const filteredSearchInsights = useMemo(() => {
    const q = searchQueryFilter.trim().toLowerCase();
    return report.customerSearchInsights.filter((item) => {
      if (searchFilterMode === 'unmatched' && item.hasCatalogMatch) return false;
      if (q && !item.query.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [report.customerSearchInsights, searchFilterMode, searchQueryFilter]);

  const maxSearchCount = useMemo(() => {
    return report.customerSearchInsights[0]?.count || 1;
  }, [report.customerSearchInsights]);

  const maxProductViews = useMemo(() => {
    return report.mostViewedProduct?.views || 0;
  }, [report.mostViewedProduct]);

  const maxDailySessions = useMemo(() => {
    return Math.max(1, ...report.dailyTraffic.map((d) => d.sessions));
  }, [report.dailyTraffic]);

  const visibleSessions = useMemo(() => {
    return showAllSessions ? report.recentSessions.slice(0, 30) : report.recentSessions.slice(0, 6);
  }, [report.recentSessions, showAllSessions]);

  const handleExportCsv = () => {
    const csvContent = buildWebsiteAnalyticsCsv(report);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `website_visitor_analytics_${range}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleConfirmClear = async () => {
    if (!onClearAnalytics) return;
    await onClearAnalytics();
    setConfirmClear(false);
  };

  const rangeOptions: Array<{ id: WebsiteAnalyticsRange; label: string }> = [
    { id: 'today', label: 'Today' },
    { id: '7d', label: '7 Days' },
    { id: '30d', label: '30 Days' },
    { id: 'all', label: 'All Time' },
  ];

  const desktopPct =
    report.deviceBreakdown.total > 0
      ? Math.round((report.deviceBreakdown.desktop / report.deviceBreakdown.total) * 100)
      : 0;
  const mobilePct =
    report.deviceBreakdown.total > 0
      ? Math.round((report.deviceBreakdown.mobile / report.deviceBreakdown.total) * 100)
      : 0;
  const tabletPct =
    report.deviceBreakdown.total > 0
      ? Math.max(0, 100 - desktopPct - mobilePct)
      : 0;

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
              Website Visitor &amp; Product Activity Analytics
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live storefront traffic, visitor dwell duration, and most/least viewed fabric products
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Range Switcher */}
          <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 text-xs">
            {rangeOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  range === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Staff Preview Filter Toggle */}
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none hover:bg-slate-50 dark:hover:bg-slate-800">
            <input
              type="checkbox"
              checked={includeStaffPreviews}
              onChange={(e) => setIncludeStaffPreviews(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>Include Staff Previews</span>
            {report.staffPreviewSessionsExcluded > 0 && !includeStaffPreviews && (
              <span className="font-mono text-[11px] text-slate-400">
                ({report.staffPreviewSessionsExcluded})
              </span>
            )}
          </label>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={report.totalSessions === 0 && report.productRankings.length === 0}
            className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={onOpenStorefront}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Open Website</span>
          </button>

          {canClearAnalytics && onClearAnalytics && sessions.length > 0 && (
            confirmClear ? (
              <div className="inline-flex items-center gap-1.5 border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 rounded-lg px-2 py-1 text-xs">
                <span className="text-rose-800 dark:text-rose-200 font-semibold">Clear all?</span>
                <button
                  type="button"
                  onClick={handleConfirmClear}
                  className="px-2 py-0.5 bg-rose-600 hover:bg-rose-700 text-white rounded font-semibold cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-2 py-0.5 text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="p-1.5 border border-slate-200 dark:border-slate-700 hover:border-rose-300 hover:text-rose-600 text-slate-500 dark:text-slate-400 rounded-lg transition-colors cursor-pointer"
                title="Clear recorded visitor logs"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )
          )}
        </div>
      </div>

      {/* Primary 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Card 1: Visitors */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5 bg-slate-50/40 dark:bg-slate-800/30">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Website Visitors</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {report.uniqueVisitors.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {report.totalSessions} visits &middot; {report.returningVisitors} returning ({report.returningRatePercent}%)
          </div>
        </div>

        {/* Card 2: Time Spent */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5 bg-slate-50/40 dark:bg-slate-800/30">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Avg. Time on Site</span>
            <Clock className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatDuration(report.avgSessionDurationSec)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {formatDuration(report.totalTimeSpentSec)} total active time
          </div>
        </div>

        {/* Card 3: Most Viewed Product */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5 bg-slate-50/40 dark:bg-slate-800/30">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Most Viewed Product</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          {report.mostViewedProduct ? (
            <>
              <div className="text-sm font-bold text-slate-900 dark:text-white truncate" title={report.mostViewedProduct.fabricName}>
                {report.mostViewedProduct.fabricName}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {report.mostViewedProduct.views} views &middot; {formatDuration(report.mostViewedProduct.durationSeconds)} viewed
                {report.mostViewedProduct.inquiries > 0 ? ` · ${report.mostViewedProduct.inquiries} inquiries` : ''}
              </div>
            </>
          ) : (
            <>
              <div className="text-sm font-semibold text-slate-500 dark:text-slate-400">No product views yet</div>
              <div className="text-xs text-slate-400">Tracks clicks &amp; modal inspection time</div>
            </>
          )}
        </div>

        {/* Card 4: Least Viewed / Unviewed */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5 bg-slate-50/40 dark:bg-slate-800/30">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Least Viewed Product</span>
            <TrendingDown className="w-4 h-4 text-amber-600" />
          </div>
          {report.leastViewedActiveProduct ? (
            <>
              <div
                className="text-sm font-bold text-slate-900 dark:text-white truncate"
                title={report.leastViewedActiveProduct.fabricName}
              >
                {report.leastViewedActiveProduct.fabricName}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {report.leastViewedActiveProduct.views} views &middot; {report.zeroViewProductsCount} unviewed SKUs
              </div>
            </>
          ) : report.leastViewedCatalogProduct ? (
            <>
              <div
                className="text-sm font-bold text-slate-900 dark:text-white truncate"
                title={report.leastViewedCatalogProduct.fabricName}
              >
                {report.leastViewedCatalogProduct.fabricName}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                0 views &middot; {report.zeroViewProductsCount} unviewed SKUs
              </div>
            </>
          ) : (
            <>
              <div className="text-sm font-semibold text-slate-500 dark:text-slate-400">No catalog items</div>
              <div className="text-xs text-slate-400">Add fabrics to inventory to track</div>
            </>
          )}
        </div>
      </div>

      {/* Empty State Notice (only when no sessions recorded in range) */}
      {report.totalSessions === 0 ? (
        <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-6 text-center space-y-3">
          <div className="mx-auto w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500">
            <Eye className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              No storefront visitor activity recorded for this range
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {report.staffPreviewSessionsExcluded > 0
                ? `${report.staffPreviewSessionsExcluded} staff-preview storefront session(s) exist in this period and are currently excluded from customer totals.`
                : 'Visitor count, active dwell duration, and product views begin recording automatically whenever customers browse the live website storefront.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {report.staffPreviewSessionsExcluded > 0 && (
              <button
                type="button"
                onClick={() => setIncludeStaffPreviews(true)}
                className="px-3.5 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Show Staff Previews ({report.staffPreviewSessionsExcluded})
              </button>
            )}
            <button
              type="button"
              onClick={onOpenStorefront}
              className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Visit Live Storefront</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left 2 Columns: Product Engagement Leaderboard */}
          <div className="lg:col-span-2 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-slate-50/60 dark:bg-slate-800/40">
              <div className="flex items-center gap-1 text-xs flex-wrap">
                <button
                  type="button"
                  onClick={() => setProductMode('most_viewed')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                    productMode === 'most_viewed'
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700'
                  }`}
                >
                  Most Viewed ({mostViewedProducts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setProductMode('least_viewed')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                    productMode === 'least_viewed'
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700'
                  }`}
                >
                  Least Viewed ({leastViewedProducts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setProductMode('unviewed')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                    productMode === 'unviewed'
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-700'
                  }`}
                >
                  Unviewed ({report.zeroViewProductsCount})
                </button>
              </div>

              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Filter product or SKU..."
                  className="w-full pl-8 pr-3 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
                    <th className="py-2.5 px-3.5">Product</th>
                    <th className="py-2.5 px-3 text-right">Views</th>
                    <th className="py-2.5 px-3 text-right">Avg. View</th>
                    <th className="py-2.5 px-3 text-right">Total Time</th>
                    <th className="py-2.5 px-3 text-right">Inquiries</th>
                    <th className="py-2.5 px-3.5 text-right">Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400 text-xs">
                        {productSearch.trim()
                          ? 'No products match the current filter.'
                          : productMode === 'unviewed'
                          ? 'Every product in your catalog has been viewed in this range.'
                          : 'No viewed products recorded yet in this range.'}
                      </td>
                    </tr>
                  ) : (
                    filteredProducts.slice(0, 12).map((p) => {
                      const sharePct =
                        maxProductViews > 0 ? Math.round((p.views / maxProductViews) * 100) : 0;

                      return (
                        <tr
                          key={p.fabricId}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-2.5 px-3.5 max-w-[260px]">
                            <div className="font-semibold text-slate-900 dark:text-white truncate">
                              {p.fabricName}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {p.category} &middot; <span className="font-mono">{p.fabricCode || 'N/A'}</span> &middot;{' '}
                              <span className="font-mono tabular-nums">
                                {p.totalStock > 0 ? `${p.totalStock.toFixed(0)} in stock` : 'Out of stock'}
                              </span>
                            </div>
                            {p.views > 0 && (
                              <div className="mt-1 h-1 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-indigo-600 dark:bg-indigo-400 rounded-full"
                                  style={{ width: `${Math.max(4, sharePct)}%` }}
                                />
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                            {p.views}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {p.views > 0 ? formatDuration(p.avgViewDurationSec) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {p.durationSeconds > 0 ? formatDuration(p.durationSeconds) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {p.inquiries > 0 ? (
                              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                {p.inquiries}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {currency}
                            {p.retailPrice.toFixed(0)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right Column: Traffic Trend, Devices, Categories & Searches */}
          <div className="space-y-4">
            {/* Daily Visits Trend */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                  Daily Visits ({report.dailyTraffic.length === 1 ? 'Today' : 'Last 7 Days'})
                </h3>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  {report.totalProductViews} views &middot; {report.totalInquiries} inquiries
                </span>
              </div>

              <div className="flex items-end gap-1.5 h-24 pt-2">
                {report.dailyTraffic.map((day) => {
                  const barPct =
                    day.sessions > 0 ? Math.max(10, Math.round((day.sessions / maxDailySessions) * 100)) : 4;
                  return (
                    <div
                      key={day.dateKey}
                      className="flex-1 flex flex-col items-center justify-end h-full gap-1"
                      title={`${day.label}: ${day.sessions} visits (${day.uniqueVisitors} unique), avg ${formatDuration(day.avgDurationSec)}`}
                    >
                      <span className="text-[10px] font-mono tabular-nums text-slate-500">
                        {day.sessions > 0 ? day.sessions : ''}
                      </span>
                      <div className="w-full flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t transition-all ${
                            day.sessions > 0
                              ? 'bg-indigo-600 dark:bg-indigo-500'
                              : 'bg-slate-100 dark:bg-slate-800'
                          }`}
                          style={{ height: `${barPct}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 truncate max-w-full">
                        {day.label.split(' ')[1] || day.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Device Breakdown */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                Visitor Devices
              </h3>
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                    <Monitor className="w-3.5 h-3.5 text-slate-400" />
                    <span>Desktop</span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-white font-semibold">
                    {report.deviceBreakdown.desktop} ({desktopPct}%)
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                    <Smartphone className="w-3.5 h-3.5 text-slate-400" />
                    <span>Mobile</span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-white font-semibold">
                    {report.deviceBreakdown.mobile} ({mobilePct}%)
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                    <Tablet className="w-3.5 h-3.5 text-slate-400" />
                    <span>Tablet</span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-white font-semibold">
                    {report.deviceBreakdown.tablet} ({tabletPct}%)
                  </span>
                </div>
              </div>
            </div>

            {/* Top Browsed Categories */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                Top Browsed Categories
              </h3>
              {report.topCategories.length === 0 ? (
                <p className="text-xs text-slate-400">No category filters recorded yet.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {report.topCategories.slice(0, 6).map((c) => (
                    <div key={c.category} className="flex items-center justify-between">
                      <span className="text-slate-700 dark:text-slate-300 font-medium">{c.category}</span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {c.productViewsCount} views &middot; {c.sessionsCount} filter clicks
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Customer Web Searches Analysis Panel */}
      {report.totalSessions > 0 && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-3.5 sm:px-4 bg-slate-50/60 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                  Customer Web Searches &amp; Unmet Demand
                </h3>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                What website visitors are searching for, with live catalog match counts to spot missing inventory demand
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums mr-1">
                <span className="px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold">
                  {report.totalSearchEvents} searches
                </span>
                <span className="px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold">
                  {report.uniqueSearchTermsCount} terms
                </span>
                {report.unmatchedSearchTermsCount > 0 && (
                  <span className="px-2 py-1 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 font-bold">
                    {report.unmatchedSearchTermsCount} zero-match
                  </span>
                )}
              </div>

              <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setSearchFilterMode('all')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                    searchFilterMode === 'all'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  All ({report.customerSearchInsights.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSearchFilterMode('unmatched')}
                  className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                    searchFilterMode === 'unmatched'
                      ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  No Match ({report.unmatchedSearchTermsCount})
                </button>
              </div>

              <div className="relative w-full sm:w-48">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQueryFilter}
                  onChange={(e) => setSearchQueryFilter(e.target.value)}
                  placeholder="Filter searches..."
                  className="w-full pl-8 pr-3 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            {filteredSearchInsights.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                {report.customerSearchInsights.length === 0
                  ? 'No customer storefront searches logged in this period yet.'
                  : 'No logged search queries match your filter.'}
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
                    <th className="py-2.5 px-4">Customer Search Query</th>
                    <th className="py-2.5 px-3">Catalog Matches</th>
                    <th className="py-2.5 px-3 w-48">Search Volume</th>
                    <th className="py-2.5 px-4 text-right">Last Searched</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredSearchInsights.slice(0, 15).map((item) => {
                    const volPct = Math.max(6, Math.round((item.count / maxSearchCount) * 100));
                    return (
                      <tr key={item.query} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-white">
                          "{item.query}"
                        </td>
                        <td className="py-2.5 px-3">
                          {item.hasCatalogMatch ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold font-mono">
                              {item.matchingProductsCount} {item.matchingProductsCount === 1 ? 'fabric' : 'fabrics'} matched
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] font-bold">
                              0 matches &middot; Missing Stock
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white w-9">
                              {item.count}x
                            </span>
                            <div className="flex-1 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  item.hasCatalogMatch ? 'bg-indigo-600 dark:bg-indigo-400' : 'bg-amber-500'
                                }`}
                                style={{ width: `${volPct}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {item.lastSearchedAt
                            ? new Date(item.lastSearchedAt).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Recent Visitor Sessions Log */}
      {report.recentSessions.length > 0 && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50/60 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 dark:text-white">
              Recent Visitor Sessions ({report.recentSessions.length})
            </span>
            {report.recentSessions.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllSessions(!showAllSessions)}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {showAllSessions ? 'Show Recent 6' : `View Recent ${Math.min(30, report.recentSessions.length)}`}
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
                  <th className="py-2 px-3.5">Visitor</th>
                  <th className="py-2 px-3">Started</th>
                  <th className="py-2 px-3 text-right">Time on Site</th>
                  <th className="py-2 px-3">Device</th>
                  <th className="py-2 px-3">Products Inspected</th>
                  <th className="py-2 px-3.5 text-right">Inquiries</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleSessions.map((s) => {
                  const shortVid = (s.visitorId || s.id).slice(-5).toUpperCase();
                  const viewedNames = (Object.values(s.productViews || {}) as StorefrontProductViewStat[])
                    .sort((a, b) => (b.views || 0) - (a.views || 0))
                    .map((pv) => pv.fabricName);

                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-3.5">
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">
                          Visitor #{shortVid}
                        </span>
                        <span className="text-[11px] text-slate-500 ml-1.5">
                          &middot; {s.isReturningVisitor ? 'Returning' : 'New'}
                          {s.isStaffPreview ? ' · Staff Preview' : ''}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {new Date(s.startedAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                        {formatDuration(s.durationSeconds)}
                      </td>
                      <td className="py-2 px-3 capitalize text-slate-600 dark:text-slate-300">
                        {s.deviceType}
                      </td>
                      <td className="py-2 px-3 text-slate-600 dark:text-slate-300 max-w-[260px] truncate">
                        {viewedNames.length > 0 ? (
                          <span>
                            {viewedNames.slice(0, 2).join(', ')}
                            {viewedNames.length > 2 ? ` +${viewedNames.length - 2} more` : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">Browsed catalog</span>
                        )}
                      </td>
                      <td className="py-2 px-3.5 text-right font-mono tabular-nums">
                        {s.totalInquiries > 0 ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                            <MessageSquare className="w-3 h-3" />
                            <span>{s.totalInquiries}</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
