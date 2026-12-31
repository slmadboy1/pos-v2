import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import { printHtmlDocument } from '../../utils/printReceipt';
import { buildCsvRow, downloadCsvFile } from '../../utils/csvHelpers';
import { isSaleVoided } from '../../utils/profitCalculation';
import {
  ReportDatePreset,
  TimeOfDayFilter,
  PartyTypeFilter,
  PartyDirectionFilter,
  InventoryStockFilterMode,
  parseReportDateSafe,
  computeDateBounds,
  getSalePaymentMethodsList,
  resolveFabricSupplier,
  buildPartyBalancesStatement,
  buildInventoryAuditReport,
  buildVendorSalesBreakdown,
  buildStaffSalesBreakdown,
  buildCustomerStatementReport,
  buildSupplierStatementReport,
  buildExpenseReport,
  buildSaleReturnReport,
  buildPurchaseReport,
  buildProductMovementReport,
  buildProfitAndLossReport,
} from '../../utils/reportingAnalyticsUtils';
import {
  generatePartyBalancesStatementHtml,
  generateInventoryAuditStatementHtml,
  generateVendorSalesStatementHtml,
  generateStaffSalesStatementHtml,
  generateSalesTaxStatementHtml,
  generateCustomerStatementHtml,
  generateSupplierStatementHtml,
  generateExpenseReportHtml,
  generateSaleReturnReportHtml,
  generatePurchaseReportHtml,
  generateProductMovementReportHtml,
  generateProfitAndLossStatementHtml,
} from '../../utils/printDocumentGenerators';
import {
  DollarSign,
  TrendingUp,
  Receipt,
  Scissors,
  Building2,
  Share2,
  Download,
  Filter,
  Printer,
  Users,
  Package,
  ArchiveX,
  UserCheck,
  Search,
  RotateCcw,
  SlidersHorizontal,
  ArrowDownLeft,
  ArrowUpRight,
  AlertTriangle,
  Tag,
  CheckCircle2,
  FileSpreadsheet,
  Truck,
  ArrowLeftRight,
  Wallet,
} from 'lucide-react';

type ReportTabId =
  | 'sales_tax'
  | 'customer_statement'
  | 'supplier_statement'
  | 'expense_report'
  | 'sale_return_report'
  | 'inventory_stock'
  | 'purchase_report'
  | 'product_movement'
  | 'profit_and_loss'
  | 'party_balances'
  | 'dead_stock'
  | 'by_vendor'
  | 'by_staff';

