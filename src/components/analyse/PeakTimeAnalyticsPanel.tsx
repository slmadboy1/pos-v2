import React, { useState } from 'react';
import { PeakTimeAnalyticsReport } from '../../utils/reportingAnalyticsUtils';
import { Clock, Calendar, Globe, TrendingUp, Flame, Sun, Moon, Sunset, Sunrise } from 'lucide-react';

interface PeakTimeAnalyticsPanelProps {
  peakReport: PeakTimeAnalyticsReport;
  currency: string;
}

export const PeakTimeAnalyticsPanel: React.FC<PeakTimeAnalyticsPanelProps> = ({
  peakReport,
  currency,
}) => {
  const [hourFocusMode, setHourFocusMode] = useState<'revenue' | 'bills' | 'web'>('revenue');

  const formatMoney = (n: number) =>
    (Number.isFinite(n) ? n : 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const maxHourRev = Math.max(1, ...peakReport.hourly24.map((h) => h.netRevenue));
  const maxHourBills = Math.max(1, ...peakReport.hourly24.map((h) => h.bills));
  const maxHourWeb = Math.max(
    1,
    ...peakReport.hourly24.map((h) => Math.max(h.webSessions, h.webProductViews))
  );
  const maxDayRev = Math.max(1, ...peakReport.dayOfWeekStats.map((d) => d.netRevenue));

  const daypartIcons: Record<string, React.ReactNode> = {
    morning: <Sunrise className="w-4 h-4 text-amber-600" />,
    afternoon: <Sun className="w-4 h-4 text-orange-600" />,
    evening: <Sunset className="w-4 h-4 text-indigo-600" />,
    late: <Moon className="w-4 h-4 text-slate-600" />,
  };

  return (
    <div className="space-y-6">
      {/* 1. Headline Peak Callouts */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Peak Store Sales Hour</span>
            <Clock className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1.5">
            {peakReport.peakSalesHour ? peakReport.peakSalesHour.label : 'No Sales'}
          </div>
          <div className="text-[11px] text-slate-600 mt-1 font-mono tabular-nums">
            {peakReport.peakSalesHour
              ? `${peakReport.peakSalesHour.bills} bills · ${currency}${formatMoney(
                  peakReport.peakSalesHour.netRevenue
                )}`
              : 'Record invoices to identify rush hours'}
          </div>
          {peakReport.quietestActiveSalesHour && (
            <div className="text-[11px] text-slate-500 mt-1 border-t border-slate-100 pt-1">
              Quietest active: <strong className="text-slate-700">{peakReport.quietestActiveSalesHour.label}</strong> (
              {peakReport.quietestActiveSalesHour.bills} bills)
            </div>
          )}
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Peak Sales Day of Week</span>
            <Calendar className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1.5">
            {peakReport.peakSalesDay ? peakReport.peakSalesDay.dayName : 'No Sales'}
          </div>
          <div className="text-[11px] text-emerald-700 font-bold mt-1 font-mono tabular-nums">
            {peakReport.peakSalesDay
              ? `${peakReport.peakSalesDay.revenueSharePercent.toFixed(1)}% weekly rev · ${currency}${formatMoney(
                  peakReport.peakSalesDay.netRevenue
                )}`
              : 'No daily breakdown yet'}
          </div>
          {peakReport.slowestActiveSalesDay && (
            <div className="text-[11px] text-slate-500 mt-1 border-t border-slate-100 pt-1">
              Slowest active day: <strong className="text-slate-700">{peakReport.slowestActiveSalesDay.dayName}</strong> (
              {peakReport.slowestActiveSalesDay.revenueSharePercent.toFixed(1)}%)
            </div>
          )}
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Peak Online Web Traffic</span>
            <Globe className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1.5">
            {peakReport.peakWebHour ? peakReport.peakWebHour.label : 'No Web Visits'}
          </div>
          <div className="text-[11px] text-blue-700 font-bold mt-1 font-mono tabular-nums">
            {peakReport.peakWebHour
              ? `${peakReport.peakWebHour.webSessions} visits · ${peakReport.peakWebHour.webProductViews} item views`
              : 'Storefront traffic tracks automatically'}
          </div>
          {peakReport.peakWebDay && (
            <div className="text-[11px] text-slate-500 mt-1 border-t border-slate-100 pt-1">
              Peak web day: <strong className="text-slate-700">{peakReport.peakWebDay.dayName}</strong> (
              {peakReport.peakWebDay.webSessions} visits)
            </div>
          )}
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Weekend vs Weekday Mix</span>
            <TrendingUp className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black font-mono tabular-nums text-slate-900 mt-1.5">
            {peakReport.weekendVsWeekday.weekendRevenueSharePercent.toFixed(1)}% Wknd
          </div>
          <div className="text-[11px] text-slate-600 mt-1 font-mono tabular-nums">
            Sat–Sun: {currency}
            {formatMoney(peakReport.weekendVsWeekday.weekendRevenue)} ({peakReport.weekendVsWeekday.weekendBills} bills)
          </div>
          <div className="text-[11px] text-slate-500 mt-1 border-t border-slate-100 pt-1 font-mono tabular-nums">
            Mon–Fri: {currency}
            {formatMoney(peakReport.weekendVsWeekday.weekdayRevenue)} ({peakReport.weekendVsWeekday.weekdayBills} bills)
          </div>
        </div>
      </div>

      {/* 2. 24-Hour Store Revenue & Online Traffic Curve */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <Flame className="w-4 h-4 text-orange-600" />
              <span>24-Hour In-Store Sales &amp; Website Visitor Curve</span>
            </h3>
            <p className="text-xs text-slate-500">
              Pinpoints hourly showroom rush hours vs online storefront browsing surges (hover bars for detail)
            </p>
          </div>
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs">
            {[
              { id: 'revenue', label: 'POS Revenue' },
              { id: 'bills', label: 'Invoice Volume' },
              { id: 'web', label: 'Web Visitors & Views' },
            ].map((m) => (
              <button
                key={m.id}
                onClick={() => setHourFocusMode(m.id as any)}
                className={`px-2.5 py-1 rounded-md font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  hourFocusMode === m.id
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto pb-2">
          <div className="min-w-[680px] h-52 flex items-end gap-1 pt-6 border-b border-slate-200">
            {peakReport.hourly24.map((h) => {
              const primaryPct =
                hourFocusMode === 'revenue'
                  ? (Math.max(0, h.netRevenue) / maxHourRev) * 100
                  : hourFocusMode === 'bills'
                  ? (h.bills / maxHourBills) * 100
                  : (h.webSessions / maxHourWeb) * 100;

              const webPct = (h.webSessions / maxHourWeb) * 100;
              const isPeakSale = peakReport.peakSalesHour?.hour === h.hour && h.bills > 0;
              const isPeakWeb = peakReport.peakWebHour?.hour === h.hour && h.webSessions > 0;

              return (
                <div
                  key={h.hour}
                  className="flex-1 flex flex-col items-center justify-end h-full group relative"
                  title={`${h.label}: ${h.bills} bills | ${currency}${h.netRevenue.toFixed(2)} | ${h.webSessions} web visits (${h.webProductViews} item views)`}
                >
                  <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute -top-6 bg-slate-900 text-white text-[10px] font-mono px-1.5 py-0.5 rounded whitespace-nowrap z-10 pointer-events-none">
                    {h.label}: {h.bills}b · {currency}
                    {Math.round(h.netRevenue)} · {h.webSessions}w
                  </div>
                  <div className="w-full flex items-end justify-center gap-0.5 h-40">
                    <div
                      className={`flex-1 rounded-t transition-all ${
                        hourFocusMode === 'web'
                          ? 'bg-blue-600'
                          : isPeakSale
                          ? 'bg-indigo-700'
                          : 'bg-indigo-500/85 hover:bg-indigo-600'
                      }`}
                      style={{ height: `${Math.max(primaryPct, primaryPct > 0 ? 5 : 2)}%` }}
                    />
                    {hourFocusMode !== 'web' && (
                      <div
                        className={`w-1.5 rounded-t ${
                          isPeakWeb ? 'bg-blue-600' : 'bg-blue-300/80'
                        }`}
                        style={{ height: `${Math.max(webPct, h.webSessions > 0 ? 5 : 0)}%` }}
                      />
                    )}
                  </div>
                  <span
                    className={`text-[9px] font-mono mt-1.5 whitespace-nowrap ${
                      isPeakSale || isPeakWeb ? 'font-black text-indigo-700' : 'text-slate-500'
                    }`}
                  >
                    {h.hour % 2 === 0 ? h.label.replace(' ', '') : ''}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-indigo-600 inline-block" /> In-Store POS Activity
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-blue-400 inline-block" /> Storefront Web Visits
            </span>
          </div>
          <span>Hover any hour column for exact bill count, revenue &amp; online visits</span>
        </div>
      </div>

      {/* 3. Daypart Breakdown & Peak Calendar Dates */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Daypart Sessions */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
          <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2">
            Shift / Daypart Performance Matrix
          </h3>
          <div className="space-y-3">
            {peakReport.dayparts.map((dp) => (
              <div
                key={dp.id}
                className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {daypartIcons[dp.id]}
                    <div>
                      <div className="text-xs font-bold text-slate-900">{dp.label}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{dp.windowLabel}</div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-sm font-black text-slate-900">
                      {currency}
                      {formatMoney(dp.netRevenue)}
                    </div>
                    <div className="text-[11px] font-bold text-indigo-700">
                      {dp.revenueSharePercent.toFixed(1)}% share · {dp.bills} bills
                    </div>
                  </div>
                </div>
                <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 rounded-full"
                    style={{ width: `${Math.min(100, Math.max(0, dp.revenueSharePercent))}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono tabular-nums">
                  <span>
                    Avg Bill: {currency}
                    {formatMoney(dp.avgTicket)}
                  </span>
                  <span>
                    Web Traffic: {dp.webSessions} visits · {dp.webProductViews} views
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Top Peak Calendar Dates */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Top Peak Calendar Dates</h3>
              <p className="text-[11px] text-slate-500">
                Highest single-day revenue &amp; storefront footfall spikes in range
              </p>
            </div>
            <span className="text-xs font-mono font-bold text-slate-600">
              Top {peakReport.peakCalendarDays.length} Days
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                <tr>
                  <th className="py-2.5 px-3">Date &amp; Day</th>
                  <th className="py-2.5 px-3 text-right">Bills</th>
                  <th className="py-2.5 px-3 text-right">Units</th>
                  <th className="py-2.5 px-3 text-right">Net Revenue</th>
                  <th className="py-2.5 px-3 text-right">Web Visits</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {peakReport.peakCalendarDays.map((d) => (
                  <tr key={d.dateKey} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-slate-900">{d.displayDate}</div>
                      <div className="text-[11px] text-slate-500">{d.dayName}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">{d.bills}</td>
                    <td className="py-2.5 px-3 text-right font-mono">{d.unitsSold.toFixed(1)}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                      {currency}
                      {formatMoney(d.netRevenue)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-blue-700">
                      {d.webSessions} ({d.webProductViews}v)
                    </td>
                  </tr>
                ))}
                {peakReport.peakCalendarDays.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      No dated activity found for current filter period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 4. Full 7-Day Week Comparison Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-slate-900 text-sm">
              Monday–Sunday Store Revenue &amp; Online Traffic Comparison
            </h3>
            <p className="text-xs text-slate-500">
              Plan cashier shifts, fresh stock drops, and weekend/midweek promotions using historical day rankings
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
              <tr>
                <th className="py-3 px-4">Day of Week</th>
                <th className="py-3 px-4 text-right">POS Bills</th>
                <th className="py-3 px-4 text-right">Units Cut</th>
                <th className="py-3 px-4 text-right">Net Revenue</th>
                <th className="py-3 px-4">Relative Volume</th>
                <th className="py-3 px-4 text-right">Gross Profit</th>
                <th className="py-3 px-4 text-right">Avg Ticket</th>
                <th className="py-3 px-4 text-right">Web Visits</th>
                <th className="py-3 px-4 text-right">Web Views</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {peakReport.dayOfWeekStats.map((d) => {
                const isBestDay = peakReport.peakSalesDay?.dayIndex === d.dayIndex && d.bills > 0;
                const isBestWeb = peakReport.peakWebDay?.dayIndex === d.dayIndex && d.webSessions > 0;
                const barWidth = d.netRevenue > 0 ? (d.netRevenue / maxDayRev) * 100 : 0;
                return (
                  <tr
                    key={d.dayIndex}
                    className={`hover:bg-slate-50 ${isBestDay ? 'bg-emerald-50/40' : ''}`}
                  >
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 flex items-center gap-2">
                        <span>{d.dayName}</span>
                        {d.isWeekend && (
                          <span className="text-[10px] font-semibold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                            Weekend
                          </span>
                        )}
                        {isBestDay && (
                          <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">
                            Peak Sales
                          </span>
                        )}
                        {isBestWeb && (
                          <span className="text-[10px] font-semibold text-blue-800 bg-blue-100 px-1.5 py-0.5 rounded">
                            Peak Web
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                      {d.bills}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {d.unitsSold.toFixed(1)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                      {currency}
                      {formatMoney(d.netRevenue)}
                    </td>
                    <td className="py-3 px-4 w-44">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              isBestDay ? 'bg-emerald-600' : 'bg-indigo-600'
                            }`}
                            style={{ width: `${Math.min(100, barWidth)}%` }}
                          />
                        </div>
                        <span className="text-[10px] font-mono text-slate-600 w-10 text-right">
                          {d.revenueSharePercent.toFixed(0)}%
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                      {currency}
                      {formatMoney(d.grossProfit)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {currency}
                      {formatMoney(d.avgTicket)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-blue-700">
                      {d.webSessions}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-700">
                      {d.webProductViews}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
