import React from 'react';
import { OperationalPulseSummary } from '../../utils/reportingAnalyticsUtils';
import {
  Briefcase,
  Scissors,
  FileCheck2,
  ArrowLeftRight,
  Clock,
  Truck,
  Layers,
  MessageSquare,
  RotateCcw,
} from 'lucide-react';

interface OperationsPulsePanelProps {
  pulse: OperationalPulseSummary;
  currency: string;
}

export const OperationsPulsePanel: React.FC<OperationsPulsePanelProps> = ({
  pulse,
  currency,
}) => {
  const fmt = (n: number) =>
    (Number.isFinite(n) ? n : 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  return (
    <div className="space-y-6">
      {/* Row 1: Primary Operational Pillars */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Wholesale B2B Orders</span>
            <Briefcase className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black font-mono tabular-nums text-slate-900">
            {currency}
            {fmt(pulse.wholesale.totalValue)}
          </div>
          <div className="text-[11px] text-slate-600 flex justify-between font-mono tabular-nums">
            <span>{pulse.wholesale.orderCount} orders ({pulse.wholesale.totalMetersOrRolls.toFixed(0)}u)</span>
            <span className="font-bold text-amber-700">{pulse.wholesale.activePipelineCount} active</span>
          </div>
          <div className="text-[11px] text-rose-700 font-bold border-t border-slate-100 pt-1 font-mono tabular-nums">
            Balance Due: {currency}
            {fmt(pulse.wholesale.outstandingBalance)}
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Custom Tailoring Queue</span>
            <Scissors className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black font-mono tabular-nums text-slate-900">
            {currency}
            {fmt(pulse.tailoring.totalValue)}
          </div>
          <div className="text-[11px] text-slate-600 flex justify-between font-mono tabular-nums">
            <span>{pulse.tailoring.activeWorkshopCount} in stitching · {pulse.tailoring.readyCount} ready</span>
            <span className={pulse.tailoring.overdueCount > 0 ? 'font-bold text-rose-700' : 'text-slate-500'}>
              {pulse.tailoring.overdueCount} overdue
            </span>
          </div>
          <div className="text-[11px] text-amber-800 font-bold border-t border-slate-100 pt-1 font-mono tabular-nums">
            Balance Receivable: {currency}
            {fmt(pulse.tailoring.balanceDue)}
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Cheques &amp; Hand Float</span>
            <FileCheck2 className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-black font-mono tabular-nums text-slate-900">
            {currency}
            {fmt(pulse.cheques.receivedPendingValue + pulse.handExchanges.givenPendingBalance)}
          </div>
          <div className="text-[11px] text-slate-600 flex justify-between font-mono tabular-nums">
            <span>{pulse.cheques.receivedPendingCount} Rx / {pulse.cheques.issuedPendingCount} Issued pend</span>
            <span className={pulse.cheques.bouncedCount > 0 ? 'font-bold text-rose-700' : 'text-emerald-700'}>
              {pulse.cheques.bouncedCount} bounced
            </span>
          </div>
          <div className="text-[11px] text-slate-600 border-t border-slate-100 pt-1 font-mono tabular-nums">
            Hand net: {pulse.handExchanges.netHandPosition >= 0 ? '+' : '-'}
            {currency}
            {fmt(Math.abs(pulse.handExchanges.netHandPosition))} ({pulse.handExchanges.openCount} open)
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>POS Shifts &amp; Cash Variance</span>
            <Clock className="w-4 h-4 text-rose-600" />
          </div>
          <div
            className={`text-2xl font-black font-mono tabular-nums ${
              pulse.shifts.totalCashDiscrepancy < -0.01 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {pulse.shifts.totalCashDiscrepancy >= 0 ? '+' : '-'}
            {currency}
            {fmt(Math.abs(pulse.shifts.totalCashDiscrepancy))}
          </div>
          <div className="text-[11px] text-slate-600 flex justify-between font-mono tabular-nums">
            <span>{pulse.shifts.totalShifts} shifts ({pulse.shifts.openShiftsCount} open)</span>
            <span className="font-bold text-rose-700">{pulse.shifts.shortageShiftsCount} shortages</span>
          </div>
          <div className="text-[11px] text-slate-600 border-t border-slate-100 pt-1 font-mono tabular-nums">
            Open float alerts: <strong>{pulse.shifts.unresolvedFloatAlertsCount}</strong> ({currency}
            {fmt(pulse.shifts.floatDiscrepancyTotal)})
          </div>
        </div>
      </div>

      {/* Row 2: Transfers, Remnants, Storefront Chats, Returns Retention */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Inter-Branch Transfers</span>
            <Truck className="w-4 h-4 text-slate-600" />
          </div>
          <div className="text-xl font-black font-mono tabular-nums text-slate-900">
            {pulse.transfers.totalTransfersCount} STNs
          </div>
          <div className="text-[11px] text-slate-600 font-mono tabular-nums">
            {pulse.transfers.inTransitCount} in-transit · {pulse.transfers.receivedCount} confirmed
          </div>
          <div className="text-[11px] text-slate-500 border-t border-slate-100 pt-1 font-mono tabular-nums">
            {pulse.transfers.totalTransferredMeters.toFixed(1)}m moved · {pulse.transfers.discrepancyTransfersCount} variances
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Cut Remnants Recovery</span>
            <Layers className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-xl font-black font-mono tabular-nums text-emerald-700">
            {currency}
            {fmt(pulse.remnants.soldRecoveredValue)}
          </div>
          <div className="text-[11px] text-slate-600 font-mono tabular-nums">
            {pulse.remnants.soldCount} sold pieces · {pulse.remnants.availableCount} available
          </div>
          <div className="text-[11px] text-slate-500 border-t border-slate-100 pt-1 font-mono tabular-nums">
            Unsold pool: {pulse.remnants.availableLengthMeters.toFixed(1)}m ({currency}
            {fmt(pulse.remnants.availableValue)})
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Storefront Live Chats</span>
            <MessageSquare className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-xl font-black font-mono tabular-nums text-slate-900">
            {pulse.chats.responseRatePercent.toFixed(0)}% Reply Rate
          </div>
          <div className="text-[11px] text-slate-600 font-mono tabular-nums">
            {pulse.chats.totalCount} total threads · {pulse.chats.repliedCount} replied
          </div>
          <div className="text-[11px] text-amber-700 font-bold border-t border-slate-100 pt-1 font-mono tabular-nums">
            {pulse.chats.pendingCashierCount} awaiting cashier · {pulse.chats.resolvedCount} resolved
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
            <span>Returns &amp; Exchange Retention</span>
            <RotateCcw className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-xl font-black font-mono tabular-nums text-slate-900">
            {pulse.returnsSummary.exchangeConversionPercent.toFixed(1)}% Retained
          </div>
          <div className="text-[11px] text-slate-600 font-mono tabular-nums">
            {pulse.returnsSummary.exchangeCount} exchanges vs {pulse.returnsSummary.cashRefundCount} cash refunds
          </div>
          <div className="text-[11px] text-rose-700 font-bold border-t border-slate-100 pt-1 font-mono tabular-nums">
            Net Refund Outflow: {currency}
            {fmt(pulse.returnsSummary.netOutflow)}
          </div>
        </div>
      </div>

      {/* Row 3: Tailoring Breakdown + Return Reasons */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <Scissors className="w-4 h-4 text-emerald-600" />
              <span>Tailoring Demand by Garment Type</span>
            </h3>
            <span className="text-xs font-mono font-bold text-slate-600">
              {pulse.tailoring.orderCount} Orders
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                <tr>
                  <th className="py-2.5 px-4">Garment Category</th>
                  <th className="py-2.5 px-4 text-right">Jobs</th>
                  <th className="py-2.5 px-4 text-right">Total Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pulse.tailoring.byGarmentType.map((g) => (
                  <tr key={g.garmentType} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-bold text-slate-900">{g.garmentType}</td>
                    <td className="py-2.5 px-4 text-right font-mono">{g.count}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900">
                      {currency}
                      {fmt(g.totalAmount)}
                    </td>
                  </tr>
                ))}
                {pulse.tailoring.byGarmentType.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-500">
                      No tailoring job-work orders in the selected scope.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-rose-600" />
              <span>Top Return &amp; Exchange Reasons</span>
            </h3>
            <span className="text-xs font-mono font-bold text-slate-600">
              {pulse.returnsSummary.crossBranchCount} Cross-Branch
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                <tr>
                  <th className="py-2.5 px-4">Reason / Resolution Note</th>
                  <th className="py-2.5 px-4 text-right">Cases</th>
                  <th className="py-2.5 px-4 text-right">Returned Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pulse.returnsSummary.topReasons.map((r) => (
                  <tr key={r.reason} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{r.reason}</td>
                    <td className="py-2.5 px-4 text-right font-mono">{r.count}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold text-rose-700">
                      {currency}
                      {fmt(r.value)}
                    </td>
                  </tr>
                ))}
                {pulse.returnsSummary.topReasons.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-500">
                      Zero return/exchange transactions recorded in selected filter period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
