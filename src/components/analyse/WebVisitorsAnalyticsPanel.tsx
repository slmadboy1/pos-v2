import React, { useState } from 'react';
import {
  WebsiteAnalyticsReport,
  formatDuration,
} from '../../utils/websiteAnalyticsUtils';
import { PeakTimeAnalyticsReport } from '../../utils/reportingAnalyticsUtils';
import {
  Globe,
  Users,
  Eye,
  Clock,
  Search,
  Smartphone,
  Monitor,
  Tablet,
  MessageSquare,
  AlertCircle,
  CheckCircle2,
  TrendingUp,
} from 'lucide-react';

interface WebVisitorsAnalyticsPanelProps {
  webReport: WebsiteAnalyticsReport;
  peakReport: PeakTimeAnalyticsReport;
  staffPreviewExcludedCount: number;
  currency: string;
  deviceFilter: 'all' | 'mobile' | 'tablet' | 'desktop';
  onChangeDeviceFilter: (val: 'all' | 'mobile' | 'tablet' | 'desktop') => void;
  entryModeFilter: 'all' | 'landing_page' | 'embedded_tab';
  onChangeEntryModeFilter: (val: 'all' | 'landing_page' | 'embedded_tab') => void;
  includeStaffPreviews: boolean;
  onChangeIncludeStaffPreviews: (val: boolean) => void;
}

