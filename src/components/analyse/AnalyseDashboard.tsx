import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { printHtmlDocument } from '../../utils/printReceipt';
import { buildAdaptiveDocumentCss, resolveDocumentPaperProfile } from '../../utils/documentPaperUtils';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  computePnlMetrics,
  resolveCartItemCostPrice,
  resolveReturnedItemCostPrice,
} from '../../utils/profitCalculation';
import {
  ReportDatePreset,
  TimeOfDayFilter,
  parseReportDateSafe,
  computeDateBounds,
  getSalePaymentMethodsList,
  resolveFabricSupplier,
  getStockForScope,
  buildInventoryAuditReport,
  buildVendorSalesBreakdown,
  buildStaffSalesBreakdown,
  filterStorefrontSessions,
  buildPeakTimeAnalytics,
  buildOperationalPulseSummary,
  formatLocalDateKey,
} from '../../utils/reportingAnalyticsUtils';
import {
  aggregateWebsiteAnalytics,
  buildWebsiteAnalyticsCsv,
} from '../../utils/websiteAnalyticsUtils';
import {
  generateInventoryAuditStatementHtml,
  generateVendorSalesStatementHtml,
  generateStaffSalesStatementHtml,
  generatePeakTimeAnalyticsStatementHtml,
  generateWebVisitorsAnalyticsStatementHtml,
  generateOperationsPulseStatementHtml,
} from '../../utils/printDocumentGenerators';
import { PeakTimeAnalyticsPanel } from './PeakTimeAnalyticsPanel';
import { WebVisitorsAnalyticsPanel } from './WebVisitorsAnalyticsPanel';
import { OperationsPulsePanel } from './OperationsPulsePanel';
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  ShoppingBag,
  Layers,
  Users,
  Building2,
  Filter,
  AlertTriangle,
  Award,
  PackageX,
  RotateCcw,
  Download,
  Printer,
  BarChart2,
  ArrowUpRight,
  ArrowDownRight,
  Timer,
  Search,
  SlidersHorizontal,
  Clock,
  Receipt,
  CreditCard,
  Globe,
  Activity,
  ShieldAlert,
  CheckCircle2,
  Trash2,
  RefreshCw,
  Database,
  Eye,
} from 'lucide-react';
import { escapeHtml, sanitizeCsvField } from '../../utils/securityUtils';
import {
  filterAndSummarizeSystemAlerts,
  getAlertCategoryLabel,
} from '../../utils/dashboardAlertsUtils';
import { generateSystemAlertsStatementHtml } from '../../utils/printDocumentGenerators';
import {
  SystemAlertRecord,
  SystemAlertSeverity,
  SystemAlertSourceType,
  SystemAlertStatus,
} from '../../types';

type AnalysisViewId =
  | 'pnl'
  | 'peak_time'
  | 'web_visitors'
  | 'products'
  | 'inventory_alerts'
  | 'alerts'
  | 'customers'
  | 'vendors'
  | 'staff'
  | 'operations';

