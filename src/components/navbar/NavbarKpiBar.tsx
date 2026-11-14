import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { formatCurrency } from '../../utils/currencyUtils';
import { computePnlMetrics } from '../../utils/profitCalculation';
import {
  TrendingUp,
  DollarSign,
  RotateCcw,
  ArrowDownRight,
  Wallet,
  Settings,
  ChevronDown,
  ChevronUp,
  Clock,
  Sparkles,
  Layers,
} from 'lucide-react';
import { KpiVisibilityModal } from './KpiVisibilityModal';

export const NavbarKpiBar: React.FC = () => {
  const {
    sales,
    returns,
    fabrics,
    cashTransactions,
    currentShift,
    shifts,
    currentLocation,
    currentUser,
    storeSettings,
    isDummyAdminActive,
  } = useApp();

  const [showVisibilityModal, setShowVisibilityModal] = useState(false);
  const [isMobileExpanded, setIsMobileExpanded] = useState(false);

  const currency = storeSettings.currencySymbol || 'Rs';
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const kpiConfig = storeSettings.navbarKpiSettings || {
    enabled: true,
    salesVisibleRoles: ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'inventory_manager', 'auditor'],
    returnsVisibleRoles: ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'],
    expensesVisibleRoles: ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'],
    profitVisibleRoles: ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'],
    cashFlowVisibleRoles: ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'auditor'],
    cashierSeesOnlyOwnRegister: true,
  };

  const effectiveRole = isDummyAdminActive ? 'super_admin' : currentUser.role;
  const isSuperAdmin = effectiveRole === 'super_admin';
  const isCashier = effectiveRole === 'cashier';

  // Permission checks
  const canSeeSales = kpiConfig.enabled && kpiConfig.salesVisibleRoles.includes(effectiveRole);
  const canSeeReturns = kpiConfig.enabled && kpiConfig.returnsVisibleRoles.includes(effectiveRole);
  const canSeeExpenses = kpiConfig.enabled && kpiConfig.expensesVisibleRoles.includes(effectiveRole);
  const canSeeProfit = kpiConfig.enabled && kpiConfig.profitVisibleRoles.includes(effectiveRole);
  const canSeeCashFlow = kpiConfig.enabled && kpiConfig.cashFlowVisibleRoles.includes(effectiveRole);

  const hasAnyVisible = canSeeSales || canSeeReturns || canSeeExpenses || canSeeProfit || canSeeCashFlow;

  const {
    salesVal,
    returnsVal,
    expensesVal,
    profitVal,
    drawerCashVal,
    scopeLabel,
    activeCounterCount,
  } = useMemo(() => {
    // 1. Cashier view (scoped to active register if configured)
    if (isCashier && kpiConfig.cashierSeesOnlyOwnRegister) {
      const shift = currentShift;
      const shiftSales = shift ? sales.filter((s) => s.shiftId === shift.id) : [];
      const shiftReturns = shift
        ? returns.filter(
            (r) =>
              r.locationId === currentLocation.id &&
              r.date.startsWith(todayStr) &&
              (!currentUser?.name || r.processedBy === currentUser.name)
          )
        : [];
      const shiftCashTx = shift
        ? cashTransactions.filter(
            (tx) =>
              tx.locationId === currentLocation.id &&
              (tx.shiftId === shift.id ||
                (!tx.shiftId && tx.date.startsWith(todayStr) && tx.handledBy === currentUser?.name))
          )
        : [];

      const cashVal = shift ? shift.expectedCashAtClose : 0;

      if (shift && (shiftSales.length > 0 || shiftReturns.length > 0)) {
        const shiftPnl = computePnlMetrics({
          sales: shiftSales,
          returns: shiftReturns,
          fabrics,
          cashTransactions: shiftCashTx,
        });
        return {
          salesVal: shiftPnl.netSalesExclTax,
          returnsVal: Math.max(shiftPnl.totalReturns, shift.cashRefunds || 0),
          expensesVal: shiftPnl.operatingExpenses || shift.cashExpenses || 0,
          profitVal: shiftPnl.netProfit,
          drawerCashVal: cashVal,
          scopeLabel: `${shift.counterName || 'Counter 1'} (${shift.operatorName})`,
          activeCounterCount: 1,
        };
      }

      const rawShiftSales = shift
        ? shift.cashSales + (shift.cardSales || 0) + (shift.creditSales || 0) + (shift.chequeSales || 0)
        : 0;
      const rVal = shift ? shift.cashRefunds : 0;
      const sVal = rawShiftSales - rVal;
      const eVal = shift ? shift.cashExpenses : 0;
      // Fallback margin estimate when shift has legacy aggregate numbers without sale rows
      const pVal = sVal * 0.28 - eVal;

      return {
        salesVal: sVal,
        returnsVal: rVal,
        expensesVal: eVal,
        profitVal: pVal,
        drawerCashVal: cashVal,
        scopeLabel: shift ? `${shift.counterName || 'Counter 1'} (${shift.operatorName})` : 'Register Closed',
        activeCounterCount: shift ? 1 : 0,
      };
    }

    // 2. Branch-wide aggregate for managers, admins, accountants
    const locSales = sales.filter((s) => s.locationId === currentLocation.id && s.date.startsWith(todayStr));
    const locReturns = returns.filter((r) => r.locationId === currentLocation.id && r.date.startsWith(todayStr));
    const locCashTx = cashTransactions.filter(
      (tx) => tx.locationId === currentLocation.id && tx.date.startsWith(todayStr)
    );

    const todayPnl = computePnlMetrics({
      sales: locSales,
      returns: locReturns,
      fabrics,
      cashTransactions: locCashTx,
    });

    // Open shifts in branch
    const openShifts = shifts.filter((s) => s.locationId === currentLocation.id && s.status === 'open');
    const cashVal = openShifts.reduce((sum, s) => sum + s.expectedCashAtClose, 0);

    return {
      salesVal: todayPnl.netSalesExclTax,
      returnsVal: todayPnl.totalReturns,
      expensesVal: todayPnl.operatingExpenses,
      profitVal: todayPnl.netProfit,
      drawerCashVal: cashVal,
      scopeLabel: `${currentLocation.name} (${openShifts.length} Active Counter${openShifts.length === 1 ? '' : 's'})`,
      activeCounterCount: openShifts.length,
    };
  }, [isCashier, kpiConfig, currentShift, sales, returns, fabrics, cashTransactions, shifts, currentLocation.id, currentLocation.name, currentUser?.name, todayStr]);

  if (!kpiConfig.enabled || !hasAnyVisible) {
    return null;
  }

  return (
    <div className="bg-slate-900 border-b border-slate-800 text-white select-none transition-all">
      <div className="max-w-7xl mx-auto px-2 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2">
        {/* Left Scope Indicator */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="uppercase tracking-wider text-[10px] text-slate-400 font-semibold hidden md:inline">Today Live:</span>
            <span className="text-white truncate max-w-[160px] sm:max-w-[220px]">{scopeLabel}</span>
          </div>

          {/* Super Admin Quick Settings Button */}
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setShowVisibilityModal(true)}
              className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition-colors text-[10px] flex items-center gap-1 border border-slate-700/60 cursor-pointer"
              title="Super Admin: Configure KPI Dashboard Visibility Toggles"
            >
              <Settings className="w-3 h-3 text-indigo-400" />
              <span className="hidden sm:inline">Visibility</span>
            </button>
          )}

          {/* Mobile Expand / Collapse Toggle */}
          <button
            type="button"
            onClick={() => setIsMobileExpanded(!isMobileExpanded)}
            className="md:hidden p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded text-[10px] flex items-center gap-0.5 border border-slate-700/60"
          >
            <span>{isMobileExpanded ? 'Less' : 'More'}</span>
            {isMobileExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>

        {/* Right KPI Badges Row */}
        <div
          className={`flex items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none w-full md:w-auto ${
            isMobileExpanded ? 'flex flex-wrap pt-1' : 'flex md:flex'
          }`}
        >
          {/* KPI 1: Today Sales */}
          {canSeeSales && (
            <div
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 shrink-0"
              title="Today's Net Sales Revenue (Gross Sales − Discounts − Returns)"
            >
              <span className="text-[10px] uppercase font-bold text-emerald-400/90 tracking-wider">Sales:</span>
              <span className="font-mono font-bold text-xs text-white">
                {formatCurrency(salesVal, currency)}
              </span>
            </div>
          )}

          {/* KPI 2: Today Returns */}
          {canSeeReturns && (
            <div
              className={`items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 shrink-0 ${
                isMobileExpanded ? 'flex' : 'hidden sm:flex'
              }`}
              title="Today's Refunds, Credit Adjustments & Product Return Deductions"
            >
              <span className="text-[10px] uppercase font-bold text-amber-400/90 tracking-wider">Returns:</span>
              <span className="font-mono font-bold text-xs text-amber-200">
                {formatCurrency(returnsVal, currency)}
              </span>
            </div>
          )}

          {/* KPI 3: Today Expenses */}
          {canSeeExpenses && (
            <div
              className={`items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 shrink-0 ${
                isMobileExpanded ? 'flex' : 'hidden md:flex'
              }`}
              title="Today's Operating & Petty Cash Expenses"
            >
              <span className="text-[10px] uppercase font-bold text-rose-400/90 tracking-wider">Expenses:</span>
              <span className="font-mono font-bold text-xs text-rose-200">
                {formatCurrency(expensesVal, currency)}
              </span>
            </div>
          )}

          {/* KPI 4: Today Profit */}
          {canSeeProfit && (
            <div
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 shrink-0"
              title="Today's Net Profit (Net Sales − Net COGS after Returned Stock − Operating Expenses)"
            >
              <TrendingUp className="w-3 h-3 text-indigo-400" />
              <span className="text-[10px] uppercase font-bold text-indigo-300/90 tracking-wider">Profit:</span>
              <span className="font-mono font-bold text-xs text-white">
                {formatCurrency(profitVal, currency)}
              </span>
            </div>
          )}

          {/* KPI 5: Cash Flow / Registers */}
          {canSeeCashFlow && (
            <div
              className={`items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-500/10 border border-teal-500/30 text-teal-300 shrink-0 ${
                isMobileExpanded ? 'flex' : 'hidden lg:flex'
              }`}
              title="Total Cash in Drawer Registers"
            >
              <Wallet className="w-3 h-3 text-teal-400" />
              <span className="text-[10px] uppercase font-bold text-teal-400/90 tracking-wider">Cash Flow:</span>
              <span className="font-mono font-bold text-xs text-teal-200">
                {formatCurrency(drawerCashVal, currency)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Super Admin Visibility Control Modal */}
      <KpiVisibilityModal
        isOpen={showVisibilityModal}
        onClose={() => setShowVisibilityModal(false)}
      />
    </div>
  );
};
