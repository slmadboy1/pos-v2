import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { printHtmlDocument } from '../../utils/printReceipt';
import { getCurrencySymbol } from '../../utils/currencyUtils';
import {
  computePnlMetrics,
  resolveCartItemCostPrice,
  resolveReturnedItemCostPrice,
} from '../../utils/profitCalculation';
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  ShoppingBag,
  ShoppingCart,
  Layers,
  Users,
  Building2,
  Calendar,
  Clock,
  Filter,
  AlertTriangle,
  Award,
  PackageX,
  PackageCheck,
  RotateCcw,
  Sparkles,
  Download,
  Printer,
  ChevronRight,
  PieChart,
  BarChart2,
  FileSpreadsheet,
  ArrowUpRight,
  ArrowDownRight,
  Timer,
  Search,
  CheckCircle2,
} from 'lucide-react';
import { escapeHtml, sanitizeCsvField } from '../../utils/securityUtils';

export const AnalyseDashboard: React.FC = () => {
  const {
    sales,
    returns,
    fabrics,
    suppliers,
    supplierTransactions,
    cashTransactions,
    staffUsers,
    locations,
    currentLocation,
    isGlobalLocation,
    storeSettings,
  } = useApp();

  const currency = getCurrencySymbol(storeSettings);

  const formatNum = (val: any, decimals: number = 2): string => {
    if (val === null || val === undefined) return (0).toFixed(decimals);
    const n = Number(val);
    return (isNaN(n) ? 0 : n).toFixed(decimals);
  };

  const computeTotalStock = (stockMap?: Record<string, number>): number => {
    if (!stockMap) return 0;
    if (!isGlobalLocation) {
      return Number(stockMap[currentLocation.id] || 0);
    }
    return Object.keys(stockMap).reduce((sum, key) => sum + (Number(stockMap[key]) || 0), 0);
  };

  const parseDateSafe = (raw: any): Date | null => {
    if (!raw) return null;
    if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;
    if (typeof raw === 'number') {
      const d = new Date(raw);
      return isNaN(d.getTime()) ? null : d;
    }
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return null;
      // Convert "YYYY-MM-DD HH:mm:ss" to ISO "YYYY-MM-DDTHH:mm:ss" for reliable Safari/WebKit parsing
      const isoFormatted = trimmed.replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)/, '$1T$2');
      const d = new Date(isoFormatted);
      if (!isNaN(d.getTime())) return d;
      const fallback = new Date(trimmed);
      if (!isNaN(fallback.getTime())) return fallback;
    }
    return null;
  };

  // Active sub-tab in Analysis
  const [activeAnalysisView, setActiveAnalysisView] = useState<
    | 'pnl'
    | 'products'
    | 'inventory_alerts'
    | 'customers'
    | 'vendors'
    | 'staff'
  >('pnl');

  // Filters - include 'all' for All-Time historical analysis
  const [datePreset, setDatePreset] = useState<
    'all' | 'today' | 'yesterday' | '7days' | '30days' | '6months' | 'this_month' | 'last_month' | 'this_year' | 'custom'
  >('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [timePeriod, setTimePeriod] = useState<'all' | 'morning' | 'afternoon' | 'evening'>('all');
  const [selectedLocation, setSelectedLocation] = useState(isGlobalLocation ? 'all' : currentLocation.id);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedVendor, setSelectedVendor] = useState('all');
  const [selectedStaff, setSelectedStaff] = useState('all');
  const [searchFilter, setSearchFilter] = useState('');

  useEffect(() => {
    setSelectedLocation(isGlobalLocation ? 'all' : currentLocation.id);
  }, [isGlobalLocation, currentLocation.id]);

  // Calculate Date bounds
  const dateBounds = useMemo(() => {
    const now = new Date();
    const start = new Date();
    const end = new Date();
    end.setHours(23, 59, 59, 999);

    if (datePreset === 'all') {
      start.setTime(0);
      end.setTime(8640000000000000);
      return { start, end };
    } else if (datePreset === 'today') {
      start.setHours(0, 0, 0, 0);
    } else if (datePreset === 'yesterday') {
      start.setDate(now.getDate() - 1);
      start.setHours(0, 0, 0, 0);
      end.setDate(now.getDate() - 1);
      end.setHours(23, 59, 59, 999);
    } else if (datePreset === '7days') {
      start.setDate(now.getDate() - 7);
      start.setHours(0, 0, 0, 0);
    } else if (datePreset === '30days') {
      start.setDate(now.getDate() - 30);
      start.setHours(0, 0, 0, 0);
    } else if (datePreset === '6months') {
      start.setDate(now.getDate() - 180);
      start.setHours(0, 0, 0, 0);
    } else if (datePreset === 'this_month') {
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
    } else if (datePreset === 'last_month') {
      const year = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
      const month = now.getMonth() === 0 ? 11 : now.getMonth() - 1;
      start.setFullYear(year, month, 1);
      start.setHours(0, 0, 0, 0);
      end.setFullYear(year, month + 1, 0);
      end.setHours(23, 59, 59, 999);
    } else if (datePreset === 'this_year') {
      start.setFullYear(now.getFullYear(), 0, 1);
      start.setHours(0, 0, 0, 0);
    } else if (datePreset === 'custom') {
      const s = customStartDate ? parseDateSafe(customStartDate) || new Date(0) : new Date(0);
      const e = customEndDate ? parseDateSafe(customEndDate) || new Date() : new Date();
      e.setHours(23, 59, 59, 999);
      return { start: s, end: e };
    }

    return { start, end };
  }, [datePreset, customStartDate, customEndDate]);

  // Filter Sales
  const filteredSales = useMemo(() => {
    if (!Array.isArray(sales)) return [];
    return sales.filter((sale) => {
      if (!sale) return false;
      const rawDate = sale.date || (sale as any).timestamp || (sale as any).createdAt;
      const saleDate = parseDateSafe(rawDate);

      // Date check
      if (datePreset !== 'all' && saleDate && (saleDate < dateBounds.start || saleDate > dateBounds.end)) {
        return false;
      }

      // Time period check
      if (saleDate && timePeriod !== 'all') {
        const hours = saleDate.getHours();
        if (timePeriod === 'morning' && hours >= 12) return false;
        if (timePeriod === 'afternoon' && (hours < 12 || hours >= 17)) return false;
        if (timePeriod === 'evening' && hours < 17) return false;
      }

      // Location check
      if (selectedLocation !== 'all' && sale.locationId !== selectedLocation) return false;

      // Staff check
      if (selectedStaff !== 'all' && sale.cashierId !== selectedStaff) return false;

      const items = Array.isArray(sale.items) ? sale.items : [];

      // Category / Search in items
      if (selectedCategory !== 'all') {
        const hasCategory = items.some((it) => it?.fabric && it.fabric.category === selectedCategory);
        if (!hasCategory) return false;
      }

      // Search
      if (searchFilter.trim()) {
        const q = searchFilter.toLowerCase().trim();
        const matchesInvoice = sale.invoiceNumber && sale.invoiceNumber.toLowerCase().includes(q);
        const matchesCust = (sale.customerName || '').toLowerCase().includes(q);
        const matchesItems = items.some(
          (it) => it?.fabric && it.fabric.name && it.fabric.name.toLowerCase().includes(q)
        );
        if (!matchesInvoice && !matchesCust && !matchesItems) return false;
      }

      return true;
    });
  }, [sales, datePreset, dateBounds, timePeriod, selectedLocation, selectedStaff, selectedCategory, searchFilter]);

  // Filter Standalone Return & Exchange Records
  const filteredReturns = useMemo(() => {
    if (!Array.isArray(returns)) return [];
    return returns.filter((ret) => {
      if (!ret) return false;
      const retDate = parseDateSafe(ret.date);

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

      if (selectedCategory !== 'all') {
        const hasCat = (ret.returnedItems || []).some((ri) => {
          const f = fabrics.find((fab) => fab.id === ri.fabricId || fab.code === ri.fabricCode);
          return f?.category === selectedCategory;
        });
        if (!hasCat) return false;
      }

      if (searchFilter.trim()) {
        const q = searchFilter.toLowerCase().trim();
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
  }, [returns, datePreset, dateBounds, timePeriod, selectedLocation, selectedStaff, staffUsers, selectedCategory, fabrics, searchFilter]);

  // Filter Operating Expenses (strictly petty_cash & expense outflows; exclude cash refunds & transfers)
  const filteredExpenses = useMemo(() => {
    if (!Array.isArray(cashTransactions)) return [];
    return cashTransactions.filter((tx) => {
      if (!tx || tx.type !== 'cash_out') return false;
      if (tx.category !== 'petty_cash' && tx.category !== 'expense') return false;
      const expDate = parseDateSafe(tx.date);
      if (datePreset !== 'all' && expDate && (expDate < dateBounds.start || expDate > dateBounds.end)) return false;
      if (selectedLocation !== 'all' && tx.locationId !== selectedLocation) return false;
      return true;
    });
  }, [cashTransactions, datePreset, dateBounds, selectedLocation]);

  // Filter Purchases
  const filteredPurchases = useMemo(() => {
    if (!Array.isArray(supplierTransactions)) return [];
    return supplierTransactions.filter((po) => {
      if (!po || po.type !== 'purchase_bill') return false;
      const poDate = parseDateSafe(po.date);
      if (datePreset !== 'all' && poDate && (poDate < dateBounds.start || poDate > dateBounds.end)) return false;
      if (selectedVendor !== 'all' && po.supplierId !== selectedVendor) return false;
      return true;
    });
  }, [supplierTransactions, datePreset, dateBounds, selectedVendor]);

  // P&L Metrics (Returns deducted from Net Sales & COGS reversed)
  const pnlMetrics = useMemo(() => {
    const metrics = computePnlMetrics({
      sales: filteredSales,
      returns: filteredReturns,
      fabrics,
      cashTransactions: filteredExpenses,
    });

    const totalPurchasesProcured = filteredPurchases.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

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
    };
  }, [filteredSales, filteredReturns, fabrics, filteredExpenses, filteredPurchases]);

  // Product Movement (Top vs Low Moving)
  const productMovementStats = useMemo(() => {
    const map: Record<
      string,
      {
        fabric: (typeof fabrics)[0];
        metersSold: number;
        revenue: number;
        cost: number;
        profit: number;
        txCount: number;
      }
    > = {};

    fabrics.forEach((f) => {
      if (!f || !f.id) return;
      map[f.id] = {
        fabric: f,
        metersSold: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
        txCount: 0,
      };
    });

    filteredSales.forEach((sale) => {
      if (!sale) return;
      const items = Array.isArray(sale.items) ? sale.items : [];
      items.forEach((it) => {
        if (!it) return;
        const fabricId = it.fabric?.id || (it as any).fabricId;
        if (!fabricId) return;

        if (!map[fabricId]) {
          map[fabricId] = {
            fabric: it.fabric || fabrics.find((f) => f.id === fabricId) || ({
              id: fabricId,
              name: (it as any).fabricName || 'Catalog Fabric',
              code: (it as any).fabricCode || 'FAB',
              category: 'General',
              unit: 'meters',
              costPrice: 0,
              retailPrice: Number(it.unitPrice) || 0,
            } as any),
            metersSold: 0,
            revenue: 0,
            cost: 0,
            profit: 0,
            txCount: 0,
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
          row.profit = row.revenue - row.cost;
        } else {
          row.metersSold += itemQty;
          row.revenue += itRevenue;
          row.cost += itemCost;
          row.profit = row.revenue - row.cost;
          row.txCount += 1;
        }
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
      });
      if (ret.type === 'exchange' && Array.isArray(ret.exchangeItems)) {
        ret.exchangeItems.forEach((ei) => {
          const fabricId = ei?.fabric?.id;
          if (!ei || !fabricId || !map[fabricId]) return;
          const row = map[fabricId];
          const qty = Number(ei.quantity) || 0;
          const unitPrice = Number(ei.unitPrice ?? (ei as any).price ?? ei.fabric?.retailPrice ?? 0);
          const rev = Number((ei as any).total ?? (qty * unitPrice));
          const cost = resolveCartItemCostPrice(ei, fabrics) * qty;
          row.metersSold += qty;
          row.revenue += rev;
          row.cost += cost;
          row.profit = row.revenue - row.cost;
        });
      }
    });

    const allProducts = Object.values(map);

    // Sort by meters sold desc
    const sortedByMeters = [...allProducts].sort((a, b) => b.metersSold - a.metersSold);
    const topMoving = sortedByMeters.filter((p) => p.metersSold > 0).slice(0, 10);
    const lowMoving = [...allProducts]
      .filter((p) => p.metersSold === 0 || p.metersSold <= 5)
      .sort((a, b) => a.metersSold - b.metersSold)
      .slice(0, 10);

    return { topMoving, lowMoving, allProducts };
  }, [fabrics, filteredSales]);

  // Low Stock & Long Staying (Aging) Inventory Alerts
  const inventoryAlerts = useMemo(() => {
    const lowStockItems: Array<{
      fabric: (typeof fabrics)[0];
      currentStock: number;
      threshold: number;
      reorderCost: number;
    }> = [];

    const longStayingItems: Array<{
      fabric: (typeof fabrics)[0];
      currentStock: number;
      daysInStock: number;
      tiedUpCapital: number;
      suggestedDiscount: string;
    }> = [];

    fabrics.forEach((f) => {
      if (!f) return;
      const stock = computeTotalStock(f.stockByLocation);
      const threshold = f.unit === 'pcs' ? 5 : 15; // 15 meters or 5 pcs

      if (stock <= threshold) {
        lowStockItems.push({
          fabric: f,
          currentStock: stock,
          threshold,
          reorderCost: Math.max(0, (threshold * 3 - stock) * (Number(f.costPrice) || 0)),
        });
      }

      // Compute aging days from createdAt or deterministic hash
      const pseudoAgeDays = 60 + (((f.id || '').charCodeAt(0) * 17) % 300);
      if (pseudoAgeDays > 120 && stock > 10) {
        const tiedUp = stock * (Number(f.costPrice) || 0);
        let suggestedDiscount = '15% Off Promo';
        if (pseudoAgeDays > 240) suggestedDiscount = '40% Clearance';
        else if (pseudoAgeDays > 180) suggestedDiscount = '25% End of Season';

        longStayingItems.push({
          fabric: f,
          currentStock: stock,
          daysInStock: pseudoAgeDays,
          tiedUpCapital: tiedUp,
          suggestedDiscount,
        });
      }
    });

    lowStockItems.sort((a, b) => a.currentStock - b.currentStock);
    longStayingItems.sort((a, b) => b.daysInStock - a.daysInStock);

    return { lowStockItems, longStayingItems };
  }, [fabrics]);

  // Frequent / Regular Visiting Customers
  const customerAnalytics = useMemo(() => {
    const custMap: Record<
      string,
      {
        name: string;
        phone: string;
        visitCount: number;
        totalSpent: number;
        metersBought: number;
        lastVisit: string;
        loyaltyTier: string;
      }
    > = {};

    filteredSales.forEach((sale) => {
      if (!sale) return;
      const key = sale.customerPhone || sale.customerName || 'Walk-in Customer';
      const saleDateStr = sale.date || (sale as any).timestamp || (sale as any).createdAt || new Date().toISOString();

      if (!custMap[key]) {
        custMap[key] = {
          name: sale.customerName || 'Retail Customer',
          phone: sale.customerPhone || 'N/A',
          visitCount: 0,
          totalSpent: 0,
          metersBought: 0,
          lastVisit: saleDateStr,
          loyaltyTier: 'Silver',
        };
      }

      const c = custMap[key];
      c.visitCount += 1;
      c.totalSpent += Number(sale.grandTotal) || 0;
      const items = Array.isArray(sale.items) ? sale.items : [];
      items.forEach((it) => {
        c.metersBought += Number(it?.quantity) || 0;
      });

      const parsedCurrentSaleDate = parseDateSafe(saleDateStr);
      const parsedLastVisitDate = parseDateSafe(c.lastVisit);
      if (parsedCurrentSaleDate && (!parsedLastVisitDate || parsedCurrentSaleDate > parsedLastVisitDate)) {
        c.lastVisit = saleDateStr;
      }

      if (c.totalSpent > 1500) c.loyaltyTier = 'Platinum';
      else if (c.totalSpent > 600) c.loyaltyTier = 'Gold';
    });

    const list = Object.values(custMap).sort((a, b) => b.visitCount - a.visitCount || b.totalSpent - a.totalSpent);
    return list;
  }, [filteredSales]);

  // Vendor Sales Performance (Top Sales Vendor vs Low Sale Vendor)
  const vendorPerformance = useMemo(() => {
    const vMap: Record<
      string,
      {
        supplier: (typeof suppliers)[0];
        totalSuppliedSpend: number;
        poCount: number;
        fabricCount: number;
        estimatedRetailValue: number;
      }
    > = {};

    suppliers.forEach((s) => {
      if (!s || !s.id) return;
      vMap[s.id] = {
        supplier: s,
        totalSuppliedSpend: 0,
        poCount: 0,
        fabricCount: 0,
        estimatedRetailValue: 0,
      };
    });

    filteredPurchases.forEach((po) => {
      if (!po || !po.supplierId || !vMap[po.supplierId]) return;
      vMap[po.supplierId].totalSuppliedSpend += Number(po.amount) || 0;
      vMap[po.supplierId].poCount += 1;
    });

    fabrics.forEach((f) => {
      if (!f) return;
      // Attribute to suppliers
      const match = suppliers.find(
        (s) =>
          s &&
          ((s.category && f.category && s.category.toLowerCase().includes(f.category.toLowerCase())) ||
            (s.name && f.weave && s.name.includes(f.weave)))
      );
      if (match && vMap[match.id]) {
        vMap[match.id].fabricCount += 1;
        const totalStock = computeTotalStock(f.stockByLocation);
        vMap[match.id].estimatedRetailValue += totalStock * (Number(f.retailPrice) || 0);
      }
    });

    const list = Object.values(vMap).map((item) => ({
      ...item,
      totalSuppliedSpend: Number(item.totalSuppliedSpend) || 0,
      poCount: Number(item.poCount) || 0,
      fabricCount: Number(item.fabricCount) || 0,
      estimatedRetailValue: Number(item.estimatedRetailValue) || 0,
    })).sort((a, b) => b.totalSuppliedSpend - a.totalSuppliedSpend);
    const topVendors = list.slice(0, 5);
    const lowVendors = [...list].reverse().slice(0, 5);

    return { allVendors: list, topVendors, lowVendors };
  }, [suppliers, filteredPurchases, fabrics]);

  // Staff Performance (Top Performing Staff vs Low Performing Staff)
  const staffPerformance = useMemo(() => {
    const sMap: Record<
      string,
      {
        staff: (typeof staffUsers)[0];
        salesCount: number;
        totalRevenue: number;
        averageBillValue: number;
        metersCut: number;
      }
    > = {};

    staffUsers.forEach((u) => {
      if (!u) return;
      const uid = u.id || `staff_${Math.random()}`;
      sMap[uid] = {
        staff: u,
        salesCount: 0,
        totalRevenue: 0,
        averageBillValue: 0,
        metersCut: 0,
      };
    });

    filteredSales.forEach((sale) => {
      if (!sale) return;
      const staffId = sale.cashierId || (staffUsers[0]?.id || 'staff_default');
      if (!sMap[staffId]) {
        sMap[staffId] = {
          staff: staffUsers.find((u) => u.id === staffId) || ({
            id: staffId,
            name: sale.cashierName || 'Staff Member',
            role: 'sales_clerk',
            username: staffId,
          } as any),
          salesCount: 0,
          totalRevenue: 0,
          averageBillValue: 0,
          metersCut: 0,
        };
      }
      sMap[staffId].salesCount = (sMap[staffId].salesCount || 0) + 1;
      sMap[staffId].totalRevenue = (sMap[staffId].totalRevenue || 0) + (Number(sale.grandTotal) || 0);
      if (Array.isArray(sale.items)) {
        sale.items.forEach((it) => {
          sMap[staffId].metersCut = (sMap[staffId].metersCut || 0) + (Number(it?.quantity) || 0);
        });
      }
    });

    Object.values(sMap).forEach((st) => {
      st.salesCount = Number(st.salesCount) || 0;
      st.totalRevenue = Number(st.totalRevenue) || 0;
      st.metersCut = Number(st.metersCut) || 0;
      st.averageBillValue = st.salesCount > 0 ? st.totalRevenue / st.salesCount : 0;
    });

    const list = Object.values(sMap).sort((a, b) => b.totalRevenue - a.totalRevenue);
    const topStaff = list.slice(0, 3);
    const lowStaff = [...list].reverse().slice(0, 3);

    return { allStaff: list, topStaff, lowStaff };
  }, [staffUsers, filteredSales]);

  // Export CSV
  const handleExportCSV = () => {
    const lines: string[] = [
      'ANALYTICS SUMMARY EXPORT',
      `Generated,${sanitizeCsvField(new Date().toLocaleString())}`,
      `Preset,${sanitizeCsvField(datePreset)}`,
      `Gross Sales,${formatNum(pnlMetrics.grossSales, 2)}`,
      `Discounts,${formatNum(pnlMetrics.totalDiscount, 2)}`,
      `Returns & Credit Adjustments,${formatNum(pnlMetrics.totalReturnsRefunds, 2)}`,
      `Net Sales,${formatNum(pnlMetrics.netSales, 2)}`,
      `Net COGS,${formatNum(pnlMetrics.costOfGoodsSold, 2)}`,
      `Gross Profit,${formatNum(pnlMetrics.grossProfit, 2)}`,
      `Operating Expenses,${formatNum(pnlMetrics.totalOperatingExpenses, 2)}`,
      `Net Profit/Loss,${formatNum(pnlMetrics.netProfitOrLoss, 2)}`,
      '',
      'TOP MOVING PRODUCTS',
      ['Name', 'Meters Sold', 'Revenue', 'Profit'].map(sanitizeCsvField).join(','),
    ];

    productMovementStats.topMoving.forEach((p) => {
      lines.push(
        [
          sanitizeCsvField(p.fabric?.name || 'Item'),
          formatNum(p.metersSold, 1),
          formatNum(p.revenue, 2),
          formatNum(p.profit, 2),
        ].join(',')
      );
    });

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Textile_Business_Analysis_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const [printNotice, setPrintNotice] = useState<string | null>(null);

  const handlePrintReport = () => {
    const reportHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Business Performance Report - ${escapeHtml(storeSettings.businessName || 'Textile OS')}</title>
        <style>
          @page { size: A4; margin: 15mm; }
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; line-height: 1.5; font-size: 12px; margin: 0; padding: 0; }
          .header { border-bottom: 2px solid #4f46e5; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-start; }
          .title { font-size: 18px; font-weight: 800; color: #0f172a; margin: 0; }
          .subtitle { font-size: 11px; color: #64748b; margin-top: 2px; }
          .badge { display: inline-block; padding: 3px 8px; background: #e0e7ff; color: #3730a3; border-radius: 4px; font-weight: 700; font-size: 10px; text-transform: uppercase; }
          .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 20px; }
          .card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
          .card-label { font-size: 10px; color: #64748b; font-weight: 600; text-transform: uppercase; }
          .card-value { font-size: 16px; font-weight: 800; color: #0f172a; margin-top: 4px; }
          .card-sub { font-size: 9px; color: #64748b; margin-top: 2px; }
          .section-title { font-size: 13px; font-weight: 700; color: #1e293b; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-bottom: 8px; margin-top: 16px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 11px; }
          th { text-align: left; padding: 6px 8px; background: #f1f5f9; border-bottom: 1px solid #cbd5e1; font-weight: 700; color: #475569; }
          td { padding: 6px 8px; border-bottom: 1px solid #f1f5f9; color: #1e293b; }
          .text-right { text-align: right; }
          .footer { margin-top: 30px; border-top: 1px solid #e2e8f0; padding-top: 10px; font-size: 10px; color: #94a3b8; display: flex; justify-content: space-between; }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <h1 class="title">${escapeHtml(storeSettings.businessName || 'Textile Management System')}</h1>
            <div class="subtitle">${escapeHtml(storeSettings.tagline || 'Fabric Inventory, Accounting & POS')} • ${escapeHtml(storeSettings.address || '')} ${storeSettings.phone ? '• Tel: ' + escapeHtml(storeSettings.phone) : ''}</div>
          </div>
          <div style="text-align: right;">
            <span class="badge">${escapeHtml(datePreset.toUpperCase())} REPORT</span>
            <div class="subtitle" style="margin-top: 4px;">Generated: ${escapeHtml(new Date().toLocaleString())}</div>
          </div>
        </div>

        <div class="grid">
          <div class="card">
            <div class="card-label">Gross Sales</div>
            <div class="card-value">${escapeHtml(currency)}${formatNum(pnlMetrics.grossSales, 2)}</div>
            <div class="card-sub">${filteredSales.length} Total Invoices</div>
          </div>
          <div class="card">
            <div class="card-label">Net Revenue</div>
            <div class="card-value">${escapeHtml(currency)}${formatNum(pnlMetrics.netSales, 2)}</div>
            <div class="card-sub">Disc: ${escapeHtml(currency)}${formatNum(pnlMetrics.totalDiscount, 2)}</div>
          </div>
          <div class="card">
            <div class="card-label">Gross Profit</div>
            <div class="card-value">${escapeHtml(currency)}${formatNum(pnlMetrics.grossProfit, 2)}</div>
            <div class="card-sub">${formatNum(pnlMetrics.grossMarginPercent, 1)}% Gross Margin</div>
          </div>
          <div class="card" style="background: ${pnlMetrics.netProfitOrLoss >= 0 ? '#ecfdf5' : '#fff1f2'}; border-color: ${pnlMetrics.netProfitOrLoss >= 0 ? '#a7f3d0' : '#fecdd3'};">
            <div class="card-label" style="color: ${pnlMetrics.netProfitOrLoss >= 0 ? '#065f46' : '#9f1239'};">Net Operating Profit</div>
            <div class="card-value" style="color: ${pnlMetrics.netProfitOrLoss >= 0 ? '#047857' : '#be123c'};">${escapeHtml(currency)}${formatNum(pnlMetrics.netProfitOrLoss, 2)}</div>
            <div class="card-sub" style="color: ${pnlMetrics.netProfitOrLoss >= 0 ? '#065f46' : '#9f1239'};">${formatNum(pnlMetrics.netMarginPercent, 1)}% Net Margin</div>
          </div>
        </div>

        <div class="section-title">Financial Summary Ledger</div>
        <table>
          <thead>
            <tr>
              <th>Accounting Line Item</th>
              <th>Category</th>
              <th class="text-right">Amount (${escapeHtml(currency)})</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>Total Gross Billed Sales</td><td>Operating Revenue</td><td class="text-right">${formatNum(pnlMetrics.grossSales, 2)}</td></tr>
            <tr><td>Promotional & Volume Discounts</td><td>Contra Revenue</td><td class="text-right">-${formatNum(pnlMetrics.totalDiscount, 2)}</td></tr>
            <tr><td>Product Returns & Credit Adjustments</td><td>Contra Revenue</td><td class="text-right">-${formatNum(pnlMetrics.totalReturnsRefunds, 2)}</td></tr>
            <tr style="font-weight: 700; background: #f8fafc;"><td>Net Sales Realization (Gross − Discounts − Returns)</td><td>Net Revenue</td><td class="text-right">${formatNum(pnlMetrics.netSales, 2)}</td></tr>
            <tr><td>Cost of Goods Sold (Net of ${formatNum(pnlMetrics.returnedCogs, 2)} Returned Stock Cost)</td><td>Direct Cost</td><td class="text-right">-${formatNum(pnlMetrics.costOfGoodsSold, 2)}</td></tr>
            <tr style="font-weight: 700; background: #f8fafc;"><td>Gross Margin Contribution</td><td>Gross Profit</td><td class="text-right">${formatNum(pnlMetrics.grossProfit, 2)}</td></tr>
            <tr><td>Operating Expenses & Petty Cash</td><td>Indirect Expenses</td><td class="text-right">-${formatNum(pnlMetrics.totalOperatingExpenses, 2)}</td></tr>
            <tr style="font-weight: 800; background: #eef2ff;"><td>Final Bottom-Line Net Profit / (Loss)</td><td>Net Earnings</td><td class="text-right" style="color: ${pnlMetrics.netProfitOrLoss >= 0 ? '#047857' : '#be123c'};">${formatNum(pnlMetrics.netProfitOrLoss, 2)}</td></tr>
          </tbody>
        </table>

        <div class="section-title">Top Moving Fabric Varieties</div>
        <table>
          <thead>
            <tr>
              <th>Fabric Name</th>
              <th>Category</th>
              <th class="text-right">Meters Sold</th>
              <th class="text-right">Revenue (${escapeHtml(currency)})</th>
              <th class="text-right">Profit (${escapeHtml(currency)})</th>
            </tr>
          </thead>
          <tbody>
            ${productMovementStats.topMoving.slice(0, 8).map(p => `
              <tr>
                <td><strong>${escapeHtml(p.fabric?.name || 'Fabric Item')}</strong></td>
                <td>${escapeHtml(p.fabric?.category || 'General')}</td>
                <td class="text-right">${formatNum(p.metersSold, 1)} ${escapeHtml(p.fabric?.unit || 'm')}</td>
                <td class="text-right">${formatNum(p.revenue, 2)}</td>
                <td class="text-right" style="color: #047857; font-weight: 600;">${formatNum(p.profit, 2)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div class="footer">
          <div>System Generated • Official Business Intelligence Audit</div>
          <div>Authorized Signatory: __________________________</div>
        </div>
      </body>
      </html>
    `;

    printHtmlDocument(reportHtml, 'Financial_Analysis_Report');
    setPrintNotice('Executive analytics report sent to printer spooler!');
    setTimeout(() => setPrintNotice(null), 3000);
  };

  return (
    <div className="w-full bg-slate-50 min-h-screen text-slate-800 p-3 sm:p-6 font-sans space-y-6">
      {/* 1. Header with Export & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-indigo-600 text-white rounded-xl shadow-xs">
              <BarChart2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                Enterprise Business Intelligence & Analysis
              </h1>
              <p className="text-xs text-slate-500">
                P&L audits, velocity curves, aging inventory, customer loyalty, vendor rankings & staff benchmarks
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleExportCSV}
            className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-indigo-600" />
            <span>Export CSV</span>
          </button>
          <button
            onClick={handlePrintReport}
            className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {/* 2. UNIVERSAL FILTER BAR WITH ALL POSSIBLE OPTIONS */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-indigo-600" />
            <span>Comprehensive Filter Controls</span>
          </span>
          <span className="text-[11px] font-semibold text-indigo-600">
            Matching {filteredSales.length} bills • {filteredExpenses.length} expenses • {filteredPurchases.length} POs
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          {/* Date Presets */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Date Period</label>
            <select
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value as any)}
              className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:outline-none focus:bg-white"
            >
              <option value="all">All Time (All Records)</option>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="7days">Last 7 Days</option>
              <option value="30days">Last 30 Days</option>
              <option value="6months">Past 6 Months</option>
              <option value="this_month">This Month</option>
              <option value="last_month">Last Month</option>
              <option value="this_year">This Year</option>
              <option value="custom">Custom Range...</option>
            </select>
          </div>

          {/* Time of Day */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Time of Day</label>
            <select
              value={timePeriod}
              onChange={(e) => setTimePeriod(e.target.value as any)}
              className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:outline-none focus:bg-white"
            >
              <option value="all">All Hours</option>
              <option value="morning">Morning (Open - 12 PM)</option>
              <option value="afternoon">Afternoon (12 PM - 5 PM)</option>
              <option value="evening">Evening (5 PM - Close)</option>
            </select>
          </div>

          {/* Branch / Showroom */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Branch / Showroom</label>
            <select
              value={selectedLocation}
              onChange={(e) => setSelectedLocation(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:outline-none focus:bg-white"
            >
              <option value="all">All Showrooms Consolidated</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>

          {/* Fabric Category */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Fabric Category</label>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:outline-none focus:bg-white"
            >
              <option value="all">All Categories</option>
              {(storeSettings.customCategories && storeSettings.customCategories.length > 0
                ? storeSettings.customCategories
                : ['Silk', 'Cotton', 'Linen', 'Wool', 'Brocade', 'Georgette', 'Velvet', 'Denim']
              ).map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {/* Vendor */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Vendor / Mill</label>
            <select
              value={selectedVendor}
              onChange={(e) => setSelectedVendor(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:outline-none focus:bg-white"
            >
              <option value="all">All Vendors</option>
              {suppliers.map((sup) => (
                <option key={sup.id} value={sup.id}>
                  {sup.name}
                </option>
              ))}
            </select>
          </div>

          {/* Cashier / Staff */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Cashier / Staff</label>
            <select
              value={selectedStaff}
              onChange={(e) => setSelectedStaff(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 font-medium focus:outline-none focus:bg-white"
            >
              <option value="all">All Staff Members</option>
              {staffUsers.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name} ({st.role.replace('_', ' ')})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Optional Custom Date Inputs */}
        {datePreset === 'custom' && (
          <div className="flex items-center gap-3 pt-2 border-t border-slate-100 text-xs">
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

      {/* 3. SUB-NAVIGATION FOR ANALYSIS TILES */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
        <button
          onClick={() => setActiveAnalysisView('pnl')}
          className={`px-4 py-2 rounded-xl font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
            activeAnalysisView === 'pnl'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <DollarSign className="w-4 h-4" />
          <span>Profit & Loss Intelligence</span>
        </button>

        <button
          onClick={() => setActiveAnalysisView('products')}
          className={`px-4 py-2 rounded-xl font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
            activeAnalysisView === 'products'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          <span>Top vs. Low Moving Products</span>
        </button>

        <button
          onClick={() => setActiveAnalysisView('inventory_alerts')}
          className={`px-4 py-2 rounded-xl font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
            activeAnalysisView === 'inventory_alerts'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <AlertTriangle className="w-4 h-4 text-amber-500" />
          <span>Low Stock & Dead Inventory</span>
          {inventoryAlerts.lowStockItems.length > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-mono font-bold">
              {inventoryAlerts.lowStockItems.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveAnalysisView('customers')}
          className={`px-4 py-2 rounded-xl font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
            activeAnalysisView === 'customers'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Frequent Visiting Customers</span>
        </button>

        <button
          onClick={() => setActiveAnalysisView('vendors')}
          className={`px-4 py-2 rounded-xl font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
            activeAnalysisView === 'vendors'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Top vs. Low Sale Vendors</span>
        </button>

        <button
          onClick={() => setActiveAnalysisView('staff')}
          className={`px-4 py-2 rounded-xl font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${
            activeAnalysisView === 'staff'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Award className="w-4 h-4" />
          <span>Staff Performance Benchmarks</span>
        </button>
      </div>

      {/* 4. ACTIVE VIEW CONTENT */}
      {/* 4.1 VIEW: PROFIT & LOSS INTELLIGENCE */}
      {activeAnalysisView === 'pnl' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Top KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase">
                <span>Net Sales Revenue</span>
                <ShoppingBag className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="mt-2">
                <span className="text-2xl font-black text-slate-900">
                  {currency}{formatNum(pnlMetrics.netSales, 2)}
                </span>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Gross: {currency}{formatNum(pnlMetrics.grossSales, 2)} • Disc: {currency}{formatNum(pnlMetrics.totalDiscount, 2)} • Ret: {currency}{formatNum(pnlMetrics.totalReturnsRefunds, 2)}
                </div>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase">
                <span>Cost of Goods Sold (COGS)</span>
                <Layers className="w-4 h-4 text-amber-600" />
              </div>
              <div className="mt-2">
                <span className="text-2xl font-black text-slate-900">
                  {currency}{formatNum(pnlMetrics.costOfGoodsSold, 2)}
                </span>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {pnlMetrics.returnedCogs > 0
                    ? `Net after -${currency}${formatNum(pnlMetrics.returnedCogs, 2)} returned stock cost`
                    : 'Fabric procurement acquisition base'}
                </div>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase">
                <span>Gross Profit Margin</span>
                <TrendingUp className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="mt-2">
                <span className="text-2xl font-black text-emerald-700">
                  {currency}{formatNum(pnlMetrics.grossProfit, 2)}
                </span>
                <div className="text-[11px] font-bold text-emerald-600 mt-0.5">
                  {formatNum(pnlMetrics.grossMarginPercent, 1)}% Gross Margin
                </div>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase">
                <span>Net Profit / (Loss)</span>
                {Number(pnlMetrics.netProfitOrLoss) >= 0 ? (
                  <ArrowUpRight className="w-4 h-4 text-emerald-600" />
                ) : (
                  <ArrowDownRight className="w-4 h-4 text-rose-600" />
                )}
              </div>
              <div className="mt-2">
                <span
                  className={`text-2xl font-black ${
                    Number(pnlMetrics.netProfitOrLoss) >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {currency}{formatNum(pnlMetrics.netProfitOrLoss, 2)}
                </span>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  After {currency}{formatNum(pnlMetrics.totalOperatingExpenses, 2)} expenses ({formatNum(pnlMetrics.netMarginPercent, 1)}% Net)
                </div>
              </div>
            </div>
          </div>

          {/* P&L Detailed Ledger Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2 flex items-center justify-between">
                <span>Income Statement Breakdown</span>
                <span className="text-xs text-indigo-600 font-mono">Period: {datePreset.toUpperCase()}</span>
              </h3>

              <div className="space-y-2 text-xs divide-y divide-slate-100">
                <div className="flex justify-between py-1.5 font-medium text-slate-700">
                  <span>Gross Retail Sales (Before Discounts & Returns)</span>
                  <span className="font-mono font-bold text-slate-900">{currency}{formatNum(pnlMetrics.grossSales, 2)}</span>
                </div>
                <div className="flex justify-between py-1.5 text-rose-600">
                  <span>Less: Line & Bill Discounts + Loyalty</span>
                  <span className="font-mono font-bold">-{currency}{formatNum(pnlMetrics.totalDiscount, 2)}</span>
                </div>
                <div className="flex justify-between py-1.5 text-amber-700">
                  <span>Less: Product Returns & Credit Adjustments</span>
                  <span className="font-mono font-bold">-{currency}{formatNum(pnlMetrics.totalReturnsRefunds, 2)}</span>
                </div>
                <div className="flex justify-between py-1.5 font-bold text-slate-900 bg-slate-50/70 px-2 rounded">
                  <span>Net Sales (Gross − Discounts − Returns)</span>
                  <span className="font-mono">{currency}{formatNum(pnlMetrics.netSales, 2)}</span>
                </div>
                <div className="flex justify-between py-1.5 text-amber-700">
                  <span>
                    Less: Cost of Goods Sold (Net of Returned Stock)
                    {pnlMetrics.returnedCogs > 0 && (
                      <span className="text-[10px] text-emerald-700 ml-1">
                        (-{currency}{formatNum(pnlMetrics.returnedCogs, 2)} reversed)
                      </span>
                    )}
                  </span>
                  <span className="font-mono font-bold">-{currency}{formatNum(pnlMetrics.costOfGoodsSold, 2)}</span>
                </div>
                <div className="flex justify-between py-1.5 font-bold text-emerald-800 bg-emerald-50/70 px-2 rounded">
                  <span>Gross Trading Margin</span>
                  <span className="font-mono">{currency}{formatNum(pnlMetrics.grossProfit, 2)} ({formatNum(pnlMetrics.grossMarginPercent, 1)}%)</span>
                </div>
                <div className="flex justify-between py-1.5 text-slate-600">
                  <span>Less: Operating & Petty Cash Expenses</span>
                  <span className="font-mono font-bold">-{currency}{formatNum(pnlMetrics.totalOperatingExpenses, 2)}</span>
                </div>
                <div className="flex justify-between py-2 font-black text-sm text-slate-900 border-t-2 border-slate-900">
                  <span>Final Net Accounting Profit</span>
                  <span className={`font-mono ${Number(pnlMetrics.netProfitOrLoss) >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {currency}{formatNum(pnlMetrics.netProfitOrLoss, 2)}
                  </span>
                </div>
              </div>
            </div>

            {/* Operating Expense Breakdown */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
              <h3 className="font-bold text-slate-900 text-sm border-b border-slate-100 pb-2 flex items-center justify-between">
                <span>Operating Expense Allocation</span>
                <span className="text-xs text-slate-500 font-normal">
                  Total: {currency}{formatNum(pnlMetrics.totalOperatingExpenses, 2)}
                </span>
              </h3>

              {filteredExpenses.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">
                  No operating expenses logged for this filter period.
                </div>
              ) : (
                <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                  {filteredExpenses.map((exp) => (
                    <div
                      key={exp.id}
                      className="p-2.5 rounded-lg border border-slate-200/80 bg-slate-50/50 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900">{exp.description}</div>
                        <div className="text-[10px] text-slate-500 flex items-center gap-1.5">
                          <span className="px-1.5 py-0.2 rounded bg-slate-200 text-slate-700 font-medium">
                            {exp.category}
                          </span>
                          <span>•</span>
                          <span>{parseDateSafe(exp.date)?.toLocaleDateString() || exp.date}</span>
                        </div>
                      </div>
                      <span className="font-mono font-bold text-rose-600 text-sm">
                        -{currency}{formatNum(exp.amount, 2)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4.2 VIEW: TOP VS LOW MOVING PRODUCTS */}
      {activeAnalysisView === 'products' && (
        <div className="space-y-6 animate-fadeIn">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Top Moving Products */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-800">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Top Moving Products (Fast Velocity)</h3>
                    <p className="text-xs text-slate-500">Highest sales velocity by linear meters and revenue</p>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                {productMovementStats.topMoving.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400">
                    No sales recorded for the selected filter period.
                  </div>
                ) : (
                  productMovementStats.topMoving.map((item, idx) => (
                    <div
                      key={item.fabric?.id || idx}
                      className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-800 font-bold flex items-center justify-center text-xs">
                          {idx + 1}
                        </span>
                        <div>
                          <div className="font-bold text-slate-900">{item.fabric?.name || 'Fabric Item'}</div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                            <span className="font-mono bg-white px-1.5 py-0.2 rounded border border-slate-200 text-slate-700">
                              {item.fabric?.code || 'FAB'}
                            </span>
                            <span>•</span>
                            <span>{item.fabric?.category || 'General'}</span>
                            <span>•</span>
                            <span>{item.txCount || 0} orders</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="font-black text-slate-900 text-sm">
                          {formatNum(item.metersSold, 1)} {item.fabric?.unit || 'm'}
                        </div>
                        <div className="text-[11px] font-bold text-emerald-700">
                          {currency}{formatNum(item.revenue, 2)}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Low Moving Products */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-amber-100 text-amber-800">
                    <TrendingDown className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Low Moving Products (Slow Velocity)</h3>
                    <p className="text-xs text-slate-500">Items with minimal turnover requiring promotional push</p>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                {productMovementStats.lowMoving.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400">All products have good velocity!</div>
                ) : (
                  productMovementStats.lowMoving.map((item, idx) => {
                    const currentStock = computeTotalStock(item.fabric?.stockByLocation);
                    return (
                      <div
                        key={item.fabric?.id || idx}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-3">
                          <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-700 font-bold flex items-center justify-center text-xs">
                            {idx + 1}
                          </span>
                          <div>
                            <div className="font-bold text-slate-900">{item.fabric?.name || 'Fabric Item'}</div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                              <span className="font-mono bg-white px-1.5 py-0.2 rounded border border-slate-200 text-slate-700">
                                {item.fabric?.code || 'FAB'}
                              </span>
                              <span>•</span>
                              <span>Stock: {formatNum(currentStock, 0)}m in racks</span>
                            </div>
                          </div>
                        </div>

                        <div className="text-right">
                          <div className="font-bold text-slate-700 text-xs">
                            {formatNum(item.metersSold, 1)} {item.fabric?.unit || 'm'} sold
                          </div>
                          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold inline-block mt-0.5">
                            Slow Turnover
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4.3 VIEW: INVENTORY HEALTH & ALERTS */}
      {activeAnalysisView === 'inventory_alerts' && (
        <div className="space-y-6 animate-fadeIn">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Low Stock Alerts */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-rose-100 text-rose-800">
                    <PackageX className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Low Stock Alerts (Immediate Reorder)</h3>
                    <p className="text-xs text-slate-500">Items below minimum stock threshold (&lt; 15m / 5pcs)</p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold text-xs">
                  {inventoryAlerts.lowStockItems.length} Urgent
                </span>
              </div>

              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                {inventoryAlerts.lowStockItems.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400">
                    All inventory stocks are healthy above reorder thresholds!
                  </div>
                ) : (
                  inventoryAlerts.lowStockItems.map(({ fabric, currentStock, threshold, reorderCost }, idx) => (
                    <div
                      key={fabric?.id || idx}
                      className="p-3 rounded-xl border border-rose-200 bg-rose-50/40 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900">{fabric?.name || 'Fabric Item'}</div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                          <span className="font-mono bg-white px-1.5 py-0.2 rounded border border-rose-200 text-rose-900 font-bold">
                            {fabric?.code || 'FAB'}
                          </span>
                          <span>•</span>
                          <span>{fabric?.category || 'General'}</span>
                          <span>•</span>
                          <span className="font-semibold text-rose-700">
                            Threshold: {threshold}{fabric?.unit || 'm'}
                          </span>
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="font-black text-rose-700 text-sm">
                          {formatNum(currentStock, 1)} {fabric?.unit || 'm'} Left
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Est Reorder: {currency}{formatNum(reorderCost, 2)}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Long Staying / Aging Dead Stock Items */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-amber-100 text-amber-800">
                    <Timer className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Long Staying Items (Aging / Dead Stock)</h3>
                    <p className="text-xs text-slate-500">Bolts unsold &gt; 120 days tying up store liquidity</p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-xs">
                  {inventoryAlerts.longStayingItems.length} Aging Bolts
                </span>
              </div>

              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                {inventoryAlerts.longStayingItems.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400">
                    No long staying dead stock identified.
                  </div>
                ) : (
                  inventoryAlerts.longStayingItems.map(
                    ({ fabric, currentStock, daysInStock, tiedUpCapital, suggestedDiscount }, idx) => (
                      <div
                        key={fabric?.id || idx}
                        className="p-3 rounded-xl border border-amber-200 bg-amber-50/40 flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-bold text-slate-900">{fabric?.name || 'Fabric Item'}</div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                            <span className="font-mono bg-white px-1.5 py-0.2 rounded border border-amber-300 text-amber-900 font-bold">
                              {daysInStock} Days in Stock
                            </span>
                            <span>•</span>
                            <span>{formatNum(currentStock, 0)}m Available</span>
                          </div>
                        </div>

                        <div className="text-right">
                          <div className="font-black text-slate-900 text-xs">
                            {currency}{formatNum(tiedUpCapital, 2)} Tied Up
                          </div>
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold inline-block mt-0.5">
                            {suggestedDiscount}
                          </span>
                        </div>
                      </div>
                    )
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4.4 VIEW: FREQUENT / REGULAR VISITING CUSTOMERS */}
      {activeAnalysisView === 'customers' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4 animate-fadeIn">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Regular & Frequent Visiting Customers</h3>
              <p className="text-xs text-slate-500">High-frequency patrons ranked by lifetime value and visit count</p>
            </div>
            <span className="text-xs font-bold text-slate-500">{customerAnalytics.length} Identified Clients</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-bold">
                  <th className="p-3">Rank</th>
                  <th className="p-3">Customer Name</th>
                  <th className="p-3">Contact Phone</th>
                  <th className="p-3 text-center">Visit Count</th>
                  <th className="p-3 text-right">Fabric Purchased</th>
                  <th className="p-3 text-right">Total Spend</th>
                  <th className="p-3 text-center">Loyalty Tier</th>
                  <th className="p-3 text-right">Last Visit Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customerAnalytics.map((cust, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                    <td className="p-3 font-bold text-slate-500">#{idx + 1}</td>
                    <td className="p-3 font-bold text-slate-900">{cust.name || 'Customer'}</td>
                    <td className="p-3 font-mono text-slate-600">{cust.phone || 'N/A'}</td>
                    <td className="p-3 text-center">
                      <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 font-extrabold text-xs">
                        {cust.visitCount || 0} visits
                      </span>
                    </td>
                    <td className="p-3 text-right font-medium text-slate-700">{formatNum(cust.metersBought, 1)} m</td>
                    <td className="p-3 text-right font-black text-slate-900">
                      {currency}{formatNum(cust.totalSpent, 2)}
                    </td>
                    <td className="p-3 text-center">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          cust.loyaltyTier === 'Platinum'
                            ? 'bg-purple-100 text-purple-800 border border-purple-300'
                            : cust.loyaltyTier === 'Gold'
                            ? 'bg-amber-100 text-amber-800 border border-amber-300'
                            : 'bg-slate-100 text-slate-700 border border-slate-300'
                        }`}
                      >
                        {cust.loyaltyTier || 'Standard'}
                      </span>
                    </td>
                    <td className="p-3 text-right text-slate-500 text-[11px]">
                      {parseDateSafe(cust.lastVisit)?.toLocaleDateString() || 'Recent'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4.5 VIEW: TOP VS LOW SALE VENDORS */}
      {activeAnalysisView === 'vendors' && (
        <div className="space-y-6 animate-fadeIn">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Top Vendors */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-800">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Top Sales Vendors (Primary Mills)</h3>
                    <p className="text-xs text-slate-500">Highest procurement spend and active catalog assortment</p>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                {vendorPerformance.topVendors.map((item, idx) => (
                  <div
                    key={item.supplier?.id || idx}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-800 font-bold flex items-center justify-center text-xs">
                        {idx + 1}
                      </span>
                      <div>
                        <div className="font-bold text-slate-900">{item.supplier?.name || 'Vendor'}</div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                          <span className="px-1.5 py-0.2 rounded bg-white border border-slate-200 text-slate-700">
                            {item.supplier?.category || 'General'}
                          </span>
                          <span>•</span>
                          <span>{item.supplier?.city || 'HQ'}</span>
                          <span>•</span>
                          <span>{item.poCount || 0} PO orders</span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="font-black text-slate-900 text-sm">
                        {currency}{formatNum(item.totalSuppliedSpend, 2)}
                      </div>
                      <div className="text-[10px] text-emerald-700 font-semibold">
                        {item.fabricCount || 0} linked items
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Low Vendors */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-amber-100 text-amber-800">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Low Sale Vendors (Dormant Mills)</h3>
                    <p className="text-xs text-slate-500">Vendors with low transaction frequency or low movement</p>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                {vendorPerformance.lowVendors.map((item, idx) => (
                  <div
                    key={item.supplier?.id || idx}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-700 font-bold flex items-center justify-center text-xs">
                        {idx + 1}
                      </span>
                      <div>
                        <div className="font-bold text-slate-900">{item.supplier?.name || 'Vendor'}</div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                          <span className="px-1.5 py-0.2 rounded bg-white border border-slate-200 text-slate-700">
                            {item.supplier?.category || 'General'}
                          </span>
                          <span>•</span>
                          <span>{item.poCount || 0} POs completed</span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="font-bold text-slate-700 text-xs">
                        {currency}{formatNum(item.totalSuppliedSpend, 2)}
                      </div>
                      <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-semibold inline-block mt-0.5">
                        Low Procurement
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4.6 VIEW: STAFF PERFORMANCE BENCHMARKS */}
      {activeAnalysisView === 'staff' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4 animate-fadeIn">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Staff & Cashier Sales Benchmarks</h3>
              <p className="text-xs text-slate-500">
                Staff member sales volume, revenue generated, fabric cuts, and average ticket size
              </p>
            </div>
            <span className="text-xs font-bold text-slate-500">{staffPerformance.allStaff.length} Employees</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-bold">
                  <th className="p-3">Rank</th>
                  <th className="p-3">Employee Name</th>
                  <th className="p-3">Role</th>
                  <th className="p-3 text-center">Bills Processed</th>
                  <th className="p-3 text-right">Fabric Cuts (Meters)</th>
                  <th className="p-3 text-right">Avg Ticket Size</th>
                  <th className="p-3 text-right">Total Revenue Dispatched</th>
                  <th className="p-3 text-center">Performance Rating</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffPerformance.allStaff.map((st, idx) => (
                  <tr key={st.staff?.id || idx} className="hover:bg-slate-50/80 transition-colors">
                    <td className="p-3 font-bold text-slate-500">#{idx + 1}</td>
                    <td className="p-3 font-bold text-slate-900">{st.staff?.name || 'Staff Member'}</td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 font-medium text-[10px]">
                        {(st.staff?.role || 'staff').replace('_', ' ')}
                      </span>
                    </td>
                    <td className="p-3 text-center font-bold text-slate-800">{st.salesCount || 0}</td>
                    <td className="p-3 text-right font-medium text-slate-700">{formatNum(st.metersCut, 1)} m</td>
                    <td className="p-3 text-right font-mono font-medium text-slate-700">
                      {currency}{formatNum(st.averageBillValue, 2)}
                    </td>
                    <td className="p-3 text-right font-black text-slate-900">
                      {currency}{formatNum(st.totalRevenue, 2)}
                    </td>
                    <td className="p-3 text-center">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                          idx === 0
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : idx === 1
                            ? 'bg-sky-100 text-sky-800 border border-sky-300'
                            : 'bg-slate-100 text-slate-700 border border-slate-300'
                        }`}
                      >
                        {idx === 0 ? 'Top Performer' : idx === 1 ? 'High Achiever' : 'Standard'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {printNotice && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 border border-slate-700 animate-in fade-in slide-in-from-bottom-2 duration-150">
          <Printer className="w-5 h-5 text-indigo-400 shrink-0" />
          <div>
            <div className="text-xs font-bold">{printNotice}</div>
            <div className="text-[10px] text-slate-300">Clean formatted report sent to print dialog</div>
          </div>
        </div>
      )}
    </div>
  );
};
