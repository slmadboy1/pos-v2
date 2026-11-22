import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { DayClosingZReport } from '../../types';
import { requestPrintPreview } from '../../utils/printReceipt';
import { generateZReportHtml } from '../../utils/printDocumentGenerators';
import {
  FileSpreadsheet,
  Plus,
  Search,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Calendar,
  DollarSign,
  Layers,
  Building2,
  ShieldCheck,
  CreditCard,
  Banknote,
  QrCode,
  Clock,
} from 'lucide-react';

export const DayClosingManager: React.FC = () => {
  const {
    dayClosingReports,
    dayClosingZReports,
    createDayClosingZReport,
    sales,
    orders,
    returns,
    cashTransactions,
    shifts,
    getSuggestedOpeningFloat,
    currentLocation,
    currentUser,
    storeSettings,
    checkModuleFeature,
    navigationTarget,
    clearNavigationTarget,
  } = useApp();

  const canSubmitZReport = checkModuleFeature('day_closing', 'submit_zreport');
  const reportsList = dayClosingZReports || dayClosingReports || [];

  const [isGenerateModalOpen, setIsGenerateModalOpen] = useState(false);
  const [selectedZReportForPrint, setSelectedZReportForPrint] = useState<DayClosingZReport | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [reportSearch, setReportSearch] = useState('');

  useEffect(() => {
    if (navigationTarget?.tab === 'day_closing') {
      const token = (navigationTarget.billNumber || navigationTarget.filter || '').trim();
      if (token) {
        setReportSearch(token);
      }
      clearNavigationTarget();
    }
  }, [navigationTarget, clearNavigationTarget]);

  const filteredReportsList = useMemo(() => {
    const q = reportSearch.toLowerCase().trim();
    if (!q) return reportsList;
    return reportsList.filter(
      (rep) =>
        (rep.reportNumber || '').toLowerCase().includes(q) ||
        (rep.cashierName || '').toLowerCase().includes(q) ||
        (rep.date || rep.closedDate || '').toLowerCase().includes(q) ||
        (rep.varianceReason || '').toLowerCase().includes(q)
    );
  }, [reportsList, reportSearch]);

  // Denominations for drawer count
  const [denominations, setDenominations] = useState<{ [key: string]: number }>({
    5000: 0,
    2000: 0,
    1000: 0,
    500: 0,
    200: 0,
    100: 0,
    50: 0,
    20: 0,
    10: 0,
    5: 0,
    coins: 0,
  });

  // Compute today's orders for current location (using both UTC YYYY-MM-DD and local calendar date)
  const todayStr = new Date().toISOString().slice(0, 10);
  const localTodayStr = new Date().toLocaleDateString();
  const isTodayRecord = (dateVal?: string) => {
    if (!dateVal) return false;
    if (dateVal.startsWith(todayStr)) return true;
    const parsed = new Date(dateVal);
    return !Number.isNaN(parsed.getTime()) && parsed.toLocaleDateString() === localTodayStr;
  };

  // Today's open or completed shifts to determine morning opening float
  const todaysShifts = useMemo(() => {
    return (shifts || []).filter(
      (s) => s.locationId === currentLocation.id && isTodayRecord(s.startTime)
    );
  }, [shifts, currentLocation.id, todayStr, localTodayStr]);

  const defaultOpeningFloat = useMemo(() => {
    if (todaysShifts.length > 0) {
      return todaysShifts[0].openingFloat || 0;
    }
    const sug = getSuggestedOpeningFloat(currentLocation.id);
    return sug > 0 ? sug : 0;
  }, [todaysShifts, getSuggestedOpeningFloat, currentLocation.id]);

  const [openingCash, setOpeningCash] = useState(defaultOpeningFloat);
  const [varianceReason, setVarianceReason] = useState('');
  const [managerSignoff, setManagerSignoff] = useState(currentUser?.name || '');

  // Blind Count Settings & Mode
  const isBlindCountConfigured = storeSettings.featureModules?.enableBlindCashCount !== false;
  const [isCountRevealed, setIsCountRevealed] = useState(false);

  // Keep opening float synced if today's shifts load
  React.useEffect(() => {
    if (todaysShifts.length > 0 && todaysShifts[0].openingFloat) {
      setOpeningCash(todaysShifts[0].openingFloat);
    }
  }, [todaysShifts]);

  const todaysOrders = useMemo(() => {
    const list = (sales && sales.length > 0) ? sales : (orders || []);
    return list.filter((o: any) => {
      if (o.locationId !== currentLocation.id) return false;
      return isTodayRecord(o.createdAt || o.date);
    });
  }, [sales, orders, currentLocation.id, todayStr, localTodayStr]);

  const salesBreakdown = useMemo(() => {
    let totalCash = 0;
    let totalCard = 0;
    let totalUpi = 0;
    let totalCredit = 0;
    let totalCheque = 0;
    let totalDiscounts = 0;

    todaysOrders.forEach((o: any) => {
      // Payment details if split or single
      if (o.payments) {
        const c = Number(o.payments.cash) || 0;
        if (c > 0) totalCash += c; // Positive cash sales collected
        totalCard += Math.max(0, Number(o.payments.card) || 0);
        totalUpi += Math.max(0, Number(o.payments.upiOnline) || 0);
        totalCredit += Math.max(0, Number(o.payments.creditHandExchange) || 0);
        totalCheque += Math.max(0, Number(o.payments.cheque) || 0);
      } else {
        const amt = Number(o.total || o.grandTotal) || 0;
        if (amt > 0) {
          if (o.paymentMethod === 'cash') totalCash += amt;
          else if (o.paymentMethod === 'card') totalCard += amt;
          else if (o.paymentMethod === 'upi') totalUpi += amt;
          else if (o.paymentMethod === 'credit') totalCredit += amt;
          else if (o.paymentMethod === 'cheque') totalCheque += amt;
          else totalCash += amt;
        }
      }

      totalDiscounts += (o.discountTotal || 0) + (o.loyaltyDiscount || 0);
    });

    const totalGross = totalCash + totalCard + totalUpi + totalCredit + totalCheque;
    return {
      totalCash: parseFloat(totalCash.toFixed(2)),
      totalCard: parseFloat(totalCard.toFixed(2)),
      totalUpi: parseFloat(totalUpi.toFixed(2)),
      totalCredit: parseFloat(totalCredit.toFixed(2)),
      totalCheque: parseFloat(totalCheque.toFixed(2)),
      totalGross: parseFloat(totalGross.toFixed(2)),
      totalDiscounts: parseFloat(totalDiscounts.toFixed(2)),
    };
  }, [todaysOrders]);

  // Today's returns/refunds for this location
  const todaysRefunds = useMemo(() => {
    const retList = (returns || []).filter(
      (r: any) => r.locationId === currentLocation.id && isTodayRecord(r.date)
    );
    let sum = 0;
    retList.forEach((r: any) => {
      if (r.settlementMethod === 'store_credit' || r.settlementMethod === 'credit_adjustment') {
        return;
      }
      if (r.type === 'cash_refund') {
        sum += Math.max(0, (r.totalRefundValue || 0) - (r.creditAdjustedAmount || 0));
      } else if (r.type === 'exchange' && (r.differenceAmount || 0) < 0) {
        sum += Math.abs(r.differenceAmount);
      }
    });

    // Also include any sales where cash was negative (direct POS return deductions)
    todaysOrders.forEach((o: any) => {
      if (o.payments?.cash && o.payments.cash < 0) {
        sum += Math.abs(o.payments.cash);
      }
    });

    return parseFloat(sum.toFixed(2));
  }, [returns, currentLocation.id, todayStr, localTodayStr, todaysOrders]);

  // Today's petty cash & operating expenses (type cash_out, not category sale)
  const todaysCashExpenses = useMemo(() => {
    const list = (cashTransactions || []).filter(
      (t: any) =>
        t.locationId === currentLocation.id &&
        t.type === 'cash_out' &&
        t.category !== 'sale' &&
        isTodayRecord(t.date)
    );
    const sum = list.reduce((acc: number, t: any) => acc + (t.amount || 0), 0);
    return parseFloat(sum.toFixed(2));
  }, [cashTransactions, currentLocation.id, todayStr, localTodayStr]);

  // Today's non-sale cash in receipts
  const todaysOtherCashIn = useMemo(() => {
    const list = (cashTransactions || []).filter(
      (t: any) =>
        t.locationId === currentLocation.id &&
        t.type === 'cash_in' &&
        t.category !== 'sale' &&
        isTodayRecord(t.date)
    );
    const sum = list.reduce((acc: number, t: any) => acc + (t.amount || 0), 0);
    return parseFloat(sum.toFixed(2));
  }, [cashTransactions, currentLocation.id, todayStr, localTodayStr]);

  // Counted cash from denominations
  const totalCountedCash = useMemo(() => {
    return (
      (denominations[5000] || 0) * 5000 +
      (denominations[2000] || 0) * 2000 +
      (denominations[1000] || 0) * 1000 +
      (denominations[500] || 0) * 500 +
      (denominations[200] || 0) * 200 +
      (denominations[100] || 0) * 100 +
      (denominations[50] || 0) * 50 +
      (denominations[20] || 0) * 20 +
      (denominations[10] || 0) * 10 +
      (denominations[5] || 0) * 5 +
      (denominations['coins'] || 0)
    );
  }, [denominations]);

  // Accurate Expected Cash formula matching POS Shift logic:
  // openingFloat + recordedCashSales + otherCashIn - cashRefunds - cashExpenses
  const expectedCashInDrawer = parseFloat(
    (openingCash + salesBreakdown.totalCash + todaysOtherCashIn - todaysRefunds - todaysCashExpenses).toFixed(2)
  );
  const cashVariance = parseFloat((totalCountedCash - expectedCashInDrawer).toFixed(2));

  const handleGenerateSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const taxCollected = parseFloat(
      todaysOrders.reduce((acc: number, o: any) => acc + (Number(o.taxTotal) || 0), 0).toFixed(2)
    );
    const itemsSoldCount = todaysOrders.reduce(
      (acc: number, o: any) => acc + (Array.isArray(o.items) ? o.items.length : 0),
      0
    );
    const netSales = parseFloat(Math.max(0, salesBreakdown.totalGross - salesBreakdown.totalDiscounts - todaysRefunds).toFixed(2));
    const reportStatus: 'balanced' | 'surplus' | 'shortage' =
      Math.abs(cashVariance) < 0.01 ? 'balanced' : cashVariance > 0 ? 'surplus' : 'shortage';

    const report = createDayClosingZReport({
      locationId: currentLocation.id,
      locationName: currentLocation.name,
      cashierUserId: currentUser.id,
      cashierName: currentUser.name,
      shift: 'evening',
      managerName: managerSignoff || currentUser.name || 'Store Manager',
      grossSales: salesBreakdown.totalGross,
      netSales,
      taxCollected,
      discountGiven: salesBreakdown.totalDiscounts,
      billsCount: todaysOrders.length,
      itemsSoldCount,
      cashSalesExpected: salesBreakdown.totalCash,
      cardSalesTotal: salesBreakdown.totalCard,
      upiSalesTotal: salesBreakdown.totalUpi,
      chequeSalesTotal: salesBreakdown.totalCheque,
      creditUdharSalesTotal: salesBreakdown.totalCredit,
      openingFloat: openingCash,
      cashInExpenses: todaysCashExpenses,
      actualCountedCash: totalCountedCash,
      varianceAmount: cashVariance,
      status: reportStatus,
      isSignedOff: Boolean(managerSignoff?.trim()),
      openingCashFloat: openingCash,
      totalCashSales: salesBreakdown.totalCash,
      totalCardSales: salesBreakdown.totalCard,
      totalUpiSales: salesBreakdown.totalUpi,
      totalCreditSales: salesBreakdown.totalCredit,
      totalChequeSales: salesBreakdown.totalCheque,
      totalGrossSales: salesBreakdown.totalGross,
      totalDiscountsGiven: salesBreakdown.totalDiscounts,
      totalRefundsAmount: todaysRefunds,
      totalInvoicesCount: todaysOrders.length,
      expectedCashInDrawer,
      countedPhysicalCash: totalCountedCash,
      cashVariance,
      varianceReason: cashVariance !== 0 ? varianceReason : undefined,
      denominationBreakdown: denominations,
      notes: `End of day closure for ${currentLocation.name}. Expenses: ${storeSettings.currencySymbol}${todaysCashExpenses}, Refunds: ${storeSettings.currencySymbol}${todaysRefunds}`,
    });

    setIsGenerateModalOpen(false);
    setActionSuccess(`Z-Report ${report.reportNumber} generated and archived successfully!`);
    setTimeout(() => setActionSuccess(null), 5000);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2 text-indigo-600 font-semibold text-xs tracking-wider uppercase">
            <FileSpreadsheet className="w-4 h-4" />
            <span>Audit & Cashier Reconciliation</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">
            Day-End Cashier Handover & Z-Reports
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Audit register drawer cash against sales, record currency denominations, audit variances, and archive manager signoffs.
          </p>
        </div>

        {canSubmitZReport && (
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                setIsCountRevealed(!isBlindCountConfigured);
                setIsGenerateModalOpen(true);
              }}
              className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-medium text-sm transition-all shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Generate Today's Z-Report</span>
            </button>
          </div>
        )}
      </div>

      {actionSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-3 text-emerald-800 text-sm animate-fade-in">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* Today's Live Counter Preview */}
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-400" />
            <h2 className="text-sm font-bold text-slate-800">
              Live Register Sales for Today ({todayStr}) — {currentLocation.name}
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500">{todaysOrders.length} Completed Invoices</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="p-3 bg-emerald-50 border border-emerald-100 rounded-lg">
            <div className="text-[10px] font-semibold uppercase text-emerald-700 flex items-center gap-1">
              <Banknote className="w-3 h-3" /> Cash Sales
            </div>
            <div className="text-lg font-bold text-emerald-800 mt-1">
              {storeSettings.currencySymbol}{(salesBreakdown.totalCash ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </div>
          </div>

          <div className="p-3 bg-indigo-50 border border-indigo-100 rounded-lg">
            <div className="text-[10px] font-semibold uppercase text-indigo-700 flex items-center gap-1">
              <QrCode className="w-3 h-3" /> Digital / QR
            </div>
            <div className="text-lg font-bold text-indigo-800 mt-1">
              {storeSettings.currencySymbol}{(salesBreakdown.totalUpi ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </div>
          </div>

          <div className="p-3 bg-blue-50 border border-blue-100 rounded-lg">
            <div className="text-[10px] font-semibold uppercase text-blue-700 flex items-center gap-1">
              <CreditCard className="w-3 h-3" /> Card
            </div>
            <div className="text-lg font-bold text-blue-800 mt-1">
              {storeSettings.currencySymbol}{(salesBreakdown.totalCard ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </div>
          </div>

          <div className="p-3 bg-amber-50 border border-amber-100 rounded-lg">
            <div className="text-[10px] font-semibold uppercase text-amber-700 flex items-center gap-1">
              <DollarSign className="w-3 h-3" /> Credit Sales
            </div>
            <div className="text-lg font-bold text-amber-800 mt-1">
              {storeSettings.currencySymbol}{(salesBreakdown.totalCredit ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </div>
          </div>

          <div className="p-3 bg-slate-100 border border-slate-200 rounded-lg">
            <div className="text-[10px] font-semibold uppercase text-slate-700">Total Gross Turnover</div>
            <div className="text-lg font-bold text-slate-900 mt-1">
              {storeSettings.currencySymbol}{(salesBreakdown.totalGross ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </div>
          </div>
        </div>
      </div>

      {/* Historical Z-Reports Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <h3 className="font-bold text-slate-800 text-sm">Archived Z-Reports</h3>
            <span className="text-xs text-slate-400 font-mono">
              {filteredReportsList.length}{reportSearch.trim() ? ` / ${reportsList.length}` : ''} reports
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={reportSearch}
                onChange={(e) => setReportSearch(e.target.value)}
                placeholder="Filter by report #, cashier, date..."
                className="pl-8 pr-3 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            {reportSearch.trim() && (
              <button
                type="button"
                onClick={() => setReportSearch('')}
                className="px-2 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded border border-indigo-200"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50 text-slate-700 text-xs font-semibold uppercase tracking-wider border-b border-slate-200">
              <tr>
                <th className="px-5 py-3.5">Report #</th>
                <th className="px-5 py-3.5">Date & Time</th>
                <th className="px-5 py-3.5">Cashier</th>
                <th className="px-5 py-3.5 text-right">Bills</th>
                <th className="px-5 py-3.5 text-right">Gross Sales</th>
                <th className="px-5 py-3.5 text-right">Expected Drawer</th>
                <th className="px-5 py-3.5 text-right">Physical Cash</th>
                <th className="px-5 py-3.5 text-center">Variance</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredReportsList.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-12 text-slate-400">
                    {reportSearch.trim()
                      ? `No Z-Reports matching "${reportSearch}".`
                      : `No Z-Reports generated yet. Click "Generate Today's Z-Report" to close the shift.`}
                  </td>
                </tr>
              ) : (
                filteredReportsList.map((rep) => {
                  const gross = rep.totalGrossSales ?? rep.grossSales ?? 0;
                  const expDrawer = rep.expectedCashInDrawer ?? 0;
                  const countedCash = rep.countedPhysicalCash ?? rep.actualCountedCash ?? 0;
                  const variance = rep.cashVariance ?? rep.varianceAmount ?? (countedCash - expDrawer);
                  const bills = rep.totalInvoicesCount ?? rep.billsCount ?? 0;
                  const repDate = rep.date || rep.closedDate || 'Today';
                  const repTime = rep.timestamp ? rep.timestamp.slice(11, 16) : (rep.closedTime ? rep.closedTime.slice(0, 5) : '');

                  return (
                    <tr key={rep.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5 font-mono text-xs font-bold text-indigo-700">
                        {rep.reportNumber}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500">
                        <div>{repDate}</div>
                        {repTime && <div className="text-[10px] text-slate-400 font-mono">{repTime}</div>}
                      </td>
                      <td className="px-5 py-3.5 font-medium text-slate-800">{rep.cashierName}</td>
                      <td className="px-5 py-3.5 text-right font-mono">{bills}</td>
                      <td className="px-5 py-3.5 text-right font-bold text-slate-900 font-mono">
                        {storeSettings.currencySymbol}{gross.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-5 py-3.5 text-right text-slate-500 font-mono">
                        {storeSettings.currencySymbol}{expDrawer.toFixed(2)}
                      </td>
                      <td className="px-5 py-3.5 text-right font-semibold text-emerald-700 font-mono">
                        {storeSettings.currencySymbol}{countedCash.toFixed(2)}
                      </td>
                      <td className="px-5 py-3.5 text-center">
                        {variance === 0 ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Balanced (0.00)
                          </span>
                        ) : variance > 0 ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            +{storeSettings.currencySymbol}{variance.toFixed(2)} Excess
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            -{storeSettings.currencySymbol}{Math.abs(variance).toFixed(2)} Short
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          onClick={() => setSelectedZReportForPrint(rep)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-md text-xs font-medium"
                        >
                          <Printer className="w-3.5 h-3.5 text-slate-400" />
                          <span>Print Slip</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Generate Z-Report Modal */}
      {isGenerateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-100 space-y-4 max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between border-b pb-3 shrink-0">
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-indigo-600" />
                <span>Perform Day-End Register Closing & Z-Report</span>
              </h3>
              <button
                onClick={() => setIsGenerateModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleGenerateSubmit} className="space-y-4 overflow-y-auto flex-1 pr-1">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Morning Opening Cash Float ({storeSettings.currencySymbol})
                  </label>
                  <input
                    type="number"
                    value={openingCash}
                    onChange={(e) => setOpeningCash(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-bold"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Manager Sign-off Name
                  </label>
                  <input
                    type="text"
                    value={managerSignoff}
                    onChange={(e) => setManagerSignoff(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    required
                  />
                </div>
              </div>

              {/* Denomination Counter Box */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-bold text-slate-800 uppercase">
                    Currency Denomination Counter
                  </label>
                  <span className="text-xs font-bold text-emerald-700">
                    Total Counted: {storeSettings.currencySymbol}{totalCountedCash.toFixed(2)}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                  {[5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5].map((denom) => (
                    <div key={denom} className="bg-white p-2 border rounded-lg">
                      <div className="text-[10px] text-slate-400 uppercase font-semibold">{storeSettings.currencySymbol}{denom} Notes</div>
                      <input
                        type="number"
                        min="0"
                        placeholder="0"
                        value={denominations[denom] || ''}
                        onChange={(e) => {
                          const count = parseInt(e.target.value, 10) || 0;
                          setDenominations((prev) => ({ ...prev, [denom]: count }));
                        }}
                        className="w-full mt-1 px-2 py-1 border rounded text-xs font-bold font-mono"
                      />
                      <div className="text-[10px] text-slate-500 mt-0.5 text-right font-mono">
                        {storeSettings.currencySymbol}{((denominations[denom] || 0) * denom).toLocaleString()}
                      </div>
                    </div>
                  ))}

                  <div className="bg-white p-2 border rounded-lg">
                    <div className="text-[10px] text-slate-400 uppercase font-semibold">Coins / Change</div>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      placeholder="0"
                      value={denominations['coins'] || ''}
                      onChange={(e) => {
                        const count = parseFloat(e.target.value) || 0;
                        setDenominations((prev) => ({ ...prev, coins: count }));
                      }}
                      className="w-full mt-1 px-2 py-1 border rounded text-xs font-bold font-mono"
                    />
                    <div className="text-[10px] text-slate-500 mt-0.5 text-right font-mono">
                      {storeSettings.currencySymbol}{(denominations['coins'] || 0).toFixed(2)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Variance Reconciliation box */}
              {isBlindCountConfigured && !isCountRevealed ? (
                <div className="p-4 bg-slate-900 text-white rounded-xl space-y-3">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-indigo-400" />
                    <div>
                      <div className="font-bold text-xs uppercase tracking-wider text-indigo-300">
                        Blind Cashier Handover Mode Active
                      </div>
                      <p className="text-[11px] text-slate-300">
                        Register expected balance is hidden until your denomination count is locked to ensure independent accuracy.
                      </p>
                    </div>
                  </div>

                  <div className="p-3 bg-slate-800 rounded-lg flex items-center justify-between text-xs">
                    <span className="text-slate-400">Total Counted Physical Cash:</span>
                    <span className="font-black font-mono text-emerald-400 text-base">
                      {storeSettings.currencySymbol}{totalCountedCash.toFixed(2)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsCountRevealed(true)}
                    className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Verify Physical Count & Reveal Variance</span>
                  </button>
                </div>
              ) : (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5 text-xs animate-fadeIn">
                  <div className="flex items-center justify-between mb-1">
                    <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Accurate Register Reconciliation Audit
                    </div>
                    {isBlindCountConfigured && (
                      <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-indigo-600" /> Blind Count Verified
                      </span>
                    )}
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>1. Opening Cash Float:</span>
                    <span className="font-mono font-semibold text-slate-900">{storeSettings.currencySymbol}{openingCash.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>2. (+) Cash Sales Collected:</span>
                    <span className="font-mono font-semibold">+{storeSettings.currencySymbol}{salesBreakdown.totalCash.toFixed(2)}</span>
                  </div>
                  {todaysOtherCashIn > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>3. (+) Non-Sale Cash Receipts:</span>
                      <span className="font-mono font-semibold">+{storeSettings.currencySymbol}{todaysOtherCashIn.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-rose-700">
                    <span>{todaysOtherCashIn > 0 ? '4' : '3'}. (-) Cash Refunds Issued:</span>
                    <span className="font-mono font-semibold">-{storeSettings.currencySymbol}{todaysRefunds.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-amber-700">
                    <span>{todaysOtherCashIn > 0 ? '5' : '4'}. (-) Petty Cash & Operating Expenses:</span>
                    <span className="font-mono font-semibold">-{storeSettings.currencySymbol}{todaysCashExpenses.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between py-2 border-t border-slate-200 font-bold bg-white px-2.5 rounded-lg border">
                    <span>= Expected Cash in Drawer:</span>
                    <span className="font-mono text-indigo-700 text-sm">{storeSettings.currencySymbol}{expectedCashInDrawer.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-700 pt-1">
                    <span>Actual Counted Physical Cash:</span>
                    <span className="font-mono font-bold text-emerald-700 text-sm">{storeSettings.currencySymbol}{totalCountedCash.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-200 font-bold text-sm">
                    <span>Reconciliation Cash Variance:</span>
                    <span
                      className={
                        cashVariance === 0 ? 'text-emerald-600' : cashVariance > 0 ? 'text-indigo-600' : 'text-rose-600'
                      }
                    >
                      {cashVariance > 0 ? '+' : ''}{storeSettings.currencySymbol}{cashVariance.toFixed(2)}{' '}
                      {cashVariance === 0 ? '(Exact Match)' : cashVariance > 0 ? '(Drawer Over / Surplus)' : '(Drawer Short)'}
                    </span>
                  </div>
                </div>
              )}

              {cashVariance !== 0 && (
                <div>
                  <label className="block text-xs font-semibold text-rose-700 uppercase mb-1">
                    Variance Explanation (Required for non-zero variance)
                  </label>
                  <input
                    type="text"
                    value={varianceReason}
                    onChange={(e) => setVarianceReason(e.target.value)}
                    placeholder="e.g. Minor cash round-off discrepancy, small change deficit"
                    className="w-full px-3 py-2 border border-rose-300 rounded-lg text-sm bg-rose-50/40"
                    required
                  />
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t shrink-0">
                <button
                  type="button"
                  onClick={() => setIsGenerateModalOpen(false)}
                  className="px-4 py-2 border rounded-lg text-sm text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold shadow-xs"
                >
                  Archive Z-Report & Finalize
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Z-Report Slip Modal */}
      {selectedZReportForPrint && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-slate-900 text-sm">Z-Report Cashier Slip</h3>
              <button onClick={() => setSelectedZReportForPrint(null)} className="text-slate-400 hover:text-slate-600">
                ✕
              </button>
            </div>

            <div className="p-4 border-2 border-dashed border-slate-400 rounded-xl bg-slate-50 space-y-2 text-xs font-mono">
              <div className="text-center font-bold text-base text-slate-900">{storeSettings.businessName || storeSettings.posHeading || 'Store'}</div>
              <div className="text-center font-bold text-indigo-700">*** END-OF-DAY Z-REPORT ***</div>
              <div className="text-center text-[10px] text-slate-500">
                {selectedZReportForPrint.reportNumber} | {selectedZReportForPrint.date || selectedZReportForPrint.closedDate || 'Today'}
              </div>

              <div className="pt-2 border-t border-slate-300 space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span>Location:</span>
                  <span>{selectedZReportForPrint.locationName}</span>
                </div>
                <div className="flex justify-between">
                  <span>Cashier:</span>
                  <span>{selectedZReportForPrint.cashierName}</span>
                </div>
                <div className="flex justify-between">
                  <span>Total Invoices:</span>
                  <span>{selectedZReportForPrint.totalInvoicesCount ?? selectedZReportForPrint.billsCount ?? 0}</span>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-300 space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span>Cash Sales:</span>
                  <span>{storeSettings.currencySymbol}{(selectedZReportForPrint.totalCashSales ?? selectedZReportForPrint.cashSalesExpected ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Digital / QR Sales:</span>
                  <span>{storeSettings.currencySymbol}{(selectedZReportForPrint.totalUpiSales ?? selectedZReportForPrint.upiSalesTotal ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Card Sales:</span>
                  <span>{storeSettings.currencySymbol}{(selectedZReportForPrint.totalCardSales ?? selectedZReportForPrint.cardSalesTotal ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Credit Sales:</span>
                  <span>{storeSettings.currencySymbol}{(selectedZReportForPrint.totalCreditSales ?? selectedZReportForPrint.creditUdharSalesTotal ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900 pt-1 border-t">
                  <span>TOTAL GROSS:</span>
                  <span>{storeSettings.currencySymbol}{(selectedZReportForPrint.totalGrossSales ?? selectedZReportForPrint.grossSales ?? 0).toFixed(2)}</span>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-300 space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span>Opening Float:</span>
                  <span>{storeSettings.currencySymbol}{(selectedZReportForPrint.openingCashFloat ?? selectedZReportForPrint.openingFloat ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Expected Drawer:</span>
                  <span>{storeSettings.currencySymbol}{(selectedZReportForPrint.expectedCashInDrawer ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-bold text-emerald-700">
                  <span>Physical Count:</span>
                  <span>{storeSettings.currencySymbol}{(selectedZReportForPrint.countedPhysicalCash ?? selectedZReportForPrint.actualCountedCash ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-bold pt-1 border-t">
                  <span>Variance:</span>
                  <span>
                    {(selectedZReportForPrint.cashVariance ?? selectedZReportForPrint.varianceAmount ?? 0) > 0 ? '+' : ''}
                    {storeSettings.currencySymbol}
                    {(selectedZReportForPrint.cashVariance ?? selectedZReportForPrint.varianceAmount ?? 0).toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-300 text-center text-[10px] text-slate-400">
                Verified & Signed by: {selectedZReportForPrint.managerName || 'Store Manager'}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setSelectedZReportForPrint(null)}
                className="px-3 py-1.5 border rounded text-xs text-slate-600"
              >
                Close
              </button>
              <button
                onClick={() => {
                  const html = generateZReportHtml(selectedZReportForPrint, storeSettings);
                  requestPrintPreview({
                    html,
                    title: `ZReport_${selectedZReportForPrint.reportNumber}`,
                    documentType: 'Day Closing Z-Report',
                    paperSize: '80mm',
                  });
                }}
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Slip
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