export const WebVisitorsAnalyticsPanel: React.FC<WebVisitorsAnalyticsPanelProps> = ({
  webReport,
  peakReport,
  staffPreviewExcludedCount,
  currency,
  deviceFilter,
  onChangeDeviceFilter,
  entryModeFilter,
  onChangeEntryModeFilter,
  includeStaffPreviews,
  onChangeIncludeStaffPreviews,
}) => {
  const [productViewTab, setProductViewTab] = useState<'most' | 'least' | 'unviewed'>('most');
  const [searchFilterTab, setSearchFilterTab] = useState<'all' | 'unmatched'>('all');

  const viewedProducts = webReport.productRankings.filter((p) => p.views > 0);
  const leastViewedProducts = [...viewedProducts].sort(
    (a, b) => a.views - b.views || a.durationSeconds - b.durationSeconds
  );

  const displayedProducts =
    productViewTab === 'most'
      ? viewedProducts.slice(0, 30)
      : productViewTab === 'least'
      ? leastViewedProducts.slice(0, 30)
      : webReport.zeroViewProducts.slice(0, 30);

  const displayedSearches =
    searchFilterTab === 'unmatched'
      ? webReport.customerSearchInsights.filter((s) => !s.hasCatalogMatch)
      : webReport.customerSearchInsights;

  const totalDevices = Math.max(1, webReport.deviceBreakdown.total);
  const mobilePct = (webReport.deviceBreakdown.mobile / totalDevices) * 100;
  const desktopPct = (webReport.deviceBreakdown.desktop / totalDevices) * 100;
  const tabletPct = (webReport.deviceBreakdown.tablet / totalDevices) * 100;

  const maxHourlyViews = Math.max(
    1,
    ...peakReport.hourly24.map((h) => h.webSessions)
  );

  return (
    <div className="space-y-6">
      {/* Contextual Storefront Analytics Controls */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-slate-600 uppercase text-[10px]">Device:</span>
            <select
              value={deviceFilter}
              onChange={(e) => onChangeDeviceFilter(e.target.value as any)}
              className="px-2.5 py-1 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
            >
              <option value="all">All Devices</option>
              <option value="mobile">Mobile</option>
              <option value="desktop">Desktop</option>
              <option value="tablet">Tablet</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="font-bold text-slate-600 uppercase text-[10px]">Entry Source:</span>
            <select
              value={entryModeFilter}
              onChange={(e) => onChangeEntryModeFilter(e.target.value as any)}
              className="px-2.5 py-1 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
            >
              <option value="all">All Entry Modes</option>
              <option value="landing_page">Public Landing Storefront</option>
              <option value="embedded_tab">Embedded Catalog Preview</option>
            </select>
          </div>

          <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700 select-none">
            <input
              type="checkbox"
              checked={includeStaffPreviews}
              onChange={(e) => onChangeIncludeStaffPreviews(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            <span>Include Staff Previews</span>
            {!includeStaffPreviews && staffPreviewExcludedCount > 0 && (
              <span className="text-[11px] font-mono text-slate-500">
                ({staffPreviewExcludedCount} filtered out)
              </span>
            )}
          </label>
        </div>

        <div className="text-[11px] font-mono text-slate-600">
          {webReport.totalSessions} Filtered Sessions · {webReport.uniqueVisitors} Unique Browsers
        </div>
      </div>

      {/* 1. Primary Storefront KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Total Web Visits</span>
            <Globe className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1.5">
            {webReport.totalSessions} Visits
          </div>
          <div className="text-[11px] text-slate-600 mt-1 flex items-center justify-between font-mono tabular-nums">
            <span>{webReport.uniqueVisitors} unique visitors</span>
            <span className="font-bold text-emerald-700">{webReport.returningRatePercent}% returning</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Avg Engagement &amp; Views</span>
            <Eye className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1.5">
            {webReport.totalProductViews} Views
          </div>
          <div className="text-[11px] text-slate-600 mt-1 flex items-center justify-between font-mono tabular-nums">
            <span>Avg time: {formatDuration(webReport.avgSessionDurationSec)}</span>
            <span className="font-bold text-indigo-700">{webReport.totalInquiries} inquiries</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Peak Storefront Timing</span>
            <Clock className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1.5">
            {peakReport.peakWebHour ? peakReport.peakWebHour.label : 'No Traffic'}
          </div>
          <div className="text-[11px] text-slate-600 mt-1 font-mono tabular-nums">
            {peakReport.peakWebDay
              ? `Top Day: ${peakReport.peakWebDay.dayName} (${peakReport.peakWebDay.webSessions} visits)`
              : 'Waiting for customer storefront sessions'}
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Search Demand &amp; Gaps</span>
            <Search className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1.5">
            {webReport.totalSearchEvents} Searches
          </div>
          <div className="text-[11px] mt-1 flex items-center justify-between font-mono tabular-nums">
            <span className="text-slate-600">{webReport.uniqueSearchTermsCount} unique terms</span>
            <span
              className={`font-bold ${
                webReport.unmatchedSearchTermsCount > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {webReport.unmatchedSearchTermsCount} unmatched gaps
            </span>
          </div>
        </div>
      </div>

      {/* 2. Hourly Online Rush + Device & Category Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">24-Hour Storefront Visitor Surge</h3>
              <p className="text-[11px] text-slate-500">
                When online shoppers browse your catalog most heavily (schedules WhatsApp blasts &amp; flash banners)
              </p>
            </div>
            {peakReport.peakWebHour && (
              <span className="text-xs font-mono font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg">
                Peak: {peakReport.peakWebHour.label}
              </span>
            )}
          </div>
          <div className="h-36 flex items-end gap-1 pt-4 border-b border-slate-200">
            {peakReport.hourly24.map((h) => {
              const pct = (h.webSessions / maxHourlyViews) * 100;
              const isPeak = peakReport.peakWebHour?.hour === h.hour && h.webSessions > 0;
              return (
                <div
                  key={h.hour}
                  className="flex-1 flex flex-col items-center justify-end h-full"
                  title={`${h.label}: ${h.webSessions} sessions · ${h.webProductViews} views · ${h.webInquiries} inquiries`}
                >
                  <div
                    className={`w-full rounded-t ${
                      isPeak ? 'bg-blue-700' : 'bg-blue-400/85 hover:bg-blue-600'
                    }`}
                    style={{ height: `${Math.max(pct, h.webSessions > 0 ? 8 : 2)}%` }}
                  />
                  <span className="text-[9px] font-mono text-slate-500 mt-1">
                    {h.hour % 3 === 0 ? h.label.replace(' ', '') : ''}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
          <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2">
            Device &amp; Category Affinity
          </h3>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                <Smartphone className="w-3.5 h-3.5 text-indigo-600" /> Mobile Shoppers
              </span>
              <span className="font-mono font-bold text-slate-900">
                {webReport.deviceBreakdown.mobile} ({mobilePct.toFixed(0)}%)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                <Monitor className="w-3.5 h-3.5 text-emerald-600" /> Desktop Browsers
              </span>
              <span className="font-mono font-bold text-slate-900">
                {webReport.deviceBreakdown.desktop} ({desktopPct.toFixed(0)}%)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                <Tablet className="w-3.5 h-3.5 text-amber-600" /> Tablet
              </span>
              <span className="font-mono font-bold text-slate-900">
                {webReport.deviceBreakdown.tablet} ({tabletPct.toFixed(0)}%)
              </span>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-3 space-y-2">
            <div className="text-[10px] font-bold text-slate-500 uppercase">Top Browsed Categories</div>
            {webReport.topCategories.slice(0, 5).map((cat) => (
              <div key={cat.category} className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800 truncate">{cat.category}</span>
                <span className="font-mono text-slate-600 shrink-0">
                  {cat.productViewsCount} views · {cat.sessionsCount}s
                </span>
              </div>
            ))}
            {webReport.topCategories.length === 0 && (
              <p className="text-xs text-slate-400">No category browsing captured yet.</p>
            )}
          </div>
        </div>
      </div>

      {/* 3. Most Viewed / Least Viewed / Unviewed Tabs + Customer Searches */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Product Engagement */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-indigo-600" />
              <span>Product Catalog Engagement</span>
            </h3>
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-[11px]">
              {[
                { id: 'most', label: 'Most Viewed' },
                { id: 'least', label: 'Least Viewed' },
                { id: 'unviewed', label: `Unviewed (${webReport.zeroViewProductsCount})` },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setProductViewTab(t.id as any)}
                  className={`px-2.5 py-1 rounded-md font-bold cursor-pointer whitespace-nowrap ${
                    productViewTab === t.id
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase sticky top-0">
                <tr>
                  <th className="py-2.5 px-3">Fabric / SKU</th>
                  <th className="py-2.5 px-3 text-right">Views</th>
                  <th className="py-2.5 px-3 text-right">View Time</th>
                  <th className="py-2.5 px-3 text-right">Inquiries</th>
                  <th className="py-2.5 px-3 text-right">Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedProducts.map((p) => (
                  <tr key={p.fabricId} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-slate-900">{p.fabricName}</div>
                      <div className="text-[11px] text-slate-500">
                        {p.fabricCode} · {p.category} · {currency}
                        {p.retailPrice.toFixed(0)}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                      {p.views}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                      {formatDuration(p.durationSeconds)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                      {p.inquiries}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                      {p.totalStock.toFixed(1)}
                    </td>
                  </tr>
                ))}
                {displayedProducts.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      No products in this engagement bucket yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Customer Searches & Unmatched Catalog Demand */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                <Search className="w-4 h-4 text-rose-600" />
                <span>Customer Website Searches</span>
              </h3>
              <p className="text-[11px] text-slate-500">
                What shoppers typed into search — highlights missing stock opportunities
              </p>
            </div>
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-[11px]">
              <button
                onClick={() => setSearchFilterTab('all')}
                className={`px-2.5 py-1 rounded-md font-bold cursor-pointer whitespace-nowrap ${
                  searchFilterTab === 'all'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({webReport.uniqueSearchTermsCount})
              </button>
              <button
                onClick={() => setSearchFilterTab('unmatched')}
                className={`px-2.5 py-1 rounded-md font-bold cursor-pointer whitespace-nowrap ${
                  searchFilterTab === 'unmatched'
                    ? 'bg-white text-rose-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Demand Gaps ({webReport.unmatchedSearchTermsCount})
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase sticky top-0">
                <tr>
                  <th className="py-2.5 px-3">Search Query</th>
                  <th className="py-2.5 px-3 text-right">Searches</th>
                  <th className="py-2.5 px-3 text-right">Catalog Matches</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedSearches.map((s) => (
                  <tr key={s.query} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-bold text-slate-900">"{s.query}"</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                      {s.count}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                      {s.matchingProductsCount} SKUs
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      {s.hasCatalogMatch ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Available
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700">
                          <AlertCircle className="w-3.5 h-3.5" /> Unmatched Gap
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                {displayedSearches.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      {searchFilterTab === 'unmatched'
                        ? 'Zero unmatched search gaps found — your catalog matches customer queries.'
                        : 'No storefront search queries recorded in this date/device scope.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 4. Recent Storefront Visitor Sessions Log */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-600" />
            <span>Recent Visitor Sessions Stream</span>
          </h3>
          <span className="text-xs font-mono text-slate-500">
            Showing latest {Math.min(20, webReport.recentSessions.length)} of {webReport.recentSessions.length}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
              <tr>
                <th className="py-2.5 px-3">Started</th>
                <th className="py-2.5 px-3">Visitor / Type</th>
                <th className="py-2.5 px-3">Device / Entry</th>
                <th className="py-2.5 px-3 text-right">Duration</th>
                <th className="py-2.5 px-3 text-right">Views</th>
                <th className="py-2.5 px-3 text-right">Inquiries</th>
                <th className="py-2.5 px-3">Searches &amp; Categories</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {webReport.recentSessions.slice(0, 20).map((ses) => (
                <tr key={ses.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                    {new Date(ses.startedAt).toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-mono font-bold text-slate-800">
                      {ses.visitorId ? ses.visitorId.slice(0, 14) : ses.id.slice(0, 12)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {ses.isStaffPreview
                        ? 'Staff Preview'
                        : ses.isReturningVisitor
                        ? 'Returning Visitor'
                        : 'New Visitor'}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-[11px]">
                    <span className="capitalize font-semibold text-slate-800">{ses.deviceType}</span>
                    <span className="text-slate-400"> · </span>
                    <span className="text-slate-600">
                      {ses.entryMode === 'landing_page' ? 'Public Web' : 'Embedded'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                    {formatDuration(ses.durationSeconds)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                    {ses.totalProductViews}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                    {ses.totalInquiries}
                  </td>
                  <td className="py-2.5 px-3 text-[11px] text-slate-600">
                    {(ses.searchQueries || []).length > 0 && (
                      <div className="font-semibold text-slate-800">
                        Searches: {(ses.searchQueries || []).slice(0, 3).join(', ')}
                      </div>
                    )}
                    {(ses.categoriesBrowsed || []).length > 0 && (
                      <div className="text-slate-500">
                        Categories: {(ses.categoriesBrowsed || []).slice(0, 3).join(', ')}
                      </div>
                    )}
                    {!(ses.searchQueries || []).length && !(ses.categoriesBrowsed || []).length && (
                      <span className="text-slate-400">General catalog browsing</span>
                    )}
                  </td>
                </tr>
              ))}
              {webReport.recentSessions.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No storefront visitor sessions match the active filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