export const AnalyseDashboard: React.FC = () => {
  const {
    sales,
    returns,
    fabrics,
    suppliers,
    supplierTransactions,
    cashTransactions,
    customers,
    customerCreditAccounts,
    staffUsers,
    locations,
    currentLocation,
    isGlobalLocation,
    storeSettings,
    storefrontSessions,
    wholesaleOrders,
    tailoringOrders,
    cheques,
    handExchanges,
    stockTransfers,
    stockTransferNotes,
    fabricRemnants,
    branchChats,
    shifts,
    floatDiscrepancyAlerts,
    systemAlerts,
    resolveSystemAlert,
    reopenSystemAlert,
    deleteSystemAlert,
    bulkUpdateSystemAlertsStatus,
    purgeResolvedAndClearedAlerts,
    syncAlertsToDatabaseNow,
    navigationTarget,
    navigateTo,
    clearNavigationTarget,
    currentUser,
    checkPermission,
    checkModuleFeature,
  } = useApp();

  const canExportBi = checkModuleFeature('analyse', 'export_bi');
  const canViewAlerts = checkModuleFeature('analyse', 'view_alerts');
  const canResolveAlerts =
    checkModuleFeature('dashboard', 'resolve_alerts') ||
    currentUser?.role === 'super_admin' ||
    currentUser?.role === 'branch_admin' ||
    currentUser?.role === 'store_manager';
  const currency = getCurrencySymbol(storeSettings);

  const formatNum = (val: unknown, decimals = 2): string => {
    if (val === null || val === undefined) return (0).toFixed(decimals);
    const n = Number(val);
    return (isNaN(n) ? 0 : n).toFixed(decimals);
  };

  // Active sub-tab
  const [activeAnalysisView, setActiveAnalysisView] = useState<AnalysisViewId>('pnl');
  const [showAllFilters, setShowAllFilters] = useState(true);

  // Comprehensive Filters
  const [datePreset, setDatePreset] = useState<ReportDatePreset>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [timePeriod, setTimePeriod] = useState<TimeOfDayFilter>('all');
  const [selectedLocation, setSelectedLocation] = useState(
    isGlobalLocation ? 'all' : currentLocation.id
  );
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedWeave, setSelectedWeave] = useState('all');
  const [selectedProductType, setSelectedProductType] = useState<'all' | 'yards' | 'ready_made'>('all');
  const [selectedVendor, setSelectedVendor] = useState('all');
  const [selectedStaff, setSelectedStaff] = useState('all');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('all');
  const [selectedPaymentStatus, setSelectedPaymentStatus] = useState('all');
  const [deadStockThresholdDays, setDeadStockThresholdDays] = useState<number>(60);
  const [sortMetric, setSortMetric] = useState<'revenue' | 'profit' | 'volume' | 'margin'>('revenue');
  const [sortDirection, setSortDirection] = useState<'desc' | 'asc'>('desc');
  const [searchFilter, setSearchFilter] = useState('');

  // Customer sub-filters
  const [customerTierFilter, setCustomerTierFilter] = useState<'all' | 'Platinum' | 'Gold' | 'Silver'>('all');
  const [customerSegmentFilter, setCustomerSegmentFilter] = useState<'all' | 'repeat' | 'credit_due'>('all');

  // Web visitor sub-filters
  const [webDeviceFilter, setWebDeviceFilter] = useState<'all' | 'mobile' | 'tablet' | 'desktop'>('all');
  const [webEntryModeFilter, setWebEntryModeFilter] = useState<'all' | 'landing_page' | 'embedded_tab'>('all');
  const [includeStaffPreviews, setIncludeStaffPreviews] = useState(false);

  // System Alerts DB sub-filters & actions
  const [alertSourceFilter, setAlertSourceFilter] = useState<'all' | SystemAlertSourceType>('all');
  const [alertCategoryFilter, setAlertCategoryFilter] = useState<string>('all');
  const [alertSeverityFilter, setAlertSeverityFilter] = useState<'all' | SystemAlertSeverity>('all');
  const [alertStatusFilter, setAlertStatusFilter] = useState<'all' | SystemAlertStatus>('all');
  const [resolvingAlertId, setResolvingAlertId] = useState<string | null>(null);
  const [alertResolutionNote, setAlertResolutionNote] = useState('');
  const [isSyncingAlertsDb, setIsSyncingAlertsDb] = useState(false);

  const [printNotice, setPrintNotice] = useState<string | null>(null);

  useEffect(() => {
    setSelectedLocation(isGlobalLocation ? 'all' : currentLocation.id);
  }, [isGlobalLocation, currentLocation.id]);

  useEffect(() => {
    if (navigationTarget && navigationTarget.tab === 'analyse') {
      if (navigationTarget.subTab === 'alerts' && canViewAlerts) {
        setActiveAnalysisView('alerts');
        if (
          navigationTarget.filter === 'security' ||
          navigationTarget.filter === 'float_discrepancy' ||
          navigationTarget.filter === 'operational'
        ) {
          setAlertSourceFilter(navigationTarget.filter);
        } else if (navigationTarget.filter) {
          setSearchFilter(navigationTarget.filter);
        }
      }
      clearNavigationTarget();
    }
  }, [navigationTarget, canViewAlerts, clearNavigationTarget]);

  useEffect(() => {
    if (!canViewAlerts && activeAnalysisView === 'alerts') {
      setActiveAnalysisView('pnl');
    }
  }, [canViewAlerts, activeAnalysisView]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(
      storeSettings.customCategories && storeSettings.customCategories.length > 0
        ? storeSettings.customCategories
        : ['Silk', 'Cotton', 'Linen', 'Wool', 'Brocade', 'Georgette', 'Velvet', 'Denim']
    );
    fabrics.forEach((f) => {
      if (f?.category) set.add(f.category);
    });
    return Array.from(set).filter(Boolean).sort();
  }, [fabrics, storeSettings.customCategories]);

  const availableWeaves = useMemo(() => {
    const set = new Set<string>();
    fabrics.forEach((f) => {
      if (f?.weave) set.add(f.weave);
    });
    return Array.from(set).filter(Boolean).sort();
  }, [fabrics]);

  const dateBounds = useMemo(
    () => computeDateBounds(datePreset, customStartDate, customEndDate),
    [datePreset, customStartDate, customEndDate]
  );

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (datePreset !== 'all') n++;
    if (timePeriod !== 'all') n++;
    if (isGlobalLocation && selectedLocation !== 'all') n++;
    if (selectedCategory !== 'all') n++;
    if (selectedWeave !== 'all') n++;
    if (selectedProductType !== 'all') n++;
    if (selectedVendor !== 'all') n++;
    if (selectedStaff !== 'all') n++;
    if (selectedPaymentMethod !== 'all') n++;
    if (selectedPaymentStatus !== 'all') n++;
    if (searchFilter.trim()) n++;
    return n;
  }, [
    datePreset,
    timePeriod,
    isGlobalLocation,
    selectedLocation,
    selectedCategory,
    selectedWeave,
    selectedProductType,
    selectedVendor,
    selectedStaff,
    selectedPaymentMethod,
    selectedPaymentStatus,
    searchFilter,
  ]);

  const resetAllFilters = () => {
    setDatePreset('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setTimePeriod('all');
    setSelectedLocation(isGlobalLocation ? 'all' : currentLocation.id);
    setSelectedCategory('all');
    setSelectedWeave('all');
    setSelectedProductType('all');
    setSelectedVendor('all');
    setSelectedStaff('all');
    setSelectedPaymentMethod('all');
    setSelectedPaymentStatus('all');
    setDeadStockThresholdDays(60);
    setSortMetric('revenue');
    setSortDirection('desc');
    setSearchFilter('');
    setCustomerTierFilter('all');
    setCustomerSegmentFilter('all');
    setWebDeviceFilter('all');
    setWebEntryModeFilter('all');
    setIncludeStaffPreviews(false);
    setAlertSourceFilter('all');
    setAlertCategoryFilter('all');
    setAlertSeverityFilter('all');
    setAlertStatusFilter('all');
  };

  // Helper to check fabric-level catalog filters
  const matchesCatalogFilters = (fab: any): boolean => {
    const matched = fab?.id ? fabrics.find((x) => x.id === fab.id) || fab : fab;
    if (selectedCategory !== 'all' && matched?.category !== selectedCategory) return false;
    if (selectedWeave !== 'all' && matched?.weave !== selectedWeave) return false;
    if (selectedProductType !== 'all') {
      const pType =
        matched?.productType ||
        (matched?.unit === 'pieces' || matched?.unit === 'pcs' ? 'ready_made' : 'yards');
      if (pType !== selectedProductType) return false;
    }
    if (selectedVendor !== 'all') {
      const v = resolveFabricSupplier(matched, suppliers);
      if (v.id !== selectedVendor) return false;
    }
    return true;
  };

  // 1. Filtered Sales
  const filteredSales = useMemo(() => {
    if (!Array.isArray(sales)) return [];
    const q = searchFilter.trim().toLowerCase();

    return sales.filter((sale) => {
      if (!sale) return false;
      const rawDate = sale.date || (sale as any).timestamp || (sale as any).createdAt;
      const saleDate = parseReportDateSafe(rawDate);

      if (datePreset !== 'all' && saleDate && (saleDate < dateBounds.start || saleDate > dateBounds.end)) {
        return false;
      }
      if (saleDate && timePeriod !== 'all') {
        const hours = saleDate.getHours();
        if (timePeriod === 'morning' && hours >= 12) return false;
        if (timePeriod === 'afternoon' && (hours < 12 || hours >= 17)) return false;
        if (timePeriod === 'evening' && hours < 17) return false;
      }
      if (selectedLocation !== 'all' && sale.locationId !== selectedLocation) return false;
      if (selectedStaff !== 'all' && sale.cashierId !== selectedStaff) return false;
      if (selectedPaymentStatus !== 'all' && sale.paymentStatus !== selectedPaymentStatus) return false;

      if (selectedPaymentMethod !== 'all') {
        const methods = getSalePaymentMethodsList(sale);
        if (!methods.includes(selectedPaymentMethod)) return false;
      }

      const items = Array.isArray(sale.items) ? sale.items : [];
      if (
        selectedCategory !== 'all' ||
        selectedWeave !== 'all' ||
        selectedProductType !== 'all' ||
        selectedVendor !== 'all'
      ) {
        const hasMatch = items.some((it) => matchesCatalogFilters(it?.fabric));
        if (!hasMatch) return false;
      }

      if (q) {
        const matchesInvoice = sale.invoiceNumber && sale.invoiceNumber.toLowerCase().includes(q);
        const matchesCust = (sale.customerName || '').toLowerCase().includes(q) ||
          (sale.customerPhone || '').toLowerCase().includes(q);
        const matchesCashier = (sale.cashierName || '').toLowerCase().includes(q);
        const matchesItems = items.some(
          (it) =>
            it?.fabric &&
            (`${it.fabric.name || ''} ${it.fabric.code || ''} ${it.fabric.barcode || ''}`)
              .toLowerCase()
              .includes(q)
        );
        if (!matchesInvoice && !matchesCust && !matchesCashier && !matchesItems) return false;
      }

      return true;
    });
  }, [
    sales,
    datePreset,
    dateBounds,
    timePeriod,
    selectedLocation,
    selectedStaff,
    selectedPaymentStatus,
    selectedPaymentMethod,
    selectedCategory,
    selectedWeave,
    selectedProductType,
    selectedVendor,
    searchFilter,
    fabrics,
    suppliers,
  ]);

  // 2. Filtered Returns
  const filteredReturns = useMemo(() => {
    if (!Array.isArray(returns)) return [];
    const q = searchFilter.trim().toLowerCase();

    return returns.filter((ret) => {
      if (!ret) return false;
      const retDate = parseReportDateSafe(ret.date);

      if (datePreset !== 'all' && retDate && (retDate < dateBounds.start || retDate > dateBounds.end)) {
        return false;
      }
      if (retDate && timePeriod !== 'all') {
        const hours = retDate.getHours();
        if (timePeriod === 'morning' && hours >= 12) return false;
        if (timePeriod === 'afternoon' && (hours < 12 || hours >= 17)) return false;
        if (timePeriod === 'evening' && hours < 17) return false;
      }
      if (selectedLocation !== 'all' && ret.locationId !== selectedLocation) return false;
      if (selectedStaff !== 'all') {
        const staffObj = staffUsers.find((u) => u.id === selectedStaff);
        if (staffObj && ret.processedBy && ret.processedBy !== staffObj.name) return false;
      }
      if (
        selectedCategory !== 'all' ||
        selectedWeave !== 'all' ||
        selectedProductType !== 'all' ||
        selectedVendor !== 'all'
      ) {
        const hasMatch = (ret.returnedItems || []).some((ri) => {
          const f = fabrics.find((fab) => fab.id === ri.fabricId || fab.code === ri.fabricCode);
          return matchesCatalogFilters(f);
        });
        if (!hasMatch) return false;
      }
      if (q) {
        const matchesNum =
          (ret.returnNumber && ret.returnNumber.toLowerCase().includes(q)) ||
          (ret.originalInvoiceNumber && ret.originalInvoiceNumber.toLowerCase().includes(q));
        const matchesCust = (ret.customerName || '').toLowerCase().includes(q);
        const matchesItem = (ret.returnedItems || []).some(
          (ri) => ri.fabricName && ri.fabricName.toLowerCase().includes(q)
        );
        if (!matchesNum && !matchesCust && !matchesItem) return false;
      }
      return true;
    });
  }, [
    returns,
    datePreset,
    dateBounds,
    timePeriod,
    selectedLocation,
    selectedStaff,
    staffUsers,
    selectedCategory,
    selectedWeave,
    selectedProductType,
    selectedVendor,
    fabrics,
    suppliers,
    searchFilter,
  ]);

  // 3. Operating Expenses
  const filteredExpenses = useMemo(() => {
    if (!Array.isArray(cashTransactions)) return [];
    return cashTransactions.filter((tx) => {
      if (!tx || tx.type !== 'cash_out') return false;
      if (tx.category !== 'petty_cash' && tx.category !== 'expense') return false;
      const expDate = parseReportDateSafe(tx.date);
      if (datePreset !== 'all' && expDate && (expDate < dateBounds.start || expDate > dateBounds.end)) {
        return false;
      }
      if (selectedLocation !== 'all' && tx.locationId !== selectedLocation) return false;
      return true;
    });
  }, [cashTransactions, datePreset, dateBounds, selectedLocation]);

  // 4. Purchases
  const filteredPurchases = useMemo(() => {
    if (!Array.isArray(supplierTransactions)) return [];
    return supplierTransactions.filter((po) => {
      if (!po || po.type !== 'purchase_bill') return false;
      const poDate = parseReportDateSafe(po.date);
      if (datePreset !== 'all' && poDate && (poDate < dateBounds.start || poDate > dateBounds.end)) {
        return false;
      }
      if (selectedLocation !== 'all' && po.locationId && po.locationId !== selectedLocation) return false;
      if (selectedVendor !== 'all' && po.supplierId !== selectedVendor) return false;
      return true;
    });
  }, [supplierTransactions, datePreset, dateBounds, selectedLocation, selectedVendor]);

  // 5. P&L Metrics + Time Series + Hourly Heatmap + Payment Mix + Tax Slabs
  const pnlIntelligence = useMemo(() => {
    const metrics = computePnlMetrics({
      sales: filteredSales,
      returns: filteredReturns,
      fabrics,
      cashTransactions: filteredExpenses,
    });
    const totalPurchasesProcured = filteredPurchases.reduce(
      (sum, p) => sum + (Number(p.amount) || 0),
      0
    );

    const paymentMix: Record<string, number> = {
      cash: 0,
      card: 0,
      upi: 0,
      bank_transfer: 0,
      cheque: 0,
      credit: 0,
    };
    const hourlyMap: Record<number, { hour: number; bills: number; revenue: number }> = {};
    for (let h = 8; h <= 22; h++) {
      hourlyMap[h] = { hour: h, bills: 0, revenue: 0 };
    }
    const dailyMap: Record<string, { dateKey: string; label: string; revenue: number; profit: number; bills: number }> = {};
    const taxSlabMap: Record<number, { rate: number; taxable: number; tax: number }> = {};

    let totalUnitsSold = 0;

    filteredSales.forEach((sale) => {
      const grand = Number(sale.grandTotal || 0);
      if (sale.payments) {
        paymentMix.cash += Number(sale.payments.cash || 0);
        paymentMix.card += Number(sale.payments.card || 0);
        paymentMix.upi += Number(sale.payments.upiOnline || (sale.payments as any).upi || 0);
        paymentMix.bank_transfer += Number((sale.payments as any).bank_transfer || 0);
        paymentMix.cheque += Number(sale.payments.cheque || 0);
        paymentMix.credit += Number(sale.payments.creditHandExchange || (sale.payments as any).credit || 0);
      }

      if (Array.isArray(sale.taxBreakdown)) {
        sale.taxBreakdown.forEach((tb) => {
          const r = Number(tb.taxRate || 0);
          if (!taxSlabMap[r]) taxSlabMap[r] = { rate: r, taxable: 0, tax: 0 };
          taxSlabMap[r].taxable += Number(tb.taxableAmount || 0);
          taxSlabMap[r].tax += Number(tb.taxAmount || 0);
        });
      }

      let saleCost = 0;
      const items = Array.isArray(sale.items) ? sale.items : [];
      items.forEach((it) => {
        const sign = it.isReturn ? -1 : 1;
        const qty = Number(it.quantity || 0);
        totalUnitsSold += qty * sign;
        saleCost += resolveCartItemCostPrice(it, fabrics) * qty * sign;
      });

      const dt = parseReportDateSafe(sale.date || (sale as any).timestamp);
      if (dt) {
        const hr = dt.getHours();
        const clampedHr = Math.min(22, Math.max(8, hr));
        hourlyMap[clampedHr].bills += 1;
        hourlyMap[clampedHr].revenue += grand;

        const key = formatLocalDateKey(dt);
        if (!dailyMap[key]) {
          dailyMap[key] = {
            dateKey: key,
            label: dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
            revenue: 0,
            profit: 0,
            bills: 0,
          };
        }
        const netExTax = grand - Number(sale.taxTotal || 0);
        dailyMap[key].revenue += netExTax;
        dailyMap[key].profit += netExTax - saleCost;
        dailyMap[key].bills += 1;
      }
    });

    const dailySeries = Object.values(dailyMap)
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .slice(-14);

    const hourlySeries = Object.values(hourlyMap);
    const maxDailyRev = Math.max(1, ...dailySeries.map((d) => d.revenue));
    const maxHourlyRev = Math.max(1, ...hourlySeries.map((h) => h.revenue));
    const averageOrderValue = filteredSales.length > 0 ? metrics.netSalesExclTax / filteredSales.length : 0;

    return {
      grossSales: metrics.grossSales,
      totalDiscount: metrics.totalDiscounts,
      netSales: metrics.netSalesExclTax,
      soldCogs: metrics.soldCogs,
      returnedCogs: metrics.returnedCogs,
      costOfGoodsSold: metrics.netCogs,
      grossProfit: metrics.grossProfit,
      grossMarginPercent: metrics.grossMarginPercent,
      totalTaxCollected: metrics.totalTaxCollected,
      totalOperatingExpenses: metrics.operatingExpenses,
      totalPurchasesProcured,
      totalReturnsRefunds: metrics.totalReturns,
      netProfitOrLoss: metrics.netProfit,
      netMarginPercent: metrics.netMarginPercent,
      totalUnitsSold,
      averageOrderValue,
      paymentMix,
      taxSlabs: Object.values(taxSlabMap).sort((a, b) => a.rate - b.rate),
      dailySeries,
      maxDailyRev,
      hourlySeries,
      maxHourlyRev,
    };
  }, [filteredSales, filteredReturns, fabrics, filteredExpenses, filteredPurchases]);

  // 6. Product Movement & Category / Weave Matrix
  const productMovementStats = useMemo(() => {
    const map: Record<
      string,
      {
        fabric: (typeof fabrics)[0];
        metersSold: number;
        revenue: number;
        cost: number;
        profit: number;
        marginPercent: number;
        txCount: number;
        currentStock: number;
      }
    > = {};

    const q = searchFilter.trim().toLowerCase();

    fabrics.forEach((f) => {
      if (!f || !f.id) return;
      if (!matchesCatalogFilters(f)) return;
      if (
        q &&
        !`${f.name} ${f.code} ${f.barcode || ''} ${f.category} ${f.weave || ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return;
      }
      map[f.id] = {
        fabric: f,
        metersSold: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
        marginPercent: 0,
        txCount: 0,
        currentStock: getStockForScope(f.stockByLocation, selectedLocation),
      };
    });

    filteredSales.forEach((sale) => {
      if (!sale) return;
      const items = Array.isArray(sale.items) ? sale.items : [];
      items.forEach((it) => {
        if (!it) return;
        const fabricId = it.fabric?.id || (it as any).fabricId;
        if (!fabricId) return;
        const catalogFab = fabrics.find((f) => f.id === fabricId) || it.fabric;
        if (!matchesCatalogFilters(catalogFab)) return;

        if (!map[fabricId]) {
          map[fabricId] = {
            fabric: catalogFab,
            metersSold: 0,
            revenue: 0,
            cost: 0,
            profit: 0,
            marginPercent: 0,
            txCount: 0,
            currentStock: getStockForScope(catalogFab?.stockByLocation, selectedLocation),
          };
        }
        const row = map[fabricId];
        const itemUnitPrice = Number(it.unitPrice ?? (it as any).price ?? it.fabric?.retailPrice ?? 0);
        const itemQty = Number(it.quantity) || 0;
        const grossLine = itemQty * itemUnitPrice;
        const lineDisc = it.isReturn
          ? 0
          : it.discountType === 'fixed'
          ? Math.min(grossLine, Number(it.discountAmount || 0))
          : grossLine * (Math.min(100, Math.max(0, Number(it.discountPercent || 0))) / 100);
        const addlDisc = it.isReturn ? 0 : Number(it.allocatedAdditionalDiscount || 0);
        const itRevenue = Number((it as any).total ?? Math.max(0, grossLine - lineDisc - addlDisc));
        const itemCost = resolveCartItemCostPrice(it, fabrics) * itemQty;

        if (it.isReturn) {
          row.metersSold -= itemQty;
          row.revenue -= itRevenue;
          row.cost -= itemCost;
        } else {
          row.metersSold += itemQty;
          row.revenue += itRevenue;
          row.cost += itemCost;
          row.txCount += 1;
        }
        row.profit = row.revenue - row.cost;
        row.marginPercent = row.revenue > 0 ? (row.profit / row.revenue) * 100 : 0;
      });
    });

    filteredReturns.forEach((ret) => {
      if (!ret) return;
      (ret.returnedItems || []).forEach((ri) => {
        if (!ri || !ri.fabricId || !map[ri.fabricId]) return;
        const row = map[ri.fabricId];
        const qty = Number(ri.quantity) || 0;
        const rev = Number(ri.refundAmount) || 0;
        const cost = resolveReturnedItemCostPrice(ri, fabrics) * qty;
        row.metersSold -= qty;
        row.revenue -= rev;
        row.cost -= cost;
        row.profit = row.revenue - row.cost;
        row.marginPercent = row.revenue > 0 ? (row.profit / row.revenue) * 100 : 0;
      });
    });

    const allProducts = Object.values(map);

    const compareFn = (a: (typeof allProducts)[0], b: (typeof allProducts)[0]) => {
      let diff = 0;
      if (sortMetric === 'profit') diff = b.profit - a.profit;
      else if (sortMetric === 'volume') diff = b.metersSold - a.metersSold;
      else if (sortMetric === 'margin') diff = b.marginPercent - a.marginPercent;
      else diff = b.revenue - a.revenue;
      return sortDirection === 'desc' ? diff : -diff;
    };

    const sortedAll = [...allProducts].sort(compareFn);
    const topMoving = [...allProducts]
      .filter((p) => p.metersSold > 0)
      .sort((a, b) => b.revenue - a.revenue || b.metersSold - a.metersSold)
      .slice(0, 8);
    const lowMoving = [...allProducts]
      .filter((p) => p.metersSold <= 5)
      .sort((a, b) => a.metersSold - b.metersSold || b.currentStock - a.currentStock)
      .slice(0, 8);

    // Category & Weave breakdown
    const catMap: Record<string, { category: string; revenue: number; profit: number; qty: number }> = {};
    const weaveMap: Record<string, { weave: string; revenue: number; profit: number; qty: number }> = {};

    allProducts.forEach((p) => {
      const c = p.fabric?.category || 'General';
      if (!catMap[c]) catMap[c] = { category: c, revenue: 0, profit: 0, qty: 0 };
      catMap[c].revenue += p.revenue;
      catMap[c].profit += p.profit;
      catMap[c].qty += p.metersSold;

      const w = p.fabric?.weave || 'Standard';
      if (!weaveMap[w]) weaveMap[w] = { weave: w, revenue: 0, profit: 0, qty: 0 };
      weaveMap[w].revenue += p.revenue;
      weaveMap[w].profit += p.profit;
      weaveMap[w].qty += p.metersSold;
    });

    const categoryBreakdown = Object.values(catMap).sort((a, b) => b.revenue - a.revenue);
    const weaveBreakdown = Object.values(weaveMap).sort((a, b) => b.revenue - a.revenue);

    return { topMoving, lowMoving, allProducts: sortedAll, categoryBreakdown, weaveBreakdown };
  }, [
    fabrics,
    filteredSales,
    filteredReturns,
    selectedLocation,
    selectedCategory,
    selectedWeave,
    selectedProductType,
    selectedVendor,
    searchFilter,
    sortMetric,
    sortDirection,
    suppliers,
  ]);

  // 7. Real Inventory Health & Zero-Sales Audit (Replaces pseudoAgeDays hash!)
  const inventoryAudit = useMemo(() => {
    const res = buildInventoryAuditReport({
      fabrics,
      sales,
      returns,
      suppliers,
      supplierTransactions,
      locationId: selectedLocation,
      datePreset,
      customStartDate,
      customEndDate,
      stockMode: 'all',
      categoryFilter: selectedCategory,
      weaveFilter: selectedWeave,
      vendorIdFilter: selectedVendor,
      productTypeFilter: selectedProductType,
      deadStockDaysThreshold: deadStockThresholdDays,
      searchQuery: searchFilter,
    });

    const neverSoldRows = res.rows
      .filter((r) => r.neverSoldFromArrival)
      .sort((a, b) => b.costValue - a.costValue);
    const unsoldInRangeRows = res.rows
      .filter((r) => r.unsoldInSelectedRange && !r.neverSoldFromArrival)
      .sort((a, b) => b.costValue - a.costValue);
    const lowStockRows = res.rows
      .filter((r) => r.isLowStock || r.isOutOfStock)
      .sort((a, b) => a.currentStock - b.currentStock);

    return {
      ...res,
      neverSoldRows,
      unsoldInRangeRows,
      lowStockRows,
    };
  }, [
    fabrics,
    sales,
    returns,
    suppliers,
    supplierTransactions,
    selectedLocation,
    datePreset,
    customStartDate,
    customEndDate,
    selectedCategory,
    selectedWeave,
    selectedVendor,
    selectedProductType,
    deadStockThresholdDays,
    searchFilter,
  ]);

  // 8. Customer Cohort, Repeat Rate & Credit Exposure
  const customerIntelligence = useMemo(() => {
    const custMap: Record<
      string,
      {
        id: string;
        name: string;
        phone: string;
        city: string;
        visitCount: number;
        totalSpent: number;
        avgOrderValue: number;
        metersBought: number;
        lastVisit: string;
        loyaltyTier: 'Platinum' | 'Gold' | 'Silver';
        topCategory: string;
        catSpend: Record<string, number>;
        outstandingDue: number;
        creditLimit: number;
      }
    > = {};

    filteredSales.forEach((sale) => {
      if (!sale) return;
      const key = sale.customerId || sale.customerPhone || sale.customerName || 'Walk-in Customer';
      const saleDateStr =
        sale.date || (sale as any).timestamp || (sale as any).createdAt || new Date().toISOString();

      if (!custMap[key]) {
        const profile = customers.find(
          (c) => c.id === sale.customerId || (sale.customerPhone && c.phone === sale.customerPhone)
        );
        const creditAcc = customerCreditAccounts.find(
          (a) => a.customerId === (profile?.id || sale.customerId)
        );
        const outstandingDue = Number(
          profile?.outstandingBalance ?? creditAcc?.outstandingBalance ?? 0
        );
        custMap[key] = {
          id: key,
          name: profile?.name || sale.customerName || 'Retail Customer',
          phone: profile?.phone || sale.customerPhone || 'N/A',
          city: profile?.city || 'Local',
          visitCount: 0,
          totalSpent: 0,
          avgOrderValue: 0,
          metersBought: 0,
          lastVisit: saleDateStr,
          loyaltyTier: 'Silver',
          topCategory: 'General',
          catSpend: {},
          outstandingDue,
          creditLimit: Number(profile?.creditLimit ?? creditAcc?.creditLimit ?? 0),
        };
      }

      const c = custMap[key];
      c.visitCount += 1;
      c.totalSpent += Number(sale.grandTotal) || 0;
      const items = Array.isArray(sale.items) ? sale.items : [];
      items.forEach((it) => {
        const qty = Number(it?.quantity) || 0;
        c.metersBought += qty;
        const cat = it?.fabric?.category || 'General';
        c.catSpend[cat] = (c.catSpend[cat] || 0) + Number((it as any).total ?? qty * Number(it?.unitPrice || 0));
      });

      const dtCurrent = parseReportDateSafe(saleDateStr);
      const dtLast = parseReportDateSafe(c.lastVisit);
      if (dtCurrent && (!dtLast || dtCurrent > dtLast)) {
        c.lastVisit = saleDateStr;
      }

      if (c.totalSpent > 1500) c.loyaltyTier = 'Platinum';
      else if (c.totalSpent > 600) c.loyaltyTier = 'Gold';
    });

    const all = Object.values(custMap).map((c) => {
      c.avgOrderValue = c.visitCount > 0 ? c.totalSpent / c.visitCount : 0;
      const topCat = Object.entries(c.catSpend).sort((a, b) => b[1] - a[1])[0];
      c.topCategory = topCat ? topCat[0] : 'General';
      return c;
    });

    const repeatCount = all.filter((c) => c.visitCount >= 2).length;
    const totalCreditExposure = all.reduce((s, c) => s + Math.max(0, c.outstandingDue), 0);
    const repeatRatePercent = all.length > 0 ? (repeatCount / all.length) * 100 : 0;

    const filtered = all
      .filter((c) => {
        if (customerTierFilter !== 'all' && c.loyaltyTier !== customerTierFilter) return false;
        if (customerSegmentFilter === 'repeat' && c.visitCount < 2) return false;
        if (customerSegmentFilter === 'credit_due' && c.outstandingDue <= 0) return false;
        return true;
      })
      .sort((a, b) => {
        const diff =
          sortMetric === 'volume'
            ? b.metersBought - a.metersBought
            : b.totalSpent - a.totalSpent || b.visitCount - a.visitCount;
        return sortDirection === 'desc' ? diff : -diff;
      });

    return {
      rows: filtered,
      totalCount: all.length,
      repeatCount,
      repeatRatePercent,
      totalCreditExposure,
    };
  }, [
    filteredSales,
    customers,
    customerCreditAccounts,
    customerTierFilter,
    customerSegmentFilter,
    sortMetric,
    sortDirection,
  ]);

  // 9. Vendor Sales Performance (Retail Turnover + Sell-Through + Procurement)
  const vendorPerformance = useMemo(() => {
    const list = buildVendorSalesBreakdown({
      suppliers,
      fabrics,
      filteredSales,
      filteredReturns,
      filteredPurchases,
      locationId: selectedLocation,
      categoryFilter: selectedCategory,
      vendorIdFilter: selectedVendor,
      searchQuery: searchFilter,
    });

    const sorted = [...list].sort((a, b) => {
      let diff = 0;
      if (sortMetric === 'profit') diff = b.grossProfit - a.grossProfit;
      else if (sortMetric === 'volume') diff = b.metersSold - a.metersSold;
      else if (sortMetric === 'margin') diff = b.marginPercent - a.marginPercent;
      else diff = b.netRevenue - a.netRevenue || b.totalPurchasedSpend - a.totalPurchasedSpend;
      return sortDirection === 'desc' ? diff : -diff;
    });

    return {
      allVendors: sorted,
      topVendors: [...list].sort((a, b) => b.netRevenue - a.netRevenue).slice(0, 5),
      lowVendors: [...list].sort((a, b) => a.netRevenue - b.netRevenue).slice(0, 5),
    };
  }, [
    suppliers,
    fabrics,
    filteredSales,
    filteredReturns,
    filteredPurchases,
    selectedLocation,
    selectedCategory,
    selectedVendor,
    searchFilter,
    sortMetric,
    sortDirection,
  ]);

  // 10. Staff Performance Benchmarks
  const staffPerformance = useMemo(() => {
    const list = buildStaffSalesBreakdown({
      staffUsers,
      locations,
      fabrics,
      filteredSales,
      filteredReturns,
      staffIdFilter: selectedStaff,
      searchQuery: searchFilter,
    });

    const sorted = [...list].sort((a, b) => {
      let diff = 0;
      if (sortMetric === 'profit') diff = b.grossProfit - a.grossProfit;
      else if (sortMetric === 'volume') diff = b.metersCut - a.metersCut;
      else if (sortMetric === 'margin') diff = b.marginPercent - a.marginPercent;
      else diff = b.netRevenue - a.netRevenue;
      return sortDirection === 'desc' ? diff : -diff;
    });

    return { allStaff: sorted };
  }, [
    staffUsers,
    locations,
    fabrics,
    filteredSales,
    filteredReturns,
    selectedStaff,
    searchFilter,
    sortMetric,
    sortDirection,
  ]);

  // 11. Web Storefront Visitor Scope & Analytics
  const webVisitorScope = useMemo(
    () =>
      filterStorefrontSessions({
        sessions: storefrontSessions || [],
        datePreset,
        customStartDate,
        customEndDate,
        timeOfDay: timePeriod,
        deviceType: webDeviceFilter,
        entryMode: webEntryModeFilter,
        includeStaffPreviews,
        searchQuery: searchFilter,
      }),
    [
      storefrontSessions,
      datePreset,
      customStartDate,
      customEndDate,
      timePeriod,
      webDeviceFilter,
      webEntryModeFilter,
      includeStaffPreviews,
      searchFilter,
    ]
  );

  const webAnalyticsReport = useMemo(
    () =>
      aggregateWebsiteAnalytics({
        sessions: webVisitorScope.filteredSessions,
        fabrics,
        range: 'all',
        includeStaffPreviews: true,
      }),
    [webVisitorScope.filteredSessions, fabrics]
  );

  // 12. Peak Hours, Peak Days & Daypart Traffic Intelligence
  const peakTimeReport = useMemo(
    () =>
      buildPeakTimeAnalytics({
        filteredSales,
        filteredReturns,
        filteredWebSessions: webVisitorScope.filteredSessions,
        fabrics,
      }),
    [filteredSales, filteredReturns, webVisitorScope.filteredSessions, fabrics]
  );

  // 13. All-Operations Enterprise Pulse (Wholesale, Tailoring, Cheques, Shifts, Transfers, Remnants, Chats)
  const operationalPulse = useMemo(
    () =>
      buildOperationalPulseSummary({
        wholesaleOrders: wholesaleOrders || [],
        tailoringOrders: tailoringOrders || [],
        cheques: cheques || [],
        handExchanges: handExchanges || [],
        shifts: shifts || [],
        floatDiscrepancyAlerts: floatDiscrepancyAlerts || [],
        stockTransfers: stockTransfers || [],
        stockTransferNotes: stockTransferNotes || [],
        fabricRemnants: fabricRemnants || [],
        branchChats: branchChats || [],
        filteredReturns,
        datePreset,
        customStartDate,
        customEndDate,
        locationId: selectedLocation,
      }),
    [
      wholesaleOrders,
      tailoringOrders,
      cheques,
      handExchanges,
      shifts,
      floatDiscrepancyAlerts,
      stockTransfers,
      stockTransferNotes,
      fabricRemnants,
      branchChats,
      filteredReturns,
      datePreset,
      customStartDate,
      customEndDate,
      selectedLocation,
    ]
  );

  // 14. Persisted System Alerts & Risk Audit DB Report
  const alertsAudit = useMemo(() => {
    const staffObj = selectedStaff !== 'all' ? staffUsers.find((u) => u.id === selectedStaff) : undefined;
    return filterAndSummarizeSystemAlerts(systemAlerts || [], {
      sourceType: alertSourceFilter,
      category: alertCategoryFilter,
      severity: alertSeverityFilter,
      status: alertStatusFilter,
      locationId: selectedLocation,
      staffId: selectedStaff,
      staffName: staffObj?.name,
      startDate: datePreset !== 'all' ? dateBounds.start : null,
      endDate: datePreset !== 'all' ? dateBounds.end : null,
      timeOfDay: timePeriod,
      searchQuery: searchFilter,
    });
  }, [
    systemAlerts,
    alertSourceFilter,
    alertCategoryFilter,
    alertSeverityFilter,
    alertStatusFilter,
    selectedLocation,
    selectedStaff,
    staffUsers,
    datePreset,
    dateBounds,
    timePeriod,
    searchFilter,
  ]);

  const alertsPrintSummary = useMemo(() => {
    const rows = alertsAudit.rows;
    return {
      total: rows.length,
      active: rows.filter((r) => r.status === 'active').length,
      resolved: rows.filter((r) => r.status === 'resolved').length,
      cleared: rows.filter((r) => r.status === 'cleared').length,
      criticalActive: rows.filter((r) => r.status === 'active' && r.severity === 'critical').length,
      securityActive: rows.filter((r) => r.status === 'active' && r.sourceType === 'security').length,
      floatActive: rows.filter((r) => r.status === 'active' && r.sourceType === 'float_discrepancy').length,
      operationalActive: rows.filter((r) => r.status === 'active' && r.sourceType === 'operational').length,
    };
  }, [alertsAudit.rows]);

  const handleAlertSyncNow = async () => {
    setIsSyncingAlertsDb(true);
    try {
      const res = await syncAlertsToDatabaseNow();
      setPrintNotice(
        res.upsertedCount > 0
          ? `Synced ${res.upsertedCount} alert update(s) to database (${res.totalCount} total).`
          : `Database alerts up to date (${res.totalCount} records).`
      );
      setTimeout(() => setPrintNotice(null), 3000);
    } finally {
      setIsSyncingAlertsDb(false);
    }
  };

  const handleConfirmAlertResolve = (alertId: string) => {
    resolveSystemAlert(
      alertId,
      alertResolutionNote.trim() || `Verified & resolved by ${currentUser?.name || 'Manager'} via Analytics Audit`
    );
    setResolvingAlertId(null);
    setAlertResolutionNote('');
    setPrintNotice('Alert marked Resolved in database.');
    setTimeout(() => setPrintNotice(null), 2600);
  };

  const handleInspectAlertOrigin = (alert: SystemAlertRecord) => {
    if (!alert.navTab) return;
    navigateTo(alert.navTab, {
      subTab: alert.navSubTab,
      filter: alert.navFilter,
      id: alert.navId,
    });
  };

  // CSV Export
  const handleExportCSV = () => {
    let csvContent = '';

    if (activeAnalysisView === 'alerts') {
      const lines: string[] = [
        'SYSTEM ALERTS & RISK AUDIT DB EXPORT',
        `Generated,${sanitizeCsvField(new Date().toLocaleString())}`,
        `Date Period,${sanitizeCsvField(dateBounds.label)}`,
        `Total Filtered,${alertsAudit.filteredCount}`,
        `Active,${alertsPrintSummary.active}`,
        `Resolved,${alertsPrintSummary.resolved}`,
        `Cleared,${alertsPrintSummary.cleared}`,
        '',
        [
          'Alert ID',
          'Timestamp',
          'Source Type',
          'Category',
          'Severity',
          'Status',
          'Title',
          'Summary',
          'Branch',
          'Operator',
          'Metric',
          'Reference ID',
          'Resolved / Cleared By',
          'Resolution Notes',
        ]
          .map(sanitizeCsvField)
          .join(','),
      ];
      alertsAudit.rows.forEach((a) => {
        lines.push(
          [
            a.id,
            a.timestamp || a.createdAt,
            a.sourceType,
            getAlertCategoryLabel(a.category),
            a.severity,
            a.status,
            a.title,
            a.summary,
            a.locationName || a.locationId,
            a.operatorName || 'System',
            a.metricPrimary || '',
            a.referenceId || '',
            a.resolvedBy || a.clearedBy || '',
            a.resolutionNotes || '',
          ]
            .map(sanitizeCsvField)
            .join(',')
        );
      });
      csvContent = lines.join('\n');
    } else if (activeAnalysisView === 'web_visitors') {
      csvContent = buildWebsiteAnalyticsCsv(webAnalyticsReport);
    } else if (activeAnalysisView === 'peak_time') {
      const lines: string[] = [
        'PEAK HOURS & PEAK DAYS ANALYTICS EXPORT',
        `Generated,${sanitizeCsvField(new Date().toLocaleString())}`,
        `Date Period,${sanitizeCsvField(dateBounds.label)}`,
        '',
        'DAY OF WEEK RANKINGS',
        ['Day', 'POS Bills', 'Net Revenue', 'Gross Profit', 'Rev Share %', 'Avg Ticket', 'Web Visits', 'Web Views']
          .map(sanitizeCsvField)
          .join(','),
      ];
      peakTimeReport.dayOfWeekStats.forEach((d) => {
        lines.push(
          [
            d.dayName,
            d.bills,
            formatNum(d.netRevenue, 2),
            formatNum(d.grossProfit, 2),
            formatNum(d.revenueSharePercent, 1),
            formatNum(d.avgTicket, 2),
            d.webSessions,
            d.webProductViews,
          ]
            .map(sanitizeCsvField)
            .join(',')
        );
      });
      lines.push('');
      lines.push('24-HOUR BREAKDOWN');
      lines.push(
        ['Hour', 'POS Bills', 'Net Revenue', 'Avg Ticket', 'Units Sold', 'Web Visits', 'Web Views', 'Web Inquiries']
          .map(sanitizeCsvField)
          .join(',')
      );
      peakTimeReport.hourly24.forEach((h) => {
        lines.push(
          [
            h.label,
            h.bills,
            formatNum(h.netRevenue, 2),
            formatNum(h.avgTicket, 2),
            formatNum(h.unitsSold, 1),
            h.webSessions,
            h.webProductViews,
            h.webInquiries,
          ]
            .map(sanitizeCsvField)
            .join(',')
        );
      });
      csvContent = lines.join('\n');
    } else {
      const lines: string[] = [
        'ANALYTICS INTELLIGENCE EXPORT',
        `Generated,${sanitizeCsvField(new Date().toLocaleString())}`,
        `Date Period,${sanitizeCsvField(dateBounds.label)}`,
        `Net Sales,${formatNum(pnlIntelligence.netSales, 2)}`,
        `Net COGS,${formatNum(pnlIntelligence.costOfGoodsSold, 2)}`,
        `Gross Profit,${formatNum(pnlIntelligence.grossProfit, 2)}`,
        `Operating Expenses,${formatNum(pnlIntelligence.totalOperatingExpenses, 2)}`,
        `Net Profit/Loss,${formatNum(pnlIntelligence.netProfitOrLoss, 2)}`,
        '',
        'PRODUCT PERFORMANCE MATRIX',
        ['Code', 'Name', 'Category', 'Weave', 'Qty Sold', 'Revenue', 'COGS', 'Profit', 'Margin %', 'On Hand']
          .map(sanitizeCsvField)
          .join(','),
      ];

      productMovementStats.allProducts.forEach((p) => {
        lines.push(
          [
            p.fabric?.code || '',
            p.fabric?.name || 'Item',
            p.fabric?.category || '',
            p.fabric?.weave || '',
            formatNum(p.metersSold, 1),
            formatNum(p.revenue, 2),
            formatNum(p.cost, 2),
            formatNum(p.profit, 2),
            formatNum(p.marginPercent, 1),
            formatNum(p.currentStock, 1),
          ]
            .map(sanitizeCsvField)
            .join(',')
        );
      });
      csvContent = lines.join('\n');
    }

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Business_Analytics_${activeAnalysisView}_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setPrintNotice('Analytics CSV downloaded.');
    setTimeout(() => setPrintNotice(null), 2800);
  };

  // Contextual Print Report
  const handlePrintReport = () => {
    const filterSummary = `Period: ${dateBounds.label} | Branch: ${
      selectedLocation === 'all'
        ? 'All'
        : locations.find((l) => l.id === selectedLocation)?.name || selectedLocation
    }`;

    if (activeAnalysisView === 'peak_time') {
      const html = generatePeakTimeAnalyticsStatementHtml({
        peakReport: peakTimeReport,
        settings: storeSettings,
        filterSummary,
      });
      printHtmlDocument(html, 'Peak_Hours_Days_Analytics');
    } else if (activeAnalysisView === 'web_visitors') {
      const html = generateWebVisitorsAnalyticsStatementHtml({
        report: webAnalyticsReport,
        peakWebHourLabel: peakTimeReport.peakWebHour ? peakTimeReport.peakWebHour.label : 'N/A',
        peakWebDayLabel: peakTimeReport.peakWebDay ? peakTimeReport.peakWebDay.dayName : 'N/A',
        settings: storeSettings,
        filterSummary: `${filterSummary} | Device: ${webDeviceFilter} | Entry: ${webEntryModeFilter}`,
      });
      printHtmlDocument(html, 'Web_Visitors_Search_Analytics');
    } else if (activeAnalysisView === 'operations') {
      const html = generateOperationsPulseStatementHtml({
        pulse: operationalPulse,
        settings: storeSettings,
        filterSummary,
      });
      printHtmlDocument(html, 'Operations_Pulse_Analytics');
    } else if (activeAnalysisView === 'inventory_alerts') {
      const html = generateInventoryAuditStatementHtml({
        rows: [...inventoryAudit.neverSoldRows, ...inventoryAudit.unsoldInRangeRows, ...inventoryAudit.lowStockRows],
        totalUnitsInStock: inventoryAudit.totalUnitsInStock,
        totalCostValue: inventoryAudit.totalCostValue,
        totalRetailValue: inventoryAudit.totalRetailValue,
        neverSoldCount: inventoryAudit.neverSoldCount,
        deadStockCostValue: inventoryAudit.deadStockCostValue,
        settings: storeSettings,
        filterSummary,
        statementTitle: 'Inventory Health, Dead Stock & Zero-Sales Audit',
        statementSubtitle: 'Never Sold From Arrival, Unsold in Range & Low-Stock Reorder Queue',
      });
      printHtmlDocument(html, 'Inventory_Health_Audit');
    } else if (activeAnalysisView === 'vendors') {
      const html = generateVendorSalesStatementHtml({
        rows: vendorPerformance.allVendors,
        settings: storeSettings,
        filterSummary,
      });
      printHtmlDocument(html, 'Vendor_Sales_Analytics');
    } else if (activeAnalysisView === 'alerts') {
      const html = generateSystemAlertsStatementHtml({
        rows: alertsAudit.rows,
        summary: alertsPrintSummary,
        settings: storeSettings,
        filterSummary: `${filterSummary} | Source: ${alertSourceFilter} | Severity: ${alertSeverityFilter} | Status: ${alertStatusFilter}`,
      });
      printHtmlDocument(html, 'System_Alerts_Risk_Audit_DB');
    } else if (activeAnalysisView === 'staff') {
      const html = generateStaffSalesStatementHtml({
        rows: staffPerformance.allStaff,
        settings: storeSettings,
        filterSummary,
      });
      printHtmlDocument(html, 'Staff_Performance_Analytics');
    } else {
      const reportsPaper = resolveDocumentPaperProfile(storeSettings, 'reports');
      const reportHtml = `
        <!DOCTYPE html>
        <html>
        <head>
          <title>Executive P&amp;L &amp; Velocity Report</title>
          <style>
            @page { size: ${reportsPaper.pageCssSize}; margin: ${reportsPaper.pageMarginCss}; }
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; font-size: 11px; margin: 0; }
            .header { border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; }
            .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 16px; }
            .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
            .label { font-size: 9px; color: #64748b; text-transform: uppercase; font-weight: 700; }
            .val { font-size: 15px; font-weight: 800; font-family: monospace; margin-top: 3px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
            th { text-align: left; padding: 6px; background: #0f172a; color: #fff; font-size: 9px; text-transform: uppercase; }
            td { padding: 6px; border-bottom: 1px solid #e2e8f0; }
            .num { text-align: right; font-family: monospace; }
            ${buildAdaptiveDocumentCss(reportsPaper)}
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <strong style="font-size: 17px;">${escapeHtml(storeSettings.businessName || 'Textile Store')}</strong>
              <div style="color:#64748b;font-size:10px;">${escapeHtml(filterSummary)}</div>
            </div>
            <div style="text-align:right;font-size:10px;color:#475569;">Printed ${escapeHtml(new Date().toLocaleString())}</div>
          </div>
          <div class="grid">
            <div class="card"><div class="label">Net Sales</div><div class="val">${escapeHtml(currency)}${formatNum(pnlIntelligence.netSales)}</div></div>
            <div class="card"><div class="label">Net COGS</div><div class="val">${escapeHtml(currency)}${formatNum(pnlIntelligence.costOfGoodsSold)}</div></div>
            <div class="card"><div class="label">Gross Profit</div><div class="val">${escapeHtml(currency)}${formatNum(pnlIntelligence.grossProfit)}</div></div>
            <div class="card"><div class="label">Net Operating Profit</div><div class="val">${escapeHtml(currency)}${formatNum(pnlIntelligence.netProfitOrLoss)}</div></div>
          </div>
          <table>
            <thead><tr><th>P&amp;L Line Item</th><th class="num">Amount</th></tr></thead>
            <tbody>
              <tr><td>Gross Retail Sales</td><td class="num">${escapeHtml(currency)}${formatNum(pnlIntelligence.grossSales)}</td></tr>
              <tr><td>Less: Discounts &amp; Loyalty</td><td class="num">-${escapeHtml(currency)}${formatNum(pnlIntelligence.totalDiscount)}</td></tr>
              <tr><td>Less: Product Returns</td><td class="num">-${escapeHtml(currency)}${formatNum(pnlIntelligence.totalReturnsRefunds)}</td></tr>
              <tr><td><strong>Net Sales Realization</strong></td><td class="num"><strong>${escapeHtml(currency)}${formatNum(pnlIntelligence.netSales)}</strong></td></tr>
              <tr><td>Less: Cost of Goods Sold</td><td class="num">-${escapeHtml(currency)}${formatNum(pnlIntelligence.costOfGoodsSold)}</td></tr>
              <tr><td><strong>Gross Trading Profit (${formatNum(pnlIntelligence.grossMarginPercent, 1)}%)</strong></td><td class="num"><strong>${escapeHtml(currency)}${formatNum(pnlIntelligence.grossProfit)}</strong></td></tr>
              <tr><td>Less: Operating Expenses</td><td class="num">-${escapeHtml(currency)}${formatNum(pnlIntelligence.totalOperatingExpenses)}</td></tr>
              <tr><td><strong>Net Profit / (Loss) (${formatNum(pnlIntelligence.netMarginPercent, 1)}%)</strong></td><td class="num"><strong>${escapeHtml(currency)}${formatNum(pnlIntelligence.netProfitOrLoss)}</strong></td></tr>
            </tbody>
          </table>
          <table>
            <thead><tr><th>Top Moving Fabric</th><th>Category</th><th class="num">Sold</th><th class="num">Revenue</th><th class="num">Profit</th></tr></thead>
            <tbody>
              ${productMovementStats.topMoving
                .map(
                  (p) =>
                    `<tr><td>${escapeHtml(p.fabric?.name || '')}</td><td>${escapeHtml(p.fabric?.category || '')}</td><td class="num">${formatNum(p.metersSold, 1)}</td><td class="num">${escapeHtml(currency)}${formatNum(p.revenue)}</td><td class="num">${escapeHtml(currency)}${formatNum(p.profit)}</td></tr>`
                )
                .join('')}
            </tbody>
          </table>
        </body>
        </html>
      `;
      printHtmlDocument(reportHtml, 'Executive_Analytics_Report');
    }

    setPrintNotice('Formatted analytics statement sent to printer!');
    setTimeout(() => setPrintNotice(null), 3000);
  };

  return (
    <div className="w-full bg-slate-50 min-h-screen text-slate-800 p-3 sm:p-6 font-sans space-y-5">
      {/* 1. Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-indigo-600 text-white rounded-xl shadow-xs shrink-0">
            <BarChart2 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              Enterprise Business Intelligence &amp; Analytics
            </h1>
            <p className="text-xs text-slate-500">
              P&amp;L trends, peak hours &amp; peak days, website visitor search demand, dead-stock aging, cohorts, vendors, staff &amp; operations.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={() => setShowAllFilters((v) => !v)}
            className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
            <span>{showAllFilters ? 'Collapse Filters' : 'Expand Filters'}</span>
            {activeFilterCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-mono text-[10px]">
                {activeFilterCount}
              </span>
            )}
          </button>
          {canExportBi && (
            <>
              <button
                onClick={handleExportCSV}
                className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-indigo-600" />
                <span>Export CSV</span>
              </button>
              <button
                onClick={handlePrintReport}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Report</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* 2. EXPANDED MULTI-FILTER CONTROL MATRIX */}
      {showAllFilters && (
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-indigo-600" />
              <span>Multi-Dimensional Analytics Filters</span>
            </span>
            <div className="flex items-center gap-3 text-xs">
              <span className="font-mono text-slate-600">
                <strong>{filteredSales.length}</strong> bills · <strong>{filteredReturns.length}</strong> returns ·{' '}
                <strong>{filteredExpenses.length}</strong> expenses · <strong>{filteredPurchases.length}</strong> POs
              </span>
              {activeFilterCount > 0 && (
                <button
                  onClick={resetAllFilters}
                  className="text-rose-700 hover:text-rose-800 font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  Clear All
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
            <div className="md:col-span-2">
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Search Invoice / SKU / Customer / Vendor
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  placeholder="Search anything..."
                  className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Date Period
              </label>
              <select
                value={datePreset}
                onChange={(e) => setDatePreset(e.target.value as ReportDatePreset)}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
              >
                <option value="all">All Time</option>
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="7days">Last 7 Days</option>
                <option value="30days">Last 30 Days</option>
                <option value="90days">Last 90 Days</option>
                <option value="6months">Past 6 Months</option>
                <option value="this_month">This Month</option>
                <option value="last_month">Last Month</option>
                <option value="this_year">This Year</option>
                <option value="custom">Custom Range...</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Time of Day
              </label>
              <select
                value={timePeriod}
                onChange={(e) => setTimePeriod(e.target.value as TimeOfDayFilter)}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
              >
                <option value="all">All Hours</option>
                <option value="morning">Morning (Open - 12 PM)</option>
                <option value="afternoon">Afternoon (12 PM - 5 PM)</option>
                <option value="evening">Evening (5 PM - Close)</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Branch / Showroom
              </label>
              <select
                value={selectedLocation}
                onChange={(e) => setSelectedLocation(e.target.value)}
                disabled={!isGlobalLocation}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium disabled:opacity-75"
              >
                <option value="all">All Showrooms Consolidated</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Sort By / Order
              </label>
              <div className="flex gap-1">
                <select
                  value={sortMetric}
                  onChange={(e) => setSortMetric(e.target.value as any)}
                  className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
                >
                  <option value="revenue">Revenue</option>
                  <option value="profit">Profit</option>
                  <option value="volume">Volume</option>
                  <option value="margin">Margin %</option>
                </select>
                <button
                  onClick={() => setSortDirection((d) => (d === 'desc' ? 'asc' : 'desc'))}
                  className="px-2 py-1.5 bg-slate-100 border border-slate-300 rounded-lg font-mono font-bold text-slate-800 cursor-pointer shrink-0"
                  title="Toggle ascending/descending"
                >
                  {sortDirection === 'desc' ? '↓' : '↑'}
                </button>
              </div>
            </div>
          </div>

          {/* Row 2: Product, Vendor, Staff, Payment, Status, Dead Stock Threshold */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs pt-2 border-t border-slate-100">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Category</label>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
              >
                <option value="all">All Categories</option>
                {availableCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Weave</label>
              <select
                value={selectedWeave}
                onChange={(e) => setSelectedWeave(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
              >
                <option value="all">All Weaves</option>
                {availableWeaves.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Unit Type</label>
              <select
                value={selectedProductType}
                onChange={(e) => setSelectedProductType(e.target.value as any)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
              >
                <option value="all">Rolls &amp; Ready-Made</option>
                <option value="yards">Meters / Yards Rolls</option>
                <option value="ready_made">Ready-Made Pcs</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Vendor / Mill</label>
              <select
                value={selectedVendor}
                onChange={(e) => setSelectedVendor(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
              >
                <option value="all">All Vendors</option>
                <option value="own_production">Own Production</option>
                {suppliers.map((sup) => (
                  <option key={sup.id} value={sup.id}>
                    {sup.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Cashier / Staff</label>
              <select
                value={selectedStaff}
                onChange={(e) => setSelectedStaff(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
              >
                <option value="all">All Staff</option>
                {staffUsers.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Payment Mode</label>
              <select
                value={selectedPaymentMethod}
                onChange={(e) => setSelectedPaymentMethod(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
              >
                <option value="all">All Modes</option>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
                <option value="upi">UPI / Online</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cheque">Cheque</option>
                <option value="credit">Credit</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Bill Status</label>
              <select
                value={selectedPaymentStatus}
                onChange={(e) => setSelectedPaymentStatus(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
              >
                <option value="all">All Statuses</option>
                <option value="paid">Paid</option>
                <option value="partial">Partial</option>
                <option value="credit">On Credit</option>
                <option value="refunded">Refunded</option>
                <option value="credit_adjusted">Credit Adjusted</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Dead Stock Age</label>
              <select
                value={deadStockThresholdDays}
                onChange={(e) => setDeadStockThresholdDays(Number(e.target.value))}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
              >
                <option value={30}>30+ Days</option>
                <option value={60}>60+ Days</option>
                <option value={90}>90+ Days</option>
                <option value={120}>120+ Days</option>
                <option value={180}>180+ Days</option>
              </select>
            </div>
          </div>

          {datePreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-600">Start Date:</span>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="px-2 py-1 bg-slate-50 border border-slate-300 rounded-md font-mono text-xs"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-slate-600">End Date:</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="px-2 py-1 bg-slate-50 border border-slate-300 rounded-md font-mono text-xs"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. SUB-NAVIGATION */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
        {[
          { id: 'pnl', label: 'P&L & Financial Velocity', icon: <DollarSign className="w-4 h-4" /> },
          { id: 'peak_time', label: 'Peak Hours & Peak Days', icon: <Clock className="w-4 h-4" /> },
          {
            id: 'web_visitors',
            label: 'Web Visitors & Search Demand',
            icon: <Globe className="w-4 h-4" />,
            badge: webAnalyticsReport.totalSessions > 0 ? webAnalyticsReport.totalSessions : undefined,
          },
          { id: 'products', label: 'SKU Matrix, Categories & Weaves', icon: <TrendingUp className="w-4 h-4" /> },
          {
            id: 'inventory_alerts',
            label: 'Dead Stock, Zero-Sales & Reorder',
            icon: <AlertTriangle className="w-4 h-4 text-amber-500" />,
            badge: inventoryAudit.neverSoldCount + inventoryAudit.lowStockCount,
          },
          { id: 'customers', label: 'Customer Cohorts & Credit', icon: <Users className="w-4 h-4" /> },
          { id: 'vendors', label: 'Vendor Retail & Sell-Through', icon: <Building2 className="w-4 h-4" /> },
          { id: 'staff', label: 'Staff Productivity & Margins', icon: <Award className="w-4 h-4" /> },
          { id: 'operations', label: 'All Operations Pulse', icon: <Activity className="w-4 h-4" /> },
          ...(canViewAlerts
            ? [
                {
                  id: 'alerts',
                  label: 'Alerts & Risk Audit DB',
                  icon: <ShieldAlert className="w-4 h-4 text-rose-600" />,
                  badge: alertsAudit.activeCount > 0 ? alertsAudit.activeCount : undefined,
                },
              ]
            : []),
        ].map((tab) => {
          const isActive = activeAnalysisView === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveAnalysisView(tab.id as AnalysisViewId)}
              className={`px-3.5 py-2 rounded-xl font-bold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {typeof tab.badge === 'number' && tab.badge > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                    isActive ? 'bg-white text-indigo-700' : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* =====================================================================
          NEW ANALYTICS VIEWS: PEAK TIME, WEB VISITORS, OPERATIONS PULSE & ALERTS DB
         ===================================================================== */}
      {activeAnalysisView === 'alerts' && canViewAlerts && (
        <div className="space-y-5">
          {/* Alerts KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
                <span>Total DB Alerts (Scoped)</span>
                <Database className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-slate-900">
                {alertsAudit.filteredCount}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {alertsAudit.totalInDb} stored in alert DB · Sec {alertsAudit.bySource.security} · Float {alertsAudit.bySource.float_discrepancy} · Ops {alertsAudit.bySource.operational}
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
                <span>Active Unresolved</span>
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              </div>
              <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-amber-700">
                {alertsPrintSummary.active}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Sec: {alertsPrintSummary.securityActive} · Float: {alertsPrintSummary.floatActive} · Ops: {alertsPrintSummary.operationalActive}
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
                <span>Critical Active Risks</span>
                <ShieldAlert className="w-4 h-4 text-rose-600" />
              </div>
              <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-rose-700">
                {alertsPrintSummary.criticalActive}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                False returns, below-cost &amp; critical dues
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500 uppercase">
                <span>Resolved &amp; Cleared</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-emerald-700">
                {alertsPrintSummary.resolved + alertsPrintSummary.cleared}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {alertsPrintSummary.resolved} resolved · {alertsPrintSummary.cleared} cleared
              </div>
            </div>
          </div>

          {/* Alerts Filter & Database Actions Bar */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Persistent System Alerts &amp; Risk Audit Log
                </h3>
                <p className="text-xs text-slate-500">
                  Cross-branch history of Security Anomalies, Cash Float Discrepancies &amp; Operational Risk Alerts synchronized to DB.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={handleAlertSyncNow}
                  disabled={isSyncingAlertsDb}
                  className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold border border-indigo-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAlertsDb ? 'animate-spin' : ''}`} />
                  <span>{isSyncingAlertsDb ? 'Syncing DB...' : 'Sync DB Alerts Now'}</span>
                </button>
                {canResolveAlerts && alertsPrintSummary.active > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const activeIds = alertsAudit.rows.filter((r) => r.status === 'active').map((r) => r.id);
                      bulkUpdateSystemAlertsStatus(
                        activeIds,
                        'resolved',
                        `Bulk resolved in Analytics Audit by ${currentUser?.name || 'Manager'}`
                      );
                      setPrintNotice(`Marked ${activeIds.length} alert(s) as resolved.`);
                      setTimeout(() => setPrintNotice(null), 2600);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Bulk Resolve Filtered ({alertsPrintSummary.active})</span>
                  </button>
                )}
                {(checkPermission('canManageSettings') || currentUser?.role === 'super_admin') &&
                  alertsAudit.resolvedCount + alertsAudit.clearedCount > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        const removed = await purgeResolvedAndClearedAlerts();
                        setPrintNotice(`Purged ${removed} resolved/cleared alert record(s) from database.`);
                        setTimeout(() => setPrintNotice(null), 2800);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold border border-rose-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Purge Resolved/Cleared</span>
                    </button>
                  )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Alert Source Domain
                </label>
                <select
                  value={alertSourceFilter}
                  onChange={(e) => setAlertSourceFilter(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                >
                  <option value="all">All Sources ({alertsAudit.totalInDb})</option>
                  <option value="security">Security &amp; Fraud ({alertsAudit.bySource.security})</option>
                  <option value="float_discrepancy">Cash Drawer Float ({alertsAudit.bySource.float_discrepancy})</option>
                  <option value="operational">Operational Risks ({alertsAudit.bySource.operational})</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Category
                </label>
                <select
                  value={alertCategoryFilter}
                  onChange={(e) => setAlertCategoryFilter(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
                >
                  <option value="all">All Categories</option>
                  {alertsAudit.availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {getAlertCategoryLabel(cat)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Severity Level
                </label>
                <select
                  value={alertSeverityFilter}
                  onChange={(e) => setAlertSeverityFilter(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
                >
                  <option value="all">All Severities</option>
                  <option value="critical">Critical</option>
                  <option value="warning">Warning</option>
                  <option value="upcoming">Upcoming</option>
                  <option value="info">Info</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Resolution Status
                </label>
                <select
                  value={alertStatusFilter}
                  onChange={(e) => setAlertStatusFilter(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active ({alertsAudit.activeCount})</option>
                  <option value="resolved">Resolved ({alertsAudit.resolvedCount})</option>
                  <option value="cleared">Cleared ({alertsAudit.clearedCount})</option>
                </select>
              </div>
            </div>
          </div>

          {/* Alerts Ledger Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            {alertsAudit.rows.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                <div className="text-sm font-bold text-slate-800">
                  No persisted alerts match your active filters
                </div>
                <p className="text-xs text-slate-500">
                  Adjust filters or click &ldquo;Sync DB Alerts Now&rdquo; to backfill current operational &amp; security records.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                    <tr>
                      <th className="py-3 px-4">Timestamp</th>
                      <th className="py-3 px-4">Source &amp; Category</th>
                      <th className="py-3 px-4">Severity / Status</th>
                      <th className="py-3 px-4">Alert Summary</th>
                      <th className="py-3 px-4">Branch &amp; Operator</th>
                      <th className="py-3 px-4 text-right">Metric</th>
                      <th className="py-3 px-4">Resolution Audit</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {alertsAudit.rows.map((alert) => {
                      const sevColor =
                        alert.severity === 'critical'
                          ? 'text-rose-700 bg-rose-50 border-rose-200'
                          : alert.severity === 'warning'
                          ? 'text-amber-700 bg-amber-50 border-amber-200'
                          : 'text-indigo-700 bg-indigo-50 border-indigo-200';
                      const statusColor =
                        alert.status === 'active'
                          ? 'text-rose-800 bg-rose-100'
                          : alert.status === 'resolved'
                          ? 'text-emerald-800 bg-emerald-100'
                          : 'text-slate-700 bg-slate-200';

                      return (
                        <React.Fragment key={alert.id}>
                          <tr className="hover:bg-slate-50/80 align-top">
                            <td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                              {new Date(alert.timestamp || alert.createdAt).toLocaleString()}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-bold text-slate-900 uppercase text-[10px] tracking-wider">
                                {alert.sourceType.replace('_', ' ')}
                              </div>
                              <div className="text-[11px] text-slate-600">
                                {getAlertCategoryLabel(alert.category)}
                              </div>
                            </td>
                            <td className="py-3 px-4 space-y-1">
                              <span className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase ${sevColor}`}>
                                {alert.severity}
                              </span>
                              <div>
                                <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${statusColor}`}>
                                  {alert.status}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-4 max-w-md">
                              <div className="font-bold text-slate-900">{alert.title}</div>
                              <div className="text-[11px] text-slate-600 mt-0.5">{alert.summary}</div>
                              {alert.referenceId && (
                                <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                                  Ref: {alert.referenceId}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-800">
                                {alert.locationName || alert.locationId}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {alert.operatorName || 'System'}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                              {alert.metricPrimary || '-'}
                              {alert.metricSecondary && (
                                <div className="text-[10px] font-normal text-slate-500">
                                  {alert.metricSecondary}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 max-w-xs">
                              {alert.status === 'active' ? (
                                <span className="text-[11px] text-slate-400">Pending audit</span>
                              ) : (
                                <div className="space-y-0.5 text-[11px]">
                                  <div className="font-semibold text-slate-800">
                                    By: {alert.resolvedBy || alert.clearedBy || 'Manager'}
                                  </div>
                                  {(alert.resolvedAt || alert.clearedAt) && (
                                    <div className="text-[10px] font-mono text-slate-500">
                                      {new Date(alert.resolvedAt || alert.clearedAt || '').toLocaleString()}
                                    </div>
                                  )}
                                  {alert.resolutionNotes && (
                                    <div className="text-[11px] text-slate-600 italic">
                                      {alert.resolutionNotes}
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1 justify-end">
                                {alert.navTab && (
                                  <button
                                    type="button"
                                    onClick={() => handleInspectAlertOrigin(alert)}
                                    title="Inspect origin module"
                                    className="px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-[11px] border border-indigo-200 inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Eye className="w-3 h-3" />
                                    <span>Inspect</span>
                                  </button>
                                )}
                                {canResolveAlerts && alert.status === 'active' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setResolvingAlertId(alert.id);
                                      setAlertResolutionNote('');
                                    }}
                                    className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-[11px] border border-emerald-200 inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>Resolve</span>
                                  </button>
                                )}
                                {canResolveAlerts && alert.status !== 'active' && (
                                  <button
                                    type="button"
                                    onClick={() => reopenSystemAlert(alert.id)}
                                    className="px-2 py-1 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-[11px] border border-amber-200 inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Reopen</span>
                                  </button>
                                )}
                                {canResolveAlerts && alert.status === 'active' && (
                                  <button
                                    type="button"
                                    onClick={() => deleteSystemAlert(alert.id)}
                                    title="Clear from Dashboard (retained in Analysis Alerts DB)"
                                    className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] border border-rose-200 inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>Clear</span>
                                  </button>
                                )}
                                {currentUser?.role === 'super_admin' && alert.status !== 'active' && (
                                  <button
                                    type="button"
                                    onClick={() => deleteSystemAlert(alert.id)}
                                    title="Permanently delete this archived alert from DB"
                                    className="px-2 py-1 rounded bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700 font-bold text-[11px] border border-slate-200 inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>Remove</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {resolvingAlertId === alert.id && (
                            <tr className="bg-emerald-50/50">
                              <td colSpan={8} className="px-4 py-2.5">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                  <span className="font-bold text-emerald-900">Resolution Note:</span>
                                  <input
                                    type="text"
                                    value={alertResolutionNote}
                                    onChange={(e) => setAlertResolutionNote(e.target.value)}
                                    placeholder="Optional audit note (e.g. Stock verified, vendor paid, drawer balanced)..."
                                    className="flex-1 min-w-[220px] px-3 py-1.5 bg-white border border-emerald-300 rounded-lg text-slate-900 focus:outline-none focus:border-emerald-600"
                                    autoFocus
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setResolvingAlertId(null)}
                                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmAlertResolve(alert.id)}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                                  >
                                    Confirm Resolve
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {activeAnalysisView === 'peak_time' && (
        <PeakTimeAnalyticsPanel peakReport={peakTimeReport} currency={currency} />
      )}

      {activeAnalysisView === 'web_visitors' && (
        <WebVisitorsAnalyticsPanel
          webReport={webAnalyticsReport}
          peakReport={peakTimeReport}
          staffPreviewExcludedCount={webVisitorScope.staffPreviewExcludedCount}
          currency={currency}
          deviceFilter={webDeviceFilter}
          onChangeDeviceFilter={setWebDeviceFilter}
          entryModeFilter={webEntryModeFilter}
          onChangeEntryModeFilter={setWebEntryModeFilter}
          includeStaffPreviews={includeStaffPreviews}
          onChangeIncludeStaffPreviews={setIncludeStaffPreviews}
        />
      )}

      {activeAnalysisView === 'operations' && (
        <OperationsPulsePanel pulse={operationalPulse} currency={currency} />
      )}

      {/* =====================================================================
          4.1 VIEW: P&L, TRENDS & HOURLY VELOCITY
         ===================================================================== */}
      {activeAnalysisView === 'pnl' && (
        <div className="space-y-6">
          {/* Primary Financial KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase">
                <span>Net Sales (Excl Tax)</span>
                <ShoppingBag className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="mt-2">
                <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                  {currency}
                  {formatNum(pnlIntelligence.netSales)}
                </span>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Gross: {currency}
                  {formatNum(pnlIntelligence.grossSales)} · Disc: -{currency}
                  {formatNum(pnlIntelligence.totalDiscount)}
                </div>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase">
                <span>Net COGS</span>
                <Layers className="w-4 h-4 text-amber-600" />
              </div>
              <div className="mt-2">
                <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                  {currency}
                  {formatNum(pnlIntelligence.costOfGoodsSold)}
                </span>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {pnlIntelligence.returnedCogs > 0
                    ? `Reversed -${currency}${formatNum(pnlIntelligence.returnedCogs)} on returns`
                    : 'Direct inventory cost dispatched'}
                </div>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase">
                <span>Gross Trading Profit</span>
                <TrendingUp className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="mt-2">
                <span className="text-2xl font-black font-mono tabular-nums text-emerald-700">
                  {currency}
                  {formatNum(pnlIntelligence.grossProfit)}
                </span>
                <div className="text-[11px] font-bold text-emerald-700 mt-0.5">
                  {formatNum(pnlIntelligence.grossMarginPercent, 1)}% Gross Margin
                </div>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase">
                <span>Net Profit / (Loss)</span>
                {pnlIntelligence.netProfitOrLoss >= 0 ? (
                  <ArrowUpRight className="w-4 h-4 text-emerald-600" />
                ) : (
                  <ArrowDownRight className="w-4 h-4 text-rose-600" />
                )}
              </div>
              <div className="mt-2">
                <span
                  className={`text-2xl font-black font-mono tabular-nums ${
                    pnlIntelligence.netProfitOrLoss >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {currency}
                  {formatNum(pnlIntelligence.netProfitOrLoss)}
                </span>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  After {currency}
                  {formatNum(pnlIntelligence.totalOperatingExpenses)} expenses (
                  {formatNum(pnlIntelligence.netMarginPercent, 1)}% Net)
                </div>
              </div>
            </div>
          </div>

          {/* Operational Secondary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white px-4 py-3 rounded-xl border border-slate-200 text-xs">
              <div className="text-slate-500 font-semibold">Output Tax Collected</div>
              <div className="text-lg font-black font-mono tabular-nums text-purple-800 mt-0.5">
                {currency}
                {formatNum(pnlIntelligence.totalTaxCollected)}
              </div>
            </div>
            <div className="bg-white px-4 py-3 rounded-xl border border-slate-200 text-xs">
              <div className="text-slate-500 font-semibold">Returns &amp; Refunds Deducted</div>
              <div className="text-lg font-black font-mono tabular-nums text-amber-800 mt-0.5">
                {currency}
                {formatNum(pnlIntelligence.totalReturnsRefunds)}
              </div>
            </div>
            <div className="bg-white px-4 py-3 rounded-xl border border-slate-200 text-xs">
              <div className="text-slate-500 font-semibold">Vendor Procurement (POs)</div>
              <div className="text-lg font-black font-mono tabular-nums text-slate-900 mt-0.5">
                {currency}
                {formatNum(pnlIntelligence.totalPurchasesProcured)}
              </div>
            </div>
            <div className="bg-white px-4 py-3 rounded-xl border border-slate-200 text-xs">
              <div className="text-slate-500 font-semibold">Avg Net Bill / Units Cut</div>
              <div className="text-lg font-black font-mono tabular-nums text-slate-900 mt-0.5">
                {currency}
                {formatNum(pnlIntelligence.averageOrderValue)} · {formatNum(pnlIntelligence.totalUnitsSold, 1)}u
              </div>
            </div>
          </div>

          {/* Revenue Trend & Hourly Peak Sales Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Daily Trend */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Daily Net Sales vs Gross Profit</h3>
                  <p className="text-xs text-slate-500">Up to last 14 active trading days in filter scope</p>
                </div>
                <BarChart2 className="w-4 h-4 text-indigo-600" />
              </div>

              {pnlIntelligence.dailySeries.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  No dated sales transactions in current filter scope.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {pnlIntelligence.dailySeries.map((d) => {
                    const revPct = Math.max(4, (d.revenue / pnlIntelligence.maxDailyRev) * 100);
                    const profPct = Math.max(0, (Math.max(0, d.profit) / pnlIntelligence.maxDailyRev) * 100);
                    return (
                      <div key={d.dateKey} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="font-semibold text-slate-700">
                            {d.label} <span className="text-slate-400">({d.bills} bills)</span>
                          </span>
                          <span className="font-mono tabular-nums font-bold text-slate-900">
                            {currency}
                            {formatNum(d.revenue, 0)}{' '}
                            <span className="text-emerald-700">
                              (+{currency}
                              {formatNum(d.profit, 0)} GP)
                            </span>
                          </span>
                        </div>
                        <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden relative">
                          <div
                            className="h-full bg-indigo-500 rounded-full"
                            style={{ width: `${Math.min(100, revPct)}%` }}
                          />
                          <div
                            className="h-full bg-emerald-500 rounded-full absolute top-0 left-0 opacity-85"
                            style={{ width: `${Math.min(100, profPct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Hourly Peak Chart + Payment Mix */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Hourly Peak Trading Distribution</h3>
                  <p className="text-xs text-slate-500">Revenue intensity from 8 AM to 10 PM</p>
                </div>
                <Clock className="w-4 h-4 text-amber-600" />
              </div>

              <div className="grid grid-cols-[repeat(15,minmax(0,1fr))] gap-1 items-end h-36 pt-4 border-b border-slate-200 pb-2">
                {pnlIntelligence.hourlySeries.map((h) => {
                  const pct = h.revenue > 0 ? Math.max(8, (h.revenue / pnlIntelligence.maxHourlyRev) * 100) : 3;
                  return (
                    <div
                      key={h.hour}
                      className="flex flex-col items-center justify-end h-full group"
                      title={`${h.hour}:00 — ${h.bills} bills — ${currency}${formatNum(h.revenue)}`}
                    >
                      <div
                        className={`w-full rounded-t transition-all ${
                          h.revenue > 0 ? 'bg-indigo-600 group-hover:bg-indigo-500' : 'bg-slate-200'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                      <span className="text-[9px] font-mono text-slate-500 mt-1">{h.hour}</span>
                    </div>
                  );
                })}
              </div>

              <div>
                <div className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-slate-500" />
                  <span>Payment Settlement Mix</span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  {Object.entries(pnlIntelligence.paymentMix).map(([mode, amt]) => (
                    <div key={mode} className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-[10px] font-bold text-slate-500 uppercase">
                        {mode.replace('_', ' ')}
                      </div>
                      <div className="font-mono font-bold text-slate-900 tabular-nums">
                        {currency}
                        {formatNum(amt, 0)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Income Statement Ledger & Operating Expenses */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2 flex items-center justify-between">
                <span>Formal Income Statement Breakdown</span>
                <span className="text-xs text-indigo-700 font-mono">{dateBounds.label}</span>
              </h3>

              <div className="space-y-1.5 text-xs divide-y divide-slate-100">
                <div className="flex justify-between py-1.5 font-medium text-slate-700">
                  <span>Gross Retail Sales (Excl Tax)</span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    {currency}
                    {formatNum(pnlIntelligence.grossSales)}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 text-rose-700">
                  <span>Less: Line, Bill &amp; Loyalty Discounts</span>
                  <span className="font-mono font-bold tabular-nums">
                    -{currency}
                    {formatNum(pnlIntelligence.totalDiscount)}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 text-amber-700">
                  <span>Less: Product Returns &amp; Credit Notes</span>
                  <span className="font-mono font-bold tabular-nums">
                    -{currency}
                    {formatNum(pnlIntelligence.totalReturnsRefunds)}
                  </span>
                </div>
                <div className="flex justify-between py-2 font-bold text-slate-900 bg-slate-50 px-2 rounded">
                  <span>Net Sales Realization</span>
                  <span className="font-mono tabular-nums">
                    {currency}
                    {formatNum(pnlIntelligence.netSales)}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 text-amber-700">
                  <span>Less: Net Cost of Goods Sold</span>
                  <span className="font-mono font-bold tabular-nums">
                    -{currency}
                    {formatNum(pnlIntelligence.costOfGoodsSold)}
                  </span>
                </div>
                <div className="flex justify-between py-2 font-bold text-emerald-800 bg-emerald-50 px-2 rounded">
                  <span>Gross Profit ({formatNum(pnlIntelligence.grossMarginPercent, 1)}%)</span>
                  <span className="font-mono tabular-nums">
                    {currency}
                    {formatNum(pnlIntelligence.grossProfit)}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 text-slate-600">
                  <span>Less: Operating &amp; Petty Cash Expenses</span>
                  <span className="font-mono font-bold tabular-nums">
                    -{currency}
                    {formatNum(pnlIntelligence.totalOperatingExpenses)}
                  </span>
                </div>
                <div className="flex justify-between py-2.5 font-black text-sm text-slate-900 border-t-2 border-slate-900">
                  <span>Net Operating Profit / (Loss)</span>
                  <span
                    className={`font-mono tabular-nums ${
                      pnlIntelligence.netProfitOrLoss >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {currency}
                    {formatNum(pnlIntelligence.netProfitOrLoss)}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-3">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2 flex items-center justify-between">
                <span>Operating Expenses &amp; Tax Summary</span>
                <span className="text-xs font-mono font-bold text-rose-700">
                  -{currency}
                  {formatNum(pnlIntelligence.totalOperatingExpenses)}
                </span>
              </h3>

              {filteredExpenses.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">
                  No operating expenses logged for this filter scope.
                </div>
              ) : (
                <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                  {filteredExpenses.map((exp) => (
                    <div
                      key={exp.id}
                      className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900">{exp.description}</div>
                        <div className="text-[10px] text-slate-500">
                          {exp.category} · {parseReportDateSafe(exp.date)?.toLocaleDateString() || exp.date}
                        </div>
                      </div>
                      <span className="font-mono font-bold text-rose-700 tabular-nums">
                        -{currency}
                        {formatNum(exp.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {pnlIntelligence.taxSlabs.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-bold text-slate-600 uppercase mb-1.5 flex items-center gap-1">
                    <Receipt className="w-3.5 h-3.5 text-purple-600" />
                    <span>Tax Slab Breakdown</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                    {pnlIntelligence.taxSlabs.map((sl) => (
                      <div key={sl.rate} className="p-2 rounded bg-purple-50 border border-purple-200">
                        <div className="font-bold text-purple-900">{sl.rate}% Slab</div>
                        <div className="font-mono text-[11px] text-purple-800">
                          Tax: {currency}
                          {formatNum(sl.tax)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          4.2 VIEW: SKU MATRIX, CATEGORIES & WEAVES
         ===================================================================== */}
      {activeAnalysisView === 'products' && (
        <div className="space-y-6">
          {/* Category & Weave Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2">
                Category Revenue &amp; Margin Share
              </h3>
              <div className="space-y-2.5 text-xs">
                {productMovementStats.categoryBreakdown.slice(0, 8).map((c) => {
                  const maxCat = Math.max(
                    1,
                    productMovementStats.categoryBreakdown[0]?.revenue || 1
                  );
                  const pct = Math.max(0, (c.revenue / maxCat) * 100);
                  const margin = c.revenue > 0 ? (c.profit / c.revenue) * 100 : 0;
                  return (
                    <div key={c.category} className="space-y-1">
                      <div className="flex justify-between">
                        <span className="font-bold text-slate-800">
                          {c.category}{' '}
                          <span className="text-slate-400 font-normal">({formatNum(c.qty, 1)}u)</span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-900 font-bold">
                          {currency}
                          {formatNum(c.revenue)} ·{' '}
                          <span className="text-emerald-700">{formatNum(margin, 0)}% GP</span>
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2">
                Weave / Fabric Construction Performance
              </h3>
              <div className="space-y-2.5 text-xs">
                {productMovementStats.weaveBreakdown.slice(0, 8).map((w) => {
                  const maxW = Math.max(1, productMovementStats.weaveBreakdown[0]?.revenue || 1);
                  const pct = Math.max(0, (w.revenue / maxW) * 100);
                  return (
                    <div key={w.weave} className="space-y-1">
                      <div className="flex justify-between">
                        <span className="font-bold text-slate-800">
                          {w.weave}{' '}
                          <span className="text-slate-400 font-normal">({formatNum(w.qty, 1)}u)</span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-900 font-bold">
                          {currency}
                          {formatNum(w.revenue)}
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-amber-500 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Top vs Low Moving Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="font-bold text-slate-900 text-sm">Top Fast-Moving Products</h3>
                <TrendingUp className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="space-y-2">
                {productMovementStats.topMoving.length === 0 ? (
                  <div className="text-center py-6 text-xs text-slate-400">No sales in selected filters.</div>
                ) : (
                  productMovementStats.topMoving.map((item, idx) => (
                    <div
                      key={item.fabric?.id || idx}
                      className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-bold text-slate-900 truncate">{item.fabric?.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {item.fabric?.code} · {item.fabric?.category} · {item.txCount} bills
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-bold text-slate-900">
                          {formatNum(item.metersSold, 1)} {item.fabric?.unit || 'm'}
                        </div>
                        <div className="font-mono text-[11px] font-bold text-emerald-700">
                          {currency}
                          {formatNum(item.revenue)}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="font-bold text-slate-900 text-sm">Slow / Zero-Turnover Products</h3>
                <TrendingDown className="w-4 h-4 text-amber-600" />
              </div>
              <div className="space-y-2">
                {productMovementStats.lowMoving.length === 0 ? (
                  <div className="text-center py-6 text-xs text-slate-400">All matching SKUs moving well.</div>
                ) : (
                  productMovementStats.lowMoving.map((item, idx) => (
                    <div
                      key={item.fabric?.id || idx}
                      className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-bold text-slate-900 truncate">{item.fabric?.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {item.fabric?.code} · Stock: {formatNum(item.currentStock, 1)} {item.fabric?.unit || 'm'}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-bold text-amber-800">
                          {formatNum(item.metersSold, 1)} sold
                        </div>
                        <div className="text-[10px] text-slate-500">Needs push</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Complete SKU Matrix Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Complete SKU Profitability Matrix</h3>
                <p className="text-xs text-slate-500">All matching catalog items ranked by selected sort metric</p>
              </div>
              <span className="text-xs font-mono font-bold text-slate-600">
                {productMovementStats.allProducts.length} SKUs
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                  <tr>
                    <th className="py-2.5 px-4">SKU / Code</th>
                    <th className="py-2.5 px-4">Category &amp; Weave</th>
                    <th className="py-2.5 px-4 text-right">Qty Sold</th>
                    <th className="py-2.5 px-4 text-right">Net Revenue</th>
                    <th className="py-2.5 px-4 text-right">COGS</th>
                    <th className="py-2.5 px-4 text-right">Gross Profit</th>
                    <th className="py-2.5 px-4 text-right">Margin %</th>
                    <th className="py-2.5 px-4 text-right">Stock Left</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {productMovementStats.allProducts.map((p) => (
                    <tr key={p.fabric.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4">
                        <div className="font-bold text-slate-900">{p.fabric.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">{p.fabric.code}</div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">
                        {p.fabric.category} {p.fabric.weave ? `· ${p.fabric.weave}` : ''}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                        {formatNum(p.metersSold, 1)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                        {currency}
                        {formatNum(p.revenue)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                        {currency}
                        {formatNum(p.cost)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold ${
                          p.profit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {currency}
                        {formatNum(p.profit)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatNum(p.marginPercent, 1)}%
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatNum(p.currentStock, 1)} {p.fabric.unit || 'm'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          4.3 VIEW: INVENTORY HEALTH, DEAD STOCK & ZERO-SALES SINCE ARRIVAL
         ===================================================================== */}
      {activeAnalysisView === 'inventory_alerts' && (
        <div className="space-y-6">
          {/* Health KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Zero Sales From Arrival</div>
              <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-rose-700">
                {inventoryAudit.neverSoldCount} SKUs
              </div>
              <div className="text-[11px] text-slate-500">Not a single piece sold ever</div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Unsold in Selected Period</div>
              <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-amber-700">
                {inventoryAudit.unsoldInRangeCount} SKUs
              </div>
              <div className="text-[11px] text-slate-500">Zero movement in {dateBounds.label}</div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Dead Stock Capital Tied Up</div>
              <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-slate-900">
                {currency}
                {formatNum(inventoryAudit.deadStockCostValue)}
              </div>
              <div className="text-[11px] text-slate-500">
                {inventoryAudit.deadStockCount} items &ge; {deadStockThresholdDays}d stagnant
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Low / Out-of-Stock Alerts</div>
              <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-rose-700">
                {inventoryAudit.lowStockCount} Low / {inventoryAudit.outOfStockCount} Out
              </div>
              <div className="text-[11px] text-slate-500">Immediate reorder review</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Zero Sales Since Arrival */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Not a Single Piece Sold From Arrival
                  </h3>
                  <p className="text-xs text-slate-500">
                    In-stock items with zero all-time recorded retail sales
                  </p>
                </div>
                <Timer className="w-4 h-4 text-rose-600" />
              </div>

              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                {inventoryAudit.neverSoldRows.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400">
                    Every active SKU has recorded at least one sale!
                  </div>
                ) : (
                  inventoryAudit.neverSoldRows.map((r) => (
                    <div
                      key={r.fabric.id}
                      className="p-3 rounded-lg border border-rose-200 bg-rose-50/40 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900">{r.fabric.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {r.vendorName} · Arrived {r.arrivalDate || 'Legacy'}{' '}
                          {r.daysSinceArrival !== null ? `(${r.daysSinceArrival}d ago)` : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-bold text-rose-800">
                          {formatNum(r.currentStock, 1)} {r.fabric.unit || 'm'}
                        </div>
                        <div className="font-mono text-[11px] text-slate-700">
                          {currency}
                          {formatNum(r.costValue)} tied up
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Low & Out of Stock Reorder Queue */}
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Low Stock &amp; Out-of-Stock Reorder Queue
                  </h3>
                  <p className="text-xs text-slate-500">SKUs at or below safety stock threshold</p>
                </div>
                <PackageX className="w-4 h-4 text-amber-600" />
              </div>

              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                {inventoryAudit.lowStockRows.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400">
                    All filtered SKUs are healthy above reorder levels.
                  </div>
                ) : (
                  inventoryAudit.lowStockRows.map((r) => (
                    <div
                      key={r.fabric.id}
                      className="p-3 rounded-lg border border-amber-200 bg-amber-50/40 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900">{r.fabric.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {r.fabric.code} · {r.vendorName} · Min {r.lowStockThreshold}
                          {r.fabric.unit || 'm'}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-black text-rose-700">
                          {formatNum(r.currentStock, 1)} {r.fabric.unit || 'm'} Left
                        </div>
                        <div className="text-[11px] text-slate-600">{r.statusLabel}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          4.4 VIEW: CUSTOMER COHORTS & CREDIT EXPOSURE
         ===================================================================== */}
      {activeAnalysisView === 'customers' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Active Buyers in Scope</div>
              <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-slate-900">
                {customerIntelligence.totalCount}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Repeat Buyers (2+ Visits)</div>
              <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-emerald-700">
                {customerIntelligence.repeatCount} ({formatNum(customerIntelligence.repeatRatePercent, 0)}%)
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Credit Exposure Outstanding</div>
              <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-rose-700">
                {currency}
                {formatNum(customerIntelligence.totalCreditExposure)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Segment / Tier Filter</div>
              <div className="mt-1.5 flex gap-1.5 text-xs">
                <select
                  value={customerTierFilter}
                  onChange={(e) => setCustomerTierFilter(e.target.value as any)}
                  className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded-lg font-medium"
                >
                  <option value="all">All Tiers</option>
                  <option value="Platinum">Platinum</option>
                  <option value="Gold">Gold</option>
                  <option value="Silver">Silver</option>
                </select>
                <select
                  value={customerSegmentFilter}
                  onChange={(e) => setCustomerSegmentFilter(e.target.value as any)}
                  className="w-full px-2 py-1 bg-slate-50 border border-slate-300 rounded-lg font-medium"
                >
                  <option value="all">All Buyers</option>
                  <option value="repeat">Repeat Only</option>
                  <option value="credit_due">With Credit Due</option>
                </select>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Customer Cohort &amp; Credit Intelligence</h3>
                <p className="text-xs text-slate-500">
                  Ranked by spend, repeat visits, favorite category &amp; current credit exposure
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-slate-600">
                {customerIntelligence.rows.length} Customers
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                  <tr>
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Customer &amp; City</th>
                    <th className="py-3 px-4">Phone</th>
                    <th className="py-3 px-4 text-center">Visits</th>
                    <th className="py-3 px-4">Top Category</th>
                    <th className="py-3 px-4 text-right">Units Bought</th>
                    <th className="py-3 px-4 text-right">Avg Ticket</th>
                    <th className="py-3 px-4 text-right">Total Spend</th>
                    <th className="py-3 px-4 text-right">Credit Due</th>
                    <th className="py-3 px-4 text-center">Tier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customerIntelligence.rows.map((cust, idx) => (
                    <tr key={cust.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4 font-mono text-slate-500">#{idx + 1}</td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{cust.name}</div>
                        <div className="text-[11px] text-slate-500">{cust.city}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">{cust.phone}</td>
                      <td className="py-3 px-4 text-center font-mono font-bold text-indigo-700">
                        {cust.visitCount}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{cust.topCategory}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatNum(cust.metersBought, 1)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {currency}
                        {formatNum(cust.avgOrderValue)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                        {currency}
                        {formatNum(cust.totalSpent)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${
                          cust.outstandingDue > 0 ? 'text-rose-700' : 'text-slate-400'
                        }`}
                      >
                        {cust.outstandingDue > 0 ? `${currency}${formatNum(cust.outstandingDue)}` : '-'}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            cust.loyaltyTier === 'Platinum'
                              ? 'bg-purple-100 text-purple-800 border border-purple-300'
                              : cust.loyaltyTier === 'Gold'
                              ? 'bg-amber-100 text-amber-800 border border-amber-300'
                              : 'bg-slate-100 text-slate-700 border border-slate-300'
                          }`}
                        >
                          {cust.loyaltyTier}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          4.5 VIEW: VENDOR RETAIL TURNOVER & SELL-THROUGH
         ===================================================================== */}
      {activeAnalysisView === 'vendors' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2">
                Top Performing Vendors (Retail Sales &amp; Margin)
              </h3>
              <div className="space-y-2">
                {vendorPerformance.topVendors.map((v, idx) => (
                  <div
                    key={v.vendorId}
                    className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        #{idx + 1} {v.vendorName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {v.skuCount} SKUs · {v.metersSold.toFixed(1)} sold · Sell-thru{' '}
                        {v.sellThroughPercent.toFixed(0)}%
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono font-black text-slate-900">
                        {currency}
                        {formatNum(v.netRevenue)}
                      </div>
                      <div className="font-mono text-[11px] font-bold text-emerald-700">
                        GP {currency}
                        {formatNum(v.grossProfit)} ({v.marginPercent.toFixed(0)}%)
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2">
                Lowest Retail Velocity Vendors
              </h3>
              <div className="space-y-2">
                {vendorPerformance.lowVendors.map((v, idx) => (
                  <div
                    key={v.vendorId}
                    className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        #{idx + 1} {v.vendorName}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Stock: {v.currentStockQty.toFixed(1)}u ({currency}
                        {formatNum(v.currentStockCostValue)} cost)
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono font-bold text-amber-800">
                        {currency}
                        {formatNum(v.netRevenue)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Payable: {currency}
                        {formatNum(v.outstandingPayable)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-sm">Consolidated Vendor Intelligence Table</h3>
              <span className="text-xs font-mono font-bold text-slate-600">
                {vendorPerformance.allVendors.length} Vendors
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                  <tr>
                    <th className="py-3 px-4">Vendor / Mill</th>
                    <th className="py-3 px-4 text-center">SKUs / Orders</th>
                    <th className="py-3 px-4 text-right">Qty Sold</th>
                    <th className="py-3 px-4 text-right">Net Retail Revenue</th>
                    <th className="py-3 px-4 text-right">Gross Profit</th>
                    <th className="py-3 px-4 text-right">Margin</th>
                    <th className="py-3 px-4 text-right">Sell-Thru</th>
                    <th className="py-3 px-4 text-right">PO Spend</th>
                    <th className="py-3 px-4 text-right">Payable Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {vendorPerformance.allVendors.map((v) => (
                    <tr key={v.vendorId} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{v.vendorName}</div>
                        <div className="text-[11px] text-slate-500">
                          {v.category} · {v.city}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center font-mono">
                        {v.skuCount} / {v.ordersCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatNum(v.metersSold, 1)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                        {currency}
                        {formatNum(v.netRevenue)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                        {currency}
                        {formatNum(v.grossProfit)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatNum(v.marginPercent, 1)}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatNum(v.sellThroughPercent, 0)}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {currency}
                        {formatNum(v.totalPurchasedSpend)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-rose-700">
                        {v.outstandingPayable > 0
                          ? `${currency}${formatNum(v.outstandingPayable)}`
                          : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          4.6 VIEW: STAFF PRODUCTIVITY & MARGIN BENCHMARKS
         ===================================================================== */}
      {activeAnalysisView === 'staff' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">
                Staff Sales, Discount Discipline &amp; Margin Benchmarks
              </h3>
              <p className="text-xs text-slate-500">
                Tracks gross sales, approved discounts, return rate, net revenue, and gross profit by cashier
              </p>
            </div>
            <span className="text-xs font-mono font-bold text-slate-600">
              {staffPerformance.allStaff.length} Employees
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                <tr>
                  <th className="py-3 px-4">#</th>
                  <th className="py-3 px-4">Staff Member</th>
                  <th className="py-3 px-4 text-right">Bills</th>
                  <th className="py-3 px-4 text-right">Returns</th>
                  <th className="py-3 px-4 text-right">Qty Cut</th>
                  <th className="py-3 px-4 text-right">Discounts</th>
                  <th className="py-3 px-4 text-right">Net Revenue</th>
                  <th className="py-3 px-4 text-right">Gross Profit</th>
                  <th className="py-3 px-4 text-right">Margin</th>
                  <th className="py-3 px-4 text-right">Avg Ticket</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffPerformance.allStaff.map((st, idx) => (
                  <tr key={st.staffId} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono text-slate-500">#{idx + 1}</td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{st.staffName}</div>
                      <div className="text-[11px] text-slate-500">
                        {st.role.replace(/_/g, ' ')} · {st.assignedLocationName}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                      {st.billsCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-700">
                      {st.returnCount} ({formatNum(st.returnRatePercent, 1)}%)
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatNum(st.metersCut, 1)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-rose-700">
                      {currency}
                      {formatNum(st.discountsGranted)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                      <div>
                        {currency}
                        {formatNum(st.netRevenue)}
                      </div>
                      <div className="text-[10px] font-normal text-slate-500">
                        Cash {currency}
                        {formatNum(st.cashCollected, 0)} · Dig {currency}
                        {formatNum(st.digitalAndCardCollected, 0)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                      {currency}
                      {formatNum(st.grossProfit)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatNum(st.marginPercent, 1)}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {currency}
                      {formatNum(st.averageBillValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {printNotice && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 border border-slate-700">
          <Printer className="w-5 h-5 text-indigo-400 shrink-0" />
          <div>
            <div className="text-xs font-bold">{printNotice}</div>
            <div className="text-[10px] text-slate-300">Clean formatted report ready</div>
          </div>
        </div>
      )}
    </div>
  );
};