export const SalesReports: React.FC = () => {
  const {
    sales,
    returns,
    fabrics,
    locations,
    suppliers,
    supplierTransactions,
    supplierInvoices,
    inwardPurchaseOrders,
    goodsReceivedNotes,
    vendorReturns,
    customers,
    customerCreditAccounts,
    customerCreditTxs,
    cashTransactions,
    stockTransfers,
    stockTransferNotes,
    staffUsers,
    sendWhatsAppNotification,
    storeSettings,
    currentLocation,
    isGlobalLocation,
    checkModuleFeature,
  } = useApp();

  const canExportReports = checkModuleFeature('reports', 'export_reports');
  const currency = getCurrencySymbol(storeSettings);

  // Active Statement Tab
  const [activeTab, setActiveTab] = useState<ReportTabId>('sales_tax');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  // Universal Filters
  const [datePreset, setDatePreset] = useState<ReportDatePreset>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDayFilter>('all');
  const [selectedLocationId, setSelectedLocationId] = useState<string>(
    isGlobalLocation ? 'all' : currentLocation.id
  );
  const [searchQuery, setSearchQuery] = useState('');

  // Product / Transaction Attribute Filters
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [weaveFilter, setWeaveFilter] = useState('all');
  const [productTypeFilter, setProductTypeFilter] = useState<'all' | 'yards' | 'ready_made'>('all');
  const [vendorFilter, setVendorFilter] = useState('all');
  const [staffFilter, setStaffFilter] = useState('all');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string>('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<string>('all');

  // Party Balance Filters (Collect / Pay)
  const [partyTypeFilter, setPartyTypeFilter] = useState<PartyTypeFilter>('all');
  const [partyDirectionFilter, setPartyDirectionFilter] = useState<PartyDirectionFilter>('all');
  const [partyCategoryFilter, setPartyCategoryFilter] = useState<string>('all');
  const [partyCityFilter, setPartyCityFilter] = useState<string>('all');
  const [minBalanceAmount, setMinBalanceAmount] = useState<number>(0);

  // Inventory & Dead Stock Filters
  const [inventoryStockMode, setInventoryStockMode] = useState<InventoryStockFilterMode>('all');
  const [deadStockMode, setDeadStockMode] = useState<InventoryStockFilterMode>('never_sold_from_arrival');
  const [deadStockDaysThreshold, setDeadStockDaysThreshold] = useState<number>(60);
  const [minArrivalAgeDays, setMinArrivalAgeDays] = useState<number>(0);

  // Extended 9-Report Specific Filters
  const [statementCustomerId, setStatementCustomerId] = useState<string>('all');
  const [statementSupplierId, setStatementSupplierId] = useState<string>('all');
  const [expenseScopeFilter, setExpenseScopeFilter] = useState<
    'opex_only' | 'expense' | 'petty_cash' | 'all_outflows'
  >('opex_only');
  const [returnTypeFilter, setReturnTypeFilter] = useState<
    'all' | 'cash_refund' | 'exchange' | 'credit_adjustment' | 'deferred_voucher' | 'pos_return'
  >('all');
  const [purchaseStatusFilter, setPurchaseStatusFilter] = useState<string>('all');
  const [onlyMovedProducts, setOnlyMovedProducts] = useState<boolean>(false);

  // Sort Control
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  useEffect(() => {
    setSelectedLocationId(isGlobalLocation ? 'all' : currentLocation.id);
  }, [isGlobalLocation, currentLocation.id]);

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3200);
  };

  // Dynamic Filter Options derived from live catalog
  const availableCategories = useMemo(() => {
    const set = new Set<string>(storeSettings.customCategories || []);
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
    let count = 0;
    if (datePreset !== 'all') count++;
    if (timeOfDay !== 'all') count++;
    if (isGlobalLocation && selectedLocationId !== 'all') count++;
    if (searchQuery.trim()) count++;
    if (categoryFilter !== 'all') count++;
    if (weaveFilter !== 'all') count++;
    if (productTypeFilter !== 'all') count++;
    if (vendorFilter !== 'all') count++;
    if (staffFilter !== 'all') count++;
    if (paymentMethodFilter !== 'all') count++;
    if (paymentStatusFilter !== 'all') count++;
    if (partyTypeFilter !== 'all') count++;
    if (partyDirectionFilter !== 'all') count++;
    if (partyCategoryFilter !== 'all') count++;
    if (partyCityFilter !== 'all') count++;
    if (minBalanceAmount > 0) count++;
    if (activeTab === 'inventory_stock' && inventoryStockMode !== 'all') count++;
    if (minArrivalAgeDays > 0) count++;
    return count;
  }, [
    datePreset,
    timeOfDay,
    isGlobalLocation,
    selectedLocationId,
    searchQuery,
    categoryFilter,
    weaveFilter,
    productTypeFilter,
    vendorFilter,
    staffFilter,
    paymentMethodFilter,
    paymentStatusFilter,
    partyTypeFilter,
    partyDirectionFilter,
    partyCategoryFilter,
    partyCityFilter,
    minBalanceAmount,
    activeTab,
    inventoryStockMode,
    minArrivalAgeDays,
  ]);

  const resetAllFilters = () => {
    setDatePreset('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setTimeOfDay('all');
    setSelectedLocationId(isGlobalLocation ? 'all' : currentLocation.id);
    setSearchQuery('');
    setCategoryFilter('all');
    setWeaveFilter('all');
    setProductTypeFilter('all');
    setVendorFilter('all');
    setStaffFilter('all');
    setPaymentMethodFilter('all');
    setPaymentStatusFilter('all');
    setPartyTypeFilter('all');
    setPartyDirectionFilter('all');
    setPartyCategoryFilter('all');
    setPartyCityFilter('all');
    setMinBalanceAmount(0);
    setInventoryStockMode('all');
    setDeadStockMode('never_sold_from_arrival');
    setDeadStockDaysThreshold(60);
    setMinArrivalAgeDays(0);
    setStatementCustomerId('all');
    setStatementSupplierId('all');
    setExpenseScopeFilter('opex_only');
    setReturnTypeFilter('all');
    setPurchaseStatusFilter('all');
    setOnlyMovedProducts(false);
    setSortOrder('desc');
  };

  // Helper: Check if a sale item matches product/vendor/category/weave/productType filters
  const doesItemMatchCatalogFilters = (
    itemFabric: any
  ): boolean => {
    const matched = itemFabric?.id
      ? fabrics.find((f) => f.id === itemFabric.id) || itemFabric
      : itemFabric;
    if (categoryFilter !== 'all' && matched?.category !== categoryFilter) return false;
    if (weaveFilter !== 'all' && matched?.weave !== weaveFilter) return false;
    if (productTypeFilter !== 'all') {
      const pType =
        matched?.productType ||
        (matched?.unit === 'pieces' || matched?.unit === 'pcs' ? 'ready_made' : 'yards');
      if (pType !== productTypeFilter) return false;
    }
    if (vendorFilter !== 'all') {
      const v = resolveFabricSupplier(matched, suppliers);
      if (v.id !== vendorFilter) return false;
    }
    return true;
  };

  // 1. Filtered Sales (void-safe + strict null-date exclusion)
  const filteredSales = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sales
      .filter((s) => {
        if (!s || isSaleVoided(s)) return false;
        if (selectedLocationId !== 'all' && s.locationId !== selectedLocationId) return false;
        if (staffFilter !== 'all' && s.cashierId !== staffFilter) return false;
        if (paymentStatusFilter !== 'all' && s.paymentStatus !== paymentStatusFilter) return false;

        const dt = parseReportDateSafe(s.date || (s as any).timestamp || (s as any).createdAt);
        if (datePreset !== 'all' && (!dt || dt < dateBounds.start || dt > dateBounds.end)) {
          return false;
        }
        if (timeOfDay !== 'all' && dt) {
          const hrs = dt.getHours();
          if (timeOfDay === 'morning' && hrs >= 12) return false;
          if (timeOfDay === 'afternoon' && (hrs < 12 || hrs >= 17)) return false;
          if (timeOfDay === 'evening' && hrs < 17) return false;
        }

        if (paymentMethodFilter !== 'all') {
          const methods = getSalePaymentMethodsList(s);
          if (!methods.includes(paymentMethodFilter)) return false;
        }

        const items = Array.isArray(s.items) ? s.items : [];
        if (
          categoryFilter !== 'all' ||
          weaveFilter !== 'all' ||
          productTypeFilter !== 'all' ||
          vendorFilter !== 'all'
        ) {
          const anyMatch = items.some((it) => doesItemMatchCatalogFilters(it?.fabric));
          if (!anyMatch) return false;
        }

        if (q) {
          const itemText = items
            .map((it) => `${it.fabric?.name || ''} ${it.fabric?.code || ''} ${it.fabric?.barcode || ''}`)
            .join(' ');
          const hay = [s.invoiceNumber, s.customerName, s.customerPhone, s.cashierName, itemText]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }

        return true;
      })
      .sort((a, b) => {
        const ta = parseReportDateSafe(a.date)?.getTime() || 0;
        const tb = parseReportDateSafe(b.date)?.getTime() || 0;
        return sortOrder === 'desc' ? tb - ta : ta - tb;
      });
  }, [
    sales,
    selectedLocationId,
    staffFilter,
    paymentStatusFilter,
    datePreset,
    dateBounds,
    timeOfDay,
    paymentMethodFilter,
    categoryFilter,
    weaveFilter,
    productTypeFilter,
    vendorFilter,
    searchQuery,
    sortOrder,
    fabrics,
    suppliers,
  ]);

  // 2. Filtered Returns (strict null-date exclusion)
  const filteredReturns = useMemo(() => {
    return returns.filter((ret) => {
      if (!ret) return false;
      if (selectedLocationId !== 'all' && ret.locationId !== selectedLocationId) return false;
      const dt = parseReportDateSafe(ret.date);
      if (datePreset !== 'all' && (!dt || dt < dateBounds.start || dt > dateBounds.end)) {
        return false;
      }
      if (staffFilter !== 'all') {
        const staffObj = staffUsers.find((u) => u.id === staffFilter);
        if (staffObj && ret.processedBy && ret.processedBy !== staffObj.name) return false;
      }
      return true;
    });
  }, [returns, selectedLocationId, datePreset, dateBounds, staffFilter, staffUsers]);

  // 3. Filtered Purchases (strict null-date exclusion)
  const filteredPurchases = useMemo(() => {
    return supplierTransactions.filter((tx) => {
      if (!tx || tx.type !== 'purchase_bill') return false;
      if (selectedLocationId !== 'all' && tx.locationId && tx.locationId !== selectedLocationId) return false;
      if (vendorFilter !== 'all' && tx.supplierId !== vendorFilter) return false;
      const dt = parseReportDateSafe(tx.date);
      if (datePreset !== 'all' && (!dt || dt < dateBounds.start || dt > dateBounds.end)) {
        return false;
      }
      return true;
    });
  }, [supplierTransactions, selectedLocationId, vendorFilter, datePreset, dateBounds]);

  // 4. Sales & Tax Aggregates
  const salesStats = useMemo(() => {
    let totalRevenue = 0;
    let totalTax = 0;
    let totalMetersSold = 0;
    let totalDiscounts = 0;

    const paymentTotals: Record<string, number> = {
      cash: 0,
      card: 0,
      upi: 0,
      bank_transfer: 0,
      cheque: 0,
      credit: 0,
    };

    const taxSlabMap: Record<number, { rate: number; taxable: number; tax: number }> = {};
    const categoryRevenueMap: Record<string, number> = {};
    const locationSalesMap: Record<string, number> = {};
    const fabricSalesMap: Record<string, { name: string; code: string; meters: number; revenue: number }> = {};

    filteredSales.forEach((s) => {
      totalRevenue += Number(s.grandTotal) || 0;
      totalTax += Number(s.taxTotal) || 0;
      totalDiscounts += (Number(s.discountTotal) || 0) + (Number(s.loyaltyDiscount) || 0);
      locationSalesMap[s.locationId] = (locationSalesMap[s.locationId] || 0) + (Number(s.grandTotal) || 0);

      if (s.payments) {
        paymentTotals.cash += Number(s.payments.cash || 0);
        paymentTotals.card += Number(s.payments.card || 0);
        paymentTotals.upi += Number(s.payments.upiOnline || (s.payments as any).upi || 0);
        paymentTotals.bank_transfer += Number((s.payments as any).bank_transfer || 0);
        paymentTotals.cheque += Number(s.payments.cheque || 0);
        paymentTotals.credit += Number(s.payments.creditHandExchange || (s.payments as any).credit || 0);
      }

      if (Array.isArray(s.taxBreakdown) && s.taxBreakdown.length > 0) {
        s.taxBreakdown.forEach((tb) => {
          const rate = Number(tb.taxRate || 0);
          if (!taxSlabMap[rate]) taxSlabMap[rate] = { rate, taxable: 0, tax: 0 };
          taxSlabMap[rate].taxable += Number(tb.taxableAmount || 0);
          taxSlabMap[rate].tax += Number(tb.taxAmount || 0);
        });
      }

      const items = Array.isArray(s.items) ? s.items : [];
      items.forEach((item) => {
        const sign = item.isReturn ? -1 : 1;
        const qty = (Number(item.quantity) || 0) * sign;
        totalMetersSold += qty;

        const itPrice = Number(item.unitPrice ?? (item as any).price ?? item.fabric?.retailPrice ?? 0);
        const discPct = Number(item.discountPercent) || 0;
        const rawTotal = Number((item as any).total ?? Math.abs(qty) * itPrice * (1 - discPct / 100));
        const itTotal = item.isReturn ? -Math.abs(rawTotal) : rawTotal;

        const cat = item.fabric?.category || 'Other';
        categoryRevenueMap[cat] = (categoryRevenueMap[cat] || 0) + itTotal;

        const fabricId = item.fabric?.id || (item as any).fabricId || 'unknown';
        if (!fabricSalesMap[fabricId]) {
          fabricSalesMap[fabricId] = {
            name: item.fabric?.name || 'Fabric',
            code: item.fabric?.code || '',
            meters: 0,
            revenue: 0,
          };
        }
        fabricSalesMap[fabricId].meters += qty;
        fabricSalesMap[fabricId].revenue += itTotal;
      });
    });

    const taxSlabTotals = Object.values(taxSlabMap).sort((a, b) => a.rate - b.rate);
    const averageOrderValue = filteredSales.length > 0 ? totalRevenue / filteredSales.length : 0;
    const topFabrics = Object.values(fabricSalesMap)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    return {
      totalRevenue,
      totalTax,
      totalMetersSold,
      totalDiscounts,
      averageOrderValue,
      paymentTotals,
      taxSlabTotals,
      categoryRevenueMap,
      locationSalesMap,
      topFabrics,
    };
  }, [filteredSales]);

  // 5. Party Balances Statement (Vendors & Customers — Collect / Pay)
  const partyStatement = useMemo(() => {
    const res = buildPartyBalancesStatement({
      suppliers,
      supplierTransactions,
      vendorReturns,
      customers,
      customerCreditAccounts,
      customerCreditTxs,
      sales,
      partyType: partyTypeFilter,
      direction: partyDirectionFilter,
      categoryFilter: partyCategoryFilter,
      cityFilter: partyCityFilter,
      locationId: selectedLocationId,
      datePreset,
      customStartDate,
      customEndDate,
      minAmount: minBalanceAmount,
      searchQuery,
    });
    if (sortOrder === 'asc') {
      res.rows = [...res.rows].reverse();
    }
    return res;
  }, [
    suppliers,
    supplierTransactions,
    vendorReturns,
    customers,
    customerCreditAccounts,
    customerCreditTxs,
    sales,
    partyTypeFilter,
    partyDirectionFilter,
    partyCategoryFilter,
    partyCityFilter,
    selectedLocationId,
    datePreset,
    customStartDate,
    customEndDate,
    minBalanceAmount,
    searchQuery,
    sortOrder,
  ]);

  // 6. Inventory Stock Report & Dead Stock / Unsold Audit
  const activeStockMode =
    activeTab === 'dead_stock' ? deadStockMode : inventoryStockMode;

  const inventoryAudit = useMemo(() => {
    const res = buildInventoryAuditReport({
      fabrics,
      sales,
      returns,
      suppliers,
      supplierTransactions,
      locationId: selectedLocationId,
      datePreset,
      customStartDate,
      customEndDate,
      stockMode: activeStockMode,
      categoryFilter,
      weaveFilter,
      vendorIdFilter: vendorFilter,
      productTypeFilter,
      minArrivalAgeDays,
      deadStockDaysThreshold,
      searchQuery,
    });

    const sortedRows = [...res.rows].sort((a, b) => {
      if (activeTab === 'dead_stock') {
        const valDiff = b.costValue - a.costValue;
        return sortOrder === 'desc' ? valDiff : -valDiff;
      }
      const stockDiff = b.costValue - a.costValue;
      return sortOrder === 'desc' ? stockDiff : -stockDiff;
    });

    return { ...res, rows: sortedRows };
  }, [
    fabrics,
    sales,
    returns,
    suppliers,
    supplierTransactions,
    selectedLocationId,
    datePreset,
    customStartDate,
    customEndDate,
    activeStockMode,
    categoryFilter,
    weaveFilter,
    vendorFilter,
    productTypeFilter,
    minArrivalAgeDays,
    deadStockDaysThreshold,
    searchQuery,
    activeTab,
    sortOrder,
  ]);

  // 7. Vendor Sales Breakdown
  const vendorBreakdown = useMemo(() => {
    const rows = buildVendorSalesBreakdown({
      suppliers,
      fabrics,
      filteredSales,
      filteredReturns,
      filteredPurchases,
      locationId: selectedLocationId,
      categoryFilter,
      vendorIdFilter: vendorFilter,
      searchQuery,
    });
    return sortOrder === 'asc' ? [...rows].reverse() : rows;
  }, [
    suppliers,
    fabrics,
    filteredSales,
    filteredReturns,
    filteredPurchases,
    selectedLocationId,
    categoryFilter,
    vendorFilter,
    searchQuery,
    sortOrder,
  ]);

  // 8. Staff Sales Breakdown
  const staffBreakdown = useMemo(() => {
    const rows = buildStaffSalesBreakdown({
      staffUsers,
      locations,
      fabrics,
      filteredSales,
      filteredReturns,
      staffIdFilter: staffFilter,
      searchQuery,
    });
    return sortOrder === 'asc' ? [...rows].reverse() : rows;
  }, [staffUsers, locations, fabrics, filteredSales, filteredReturns, staffFilter, searchQuery, sortOrder]);

  // 9. Extended Core Reports (Customer Statement, Supplier Statement, Expense, Sale Return, Purchase, Product Movement, P&L)
  const customerStatement = useMemo(
    () =>
      buildCustomerStatementReport({
        customers,
        customerCreditAccounts,
        customerCreditTxs,
        sales,
        returns,
        locations,
        customerId: statementCustomerId,
        locationId: selectedLocationId,
        datePreset,
        customStartDate,
        customEndDate,
        searchQuery,
      }),
    [
      customers,
      customerCreditAccounts,
      customerCreditTxs,
      sales,
      returns,
      locations,
      statementCustomerId,
      selectedLocationId,
      datePreset,
      customStartDate,
      customEndDate,
      searchQuery,
    ]
  );

  const supplierStatementReport = useMemo(
    () =>
      buildSupplierStatementReport({
        suppliers,
        supplierTransactions,
        vendorReturns,
        supplierInvoices,
        inwardPurchaseOrders,
        fabrics,
        locations,
        supplierId: statementSupplierId,
        locationId: selectedLocationId,
        datePreset,
        customStartDate,
        customEndDate,
        searchQuery,
        currencySymbol: currency,
      }),
    [
      suppliers,
      supplierTransactions,
      vendorReturns,
      supplierInvoices,
      inwardPurchaseOrders,
      fabrics,
      locations,
      statementSupplierId,
      selectedLocationId,
      datePreset,
      customStartDate,
      customEndDate,
      searchQuery,
      currency,
    ]
  );

  const expenseReport = useMemo(
    () =>
      buildExpenseReport({
        cashTransactions,
        locations,
        locationId: selectedLocationId,
        datePreset,
        customStartDate,
        customEndDate,
        categoryFilter: expenseScopeFilter,
        searchQuery,
      }),
    [
      cashTransactions,
      locations,
      selectedLocationId,
      datePreset,
      customStartDate,
      customEndDate,
      expenseScopeFilter,
      searchQuery,
    ]
  );

  const saleReturnReport = useMemo(
    () =>
      buildSaleReturnReport({
        returns,
        sales,
        locations,
        locationId: selectedLocationId,
        datePreset,
        customStartDate,
        customEndDate,
        returnTypeFilter,
        searchQuery,
      }),
    [
      returns,
      sales,
      locations,
      selectedLocationId,
      datePreset,
      customStartDate,
      customEndDate,
      returnTypeFilter,
      searchQuery,
    ]
  );

  const purchaseReport = useMemo(
    () =>
      buildPurchaseReport({
        suppliers,
        supplierTransactions,
        supplierInvoices,
        inwardPurchaseOrders,
        goodsReceivedNotes,
        locations,
        locationId: selectedLocationId,
        datePreset,
        customStartDate,
        customEndDate,
        supplierIdFilter: vendorFilter,
        statusFilter: purchaseStatusFilter,
        searchQuery,
      }),
    [
      suppliers,
      supplierTransactions,
      supplierInvoices,
      inwardPurchaseOrders,
      goodsReceivedNotes,
      locations,
      selectedLocationId,
      datePreset,
      customStartDate,
      customEndDate,
      vendorFilter,
      purchaseStatusFilter,
      searchQuery,
    ]
  );

  const productMovementReport = useMemo(
    () =>
      buildProductMovementReport({
        fabrics,
        sales,
        returns,
        supplierTransactions,
        goodsReceivedNotes,
        stockTransfers,
        stockTransferNotes,
        suppliers,
        locationId: selectedLocationId,
        datePreset,
        customStartDate,
        customEndDate,
        categoryFilter,
        searchQuery,
        onlyMovedInPeriod: onlyMovedProducts,
      }),
    [
      fabrics,
      sales,
      returns,
      supplierTransactions,
      goodsReceivedNotes,
      stockTransfers,
      stockTransferNotes,
      suppliers,
      selectedLocationId,
      datePreset,
      customStartDate,
      customEndDate,
      categoryFilter,
      searchQuery,
      onlyMovedProducts,
    ]
  );

  const profitAndLossReport = useMemo(
    () =>
      buildProfitAndLossReport({
        sales,
        returns,
        fabrics,
        cashTransactions,
        supplierTransactions,
        locations,
        locationId: selectedLocationId,
        datePreset,
        customStartDate,
        customEndDate,
      }),
    [
      sales,
      returns,
      fabrics,
      cashTransactions,
      supplierTransactions,
      locations,
      selectedLocationId,
      datePreset,
      customStartDate,
      customEndDate,
    ]
  );

  // Human-readable Filter Summary for Printable Header
  const filterSummaryText = useMemo(() => {
    const parts: string[] = [];
    const locName =
      selectedLocationId === 'all'
        ? 'All Branches'
        : locations.find((l) => l.id === selectedLocationId)?.name || selectedLocationId;
    parts.push(`Branch: ${locName}`);
    parts.push(`Period: ${dateBounds.label}`);
    if (timeOfDay !== 'all') parts.push(`Shift: ${timeOfDay}`);
    if (categoryFilter !== 'all') parts.push(`Category: ${categoryFilter}`);
    if (weaveFilter !== 'all') parts.push(`Weave: ${weaveFilter}`);
    if (productTypeFilter !== 'all') parts.push(`Type: ${productTypeFilter}`);
    if (vendorFilter !== 'all') {
      const vn = suppliers.find((s) => s.id === vendorFilter)?.name || vendorFilter;
      parts.push(`Vendor: ${vn}`);
    }
    if (staffFilter !== 'all') {
      const sn = staffUsers.find((u) => u.id === staffFilter)?.name || staffFilter;
      parts.push(`Staff: ${sn}`);
    }
    if (paymentMethodFilter !== 'all') parts.push(`Payment: ${paymentMethodFilter.toUpperCase()}`);
    if (paymentStatusFilter !== 'all') parts.push(`Status: ${paymentStatusFilter.toUpperCase()}`);
    if (activeTab === 'party_balances') {
      if (partyTypeFilter !== 'all') parts.push(`Role: ${partyTypeFilter}`);
      if (partyDirectionFilter !== 'all') parts.push(`Direction: ${partyDirectionFilter}`);
      if (partyCityFilter !== 'all') parts.push(`City: ${partyCityFilter}`);
      if (minBalanceAmount > 0) parts.push(`Min Bal: ${currency}${minBalanceAmount}`);
    }
    if (activeTab === 'inventory_stock' || activeTab === 'dead_stock') {
      parts.push(`Stock Audit: ${activeStockMode.replace(/_/g, ' ')}`);
      if (minArrivalAgeDays > 0) parts.push(`Min Age: ${minArrivalAgeDays}d`);
      if (activeTab === 'dead_stock') parts.push(`Dead Threshold: ${deadStockDaysThreshold}d`);
    }
    if (searchQuery.trim()) parts.push(`Search: "${searchQuery.trim()}"`);
    return parts.join(' | ');
  }, [
    selectedLocationId,
    locations,
    dateBounds.label,
    timeOfDay,
    categoryFilter,
    weaveFilter,
    productTypeFilter,
    vendorFilter,
    suppliers,
    staffFilter,
    staffUsers,
    paymentMethodFilter,
    paymentStatusFilter,
    activeTab,
    partyTypeFilter,
    partyDirectionFilter,
    partyCityFilter,
    minBalanceAmount,
    currency,
    activeStockMode,
    minArrivalAgeDays,
    deadStockDaysThreshold,
    searchQuery,
  ]);

  // Contextual Statement Printing Handler
  const handlePrintActiveStatement = () => {
    if (activeTab === 'sales_tax') {
      const html = generateSalesTaxStatementHtml({
        sales: filteredSales,
        totalRevenue: salesStats.totalRevenue,
        totalTax: salesStats.totalTax,
        totalDiscounts: salesStats.totalDiscounts,
        totalMetersSold: salesStats.totalMetersSold,
        paymentTotals: salesStats.paymentTotals,
        taxSlabTotals: salesStats.taxSlabTotals,
        settings: storeSettings,
        filterSummary: filterSummaryText,
      });
      printHtmlDocument(html, 'Sales_Tax_Statement');
      showToast('Sales & Tax Statement sent to print dialog.');
      return;
    }

    if (activeTab === 'party_balances') {
      const html = generatePartyBalancesStatementHtml({
        rows: partyStatement.rows,
        totalToCollect: partyStatement.totalToCollect,
        totalToPay: partyStatement.totalToPay,
        netBalance: partyStatement.netBalance,
        settings: storeSettings,
        filterSummary: filterSummaryText,
      });
      printHtmlDocument(html, 'Vendors_Customers_Collect_Pay_Statement');
      showToast('Party Balances (Collect / Pay) Statement sent to print dialog.');
      return;
    }

    if (activeTab === 'inventory_stock' || activeTab === 'dead_stock') {
      const isDead = activeTab === 'dead_stock';
      const html = generateInventoryAuditStatementHtml({
        rows: inventoryAudit.rows,
        totalUnitsInStock: inventoryAudit.totalUnitsInStock,
        totalCostValue: inventoryAudit.totalCostValue,
        totalRetailValue: inventoryAudit.totalRetailValue,
        neverSoldCount: inventoryAudit.neverSoldCount,
        deadStockCostValue: inventoryAudit.deadStockCostValue,
        settings: storeSettings,
        filterSummary: filterSummaryText,
        statementTitle: isDead
          ? 'Dead Stock & Unsold Inventory Statement'
          : 'Inventory Stock & Asset Valuation Statement',
        statementSubtitle: isDead
          ? `Zero-Sales Since Arrival & Unsold Items Audit (${dateBounds.label})`
          : 'Consolidated On-Hand Stock, Asset Cost & Potential Retail Valuation',
      });
      printHtmlDocument(
        html,
        isDead ? 'Dead_Stock_Unsold_Statement' : 'Inventory_Stock_Valuation_Statement'
      );
      showToast(
        isDead
          ? 'Dead Stock & Unsold Items Statement sent to print dialog.'
          : 'Inventory Stock Report sent to print dialog.'
      );
      return;
    }

    if (activeTab === 'by_vendor') {
      const html = generateVendorSalesStatementHtml({
        rows: vendorBreakdown,
        settings: storeSettings,
        filterSummary: filterSummaryText,
      });
      printHtmlDocument(html, 'Sales_By_Vendor_Statement');
      showToast('Vendor & Mill Sales Statement sent to print dialog.');
      return;
    }

    if (activeTab === 'by_staff') {
      const html = generateStaffSalesStatementHtml({
        rows: staffBreakdown,
        settings: storeSettings,
        filterSummary: filterSummaryText,
      });
      printHtmlDocument(html, 'Sales_By_Staff_Statement');
      showToast('Staff & Cashier Sales Statement sent to print dialog.');
      return;
    }

    if (activeTab === 'customer_statement') {
      const html = generateCustomerStatementHtml({
        report: customerStatement,
        settings: storeSettings,
        filterSummary: filterSummaryText,
      });
      printHtmlDocument(html, 'Customer_Statement');
      showToast('Customer Statement sent to print dialog.');
      return;
    }

    if (activeTab === 'supplier_statement') {
      const html = generateSupplierStatementHtml({
        report: supplierStatementReport,
        settings: storeSettings,
        filterSummary: filterSummaryText,
      });
      printHtmlDocument(html, 'Supplier_Statement');
      showToast('Supplier Statement sent to print dialog.');
      return;
    }

    if (activeTab === 'expense_report') {
      const html = generateExpenseReportHtml({
        report: expenseReport,
        settings: storeSettings,
        filterSummary: filterSummaryText,
      });
      printHtmlDocument(html, 'Expense_Report');
      showToast('Expense Report sent to print dialog.');
      return;
    }

    if (activeTab === 'sale_return_report') {
      const html = generateSaleReturnReportHtml({
        report: saleReturnReport,
        settings: storeSettings,
        filterSummary: filterSummaryText,
      });
      printHtmlDocument(html, 'Sale_Return_Report');
      showToast('Sale Return Report sent to print dialog.');
      return;
    }

    if (activeTab === 'purchase_report') {
      const html = generatePurchaseReportHtml({
        report: purchaseReport,
        settings: storeSettings,
        filterSummary: filterSummaryText,
      });
      printHtmlDocument(html, 'Purchase_Report');
      showToast('Purchase Report sent to print dialog.');
      return;
    }

    if (activeTab === 'product_movement') {
      const html = generateProductMovementReportHtml({
        report: productMovementReport,
        settings: storeSettings,
        filterSummary: filterSummaryText,
      });
      printHtmlDocument(html, 'Product_Movement_Report');
      showToast('Product Movement Report sent to print dialog.');
      return;
    }

    if (activeTab === 'profit_and_loss') {
      const html = generateProfitAndLossStatementHtml({
        report: profitAndLossReport,
        settings: storeSettings,
        filterSummary: filterSummaryText,
      });
      printHtmlDocument(html, 'Profit_And_Loss_Report');
      showToast('Profit & Loss Statement sent to print dialog.');
    }
  };

  // Contextual CSV Export Handler (UTF-8 BOM + Injection-Safe)
  const handleExportActiveCsv = () => {
    const lines: string[] = [
      buildCsvRow(['REPORT STATEMENT', activeTab.toUpperCase()]),
      buildCsvRow(['FILTERS', filterSummaryText]),
      buildCsvRow(['GENERATED', new Date().toLocaleString()]),
      '',
    ];

    if (activeTab === 'sales_tax') {
      lines.push(
        buildCsvRow(['Invoice #', 'Date', 'Customer', 'Phone', 'Cashier', 'Subtotal', 'Discount', 'Tax', 'Grand Total', 'Payment Method', 'Status'])
      );
      filteredSales.forEach((s) => {
        lines.push(
          buildCsvRow([
            s.invoiceNumber,
            s.date,
            s.customerName || 'Walk-in',
            s.customerPhone || '',
            s.cashierName || '',
            Number(s.subtotal || 0).toFixed(2),
            Number(s.discountTotal || 0).toFixed(2),
            Number(s.taxTotal || 0).toFixed(2),
            Number(s.grandTotal || 0).toFixed(2),
            getSalePaymentMethodsList(s).join(' / '),
            s.paymentStatus || 'paid',
          ])
        );
      });
    } else if (activeTab === 'customer_statement') {
      if (customerStatement.selectedCustomerId !== 'all' && customerStatement.selectedCustomer) {
        lines.push(
          buildCsvRow(['Customer', customerStatement.selectedCustomer.name, 'Opening Balance', customerStatement.openingBalance.toFixed(2), 'Closing Balance', customerStatement.closingBalance.toFixed(2)])
        );
        lines.push(
          buildCsvRow(['Date', 'Reference #', 'Entry Type', 'Mode', 'Branch', 'Particulars', 'Billed (+)', 'Paid / Return (-)', 'Running Balance'])
        );
        customerStatement.entries.forEach((e) => {
          lines.push(
            buildCsvRow([
              e.date,
              e.referenceNumber,
              e.typeLabel,
              e.paymentMethod,
              e.branchName,
              e.particulars,
              e.debitAmount.toFixed(2),
              e.creditAmount.toFixed(2),
              e.runningBalance.toFixed(2),
            ])
          );
        });
      } else {
        lines.push(
          buildCsvRow(['Customer', 'Phone', 'City', 'Tier', 'Opening Bal', 'Billed', 'Collected', 'Returns', 'Closing Balance', 'Credit Limit', 'Status'])
        );
        customerStatement.summaryRows.forEach((r) => {
          lines.push(
            buildCsvRow([
              r.name,
              r.phone,
              r.city,
              r.loyaltyTier,
              r.openingBalance.toFixed(2),
              r.billedInPeriod.toFixed(2),
              r.collectedInPeriod.toFixed(2),
              r.returnsInPeriod.toFixed(2),
              r.closingBalance.toFixed(2),
              r.creditLimit.toFixed(2),
              r.status,
            ])
          );
        });
      }
    } else if (activeTab === 'supplier_statement') {
      if (supplierStatementReport.selectedSupplierId !== 'all' && supplierStatementReport.statement) {
        const stmt = supplierStatementReport.statement;
        lines.push(
          buildCsvRow(['Supplier', supplierStatementReport.selectedSupplier?.name || '', 'Opening Payable', stmt.openingBalance.toFixed(2), 'Closing Payable', stmt.closingBalance.toFixed(2)])
        );
        lines.push(
          buildCsvRow(['Date', 'Reference #', 'Type', 'Method', 'Particulars', 'Purchase (+)', 'Paid / RTV (-)', 'Running Payable'])
        );
        stmt.rows.forEach((r) => {
          lines.push(
            buildCsvRow([
              r.date,
              r.referenceNumber,
              r.typeLabel,
              r.paymentMethodLabel,
              r.particulars,
              r.purchaseAmount.toFixed(2),
              r.creditOrPaidAmount.toFixed(2),
              r.runningBalance.toFixed(2),
            ])
          );
        });
      } else {
        lines.push(
          buildCsvRow(['Supplier', 'Company', 'Category', 'Phone', 'City', 'Opening AP', 'Purchases', 'Payments', 'RTV Returns', 'Closing Payable', 'Status'])
        );
        supplierStatementReport.summaryRows.forEach((r) => {
          lines.push(
            buildCsvRow([
              r.name,
              r.companyName,
              r.category,
              r.phone,
              r.city,
              r.openingPayable.toFixed(2),
              r.purchasesInPeriod.toFixed(2),
              r.paymentsInPeriod.toFixed(2),
              r.returnsInPeriod.toFixed(2),
              r.closingPayable.toFixed(2),
              r.status,
            ])
          );
        });
      }
    } else if (activeTab === 'expense_report') {
      lines.push(
        buildCsvRow(['Date', 'Category', 'Description', 'Paid To', 'Paid From', 'Branch', 'Handled By', 'Ref #', 'Amount'])
      );
      expenseReport.rows.forEach((r) => {
        lines.push(
          buildCsvRow([
            r.date,
            r.categoryLabel,
            r.description,
            r.paidTo,
            r.paidFrom,
            r.branchName,
            r.handledBy,
            r.referenceId,
            r.amount.toFixed(2),
          ])
        );
      });
    } else if (activeTab === 'sale_return_report') {
      lines.push(
        buildCsvRow(['Date', 'Return #', 'Original Invoice', 'Customer', 'Phone', 'Return Type', 'Settlement', 'Branch', 'Staff', 'Qty', 'Refund Value', 'Exch Recovered', 'Net Outflow', 'Reason'])
      );
      saleReturnReport.rows.forEach((r) => {
        lines.push(
          buildCsvRow([
            r.date,
            r.returnNumber,
            r.originalInvoiceNumber,
            r.customerName,
            r.customerPhone,
            r.returnType,
            r.settlementMethod,
            r.branchName,
            r.processedBy,
            r.returnedQty.toFixed(2),
            r.totalRefundValue.toFixed(2),
            r.exchangeRecoveredValue.toFixed(2),
            r.netImpactValue.toFixed(2),
            r.reason,
          ])
        );
      });
    } else if (activeTab === 'purchase_report') {
      lines.push(
        buildCsvRow(['Date', 'Doc #', 'Doc Type', 'Supplier', 'Branch', 'Status', 'Method', 'Qty', 'Subtotal', 'Tax', 'Total', 'Paid', 'Balance Due', 'Items'])
      );
      purchaseReport.rows.forEach((r) => {
        lines.push(
          buildCsvRow([
            r.date,
            r.docNumber,
            r.docTypeLabel,
            r.supplierName,
            r.branchName,
            r.status,
            r.paymentMethod,
            r.qtyUnits.toFixed(2),
            r.subtotal.toFixed(2),
            r.taxTotal.toFixed(2),
            r.grandTotal.toFixed(2),
            r.paidAmount.toFixed(2),
            r.balanceDue.toFixed(2),
            r.itemSummary,
          ])
        );
      });
    } else if (activeTab === 'product_movement') {
      lines.push(
        buildCsvRow(['Code', 'Product', 'Category', 'Vendor', 'Est Open', 'Purchased In', 'Transfer In', 'Returned In', 'Sold Out', 'Transfer Out', 'Net Movement', 'Closing Stock', 'Sales Revenue', 'COGS', 'Gross Profit', 'Sell-Through %'])
      );
      productMovementReport.rows.forEach((r) => {
        lines.push(
          buildCsvRow([
            r.code,
            r.name,
            r.category,
            r.vendorName,
            r.estimatedOpeningStock.toFixed(2),
            r.purchasedInQty.toFixed(2),
            r.transfersInQty.toFixed(2),
            r.returnedInQty.toFixed(2),
            r.soldOutQty.toFixed(2),
            r.transfersOutQty.toFixed(2),
            r.netMovementQty.toFixed(2),
            r.closingStock.toFixed(2),
            r.salesRevenue.toFixed(2),
            r.cogs.toFixed(2),
            r.grossProfit.toFixed(2),
            r.sellThroughPercent.toFixed(1),
          ])
        );
      });
    } else if (activeTab === 'profit_and_loss') {
      lines.push(
        buildCsvRow(['Account Code', 'Income Statement Line Item', 'Section', 'Amount', 'Notes'])
      );
      profitAndLossReport.lines.forEach((ln) => {
        lines.push(
          buildCsvRow([
            ln.code,
            ln.label,
            ln.section.toUpperCase(),
            ln.amount.toFixed(2),
            ln.note || '',
          ])
        );
      });
    } else if (activeTab === 'party_balances') {
      lines.push(
        buildCsvRow(['Party Name', 'Role', 'Category', 'Phone', 'City', 'Total Billed/Purchased', 'Paid/Collected', 'To Collect (+)', 'To Pay (-)', 'Status'])
      );
      partyStatement.rows.forEach((r) => {
        lines.push(
          buildCsvRow([
            r.name,
            r.partyRoleLabel,
            r.category,
            r.phone,
            r.city,
            r.totalBilledOrPurchased.toFixed(2),
            r.totalPaidOrCollected.toFixed(2),
            r.amountToCollect.toFixed(2),
            r.amountToPay.toFixed(2),
            r.status,
          ])
        );
      });
    } else if (activeTab === 'inventory_stock' || activeTab === 'dead_stock') {
      lines.push(
        buildCsvRow(['Code', 'Fabric Name', 'Category', 'Weave', 'Vendor', 'Arrival Date', 'Days In Store', 'Sold Ever', 'Sold Period', 'Current Stock', 'Cost Value', 'Retail Value', 'Status'])
      );
      inventoryAudit.rows.forEach((r) => {
        lines.push(
          buildCsvRow([
            r.fabric.code,
            r.fabric.name,
            r.fabric.category,
            r.fabric.weave || '',
            r.vendorName,
            r.arrivalDate || 'Legacy',
            r.daysSinceArrival ?? '',
            r.soldAllTime.toFixed(1),
            r.soldInRange.toFixed(1),
            r.currentStock.toFixed(1),
            r.costValue.toFixed(2),
            r.retailValue.toFixed(2),
            r.statusLabel,
          ])
        );
      });
    } else if (activeTab === 'by_vendor') {
      lines.push(
        buildCsvRow(['Vendor', 'Category', 'City', 'SKUs', 'Orders', 'Qty Sold', 'Net Revenue', 'COGS', 'Gross Profit', 'Margin %', 'Stock Qty', 'Sell-Through %', 'PO Spend', 'Payable Due'])
      );
      vendorBreakdown.forEach((r) => {
        lines.push(
          buildCsvRow([
            r.vendorName,
            r.category,
            r.city,
            r.skuCount,
            r.ordersCount,
            r.metersSold.toFixed(1),
            r.netRevenue.toFixed(2),
            r.cogs.toFixed(2),
            r.grossProfit.toFixed(2),
            r.marginPercent.toFixed(1),
            r.currentStockQty.toFixed(1),
            r.sellThroughPercent.toFixed(1),
            r.totalPurchasedSpend.toFixed(2),
            r.outstandingPayable.toFixed(2),
          ])
        );
      });
    } else if (activeTab === 'by_staff') {
      lines.push(
        buildCsvRow(['Staff', 'Role', 'Branch', 'Bills', 'Returns', 'Return Rate %', 'Qty Cut', 'Gross Sales', 'Discounts', 'Net Revenue', 'Gross Profit', 'Avg Ticket'])
      );
      staffBreakdown.forEach((r) => {
        lines.push(
          buildCsvRow([
            r.staffName,
            r.role,
            r.assignedLocationName,
            r.billsCount,
            r.returnCount,
            r.returnRatePercent.toFixed(1),
            r.metersCut.toFixed(1),
            r.grossSales.toFixed(2),
            r.discountsGranted.toFixed(2),
            r.netRevenue.toFixed(2),
            r.grossProfit.toFixed(2),
            r.averageBillValue.toFixed(2),
          ])
        );
      });
    }

    downloadCsvFile(`Statement_${activeTab}_${new Date().toISOString().slice(0, 10)}.csv`, lines);
    showToast('CSV export downloaded.');
  };

  const tabItems: Array<{ id: ReportTabId; label: string; icon: React.ReactNode }> = [
    { id: 'sales_tax', label: 'Sales Report', icon: <Receipt className="w-4 h-4" /> },
    { id: 'customer_statement', label: 'Customer Statement', icon: <Users className="w-4 h-4" /> },
    { id: 'supplier_statement', label: 'Supplier Statement', icon: <Building2 className="w-4 h-4" /> },
    { id: 'expense_report', label: 'Expense Report', icon: <Wallet className="w-4 h-4" /> },
    { id: 'sale_return_report', label: 'Sale Return Report', icon: <RotateCcw className="w-4 h-4" /> },
    { id: 'inventory_stock', label: 'Inventory Report', icon: <Package className="w-4 h-4" /> },
    { id: 'purchase_report', label: 'Purchase Report', icon: <Truck className="w-4 h-4" /> },
    { id: 'product_movement', label: 'Product Movement Report', icon: <ArrowLeftRight className="w-4 h-4" /> },
    { id: 'profit_and_loss', label: 'Profit & Loss Report', icon: <FileSpreadsheet className="w-4 h-4" /> },
    { id: 'party_balances', label: 'Collect / Pay Balances', icon: <ArrowDownLeft className="w-4 h-4" /> },
    { id: 'dead_stock', label: 'Dead Stock & Unsold', icon: <ArchiveX className="w-4 h-4" /> },
    { id: 'by_vendor', label: 'By Vendor / Mill', icon: <Tag className="w-4 h-4" /> },
    { id: 'by_staff', label: 'By Staff / Cashier', icon: <UserCheck className="w-4 h-4" /> },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Header & Statement Print / Export Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">
            Reports & Printable Accounting Statements
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Print official A4 statements for party receivables/payables, stock valuation, unsold dead stock, vendor turnover & staff performance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={() => setShowAdvancedFilters((v) => !v)}
            className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
            <span>{showAdvancedFilters ? 'Hide Filters' : 'All Filters'}</span>
            {activeFilterCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-mono text-[10px]">
                {activeFilterCount}
              </span>
            )}
          </button>

          {canExportReports && (
            <>
              <button
                onClick={handleExportActiveCsv}
                className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-indigo-600" />
                <span>Export CSV</span>
              </button>

              <button
                onClick={handlePrintActiveStatement}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Print Statement</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Statement Sub-Navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
        {tabItems.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl font-bold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                isActive
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.id === 'dead_stock' && inventoryAudit.neverSoldCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                    isActive ? 'bg-rose-500 text-white' : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {inventoryAudit.neverSoldCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Comprehensive Filter Panel (All Available Options) */}
      {showAdvancedFilters && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wider">
              <Filter className="w-3.5 h-3.5 text-indigo-600" />
              <span>Statement Filter Controls</span>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="text-slate-500 font-medium hidden sm:inline">
                Scope: <strong className="text-slate-800">{dateBounds.label}</strong>
              </span>
              {activeFilterCount > 0 && (
                <button
                  onClick={resetAllFilters}
                  className="text-rose-700 hover:text-rose-800 font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset All Filters
                </button>
              )}
            </div>
          </div>

          {/* Primary Row: Search + Date + Time + Branch + Category + Sort */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
            <div className="lg:col-span-2">
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Search Keyword
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Invoice #, vendor, customer, fabric, code, city..."
                  className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Date Range
              </label>
              <select
                value={datePreset}
                onChange={(e) => setDatePreset(e.target.value as ReportDatePreset)}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:outline-none focus:bg-white"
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
                <option value="custom">Custom Dates...</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Branch / Location
              </label>
              {isGlobalLocation ? (
                <select
                  value={selectedLocationId}
                  onChange={(e) => setSelectedLocationId(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:outline-none focus:bg-white"
                >
                  <option value="all">All Branches Consolidated</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="px-2.5 py-1.5 bg-slate-100 border border-slate-300 rounded-lg text-slate-800 font-bold truncate">
                  {currentLocation.name}
                </div>
              )}
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Time of Day
              </label>
              <select
                value={timeOfDay}
                onChange={(e) => setTimeOfDay(e.target.value as TimeOfDayFilter)}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:outline-none focus:bg-white"
              >
                <option value="all">All Hours</option>
                <option value="morning">Morning (Before 12 PM)</option>
                <option value="afternoon">Afternoon (12 - 5 PM)</option>
                <option value="evening">Evening (5 PM - Close)</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Sort Order
              </label>
              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as 'desc' | 'asc')}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold focus:outline-none focus:bg-white"
              >
                <option value="desc">Highest / Newest First</option>
                <option value="asc">Lowest / Oldest First</option>
              </select>
            </div>
          </div>

          {/* Custom Start / End Dates */}
          {datePreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-600">From:</span>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="px-2.5 py-1 bg-slate-50 border border-slate-300 rounded-lg font-mono text-xs"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-600">To:</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="px-2.5 py-1 bg-slate-50 border border-slate-300 rounded-lg font-mono text-xs"
                />
              </div>
            </div>
          )}

          {/* Secondary Row: Catalog, Vendor, Staff & Payment Filters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs pt-2 border-t border-slate-100">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Category
              </label>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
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
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Weave / Material
              </label>
              <select
                value={weaveFilter}
                onChange={(e) => setWeaveFilter(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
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
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Unit Type
              </label>
              <select
                value={productTypeFilter}
                onChange={(e) => setProductTypeFilter(e.target.value as any)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
              >
                <option value="all">All Units (Rolls & Pcs)</option>
                <option value="yards">Meters / Yards Rolls</option>
                <option value="ready_made">Ready-Made Pieces</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Vendor / Mill
              </label>
              <select
                value={vendorFilter}
                onChange={(e) => setVendorFilter(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
              >
                <option value="all">All Vendors</option>
                <option value="own_production">Own Loom Production</option>
                {suppliers.map((sup) => (
                  <option key={sup.id} value={sup.id}>
                    {sup.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Sales Staff
              </label>
              <select
                value={staffFilter}
                onChange={(e) => setStaffFilter(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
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
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Payment Mode
              </label>
              <select
                value={paymentMethodFilter}
                onChange={(e) => setPaymentMethodFilter(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
              >
                <option value="all">All Modes</option>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
                <option value="upi">UPI / Online</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cheque">Cheque</option>
                <option value="credit">Credit / Hand Ex</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Invoice Status
              </label>
              <select
                value={paymentStatusFilter}
                onChange={(e) => setPaymentStatusFilter(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
              >
                <option value="all">All Statuses</option>
                <option value="paid">Paid in Full</option>
                <option value="partial">Partial Payment</option>
                <option value="credit">On Credit</option>
                <option value="refunded">Refunded</option>
                <option value="credit_adjusted">Credit Adjusted</option>
              </select>
            </div>
          </div>

          {/* Contextual Party Filters Row */}
          {activeTab === 'party_balances' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs pt-2 border-t border-slate-100">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Party Role
                </label>
                <select
                  value={partyTypeFilter}
                  onChange={(e) => setPartyTypeFilter(e.target.value as PartyTypeFilter)}
                  className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                >
                  <option value="all">All Parties (Vendors & Customers)</option>
                  <option value="supplier">Suppliers / Vendors Only</option>
                  <option value="customer">Customers Only</option>
                  <option value="supplier_customer">Customer-Vendors (Synced)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Collect / Pay Direction
                </label>
                <select
                  value={partyDirectionFilter}
                  onChange={(e) => setPartyDirectionFilter(e.target.value as PartyDirectionFilter)}
                  className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                >
                  <option value="all">All Balances</option>
                  <option value="to_collect">To Collect (Receivable &gt; 0)</option>
                  <option value="to_pay">To Pay (Payable &gt; 0)</option>
                  <option value="unsettled">Any Unsettled Dues</option>
                  <option value="settled">Zero / Settled Accounts</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Party Category / Tier
                </label>
                <select
                  value={partyCategoryFilter}
                  onChange={(e) => setPartyCategoryFilter(e.target.value)}
                  className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
                >
                  <option value="all">All Categories</option>
                  {partyStatement.availableCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  City / Region
                </label>
                <select
                  value={partyCityFilter}
                  onChange={(e) => setPartyCityFilter(e.target.value)}
                  className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
                >
                  <option value="all">All Cities</option>
                  {partyStatement.availableCities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Min Due Amount ({currency})
                </label>
                <input
                  type="number"
                  min={0}
                  step={10}
                  value={minBalanceAmount || ''}
                  onChange={(e) => setMinBalanceAmount(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="0 (Show All)"
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg font-mono text-slate-900"
                />
              </div>
            </div>
          )}

          {/* Contextual Stock / Dead Stock Filters Row */}
          {(activeTab === 'inventory_stock' || activeTab === 'dead_stock') && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs pt-2 border-t border-slate-100">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Stock Audit Mode
                </label>
                <select
                  value={activeTab === 'dead_stock' ? deadStockMode : inventoryStockMode}
                  onChange={(e) =>
                    activeTab === 'dead_stock'
                      ? setDeadStockMode(e.target.value as InventoryStockFilterMode)
                      : setInventoryStockMode(e.target.value as InventoryStockFilterMode)
                  }
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
                >
                  <option value="all">All Inventory SKUs</option>
                  <option value="never_sold_from_arrival">
                    Not a Single Piece Sold From Arrival (0 Sold Ever)
                  </option>
                  <option value="unsold_in_range">
                    Unsold in Selected Time Range (0 Sales in Period)
                  </option>
                  <option value="dead_stock">
                    Dead / Stagnant Stock (&ge; {deadStockDaysThreshold} Days)
                  </option>
                  <option value="low_stock">Low Stock Alerts</option>
                  <option value="out_of_stock">Out of Stock (0 Qty)</option>
                  <option value="active_moving">Fast / Active Moving in Period</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Dead Stock Stagnant Threshold
                </label>
                <select
                  value={deadStockDaysThreshold}
                  onChange={(e) => setDeadStockDaysThreshold(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
                >
                  <option value={30}>30+ Days No Sale</option>
                  <option value={60}>60+ Days No Sale</option>
                  <option value={90}>90+ Days No Sale</option>
                  <option value={120}>120+ Days No Sale</option>
                  <option value={180}>180+ Days No Sale</option>
                  <option value={365}>365+ Days No Sale</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Min Arrival Age in Store
                </label>
                <select
                  value={minArrivalAgeDays}
                  onChange={(e) => setMinArrivalAgeDays(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium"
                >
                  <option value={0}>Any Arrival Date</option>
                  <option value={15}>Arrived 15+ Days Ago</option>
                  <option value={30}>Arrived 30+ Days Ago</option>
                  <option value={60}>Arrived 60+ Days Ago</option>
                  <option value={90}>Arrived 90+ Days Ago</option>
                  <option value={180}>Arrived 180+ Days Ago</option>
                </select>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 1: SALES & TAX STATEMENTS
         ===================================================================== */}
      {activeTab === 'sales_tax' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>Consolidated Revenue</span>
                <DollarSign className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                  {currency}
                  {salesStats.totalRevenue.toFixed(2)}
                </span>
                <span className="text-xs text-emerald-700 font-semibold">
                  {filteredSales.length} bills
                </span>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>Fabric & Pieces Dispatched</span>
                <Scissors className="w-4 h-4 text-amber-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                  {salesStats.totalMetersSold.toFixed(1)}
                </span>
                <span className="text-xs text-slate-500 font-semibold">Units sold</span>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>Statutory Tax Accrued</span>
                <Receipt className="w-4 h-4 text-purple-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                  {currency}
                  {salesStats.totalTax.toFixed(2)}
                </span>
                <span className="text-xs text-purple-700 font-semibold">GST / VAT</span>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>Average Bill & Discounts</span>
                <TrendingUp className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                  {currency}
                  {salesStats.averageOrderValue.toFixed(2)}
                </span>
                <span className="text-xs text-rose-600 font-semibold">
                  -{currency}
                  {salesStats.totalDiscounts.toFixed(0)} disc
                </span>
              </div>
            </div>
          </div>

          {/* Payment Split & Tax Slabs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2">
                Payment Mode Reconciliation
              </h3>
              <div className="space-y-2 text-xs">
                {Object.entries(salesStats.paymentTotals).map(([mode, rawAmt]) => {
                  const amt = Number(rawAmt) || 0;
                  const pct =
                    salesStats.totalRevenue > 0
                      ? Math.min(100, (amt / salesStats.totalRevenue) * 100)
                      : 0;
                  return (
                    <div key={mode} className="space-y-1">
                      <div className="flex justify-between">
                        <span className="font-bold text-slate-700 uppercase">
                          {mode.replace('_', ' ')}
                        </span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          {currency}
                          {amt.toFixed(2)} ({pct.toFixed(1)}%)
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2">
                Statutory Tax Slab Summary
              </h3>
              {salesStats.taxSlabTotals.length === 0 ? (
                <div className="text-xs text-slate-400 py-6 text-center">
                  No itemized tax slabs recorded for the filtered bills.
                </div>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 uppercase font-bold">
                    <tr>
                      <th className="py-2 px-3">Tax Rate</th>
                      <th className="py-2 px-3 text-right">Taxable Base</th>
                      <th className="py-2 px-3 text-right">Tax Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {salesStats.taxSlabTotals.map((sl) => (
                      <tr key={sl.rate}>
                        <td className="py-2 px-3 font-bold text-slate-800">{sl.rate}% Slab</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                          {currency}
                          {sl.taxable.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-purple-800">
                          {currency}
                          {sl.tax.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Branch Distribution & Top Fabrics */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="font-bold text-slate-900 text-sm">Branch Revenue Distribution</h3>
                <Building2 className="w-4 h-4 text-slate-400" />
              </div>
              <div className="space-y-2.5">
                {locations.map((loc) => {
                  const locRev = salesStats.locationSalesMap[loc.id] || 0;
                  const percent = salesStats.totalRevenue > 0 ? (locRev / salesStats.totalRevenue) * 100 : 0;
                  return (
                    <div key={loc.id} className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="font-bold text-slate-800">{loc.name}</span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          {currency}
                          {locRev.toFixed(2)} ({percent.toFixed(0)}%)
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-amber-500 rounded-full" style={{ width: `${percent}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="font-bold text-slate-900 text-sm">Top Revenue Textiles in Selection</h3>
                <Tag className="w-4 h-4 text-amber-500" />
              </div>
              <div className="space-y-2">
                {salesStats.topFabrics.length === 0 ? (
                  <div className="text-xs text-slate-400 py-6 text-center">No matching fabric sales.</div>
                ) : (
                  salesStats.topFabrics.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-slate-200 text-slate-700 font-bold flex items-center justify-center text-[10px] shrink-0">
                          {idx + 1}
                        </span>
                        <div className="truncate">
                          <div className="font-bold text-slate-900 truncate">{item.name}</div>
                          <div className="text-[10px] text-slate-500">
                            {item.meters.toFixed(1)} units sold
                          </div>
                        </div>
                      </div>
                      <span className="font-mono font-black text-slate-900 tabular-nums shrink-0">
                        {currency}
                        {item.revenue.toFixed(2)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Invoice Register */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Filtered Sales Transaction Register</h3>
                <p className="text-xs text-slate-500">
                  Detailed line breakdown & WhatsApp tax invoice sharing
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-slate-600">
                {filteredSales.length} Invoices
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                  <tr>
                    <th className="py-3 px-4">Invoice #</th>
                    <th className="py-3 px-4">Date &amp; Time</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Cashier</th>
                    <th className="py-3 px-4">Items Cut</th>
                    <th className="py-3 px-4 text-right">Subtotal</th>
                    <th className="py-3 px-4 text-right">Tax</th>
                    <th className="py-3 px-4 text-right">Grand Total</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4 text-right">Invoice</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredSales.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-400">
                        No invoices match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredSales.map((sale) => {
                      const saleDateDisplay = sale.date || (sale as any).timestamp || 'Recent';
                      const itemsList = Array.isArray(sale.items) ? sale.items : [];
                      const methods = getSalePaymentMethodsList(sale);
                      const paymentDisplay = methods.length > 0 ? methods.join(', ').toUpperCase() : 'PAID';

                      return (
                        <tr key={sale.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 font-mono font-bold text-slate-900">
                            {sale.invoiceNumber}
                          </td>
                          <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                            {String(saleDateDisplay).slice(0, 16).replace('T', ' ')}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900">
                              {sale.customerName || 'Walk-in Buyer'}
                            </div>
                            {sale.customerPhone && (
                              <div className="text-[10px] text-slate-500 font-mono">{sale.customerPhone}</div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-slate-700">{sale.cashierName || 'Staff'}</td>
                          <td className="py-3 px-4 text-slate-700 max-w-[220px]">
                            {itemsList.slice(0, 2).map((it, idx) => (
                              <div key={idx} className="truncate">
                                {Number(it.quantity) || 0} {it.fabric?.unit === 'pieces' ? 'pcs' : 'm'} •{' '}
                                {it.fabric?.name || 'Fabric'}
                              </div>
                            ))}
                            {itemsList.length > 2 && (
                              <div className="text-[10px] text-slate-400">+{itemsList.length - 2} more items</div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {currency}
                            {(Number(sale.subtotal) || 0).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-purple-700">
                            {currency}
                            {(Number(sale.taxTotal) || 0).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-black text-slate-900">
                            {currency}
                            {(Number(sale.grandTotal) || 0).toFixed(2)}
                          </td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded font-bold text-[10px] bg-slate-100 text-slate-700 whitespace-nowrap">
                              {paymentDisplay}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              onClick={() => {
                                const itemsSummary = itemsList
                                  .map((i) => {
                                    const q = Number(i.quantity) || 0;
                                    const pr = Number(
                                      i.unitPrice ?? (i as any).price ?? i.fabric?.retailPrice ?? 0
                                    );
                                    const disc = Number(i.discountPercent) || 0;
                                    const tot = Number((i as any).total ?? q * pr * (1 - disc / 100));
                                    return `• ${i.fabric?.name || 'Fabric'}: ${q} = ${currency}${tot.toFixed(2)}`;
                                  })
                                  .join('\n');

                                const msg = `Official Tax Invoice\nInvoice #${sale.invoiceNumber}\nItems:\n${itemsSummary}\nSubtotal: ${currency}${(Number(sale.subtotal) || 0).toFixed(2)}\nTax: ${currency}${(Number(sale.taxTotal) || 0).toFixed(2)}\nGrand Total: ${currency}${(Number(sale.grandTotal) || 0).toFixed(2)}\nPayment: ${paymentDisplay}\nThank you for your business!`;
                                sendWhatsAppNotification(
                                  sale.customerName || 'Retail Customer',
                                  sale.customerPhone || '',
                                  'invoice',
                                  msg,
                                  sale.invoiceNumber,
                                  true
                                );
                              }}
                              className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold rounded-lg text-[11px] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <Share2 className="w-3 h-3" />
                              WhatsApp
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
        </div>
      )}

      {/* =====================================================================
          TAB 2: VENDORS & CUSTOMERS (AMOUNTS TO COLLECT / PAY)
         ===================================================================== */}
      {activeTab === 'party_balances' && (
        <div className="space-y-5">
          {/* Quick Direction Chips */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                onClick={() => {
                  setPartyTypeFilter('all');
                  setPartyDirectionFilter('all');
                }}
                className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                  partyTypeFilter === 'all' && partyDirectionFilter === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                All Parties ({partyStatement.rows.length})
              </button>
              <button
                onClick={() => {
                  setPartyTypeFilter('all');
                  setPartyDirectionFilter('to_collect');
                }}
                className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                  partyDirectionFilter === 'to_collect'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                Amounts To Collect Only
              </button>
              <button
                onClick={() => {
                  setPartyTypeFilter('all');
                  setPartyDirectionFilter('to_pay');
                }}
                className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                  partyDirectionFilter === 'to_pay'
                    ? 'bg-rose-700 text-white'
                    : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
                }`}
              >
                Amounts To Pay Only
              </button>
              <button
                onClick={() => {
                  setPartyTypeFilter('all');
                  setPartyDirectionFilter('unsettled');
                }}
                className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                  partyDirectionFilter === 'unsettled'
                    ? 'bg-indigo-700 text-white'
                    : 'bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100'
                }`}
              >
                Unsettled Dues Only
              </button>
            </div>
            <span className="text-xs text-slate-500 font-medium">
              Click <strong>Print Statement</strong> above for formal A4 Customer & Vendor Balance Sheet
            </span>
          </div>

          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Total Listed Accounts</div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                  {partyStatement.rows.length}
                </span>
                <span className="text-xs text-slate-500">
                  {partyStatement.receivableCount} Recv · {partyStatement.payableCount} Pay
                </span>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Total To Collect (Receivable)</span>
                <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="mt-2">
                <span className="text-2xl font-black font-mono tabular-nums text-emerald-700">
                  {currency}
                  {partyStatement.totalToCollect.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Total To Pay (Payable)</span>
                <ArrowUpRight className="w-4 h-4 text-rose-600" />
              </div>
              <div className="mt-2">
                <span className="text-2xl font-black font-mono tabular-nums text-rose-700">
                  {currency}
                  {partyStatement.totalToPay.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Net Position (Collect − Pay)</div>
              <div className="mt-2 flex items-baseline gap-2">
                <span
                  className={`text-2xl font-black font-mono tabular-nums ${
                    partyStatement.netBalance >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {partyStatement.netBalance >= 0 ? '+' : '-'}
                  {currency}
                  {Math.abs(partyStatement.netBalance).toFixed(2)}
                </span>
                <span className="text-xs text-slate-500 font-semibold">
                  {partyStatement.netBalance >= 0 ? 'Net Receivable' : 'Net Payable'}
                </span>
              </div>
            </div>
          </div>

          {/* Ledger Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Vendor &amp; Customer Collect / Pay Statement Ledger
                </h3>
                <p className="text-xs text-slate-500">
                  Combined statement of supplier payables, customer credit dues, and settled accounts
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-slate-600">
                {partyStatement.rows.length} Accounts
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                  <tr>
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Party Name &amp; City</th>
                    <th className="py-3 px-4">Role / Category</th>
                    <th className="py-3 px-4">Contact &amp; Terms</th>
                    <th className="py-3 px-4 text-right">Billed / Purchased</th>
                    <th className="py-3 px-4 text-right">Paid / Collected</th>
                    <th className="py-3 px-4 text-right">To Collect (+)</th>
                    <th className="py-3 px-4 text-right">To Pay (-)</th>
                    <th className="py-3 px-4 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {partyStatement.rows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400">
                        No party accounts match the current filters.
                      </td>
                    </tr>
                  ) : (
                    partyStatement.rows.map((r, i) => (
                      <tr key={r.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono text-slate-500">{i + 1}</td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{r.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {r.companyOrSubtitle}
                            {r.city !== 'N/A' ? ` · ${r.city}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-800">{r.partyRoleLabel}</div>
                          <div className="text-[11px] text-slate-500">{r.category}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-slate-700">{r.phone}</div>
                          <div className="text-[11px] text-slate-500">Terms: {r.paymentTermsLabel}</div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {currency}
                          {r.totalBilledOrPurchased.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {currency}
                          {r.totalPaidOrCollected.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                          {r.amountToCollect > 0 ? `${currency}${r.amountToCollect.toFixed(2)}` : '-'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-rose-700">
                          {r.amountToPay > 0 ? `${currency}${r.amountToPay.toFixed(2)}` : '-'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`px-2 py-0.5 rounded font-bold text-[10px] uppercase whitespace-nowrap ${
                              r.status === 'overdue'
                                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                : r.status === 'to_collect'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : r.status === 'to_pay'
                                ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {r.status === 'overdue'
                              ? 'Overdue'
                              : r.status === 'to_collect'
                              ? 'To Collect'
                              : r.status === 'to_pay'
                              ? 'To Pay'
                              : 'Settled'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {partyStatement.rows.length > 0 && (
                  <tfoot className="bg-slate-900 text-white font-bold">
                    <tr>
                      <td colSpan={4} className="py-3 px-4">
                        STATEMENT TOTALS ({partyStatement.rows.length} PARTIES)
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {currency}
                        {partyStatement.rows
                          .reduce((s, r) => s + r.totalBilledOrPurchased, 0)
                          .toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {currency}
                        {partyStatement.rows
                          .reduce((s, r) => s + r.totalPaidOrCollected, 0)
                          .toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-300">
                        {currency}
                        {partyStatement.totalToCollect.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-rose-300">
                        {currency}
                        {partyStatement.totalToPay.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-center font-mono tabular-nums">
                        {partyStatement.netBalance >= 0 ? '+' : '-'}
                        {currency}
                        {Math.abs(partyStatement.netBalance).toFixed(2)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3 & 4: INVENTORY STOCK REPORT  &  DEAD STOCK / UNSOLD ITEMS
         ===================================================================== */}
      {(activeTab === 'inventory_stock' || activeTab === 'dead_stock') && (
        <div className="space-y-5">
          {activeTab === 'dead_stock' && (
            <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  onClick={() => setDeadStockMode('never_sold_from_arrival')}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    deadStockMode === 'never_sold_from_arrival'
                      ? 'bg-rose-700 text-white'
                      : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
                  }`}
                >
                  Not a Single Piece Sold From Arrival
                </button>
                <button
                  onClick={() => setDeadStockMode('unsold_in_range')}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    deadStockMode === 'unsold_in_range'
                      ? 'bg-amber-700 text-white'
                      : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  Unsold in Selected Time Range ({dateBounds.label})
                </button>
                <button
                  onClick={() => setDeadStockMode('dead_stock')}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    deadStockMode === 'dead_stock'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Stagnant Dead Stock (&ge; {deadStockDaysThreshold}d)
                </button>
              </div>
              <span className="text-xs text-slate-500">
                Showing items with active stock &amp; zero sales matching rule
              </span>
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Audited SKUs &amp; Units</div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                  {inventoryAudit.totalSkus} SKUs
                </span>
                <span className="text-xs text-slate-500 font-semibold">
                  {inventoryAudit.totalUnitsInStock.toFixed(1)} units
                </span>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Stock Cost Asset Value</div>
              <div className="mt-2">
                <span className="text-2xl font-black font-mono tabular-nums text-slate-900">
                  {currency}
                  {inventoryAudit.totalCostValue.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Potential Retail Valuation</div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-emerald-700">
                  {currency}
                  {inventoryAudit.totalRetailValue.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>
                  {activeTab === 'dead_stock'
                    ? 'Never Sold From Arrival'
                    : 'Low / Out / Dead Alerts'}
                </span>
                <AlertTriangle className="w-4 h-4 text-rose-600" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-rose-700">
                  {activeTab === 'dead_stock'
                    ? `${inventoryAudit.neverSoldCount} SKUs`
                    : `${inventoryAudit.lowStockCount} Low / ${inventoryAudit.outOfStockCount} Out`}
                </span>
                <span className="text-xs text-slate-500 font-mono">
                  {currency}
                  {inventoryAudit.deadStockCostValue.toFixed(0)} stagnant
                </span>
              </div>
            </div>
          </div>

          {/* Inventory Valuation / Dead Stock Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  {activeTab === 'dead_stock'
                    ? 'Dead Stock & Unsold Inventory Audit Register'
                    : 'Inventory Stock & Asset Valuation Register'}
                </h3>
                <p className="text-xs text-slate-500">
                  Includes arrival aging, all-time sales vs period sales, tied-up capital, and retail valuation
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-slate-600">
                {inventoryAudit.rows.length} Items
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                  <tr>
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Fabric / SKU</th>
                    <th className="py-3 px-4">Vendor &amp; Category</th>
                    <th className="py-3 px-4">Arrival &amp; Age</th>
                    <th className="py-3 px-4 text-right">Sold Ever</th>
                    <th className="py-3 px-4 text-right">Sold Period</th>
                    <th className="py-3 px-4 text-right">On Hand</th>
                    <th className="py-3 px-4 text-right">Cost Value</th>
                    <th className="py-3 px-4 text-right">Retail Value</th>
                    <th className="py-3 px-4 text-center">Audit Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {inventoryAudit.rows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-400">
                        No inventory items match the selected audit filters.
                      </td>
                    </tr>
                  ) : (
                    inventoryAudit.rows.map((r, i) => (
                      <tr key={r.fabric.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono text-slate-500">{i + 1}</td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{r.fabric.name}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {r.fabric.code}
                            {r.fabric.barcode ? ` · ${r.fabric.barcode}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-800">{r.vendorName}</div>
                          <div className="text-[11px] text-slate-500">
                            {r.fabric.category}
                            {r.fabric.weave ? ` · ${r.fabric.weave}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-slate-700">{r.arrivalDate || 'Legacy'}</div>
                          <div className="text-[11px] text-slate-500">
                            {r.daysSinceArrival !== null ? `${r.daysSinceArrival}d in store` : 'Age unknown'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {r.soldAllTime.toFixed(1)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {r.soldInRange.toFixed(1)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                          {r.currentStock.toFixed(1)} {r.fabric.unit || 'm'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {currency}
                          {r.costValue.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                          {currency}
                          {r.retailValue.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`px-2 py-0.5 rounded font-bold text-[10px] whitespace-nowrap ${
                              r.neverSoldFromArrival || r.isOutOfStock
                                ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                : r.isDeadStock || r.unsoldInSelectedRange || r.isLowStock
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            }`}
                          >
                            {r.statusLabel}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                {inventoryAudit.rows.length > 0 && (
                  <tfoot className="bg-slate-900 text-white font-bold">
                    <tr>
                      <td colSpan={4} className="py-3 px-4">
                        AUDIT TOTALS ({inventoryAudit.rows.length} SKUs)
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {inventoryAudit.rows.reduce((s, r) => s + r.soldAllTime, 0).toFixed(1)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {inventoryAudit.rows.reduce((s, r) => s + r.soldInRange, 0).toFixed(1)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {inventoryAudit.totalUnitsInStock.toFixed(1)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {currency}
                        {inventoryAudit.totalCostValue.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-300">
                        {currency}
                        {inventoryAudit.totalRetailValue.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-center">Audited</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 5: SALES BY VENDOR / MILL
         ===================================================================== */}
      {activeTab === 'by_vendor' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Vendors / Mills Evaluated</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {vendorBreakdown.length}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Vendor Net Retail Sales</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {currency}
                {vendorBreakdown.reduce((s, r) => s + r.netRevenue, 0).toFixed(2)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Vendor Gross Profit</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-emerald-700">
                {currency}
                {vendorBreakdown.reduce((s, r) => s + r.grossProfit, 0).toFixed(2)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Total Payables Outstanding</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-rose-700">
                {currency}
                {vendorBreakdown.reduce((s, r) => s + r.outstandingPayable, 0).toFixed(2)}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Vendor &amp; Mill Sales, Sell-Through &amp; Margin Statement
                </h3>
                <p className="text-xs text-slate-500">
                  Retail turnover generated from each vendor&apos;s catalog alongside purchase spend and dues
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-slate-600">
                {vendorBreakdown.length} Vendors
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                  <tr>
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Vendor / Mill</th>
                    <th className="py-3 px-4 text-center">SKUs / Orders</th>
                    <th className="py-3 px-4 text-right">Qty Sold</th>
                    <th className="py-3 px-4 text-right">Net Revenue</th>
                    <th className="py-3 px-4 text-right">COGS</th>
                    <th className="py-3 px-4 text-right">Gross Profit</th>
                    <th className="py-3 px-4 text-right">Margin</th>
                    <th className="py-3 px-4 text-right">Stock (Sell-Thru)</th>
                    <th className="py-3 px-4 text-right">Payable Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {vendorBreakdown.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-400">
                        No vendor sales activity found for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    vendorBreakdown.map((r, i) => (
                      <tr key={r.vendorId} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono text-slate-500">{i + 1}</td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{r.vendorName}</div>
                          <div className="text-[11px] text-slate-500">
                            {r.category} · {r.city}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-center font-mono">
                          {r.skuCount} SKUs / {r.ordersCount} bills
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                          {r.metersSold.toFixed(1)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                          {currency}
                          {r.netRevenue.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                          {currency}
                          {r.cogs.toFixed(2)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${
                            r.grossProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {currency}
                          {r.grossProfit.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {r.marginPercent.toFixed(1)}%
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {r.currentStockQty.toFixed(1)} ({r.sellThroughPercent.toFixed(0)}%)
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-rose-700">
                          {r.outstandingPayable > 0
                            ? `${currency}${r.outstandingPayable.toFixed(2)}`
                            : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 6: SALES BY STAFF / CASHIER
         ===================================================================== */}
      {activeTab === 'by_staff' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Staff Members Audited</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {staffBreakdown.length}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Net Revenue Dispatched</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {currency}
                {staffBreakdown.reduce((s, r) => s + r.netRevenue, 0).toFixed(2)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Gross Profit Generated</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-emerald-700">
                {currency}
                {staffBreakdown.reduce((s, r) => s + r.grossProfit, 0).toFixed(2)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Discounts Granted</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-rose-700">
                {currency}
                {staffBreakdown.reduce((s, r) => s + r.discountsGranted, 0).toFixed(2)}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Sales Staff &amp; Cashier Performance Statement
                </h3>
                <p className="text-xs text-slate-500">
                  Invoice throughput, return rates, meterage cut, discount control &amp; profit contribution
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-slate-600">
                {staffBreakdown.length} Staff
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                  <tr>
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Staff / Cashier</th>
                    <th className="py-3 px-4 text-right">Bills</th>
                    <th className="py-3 px-4 text-right">Returns</th>
                    <th className="py-3 px-4 text-right">Qty Cut</th>
                    <th className="py-3 px-4 text-right">Gross Sales</th>
                    <th className="py-3 px-4 text-right">Discounts</th>
                    <th className="py-3 px-4 text-right">Net Revenue</th>
                    <th className="py-3 px-4 text-right">Gross Profit</th>
                    <th className="py-3 px-4 text-right">Avg Ticket</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {staffBreakdown.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-400">
                        No staff sales activity found for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    staffBreakdown.map((r, i) => (
                      <tr key={r.staffId} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono text-slate-500">{i + 1}</td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{r.staffName}</div>
                          <div className="text-[11px] text-slate-500">
                            {r.role.replace(/_/g, ' ')} · {r.assignedLocationName}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                          {r.billsCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-700">
                          {r.returnCount} ({r.returnRatePercent.toFixed(1)}%)
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                          {r.metersCut.toFixed(1)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {currency}
                          {r.grossSales.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-rose-700">
                          {currency}
                          {r.discountsGranted.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                          {currency}
                          {r.netRevenue.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                          {currency}
                          {r.grossProfit.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                          {currency}
                          {r.averageBillValue.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 7: CUSTOMER STATEMENT (SUMMARY + CHRONOLOGICAL LEDGER)
         ===================================================================== */}
      {activeTab === 'customer_statement' && (
        <div className="space-y-5">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <label className="font-bold text-slate-700 uppercase text-[11px]">Customer Account:</label>
              <select
                value={statementCustomerId}
                onChange={(e) => setStatementCustomerId(e.target.value)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold min-w-[240px]"
              >
                <option value="all">All Customers Statement Summary ({customers.length})</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `(${c.phone})` : ''}
                  </option>
                ))}
              </select>
              {statementCustomerId !== 'all' && (
                <button
                  type="button"
                  onClick={() => setStatementCustomerId('all')}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  ← Back to All Customers
                </button>
              )}
            </div>
            <span className="text-xs text-slate-500">
              Click any customer row to inspect detailed invoice, collection &amp; return ledger
            </span>
          </div>

          {statementCustomerId === 'all' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Customer Accounts</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                    {customerStatement.totals.customersCount}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Total Billed ({customerStatement.dateRangeLabel})</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                    {currency}{customerStatement.totals.totalBilled.toFixed(2)}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Payments &amp; Returns</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-emerald-700">
                    {currency}{(customerStatement.totals.totalCollected + customerStatement.totals.totalReturns).toFixed(2)}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Closing Receivable Balance</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-rose-700">
                    {currency}{customerStatement.totals.totalClosingReceivable.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                      <tr>
                        <th className="py-3 px-4">#</th>
                        <th className="py-3 px-4">Customer</th>
                        <th className="py-3 px-4">Contact</th>
                        <th className="py-3 px-4 text-right">Opening Bal</th>
                        <th className="py-3 px-4 text-right">Billed</th>
                        <th className="py-3 px-4 text-right">Collected</th>
                        <th className="py-3 px-4 text-right">Returns</th>
                        <th className="py-3 px-4 text-right">Closing Balance</th>
                        <th className="py-3 px-4 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {customerStatement.summaryRows.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-8 text-center text-slate-400">
                            No matching customer statements found.
                          </td>
                        </tr>
                      ) : (
                        customerStatement.summaryRows.map((r, i) => (
                          <tr
                            key={r.customerId}
                            onClick={() => setStatementCustomerId(r.customerId)}
                            className="hover:bg-indigo-50/40 cursor-pointer transition-colors"
                          >
                            <td className="py-3 px-4 font-mono text-slate-500">{i + 1}</td>
                            <td className="py-3 px-4">
                              <div className="font-bold text-indigo-700 hover:underline">{r.name}</div>
                              <div className="text-[11px] text-slate-500">{r.loyaltyTier} · {r.txCount} tx(s)</div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-mono text-slate-700">{r.phone}</div>
                              <div className="text-[11px] text-slate-500">{r.city}</div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{currency}{r.openingBalance.toFixed(2)}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{currency}{r.billedInPeriod.toFixed(2)}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">{currency}{r.collectedInPeriod.toFixed(2)}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{currency}{r.returnsInPeriod.toFixed(2)}</td>
                            <td className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${r.closingBalance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                              {currency}{r.closingBalance.toFixed(2)}
                            </td>
                            <td className="py-3 px-4 text-center">
                              <span className={`px-2 py-0.5 rounded font-bold text-[10px] uppercase ${
                                r.status === 'overdue'
                                  ? 'bg-rose-100 text-rose-800'
                                  : r.status === 'due'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-50 text-emerald-800'
                              }`}>
                                {r.status.replace(/_/g, ' ')}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Opening Balance</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                    {currency}{customerStatement.openingBalance.toFixed(2)}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Billed in Period</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                    {currency}{customerStatement.periodBilled.toFixed(2)}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Collected &amp; Returns</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-emerald-700">
                    {currency}{(customerStatement.periodCollected + customerStatement.periodReturns).toFixed(2)}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Closing Balance Due</div>
                  <div className={`mt-2 text-2xl font-black font-mono tabular-nums ${customerStatement.closingBalance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {currency}{customerStatement.closingBalance.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                      <tr>
                        <th className="py-3 px-4">Date</th>
                        <th className="py-3 px-4">Reference #</th>
                        <th className="py-3 px-4">Type</th>
                        <th className="py-3 px-4">Mode / Branch</th>
                        <th className="py-3 px-4">Particulars</th>
                        <th className="py-3 px-4 text-right">Billed (+)</th>
                        <th className="py-3 px-4 text-right">Paid / Ret (-)</th>
                        <th className="py-3 px-4 text-right">Running Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {customerStatement.entries.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-slate-400">
                            No statement entries found for this customer in selected dates.
                          </td>
                        </tr>
                      ) : (
                        customerStatement.entries.map((e) => (
                          <tr key={e.id} className="hover:bg-slate-50/80">
                            <td className="py-3 px-4 font-mono whitespace-nowrap">{String(e.date).slice(0, 10)}</td>
                            <td className="py-3 px-4 font-mono font-bold text-slate-900">{e.referenceNumber}</td>
                            <td className="py-3 px-4 font-semibold text-slate-800">{e.typeLabel}</td>
                            <td className="py-3 px-4 text-slate-600">{e.paymentMethod} · {e.branchName}</td>
                            <td className="py-3 px-4 text-slate-700">{e.particulars}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{e.debitAmount > 0 ? `${currency}${e.debitAmount.toFixed(2)}` : '-'}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">{e.creditAmount > 0 ? `${currency}${e.creditAmount.toFixed(2)}` : '-'}</td>
                            <td className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${e.runningBalance > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                              {currency}{e.runningBalance.toFixed(2)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 8: SUPPLIER STATEMENT (SUMMARY + CHRONOLOGICAL LEDGER)
         ===================================================================== */}
      {activeTab === 'supplier_statement' && (
        <div className="space-y-5">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <label className="font-bold text-slate-700 uppercase text-[11px]">Supplier / Vendor Account:</label>
              <select
                value={statementSupplierId}
                onChange={(e) => setStatementSupplierId(e.target.value)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold min-w-[240px]"
              >
                <option value="all">All Suppliers Statement Summary ({suppliers.length})</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.city ? `(${s.city})` : ''}
                  </option>
                ))}
              </select>
              {statementSupplierId !== 'all' && (
                <button
                  type="button"
                  onClick={() => setStatementSupplierId('all')}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  ← Back to All Suppliers
                </button>
              )}
            </div>
            <span className="text-xs text-slate-500">
              Click any supplier row to open running Accounts Payable ledger including RTV debit notes
            </span>
          </div>

          {statementSupplierId === 'all' || !supplierStatementReport.statement ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Active Suppliers</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                    {supplierStatementReport.totals.suppliersCount}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Purchases in Period</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                    {currency}{supplierStatementReport.totals.totalPurchases.toFixed(2)}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Payments &amp; RTV Credits</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-emerald-700">
                    {currency}{(supplierStatementReport.totals.totalPayments + supplierStatementReport.totals.totalReturns).toFixed(2)}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Closing Payable Due</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-rose-700">
                    {currency}{supplierStatementReport.totals.totalClosingPayable.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                      <tr>
                        <th className="py-3 px-4">#</th>
                        <th className="py-3 px-4">Supplier / Mill</th>
                        <th className="py-3 px-4">Contact</th>
                        <th className="py-3 px-4 text-right">Opening AP</th>
                        <th className="py-3 px-4 text-right">Purchases</th>
                        <th className="py-3 px-4 text-right">Payments</th>
                        <th className="py-3 px-4 text-right">RTV Returns</th>
                        <th className="py-3 px-4 text-right">Closing Payable</th>
                        <th className="py-3 px-4 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {supplierStatementReport.summaryRows.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-8 text-center text-slate-400">
                            No matching suppliers found.
                          </td>
                        </tr>
                      ) : (
                        supplierStatementReport.summaryRows.map((r, i) => (
                          <tr
                            key={r.supplierId}
                            onClick={() => setStatementSupplierId(r.supplierId)}
                            className="hover:bg-indigo-50/40 cursor-pointer transition-colors"
                          >
                            <td className="py-3 px-4 font-mono text-slate-500">{i + 1}</td>
                            <td className="py-3 px-4">
                              <div className="font-bold text-indigo-700 hover:underline">{r.name}</div>
                              <div className="text-[11px] text-slate-500">{r.companyName} · {r.category}</div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-mono text-slate-700">{r.phone}</div>
                              <div className="text-[11px] text-slate-500">{r.city}</div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{currency}{r.openingPayable.toFixed(2)}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{currency}{r.purchasesInPeriod.toFixed(2)}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">{currency}{r.paymentsInPeriod.toFixed(2)}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{currency}{r.returnsInPeriod.toFixed(2)}</td>
                            <td className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${r.closingPayable > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                              {currency}{r.closingPayable.toFixed(2)}
                            </td>
                            <td className="py-3 px-4 text-center">
                              <span className={`px-2 py-0.5 rounded font-bold text-[10px] uppercase ${
                                r.status === 'to_pay'
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-emerald-50 text-emerald-800'
                              }`}>
                                {r.status.replace(/_/g, ' ')}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Opening Payable</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                    {currency}{supplierStatementReport.statement.openingBalance.toFixed(2)}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Purchases in Period</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                    {currency}{supplierStatementReport.statement.periodPurchases.toFixed(2)}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Payments &amp; RTV Debit Notes</div>
                  <div className="mt-2 text-2xl font-black font-mono tabular-nums text-emerald-700">
                    {currency}{(supplierStatementReport.statement.periodPayments + supplierStatementReport.statement.periodReturns).toFixed(2)}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
                  <div className="text-xs font-medium text-slate-500">Closing Payable Due</div>
                  <div className={`mt-2 text-2xl font-black font-mono tabular-nums ${supplierStatementReport.statement.closingBalance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {currency}{supplierStatementReport.statement.closingBalance.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                      <tr>
                        <th className="py-3 px-4">Date</th>
                        <th className="py-3 px-4">Reference #</th>
                        <th className="py-3 px-4">Type</th>
                        <th className="py-3 px-4">Method</th>
                        <th className="py-3 px-4">Particulars</th>
                        <th className="py-3 px-4 text-right">Purchase (+)</th>
                        <th className="py-3 px-4 text-right">Paid / RTV (-)</th>
                        <th className="py-3 px-4 text-right">Running Payable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {supplierStatementReport.statement.rows.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-8 text-center text-slate-400">
                            No supplier ledger entries found for selected dates.
                          </td>
                        </tr>
                      ) : (
                        supplierStatementReport.statement.rows.map((r, idx) => (
                          <tr key={`${r.id}_${idx}`} className="hover:bg-slate-50/80">
                            <td className="py-3 px-4 font-mono whitespace-nowrap">{r.date}</td>
                            <td className="py-3 px-4 font-mono font-bold text-slate-900">{r.referenceNumber}</td>
                            <td className="py-3 px-4 font-semibold text-slate-800">{r.typeLabel}</td>
                            <td className="py-3 px-4 text-slate-600">{r.paymentMethodLabel}</td>
                            <td className="py-3 px-4 text-slate-700">{r.particulars}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{r.purchaseAmount > 0 ? `${currency}${r.purchaseAmount.toFixed(2)}` : '-'}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">{r.creditOrPaidAmount > 0 ? `${currency}${r.creditOrPaidAmount.toFixed(2)}` : '-'}</td>
                            <td className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${r.runningBalance > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                              {currency}{r.runningBalance.toFixed(2)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 9: EXPENSE REPORT
         ===================================================================== */}
      {activeTab === 'expense_report' && (
        <div className="space-y-5">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'opex_only', label: 'Operating Expenses Only (P&L)' },
                  { id: 'expense', label: 'Direct Overhead' },
                  { id: 'petty_cash', label: 'Petty Cash' },
                  { id: 'all_outflows', label: 'All Treasury Outflows' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setExpenseScopeFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    expenseScopeFilter === opt.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="text-slate-500">
              Non-OpEx transfers &amp; supplier payments are excluded from P&amp;L Operating Expenses
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Total Operating Expenses (OpEx)</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-rose-700">
                {currency}{expenseReport.totals.operatingExpenseTotal.toFixed(2)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Direct Overhead Expenses</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {currency}{expenseReport.totals.directExpenseTotal.toFixed(2)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Petty Cash Expenses</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-amber-700">
                {currency}{expenseReport.totals.pettyCashTotal.toFixed(2)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Listed Vouchers Total</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {currency}{expenseReport.totals.grandTotalOutflow.toFixed(2)}
                <span className="text-xs text-slate-500 ml-1.5">({expenseReport.totals.entryCount})</span>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                  <tr>
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Description</th>
                    <th className="py-3 px-4">Paid To</th>
                    <th className="py-3 px-4">Branch &amp; Handled By</th>
                    <th className="py-3 px-4">Ref #</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {expenseReport.rows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        No expense entries match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    expenseReport.rows.map((r, i) => (
                      <tr key={r.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono text-slate-500">{i + 1}</td>
                        <td className="py-3 px-4 font-mono whitespace-nowrap">{String(r.date).slice(0, 16).replace('T', ' ')}</td>
                        <td className="py-3 px-4 font-semibold text-slate-800">{r.categoryLabel}</td>
                        <td className="py-3 px-4 text-slate-700">{r.description}</td>
                        <td className="py-3 px-4 text-slate-700">{r.paidTo}</td>
                        <td className="py-3 px-4 text-slate-600">{r.branchName} · {r.handledBy}</td>
                        <td className="py-3 px-4 font-mono text-slate-600">{r.referenceId}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-rose-700">
                          {currency}{r.amount.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 10: SALE RETURN REPORT
         ===================================================================== */}
      {activeTab === 'sale_return_report' && (
        <div className="space-y-5">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <label className="font-bold text-slate-700 uppercase text-[11px]">Return Type:</label>
              <select
                value={returnTypeFilter}
                onChange={(e) => setReturnTypeFilter(e.target.value as any)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
              >
                <option value="all">All Return Types</option>
                <option value="cash_refund">Cash Refunds</option>
                <option value="exchange">Exchanges</option>
                <option value="credit_adjustment">Credit Note Adjustments</option>
                <option value="deferred_voucher">Deferred Vouchers</option>
                <option value="pos_return">Inline POS Return Bills</option>
              </select>
            </div>
            <span className="text-slate-500">
              Automatically deduplicates standalone return vouchers and inline POS return invoices
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Total Returns</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {saleReturnReport.totals.returnCount}
                <span className="text-xs text-slate-500 ml-1.5">({saleReturnReport.totals.returnedQty.toFixed(1)} u)</span>
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Gross Return Value</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-rose-700">
                {currency}{saleReturnReport.totals.totalRefundValue.toFixed(2)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Exchange Recovered</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-emerald-700">
                {currency}{saleReturnReport.totals.exchangeRecoveredValue.toFixed(2)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Net Refund Outflow</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {currency}{saleReturnReport.totals.netRefundOutflow.toFixed(2)}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                  <tr>
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Return # / Orig Inv</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Type &amp; Mode</th>
                    <th className="py-3 px-4">Branch &amp; Staff</th>
                    <th className="py-3 px-4">Items / Reason</th>
                    <th className="py-3 px-4 text-right">Qty</th>
                    <th className="py-3 px-4 text-right">Refund Value</th>
                    <th className="py-3 px-4 text-right">Exch Recov</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {saleReturnReport.rows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-400">
                        No sale returns found for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    saleReturnReport.rows.map((r, i) => (
                      <tr key={r.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono text-slate-500">{i + 1}</td>
                        <td className="py-3 px-4 font-mono whitespace-nowrap">{String(r.date).slice(0, 10)}</td>
                        <td className="py-3 px-4">
                          <div className="font-mono font-bold text-slate-900">{r.returnNumber}</div>
                          <div className="text-[11px] font-mono text-slate-500">Orig: {r.originalInvoiceNumber}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{r.customerName}</div>
                          {r.customerPhone && <div className="text-[11px] font-mono text-slate-500">{r.customerPhone}</div>}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-800 uppercase">{r.returnType.replace(/_/g, ' ')}</div>
                          <div className="text-[11px] text-slate-500 uppercase">{r.settlementMethod.replace(/_/g, ' ')}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-600">{r.branchName} · {r.processedBy}</td>
                        <td className="py-3 px-4 text-slate-700 max-w-[220px] truncate">{r.reason}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{r.returnedQty.toFixed(1)}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-rose-700">
                          {currency}{r.totalRefundValue.toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                          {r.exchangeRecoveredValue > 0 ? `${currency}${r.exchangeRecoveredValue.toFixed(2)}` : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 11: PURCHASE REPORT
         ===================================================================== */}
      {activeTab === 'purchase_report' && (
        <div className="space-y-5">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <label className="font-bold text-slate-700 uppercase text-[11px]">Purchase Status:</label>
              <select
                value={purchaseStatusFilter}
                onChange={(e) => setPurchaseStatusFilter(e.target.value)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-semibold"
              >
                <option value="all">All Statuses</option>
                <option value="posted">Posted</option>
                <option value="paid">Paid</option>
                <option value="partially_paid">Partially Paid</option>
                <option value="approved">Approved</option>
                <option value="received">Received</option>
                <option value="sent">Sent</option>
              </select>
            </div>
            <span className="text-slate-500">
              Consolidates Supplier Invoices, Purchase Bills, and Open POs without double-counting
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Purchase Documents</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {purchaseReport.totals.documentCount}
                <span className="text-xs text-slate-500 ml-1.5">({purchaseReport.totals.totalUnitsPurchased.toFixed(1)} u)</span>
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Total Purchase Spend</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {currency}{purchaseReport.totals.totalPurchaseSpend.toFixed(2)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Paid / Settled</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-emerald-700">
                {currency}{purchaseReport.totals.totalPaid.toFixed(2)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Open Balance Due</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-rose-700">
                {currency}{purchaseReport.totals.totalBalanceDue.toFixed(2)}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                  <tr>
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Document #</th>
                    <th className="py-3 px-4">Supplier</th>
                    <th className="py-3 px-4">Branch</th>
                    <th className="py-3 px-4">Items Summary</th>
                    <th className="py-3 px-4 text-right">Qty</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4 text-right">Paid</th>
                    <th className="py-3 px-4 text-right">Due</th>
                    <th className="py-3 px-4 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {purchaseReport.rows.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-8 text-center text-slate-400">
                        No purchase bills, supplier invoices, or POs match your filters.
                      </td>
                    </tr>
                  ) : (
                    purchaseReport.rows.map((r, i) => (
                      <tr key={r.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono text-slate-500">{i + 1}</td>
                        <td className="py-3 px-4 font-mono whitespace-nowrap">{String(r.date).slice(0, 10)}</td>
                        <td className="py-3 px-4">
                          <div className="font-mono font-bold text-slate-900">{r.docNumber}</div>
                          <div className="text-[11px] text-slate-500">{r.docTypeLabel}</div>
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-900">{r.supplierName}</td>
                        <td className="py-3 px-4 text-slate-600">{r.branchName}</td>
                        <td className="py-3 px-4 text-slate-700 max-w-[200px] truncate">{r.itemSummary}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{r.qtyUnits.toFixed(1)}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">{currency}{r.grandTotal.toFixed(2)}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">{currency}{r.paidAmount.toFixed(2)}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-rose-700">{currency}{r.balanceDue.toFixed(2)}</td>
                        <td className="py-3 px-4 text-center">
                          <span className="px-2 py-0.5 rounded font-bold text-[10px] uppercase bg-slate-100 text-slate-700">
                            {r.status.replace(/_/g, ' ')}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 12: PRODUCT MOVEMENT REPORT
         ===================================================================== */}
      {activeTab === 'product_movement' && (
        <div className="space-y-5">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
            <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyMovedProducts}
                onChange={(e) => setOnlyMovedProducts(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Show only SKUs with inward/outward movement in selected period</span>
            </label>
            <span className="text-slate-500">
              Tracks GRN purchases, branch transfers, customer returns, sales velocity &amp; closing stock
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Tracked SKUs</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {productMovementReport.totals.skuCount}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Inward Stock (Purch + Xfer + Ret)</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-emerald-700">
                +{(productMovementReport.totals.totalPurchasedIn + productMovementReport.totals.totalTransfersIn + productMovementReport.totals.totalReturnedIn).toFixed(1)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Outward Stock (Sold + Xfer Out)</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-rose-700">
                -{(productMovementReport.totals.totalSoldOut + productMovementReport.totals.totalTransfersOut).toFixed(1)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Closing Stock &amp; Sales Rev</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {productMovementReport.totals.totalClosingStock.toFixed(1)} u
                <span className="text-xs text-emerald-700 ml-2">({currency}{productMovementReport.totals.totalSalesRevenue.toFixed(0)})</span>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                  <tr>
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">Product &amp; SKU</th>
                    <th className="py-3 px-4">Vendor</th>
                    <th className="py-3 px-4 text-right">Est Open</th>
                    <th className="py-3 px-4 text-right">Purch (+)</th>
                    <th className="py-3 px-4 text-right">Xfer In (+)</th>
                    <th className="py-3 px-4 text-right">Ret (+)</th>
                    <th className="py-3 px-4 text-right">Sold (-)</th>
                    <th className="py-3 px-4 text-right">Xfer Out (-)</th>
                    <th className="py-3 px-4 text-right">Closing</th>
                    <th className="py-3 px-4 text-right">Sales Rev</th>
                    <th className="py-3 px-4 text-right">Sell-Thru</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {productMovementReport.rows.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="py-8 text-center text-slate-400">
                        No SKU movement records match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    productMovementReport.rows.map((r, i) => (
                      <tr key={r.fabricId} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono text-slate-500">{i + 1}</td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{r.name}</div>
                          <div className="text-[11px] font-mono text-slate-500">{r.code} · {r.category}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-700">{r.vendorName}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{r.estimatedOpeningStock.toFixed(1)}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">{r.purchasedInQty > 0 ? `+${r.purchasedInQty.toFixed(1)}` : '0.0'}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{r.transfersInQty > 0 ? `+${r.transfersInQty.toFixed(1)}` : '0.0'}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{r.returnedInQty > 0 ? `+${r.returnedInQty.toFixed(1)}` : '0.0'}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-rose-700">{r.soldOutQty > 0 ? `-${r.soldOutQty.toFixed(1)}` : '0.0'}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{r.transfersOutQty > 0 ? `-${r.transfersOutQty.toFixed(1)}` : '0.0'}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">{r.closingStock.toFixed(1)} {r.unit}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">{currency}{r.salesRevenue.toFixed(2)}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{r.sellThroughPercent.toFixed(1)}%</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 13: PROFIT & LOSS REPORT (STRUCTURED INCOME STATEMENT)
         ===================================================================== */}
      {activeTab === 'profit_and_loss' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Net Sales (Excl. Tax)</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {currency}{profitAndLossReport.metrics.netSalesExclTax.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Gross: {currency}{profitAndLossReport.metrics.grossSales.toFixed(2)}
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Net Cost of Goods Sold</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {currency}{profitAndLossReport.metrics.netCogs.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Gross Margin: {profitAndLossReport.metrics.grossMarginPercent.toFixed(1)}%
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Operating Expenses (OpEx)</div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-rose-700">
                {currency}{profitAndLossReport.metrics.operatingExpenses.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {profitAndLossReport.operatingExpenseCount} expense voucher(s)
              </div>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="text-xs font-medium text-slate-500">Net Operating Profit</div>
              <div className={`mt-2 text-2xl font-black font-mono tabular-nums ${profitAndLossReport.metrics.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {currency}{profitAndLossReport.metrics.netProfit.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Net Margin: {profitAndLossReport.metrics.netMarginPercent.toFixed(1)}%
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Profit &amp; Loss Statement (Income Statement)
                </h3>
                <p className="text-xs text-slate-500">
                  {profitAndLossReport.branchName} · {profitAndLossReport.dateRangeLabel}
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700 uppercase">
                  <tr>
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-4">Income Statement Line Item</th>
                    <th className="py-3 px-4">Section</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {profitAndLossReport.lines.map((ln) => (
                    <tr
                      key={ln.code}
                      className={
                        ln.section === 'summary'
                          ? 'bg-indigo-50/70 font-bold'
                          : ln.section === 'memo'
                          ? 'bg-slate-50/60 italic text-slate-500'
                          : 'hover:bg-slate-50/60'
                      }
                    >
                      <td className="py-3 px-4 font-mono text-slate-600">{ln.code}</td>
                      <td className="py-3 px-4 text-slate-900">
                        <div>{ln.label}</div>
                        {ln.note && <div className="text-[11px] text-slate-500 font-normal">{ln.note}</div>}
                      </td>
                      <td className="py-3 px-4 uppercase text-[10px] font-bold text-slate-600">{ln.section}</td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums ${
                          ln.amount < 0
                            ? 'text-rose-700'
                            : ln.code === '9000'
                            ? ln.amount >= 0
                              ? 'text-emerald-700 text-sm font-black'
                              : 'text-rose-700 text-sm font-black'
                            : 'text-slate-900'
                        }`}
                      >
                        {ln.amount < 0 ? '-' : ''}
                        {currency}
                        {Math.abs(ln.amount).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {notice && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 border border-slate-700">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span className="text-xs font-bold">{notice}</span>
        </div>
      )}
    </div>
  );
};
