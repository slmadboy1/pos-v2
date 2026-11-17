import {
  BranchChatInquiry,
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  CustomerCreditTransaction,
  FabricItem,
  FabricRemnant,
  FloatDiscrepancyAlert,
  HandExchange,
  Location,
  PosShift,
  ReturnExchangeRecord,
  SaleTransaction,
  StaffUser,
  StockTransfer,
  StockTransferNote,
  StorefrontVisitorSession,
  Supplier,
  SupplierTransaction,
  TailoringOrder,
  VendorReturn,
  WholesaleOrder,
} from '../types';
import {
  resolveCartItemCostPrice,
  resolveReturnedItemCostPrice,
} from './profitCalculation';

export type ReportDatePreset =
  | 'all'
  | 'today'
  | 'yesterday'
  | '7days'
  | '30days'
  | '90days'
  | '6months'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'custom';

export type TimeOfDayFilter = 'all' | 'morning' | 'afternoon' | 'evening';

export type PartyTypeFilter = 'all' | 'supplier' | 'customer' | 'supplier_customer';
export type PartyDirectionFilter = 'all' | 'to_collect' | 'to_pay' | 'unsettled' | 'settled';

export type InventoryStockFilterMode =
  | 'all'
  | 'never_sold_from_arrival'
  | 'unsold_in_range'
  | 'dead_stock'
  | 'low_stock'
  | 'out_of_stock'
  | 'active_moving';

export function parseReportDateSafe(raw: unknown): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;
  if (typeof raw === 'number') {
    const d = new Date(raw);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const isoFormatted = trimmed.replace(
      /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)/,
      '$1T$2'
    );
    const d = new Date(isoFormatted);
    if (!isNaN(d.getTime())) return d;
    const fallback = new Date(trimmed);
    if (!isNaN(fallback.getTime())) return fallback;
  }
  return null;
}

export function computeDateBounds(
  preset: ReportDatePreset,
  customStartDate?: string,
  customEndDate?: string,
  nowRef: Date = new Date()
): { start: Date; end: Date; label: string } {
  const now = new Date(nowRef);
  const start = new Date(now);
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  switch (preset) {
    case 'today': {
      start.setHours(0, 0, 0, 0);
      return { start, end, label: 'Today' };
    }
    case 'yesterday': {
      start.setDate(now.getDate() - 1);
      start.setHours(0, 0, 0, 0);
      end.setDate(now.getDate() - 1);
      end.setHours(23, 59, 59, 999);
      return { start, end, label: 'Yesterday' };
    }
    case '7days': {
      start.setDate(now.getDate() - 7);
      start.setHours(0, 0, 0, 0);
      return { start, end, label: 'Last 7 Days' };
    }
    case '30days': {
      start.setDate(now.getDate() - 30);
      start.setHours(0, 0, 0, 0);
      return { start, end, label: 'Last 30 Days' };
    }
    case '90days': {
      start.setDate(now.getDate() - 90);
      start.setHours(0, 0, 0, 0);
      return { start, end, label: 'Last 90 Days' };
    }
    case '6months': {
      start.setDate(now.getDate() - 180);
      start.setHours(0, 0, 0, 0);
      return { start, end, label: 'Past 6 Months' };
    }
    case 'this_month': {
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      return { start, end, label: 'This Month' };
    }
    case 'last_month': {
      const year = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
      const month = now.getMonth() === 0 ? 11 : now.getMonth() - 1;
      start.setFullYear(year, month, 1);
      start.setHours(0, 0, 0, 0);
      end.setFullYear(year, month + 1, 0);
      end.setHours(23, 59, 59, 999);
      return { start, end, label: 'Last Month' };
    }
    case 'this_year': {
      start.setFullYear(now.getFullYear(), 0, 1);
      start.setHours(0, 0, 0, 0);
      return { start, end, label: 'This Year' };
    }
    case 'custom': {
      const s = customStartDate ? parseReportDateSafe(customStartDate) || new Date(0) : new Date(0);
      if (customStartDate) s.setHours(0, 0, 0, 0);
      const e = customEndDate ? parseReportDateSafe(customEndDate) || new Date(now) : new Date(now);
      e.setHours(23, 59, 59, 999);
      return {
        start: s,
        end: e,
        label: `${customStartDate || 'Beginning'} to ${customEndDate || 'Today'}`,
      };
    }
    case 'all':
    default: {
      return { start: new Date(0), end: new Date(8640000000000000), label: 'All Time' };
    }
  }
}

export function getSalePaymentMethodsList(sale: SaleTransaction): string[] {
  const methods: string[] = [];
  const pm = sale.payments;
  if (pm) {
    if (Number(pm.cash) > 0) methods.push('cash');
    if (Number(pm.card) > 0) methods.push('card');
    if (Number(pm.upiOnline) > 0 || Number((pm as any).upi) > 0) methods.push('upi');
    if (Number((pm as any).bank_transfer) > 0) methods.push('bank_transfer');
    if (Number(pm.cheque) > 0) methods.push('cheque');
    if (Number(pm.creditHandExchange) > 0 || Number((pm as any).credit) > 0) methods.push('credit');
  }
  if (methods.length === 0 && (sale as any).paymentMethod) {
    methods.push(String((sale as any).paymentMethod).toLowerCase());
  }
  return methods;
}

export function resolveFabricSupplier(
  fabric: Partial<FabricItem> | undefined,
  suppliers: Supplier[]
): { id: string; name: string } {
  if (!fabric) return { id: 'unassigned', name: 'Unassigned / Direct' };
  if (fabric.sourceType === 'own_production' || fabric.sourceType === 'own') {
    return { id: 'own_production', name: 'Own Loom Production' };
  }
  if (fabric.supplierId) {
    const matched = suppliers.find((s) => s.id === fabric.supplierId);
    if (matched) return { id: matched.id, name: matched.name };
  }
  if (fabric.supplierName) {
    const lower = fabric.supplierName.trim().toLowerCase();
    const matched = suppliers.find((s) => (s.name || '').trim().toLowerCase() === lower);
    if (matched) return { id: matched.id, name: matched.name };
    return { id: `vendor_name_${lower}`, name: fabric.supplierName };
  }
  const fuzzy = suppliers.find(
    (s) =>
      (s.category &&
        fabric.category &&
        s.category.toLowerCase().includes(fabric.category.toLowerCase())) ||
      (s.name && fabric.weave && s.name.toLowerCase().includes(fabric.weave.toLowerCase()))
  );
  if (fuzzy) return { id: fuzzy.id, name: fuzzy.name };
  return { id: 'unassigned', name: 'Unassigned / Direct' };
}

export function getStockForScope(
  stockByLocation: Record<string, number> | undefined,
  locationId: string
): number {
  if (!stockByLocation) return 0;
  if (locationId !== 'all') {
    return Number(stockByLocation[locationId] || 0);
  }
  return Object.values(stockByLocation).reduce((sum, val) => sum + (Number(val) || 0), 0);
}

export interface PartyBalanceRow {
  id: string;
  source: 'supplier' | 'customer';
  partyRoleLabel: string;
  name: string;
  companyOrSubtitle: string;
  category: string;
  phone: string;
  city: string;
  taxNumber: string;
  paymentTermsLabel: string;
  totalBilledOrPurchased: number;
  totalPaidOrCollected: number;
  amountToCollect: number; // Receivable (> 0 means party owes store)
  amountToPay: number; // Payable (> 0 means store owes party)
  netPosition: number; // + receivable, - payable
  creditLimit: number;
  transactionCount: number;
  lastActivityDate: string;
  status: 'to_collect' | 'to_pay' | 'settled' | 'overdue';
}

export interface PartyStatementParams {
  suppliers: Supplier[];
  supplierTransactions: SupplierTransaction[];
  vendorReturns: VendorReturn[];
  customers: Customer[];
  customerCreditAccounts: CustomerCreditAccount[];
  customerCreditTxs: CustomerCreditTransaction[];
  sales: SaleTransaction[];
  partyType?: PartyTypeFilter;
  direction?: PartyDirectionFilter;
  categoryFilter?: string;
  cityFilter?: string;
  locationId?: string;
  datePreset?: ReportDatePreset;
  customStartDate?: string;
  customEndDate?: string;
  minAmount?: number;
  searchQuery?: string;
  nowRef?: Date;
}

export function buildPartyBalancesStatement(params: PartyStatementParams): {
  rows: PartyBalanceRow[];
  totalToCollect: number;
  totalToPay: number;
  netBalance: number;
  receivableCount: number;
  payableCount: number;
  settledCount: number;
  availableCategories: string[];
  availableCities: string[];
} {
  const {
    suppliers,
    supplierTransactions,
    vendorReturns,
    customers,
    customerCreditAccounts,
    customerCreditTxs,
    sales,
    partyType = 'all',
    direction = 'all',
    categoryFilter = 'all',
    cityFilter = 'all',
    locationId = 'all',
    datePreset = 'all',
    customStartDate,
    customEndDate,
    minAmount = 0,
    searchQuery = '',
    nowRef = new Date(),
  } = params;

  const { start, end } = computeDateBounds(datePreset, customStartDate, customEndDate, nowRef);
  const allRows: PartyBalanceRow[] = [];

  // 1. Suppliers / Vendors (Payables)
  suppliers.forEach((sup) => {
    const supTxs = supplierTransactions.filter((t) => {
      if (t.supplierId !== sup.id) return false;
      if (locationId !== 'all' && t.locationId && t.locationId !== locationId) return false;
      if (datePreset !== 'all') {
        const dt = parseReportDateSafe(t.date);
        if (dt && (dt < start || dt > end)) return false;
      }
      return true;
    });

    const supReturns = vendorReturns.filter((r) => {
      if (r.supplierId !== sup.id) return false;
      if (locationId !== 'all' && r.locationId !== locationId) return false;
      if (datePreset !== 'all') {
        const dt = parseReportDateSafe(r.date);
        if (dt && (dt < start || dt > end)) return false;
      }
      return true;
    });

    // When location/date scoped with zero matching scoped transactions while filter is active, skip unrelated location if strict
    if (locationId !== 'all') {
      const hasAnyLocTx = supplierTransactions.some(
        (t) => t.supplierId === sup.id && t.locationId === locationId
      );
      const hasAnyLocRet = vendorReturns.some(
        (r) => r.supplierId === sup.id && r.locationId === locationId
      );
      // Only hide if transactions exist on other branches specifically and none on this branch
      const hasOtherLocTx = supplierTransactions.some(
        (t) => t.supplierId === sup.id && Boolean(t.locationId)
      );
      if (hasOtherLocTx && !hasAnyLocTx && !hasAnyLocRet) {
        return;
      }
    }

    const periodBilled =
      datePreset === 'all' && locationId === 'all'
        ? Number(sup.totalPurchases || 0)
        : supTxs
            .filter((t) => t.type === 'purchase_bill')
            .reduce((s, t) => s + (Number(t.amount) || 0), 0);

    const periodPaid =
      datePreset === 'all' && locationId === 'all'
        ? Number(sup.paidAmount || 0)
        : supTxs
            .filter((t) => t.type === 'payment_made' || t.type === 'debit_note')
            .reduce((s, t) => s + (Number(t.amount) || 0), 0) +
          supReturns.reduce((s, r) => s + (Number(r.totalDebitAmount) || 0), 0);

    const rawPayable = Number(sup.outstandingPayable || 0);
    const amountToPay = rawPayable > 0 ? rawPayable : 0;
    const amountToCollect = rawPayable < 0 ? Math.abs(rawPayable) : 0;

    const sortedDates = [...supTxs.map((t) => t.date), ...supReturns.map((r) => r.date)]
      .filter(Boolean)
      .sort((a, b) => (parseReportDateSafe(b)?.getTime() || 0) - (parseReportDateSafe(a)?.getTime() || 0));

    allRows.push({
      id: `sup_${sup.id}`,
      source: 'supplier',
      partyRoleLabel: sup.category === 'Customer' ? 'Vendor (Customer Type)' : 'Supplier / Vendor',
      name: sup.name,
      companyOrSubtitle: sup.companyName || sup.contactPerson || 'Vendor Account',
      category: sup.category || 'Supplier',
      phone: sup.phone || 'N/A',
      city: sup.city || 'N/A',
      taxNumber: sup.taxNumber || 'N/A',
      paymentTermsLabel: `${sup.paymentTermsDays || 30} Days`,
      totalBilledOrPurchased: periodBilled,
      totalPaidOrCollected: periodPaid,
      amountToCollect,
      amountToPay,
      netPosition: amountToCollect - amountToPay,
      creditLimit: 0,
      transactionCount: supTxs.length + supReturns.length,
      lastActivityDate: sortedDates[0] || '',
      status: amountToCollect > 0 ? 'to_collect' : amountToPay > 0 ? 'to_pay' : 'settled',
    });
  });

  // 2. Customers (Receivables / Collections)
  const customerMap = new Map<string, Customer>();
  customers.forEach((c) => customerMap.set(c.id, c));

  const mergedCustomerIds = new Set<string>([
    ...customers.map((c) => c.id),
    ...customerCreditAccounts.map((a) => a.customerId),
  ]);

  mergedCustomerIds.forEach((custId) => {
    const cust = customerMap.get(custId);
    const acc = customerCreditAccounts.find((a) => a.customerId === custId);

    const custSales = sales.filter((s) => {
      const matchesCust =
        s.customerId === custId ||
        (cust?.phone && s.customerPhone && s.customerPhone === cust.phone);
      if (!matchesCust) return false;
      if (locationId !== 'all' && s.locationId !== locationId) return false;
      if (datePreset !== 'all') {
        const dt = parseReportDateSafe(s.date);
        if (dt && (dt < start || dt > end)) return false;
      }
      return true;
    });

    if (locationId !== 'all') {
      const anySaleHere = sales.some(
        (s) =>
          (s.customerId === custId || (cust?.phone && s.customerPhone === cust.phone)) &&
          s.locationId === locationId
      );
      const anySaleAnywhere = sales.some(
        (s) => s.customerId === custId || (cust?.phone && s.customerPhone === cust.phone)
      );
      if (anySaleAnywhere && !anySaleHere) return;
    }

    const custTxs = customerCreditTxs.filter((t) => {
      if (t.customerId !== custId) return false;
      if (datePreset !== 'all') {
        const dt = parseReportDateSafe(t.date);
        if (dt && (dt < start || dt > end)) return false;
      }
      return true;
    });

    const outstanding = Number(
      cust?.outstandingBalance !== undefined ? cust.outstandingBalance : acc?.outstandingBalance || 0
    );
    const amountToCollect = outstanding > 0 ? outstanding : 0;
    const amountToPay = outstanding < 0 ? Math.abs(outstanding) : 0;

    const totalInvoiced =
      datePreset === 'all' && locationId === 'all'
        ? Math.max(
            Number(acc?.totalCreditSales || 0),
            Number(cust?.totalPurchases || 0),
            amountToCollect + Number(acc?.totalPaymentsReceived || 0)
          )
        : custSales.reduce((s, x) => s + (Number(x.grandTotal) || 0), 0);

    const totalCollected =
      datePreset === 'all' && locationId === 'all'
        ? Number(acc?.totalPaymentsReceived || 0)
        : custTxs
            .filter((t) => t.type === 'payment_received' || t.type === 'credit_note_return')
            .reduce((s, t) => s + (Number(t.amount) || 0), 0);

    // Aging check for overdue receivables
    let isOverdue = false;
    if (amountToCollect > 0) {
      const creditSalesTxs = customerCreditTxs
        .filter((t) => t.customerId === custId && t.type === 'sale_credit')
        .sort((a, b) => (parseReportDateSafe(a.date)?.getTime() || 0) - (parseReportDateSafe(b.date)?.getTime() || 0));
      if (creditSalesTxs.length > 0) {
        const oldest = parseReportDateSafe(creditSalesTxs[0].date);
        if (oldest) {
          const days = Math.floor((nowRef.getTime() - oldest.getTime()) / 86400000);
          if (days > (acc?.creditPeriodDays || 30)) isOverdue = true;
        }
      }
    }

    const sortedDates = [
      ...custSales.map((s) => s.date),
      ...custTxs.map((t) => t.date),
      acc?.lastPaymentDate || '',
    ]
      .filter(Boolean)
      .sort((a, b) => (parseReportDateSafe(b)?.getTime() || 0) - (parseReportDateSafe(a)?.getTime() || 0));

    allRows.push({
      id: `cust_${custId}`,
      source: 'customer',
      partyRoleLabel: 'Customer Account',
      name: cust?.name || acc?.customerName || 'Customer',
      companyOrSubtitle: cust?.loyaltyTier || 'Credit Client',
      category: cust?.loyaltyTier ? `${cust.loyaltyTier} Customer` : 'Customer',
      phone: cust?.phone || acc?.customerPhone || 'N/A',
      city: cust?.city || 'N/A',
      taxNumber: cust?.taxId || 'N/A',
      paymentTermsLabel: `${acc?.creditPeriodDays || 30} Days`,
      totalBilledOrPurchased: totalInvoiced,
      totalPaidOrCollected: totalCollected,
      amountToCollect,
      amountToPay,
      netPosition: amountToCollect - amountToPay,
      creditLimit: Number(cust?.creditLimit || acc?.creditLimit || 0),
      transactionCount: custSales.length + custTxs.length,
      lastActivityDate: sortedDates[0] || '',
      status: isOverdue
        ? 'overdue'
        : amountToCollect > 0
        ? 'to_collect'
        : amountToPay > 0
        ? 'to_pay'
        : 'settled',
    });
  });

  const availableCategories = Array.from(
    new Set(allRows.map((r) => r.category).filter(Boolean))
  ).sort();
  const availableCities = Array.from(
    new Set(allRows.map((r) => r.city).filter((c) => Boolean(c) && c !== 'N/A'))
  ).sort();

  const q = searchQuery.trim().toLowerCase();
  const filtered = allRows.filter((r) => {
    if (partyType === 'supplier' && r.source !== 'supplier') return false;
    if (partyType === 'customer' && r.source !== 'customer') return false;
    if (partyType === 'supplier_customer' && !(r.source === 'supplier' && r.category === 'Customer')) {
      return false;
    }

    if (direction === 'to_collect' && r.amountToCollect <= 0) return false;
    if (direction === 'to_pay' && r.amountToPay <= 0) return false;
    if (direction === 'unsettled' && r.amountToCollect <= 0 && r.amountToPay <= 0) return false;
    if (direction === 'settled' && (r.amountToCollect > 0 || r.amountToPay > 0)) return false;

    if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
    if (cityFilter !== 'all' && r.city !== cityFilter) return false;

    const absBal = Math.max(r.amountToCollect, r.amountToPay);
    if (minAmount > 0 && absBal < minAmount) return false;

    if (q) {
      const hay = [r.name, r.companyOrSubtitle, r.category, r.phone, r.city, r.taxNumber]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  filtered.sort((a, b) => {
    const balA = Math.max(a.amountToCollect, a.amountToPay);
    const balB = Math.max(b.amountToCollect, b.amountToPay);
    if (balB !== balA) return balB - balA;
    return b.totalBilledOrPurchased - a.totalBilledOrPurchased;
  });

  const totalToCollect = filtered.reduce((s, r) => s + r.amountToCollect, 0);
  const totalToPay = filtered.reduce((s, r) => s + r.amountToPay, 0);

  return {
    rows: filtered,
    totalToCollect,
    totalToPay,
    netBalance: totalToCollect - totalToPay,
    receivableCount: filtered.filter((r) => r.amountToCollect > 0).length,
    payableCount: filtered.filter((r) => r.amountToPay > 0).length,
    settledCount: filtered.filter((r) => r.amountToCollect === 0 && r.amountToPay === 0).length,
    availableCategories,
    availableCities,
  };
}

export interface InventoryAuditRow {
  fabric: FabricItem;
  vendorId: string;
  vendorName: string;
  arrivalDate: string | null;
  daysSinceArrival: number | null;
  currentStock: number;
  lowStockThreshold: number;
  costValue: number;
  retailValue: number;
  wholesaleValue: number;
  potentialMarginPercent: number;
  soldAllTime: number;
  revenueAllTime: number;
  soldInRange: number;
  revenueInRange: number;
  lastSoldDate: string | null;
  daysSinceLastSale: number | null;
  neverSoldFromArrival: boolean;
  unsoldInSelectedRange: boolean;
  isDeadStock: boolean;
  isLowStock: boolean;
  isOutOfStock: boolean;
  statusLabel: string;
}

export interface InventoryReportParams {
  fabrics: FabricItem[];
  sales: SaleTransaction[];
  returns: ReturnExchangeRecord[];
  suppliers: Supplier[];
  supplierTransactions: SupplierTransaction[];
  locationId?: string;
  datePreset?: ReportDatePreset;
  customStartDate?: string;
  customEndDate?: string;
  stockMode?: InventoryStockFilterMode;
  categoryFilter?: string;
  weaveFilter?: string;
  vendorIdFilter?: string;
  productTypeFilter?: 'all' | 'yards' | 'ready_made';
  minArrivalAgeDays?: number;
  deadStockDaysThreshold?: number;
  searchQuery?: string;
  nowRef?: Date;
}

export function buildInventoryAuditReport(params: InventoryReportParams): {
  rows: InventoryAuditRow[];
  totalSkus: number;
  totalUnitsInStock: number;
  totalCostValue: number;
  totalRetailValue: number;
  neverSoldCount: number;
  unsoldInRangeCount: number;
  deadStockCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  deadStockCostValue: number;
} {
  const {
    fabrics,
    sales,
    returns,
    suppliers,
    supplierTransactions,
    locationId = 'all',
    datePreset = 'all',
    customStartDate,
    customEndDate,
    stockMode = 'all',
    categoryFilter = 'all',
    weaveFilter = 'all',
    vendorIdFilter = 'all',
    productTypeFilter = 'all',
    minArrivalAgeDays = 0,
    deadStockDaysThreshold = 60,
    searchQuery = '',
    nowRef = new Date(),
  } = params;

  const { start, end } = computeDateBounds(datePreset, customStartDate, customEndDate, nowRef);

  // Pre-aggregate sales metrics per fabricId cleanly
  const allTimeMap: Record<
    string,
    { qty: number; revenue: number; lastDateMs: number; lastDateStr: string }
  > = {};
  const rangeMap: Record<string, { qty: number; revenue: number }> = {};

  const addSaleMetric = (
    fid: string,
    qtyDelta: number,
    revDelta: number,
    dt: Date | null,
    rawDateStr: string
  ) => {
    if (!fid) return;
    if (!allTimeMap[fid]) {
      allTimeMap[fid] = { qty: 0, revenue: 0, lastDateMs: 0, lastDateStr: '' };
    }
    allTimeMap[fid].qty += qtyDelta;
    allTimeMap[fid].revenue += revDelta;
    if (qtyDelta > 0 && dt && dt.getTime() > allTimeMap[fid].lastDateMs) {
      allTimeMap[fid].lastDateMs = dt.getTime();
      allTimeMap[fid].lastDateStr = rawDateStr;
    }

    const inRange =
      datePreset === 'all' || (dt !== null && dt >= start && dt <= end);
    if (inRange) {
      if (!rangeMap[fid]) rangeMap[fid] = { qty: 0, revenue: 0 };
      rangeMap[fid].qty += qtyDelta;
      rangeMap[fid].revenue += revDelta;
    }
  };

  sales.forEach((sale) => {
    if (!sale) return;
    if (locationId !== 'all' && sale.locationId !== locationId) return;
    const rawDateStr = String(sale.date || (sale as any).timestamp || '');
    const dt = parseReportDateSafe(rawDateStr);

    const items = Array.isArray(sale.items) ? sale.items : [];
    items.forEach((it) => {
      const fid = it.fabric?.id || (it as any).fabricId;
      if (!fid) return;
      const sign = it.isReturn ? -1 : 1;
      const qty = (Number(it.quantity) || 0) * sign;
      const unitPrice = Number(it.unitPrice ?? (it as any).price ?? it.fabric?.retailPrice ?? 0);
      const lineGross = Math.abs(qty) * unitPrice;
      const lineDisc = it.isReturn
        ? 0
        : it.discountType === 'fixed'
        ? Math.min(lineGross, Number(it.discountAmount || 0))
        : lineGross * (Math.min(100, Math.max(0, Number(it.discountPercent || 0))) / 100);
      const rev =
        Number((it as any).total ?? Math.max(0, lineGross - lineDisc - Number(it.allocatedAdditionalDiscount || 0))) *
        sign;

      addSaleMetric(fid, qty, rev, dt, rawDateStr);
    });
  });

  returns.forEach((ret) => {
    if (!ret) return;
    if (locationId !== 'all' && ret.locationId !== locationId) return;
    const rawDateStr = String(ret.date || '');
    const dt = parseReportDateSafe(rawDateStr);

    (ret.returnedItems || []).forEach((ri) => {
      if (!ri.fabricId) return;
      addSaleMetric(ri.fabricId, -(Number(ri.quantity) || 0), -(Number(ri.refundAmount) || 0), dt, rawDateStr);
    });
    if (ret.type === 'exchange' && Array.isArray(ret.exchangeItems)) {
      ret.exchangeItems.forEach((ei) => {
        if (!ei.fabric?.id) return;
        const qty = Number(ei.quantity) || 0;
        const rev = Number((ei as any).total ?? qty * Number(ei.unitPrice || ei.fabric?.retailPrice || 0));
        addSaleMetric(ei.fabric.id, qty, rev, dt, rawDateStr);
      });
    }
  });

  // Earliest purchase bill date fallback per fabric
  const earliestPoDateMap: Record<string, string> = {};
  supplierTransactions.forEach((tx) => {
    if (tx.type !== 'purchase_bill' || !Array.isArray(tx.lineItems)) return;
    const dt = parseReportDateSafe(tx.date);
    if (!dt) return;
    tx.lineItems.forEach((li) => {
      if (!li.fabricId) return;
      const existing = earliestPoDateMap[li.fabricId];
      const existingDt = existing ? parseReportDateSafe(existing) : null;
      if (!existingDt || dt < existingDt) {
        earliestPoDateMap[li.fabricId] = tx.date;
      }
    });
  });

  const q = searchQuery.trim().toLowerCase();
  const rows: InventoryAuditRow[] = [];

  fabrics.forEach((f) => {
    if (!f) return;

    const vendor = resolveFabricSupplier(f, suppliers);
    if (categoryFilter !== 'all' && f.category !== categoryFilter) return;
    if (weaveFilter !== 'all' && f.weave !== weaveFilter) return;
    if (vendorIdFilter !== 'all' && vendor.id !== vendorIdFilter) return;
    if (productTypeFilter !== 'all') {
      const pType = f.productType || (f.unit === 'pieces' || (f as any).unit === 'pcs' ? 'ready_made' : 'yards');
      if (pType !== productTypeFilter) return;
    }

    if (q) {
      const hay = [f.name, f.code, f.barcode, f.category, f.weave, f.color, f.hsnCode, f.rollId, vendor.name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return;
    }

    const currentStock = getStockForScope(f.stockByLocation, locationId);
    const defaultThreshold = f.unit === 'pieces' || (f as any).unit === 'pcs' ? 5 : 15;
    const lowStockThreshold = Number(f.minStockAlert || defaultThreshold);

    const arrivalRaw = f.addedDate || earliestPoDateMap[f.id] || null;
    const arrivalDt = parseReportDateSafe(arrivalRaw);
    const daysSinceArrival = arrivalDt
      ? Math.max(0, Math.floor((nowRef.getTime() - arrivalDt.getTime()) / 86400000))
      : null;

    if (minArrivalAgeDays > 0 && (daysSinceArrival === null || daysSinceArrival < minArrivalAgeDays)) {
      return;
    }

    const allTime = allTimeMap[f.id] || { qty: 0, revenue: 0, lastDateMs: 0, lastDateStr: '' };
    const inRange = rangeMap[f.id] || { qty: 0, revenue: 0 };

    const soldAllTime = Math.max(0, Number(allTime.qty.toFixed(2)));
    const soldInRange = Math.max(0, Number(inRange.qty.toFixed(2)));
    const lastSoldDate = allTime.lastDateStr || null;
    const daysSinceLastSale = allTime.lastDateMs
      ? Math.max(0, Math.floor((nowRef.getTime() - allTime.lastDateMs) / 86400000))
      : null;

    const neverSoldFromArrival = currentStock > 0 && soldAllTime <= 0;
    const unsoldInSelectedRange = currentStock > 0 && soldInRange <= 0;
    const isDeadStock =
      currentStock > 0 &&
      (neverSoldFromArrival ||
        (soldInRange <= 0 &&
          ((daysSinceLastSale !== null && daysSinceLastSale >= deadStockDaysThreshold) ||
            (daysSinceLastSale === null && (daysSinceArrival === null || daysSinceArrival >= deadStockDaysThreshold)))));
    const isOutOfStock = currentStock <= 0;
    const isLowStock = currentStock > 0 && currentStock <= lowStockThreshold;

    if (stockMode === 'never_sold_from_arrival' && !neverSoldFromArrival) return;
    if (stockMode === 'unsold_in_range' && !unsoldInSelectedRange) return;
    if (stockMode === 'dead_stock' && !isDeadStock) return;
    if (stockMode === 'low_stock' && !isLowStock) return;
    if (stockMode === 'out_of_stock' && !isOutOfStock) return;
    if (stockMode === 'active_moving' && !(currentStock > 0 && soldInRange > 0)) return;

    const costRate = Number(f.costPrice || 0);
    const retailRate = Number(f.retailPrice || 0);
    const wholesaleRate = Number(f.wholesalePrice || 0);
    const costValue = currentStock * costRate;
    const retailValue = currentStock * retailRate;
    const wholesaleValue = currentStock * wholesaleRate;
    const potentialMarginPercent = retailRate > 0 ? ((retailRate - costRate) / retailRate) * 100 : 0;

    let statusLabel = 'Active Stock';
    if (isOutOfStock) statusLabel = 'Out of Stock';
    else if (neverSoldFromArrival) statusLabel = 'Zero Sales Since Arrival';
    else if (isDeadStock) statusLabel = 'Dead / Stagnant Stock';
    else if (unsoldInSelectedRange) statusLabel = 'No Sales in Period';
    else if (isLowStock) statusLabel = 'Low Stock Alert';

    rows.push({
      fabric: f,
      vendorId: vendor.id,
      vendorName: vendor.name,
      arrivalDate: arrivalRaw,
      daysSinceArrival,
      currentStock,
      lowStockThreshold,
      costValue,
      retailValue,
      wholesaleValue,
      potentialMarginPercent,
      soldAllTime,
      revenueAllTime: allTime.revenue,
      soldInRange,
      revenueInRange: inRange.revenue,
      lastSoldDate,
      daysSinceLastSale,
      neverSoldFromArrival,
      unsoldInSelectedRange,
      isDeadStock,
      isLowStock,
      isOutOfStock,
      statusLabel,
    });
  });

  const totalUnitsInStock = rows.reduce((s, r) => s + r.currentStock, 0);
  const totalCostValue = rows.reduce((s, r) => s + r.costValue, 0);
  const totalRetailValue = rows.reduce((s, r) => s + r.retailValue, 0);
  const neverSoldCount = rows.filter((r) => r.neverSoldFromArrival).length;
  const unsoldInRangeCount = rows.filter((r) => r.unsoldInSelectedRange).length;
  const deadStockRows = rows.filter((r) => r.isDeadStock);
  const lowStockCount = rows.filter((r) => r.isLowStock).length;
  const outOfStockCount = rows.filter((r) => r.isOutOfStock).length;

  return {
    rows,
    totalSkus: rows.length,
    totalUnitsInStock,
    totalCostValue,
    totalRetailValue,
    neverSoldCount,
    unsoldInRangeCount,
    deadStockCount: deadStockRows.length,
    lowStockCount,
    outOfStockCount,
    deadStockCostValue: deadStockRows.reduce((s, r) => s + r.costValue, 0),
  };
}

export interface VendorSalesRow {
  vendorId: string;
  vendorName: string;
  category: string;
  city: string;
  phone: string;
  skuCount: number;
  metersSold: number;
  ordersCount: number;
  grossRevenue: number;
  netRevenue: number;
  cogs: number;
  grossProfit: number;
  marginPercent: number;
  currentStockQty: number;
  currentStockCostValue: number;
  sellThroughPercent: number;
  totalPurchasedSpend: number;
  poCount: number;
  outstandingPayable: number;
}

export function buildVendorSalesBreakdown(params: {
  suppliers: Supplier[];
  fabrics: FabricItem[];
  filteredSales: SaleTransaction[];
  filteredReturns: ReturnExchangeRecord[];
  filteredPurchases: SupplierTransaction[];
  locationId?: string;
  categoryFilter?: string;
  vendorIdFilter?: string;
  searchQuery?: string;
}): VendorSalesRow[] {
  const {
    suppliers,
    fabrics,
    filteredSales,
    filteredReturns,
    filteredPurchases,
    locationId = 'all',
    categoryFilter = 'all',
    vendorIdFilter = 'all',
    searchQuery = '',
  } = params;

  const map: Record<string, VendorSalesRow> = {};

  const ensureRow = (id: string, name: string): VendorSalesRow => {
    if (!map[id]) {
      const sup = suppliers.find((s) => s.id === id);
      map[id] = {
        vendorId: id,
        vendorName: sup?.name || name,
        category: sup?.category || (id === 'own_production' ? 'Own Mill' : 'General Vendor'),
        city: sup?.city || 'N/A',
        phone: sup?.phone || 'N/A',
        skuCount: 0,
        metersSold: 0,
        ordersCount: 0,
        grossRevenue: 0,
        netRevenue: 0,
        cogs: 0,
        grossProfit: 0,
        marginPercent: 0,
        currentStockQty: 0,
        currentStockCostValue: 0,
        sellThroughPercent: 0,
        totalPurchasedSpend: 0,
        poCount: 0,
        outstandingPayable: Number(sup?.outstandingPayable || 0),
      };
    }
    return map[id];
  };

  suppliers.forEach((s) => {
    if (s?.id) ensureRow(s.id, s.name);
  });

  // Track unique orders per vendor
  const vendorOrderSets: Record<string, Set<string>> = {};

  fabrics.forEach((f) => {
    if (!f) return;
    if (categoryFilter !== 'all' && f.category !== categoryFilter) return;
    const v = resolveFabricSupplier(f, suppliers);
    const row = ensureRow(v.id, v.name);
    row.skuCount += 1;
    const stock = getStockForScope(f.stockByLocation, locationId);
    row.currentStockQty += stock;
    row.currentStockCostValue += stock * Number(f.costPrice || 0);
  });

  filteredPurchases.forEach((po) => {
    if (!po?.supplierId) return;
    const row = ensureRow(po.supplierId, po.supplierName || 'Vendor');
    row.totalPurchasedSpend += Number(po.amount || 0);
    row.poCount += 1;
  });

  filteredSales.forEach((sale) => {
    if (!sale) return;
    const items = Array.isArray(sale.items) ? sale.items : [];
    items.forEach((it) => {
      if (!it) return;
      const matchedFabric = it.fabric?.id ? fabrics.find((f) => f.id === it.fabric.id) : it.fabric;
      if (categoryFilter !== 'all' && (matchedFabric?.category || it.fabric?.category) !== categoryFilter) {
        return;
      }
      const v = resolveFabricSupplier(matchedFabric || it.fabric, suppliers);
      const row = ensureRow(v.id, v.name);
      const sign = it.isReturn ? -1 : 1;
      const qty = Number(it.quantity || 0) * sign;
      const unitPrice = Number(it.unitPrice ?? (it as any).price ?? it.fabric?.retailPrice ?? 0);
      const gross = Math.abs(qty) * unitPrice;
      const lineDisc = it.isReturn
        ? 0
        : it.discountType === 'fixed'
        ? Math.min(gross, Number(it.discountAmount || 0))
        : gross * (Math.min(100, Math.max(0, Number(it.discountPercent || 0))) / 100);
      const net = Number(
        (it as any).total ?? Math.max(0, gross - lineDisc - Number(it.allocatedAdditionalDiscount || 0))
      );
      const itemCost = resolveCartItemCostPrice(it, fabrics) * Math.abs(qty);

      row.metersSold += qty;
      row.grossRevenue += gross * sign;
      row.netRevenue += net * sign;
      row.cogs += itemCost * sign;
      if (!it.isReturn) {
        if (!vendorOrderSets[v.id]) vendorOrderSets[v.id] = new Set();
        vendorOrderSets[v.id].add(sale.id);
      }
    });
  });

  filteredReturns.forEach((ret) => {
    if (!ret) return;
    (ret.returnedItems || []).forEach((ri) => {
      const fab = fabrics.find((f) => f.id === ri.fabricId || f.code === ri.fabricCode);
      if (categoryFilter !== 'all' && fab?.category !== categoryFilter) return;
      const v = resolveFabricSupplier(fab, suppliers);
      const row = ensureRow(v.id, v.name);
      const qty = Number(ri.quantity || 0);
      const rev = Number(ri.refundAmount || 0);
      const cost = resolveReturnedItemCostPrice(ri, fabrics) * qty;
      row.metersSold -= qty;
      row.netRevenue -= rev;
      row.cogs -= cost;
    });
    if (ret.type === 'exchange' && Array.isArray(ret.exchangeItems)) {
      ret.exchangeItems.forEach((ei) => {
        const fab = fabrics.find((f) => f.id === ei.fabric?.id) || ei.fabric;
        if (categoryFilter !== 'all' && fab?.category !== categoryFilter) return;
        const v = resolveFabricSupplier(fab, suppliers);
        const row = ensureRow(v.id, v.name);
        const qty = Number(ei.quantity || 0);
        const unitPrice = Number(ei.unitPrice ?? (ei as any).price ?? fab?.retailPrice ?? 0);
        const rev = Number((ei as any).total ?? qty * unitPrice);
        const cost = resolveCartItemCostPrice(ei, fabrics) * qty;
        row.metersSold += qty;
        row.grossRevenue += rev;
        row.netRevenue += rev;
        row.cogs += cost;
      });
    }
  });

  const q = searchQuery.trim().toLowerCase();
  return Object.values(map)
    .map((r) => {
      r.ordersCount = vendorOrderSets[r.vendorId]?.size || 0;
      r.grossProfit = r.netRevenue - r.cogs;
      r.marginPercent = r.netRevenue > 0 ? (r.grossProfit / r.netRevenue) * 100 : 0;
      const denom = Math.max(0, r.metersSold) + Math.max(0, r.currentStockQty);
      r.sellThroughPercent = denom > 0 ? (Math.max(0, r.metersSold) / denom) * 100 : 0;
      return r;
    })
    .filter((r) => {
      if (vendorIdFilter !== 'all' && r.vendorId !== vendorIdFilter) return false;
      if (q) {
        const hay = `${r.vendorName} ${r.category} ${r.city} ${r.phone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      // Hide synthetic placeholder rows if empty
      if (
        (r.vendorId === 'unassigned' || r.vendorId === 'own_production') &&
        r.skuCount === 0 &&
        r.metersSold === 0 &&
        r.netRevenue === 0
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.netRevenue - a.netRevenue || b.totalPurchasedSpend - a.totalPurchasedSpend);
}

export interface StaffSalesRow {
  staffId: string;
  staffName: string;
  role: string;
  assignedLocationName: string;
  billsCount: number;
  returnCount: number;
  returnRatePercent: number;
  metersCut: number;
  grossSales: number;
  discountsGranted: number;
  returnsDeducted: number;
  netRevenue: number;
  cogs: number;
  grossProfit: number;
  marginPercent: number;
  averageBillValue: number;
  cashCollected: number;
  digitalAndCardCollected: number;
  creditIssued: number;
}

export function buildStaffSalesBreakdown(params: {
  staffUsers: StaffUser[];
  locations: Location[];
  fabrics: FabricItem[];
  filteredSales: SaleTransaction[];
  filteredReturns: ReturnExchangeRecord[];
  staffIdFilter?: string;
  searchQuery?: string;
}): StaffSalesRow[] {
  const {
    staffUsers,
    locations,
    fabrics,
    filteredSales,
    filteredReturns,
    staffIdFilter = 'all',
    searchQuery = '',
  } = params;

  const map: Record<string, StaffSalesRow> = {};

  const getLocName = (locId?: string) => {
    if (!locId || locId === 'all') return 'All Locations';
    return locations.find((l) => l.id === locId)?.name || locId;
  };

  staffUsers.forEach((u) => {
    if (!u) return;
    map[u.id] = {
      staffId: u.id,
      staffName: u.name,
      role: u.role,
      assignedLocationName: getLocName(u.assignedLocationId),
      billsCount: 0,
      returnCount: 0,
      returnRatePercent: 0,
      metersCut: 0,
      grossSales: 0,
      discountsGranted: 0,
      returnsDeducted: 0,
      netRevenue: 0,
      cogs: 0,
      grossProfit: 0,
      marginPercent: 0,
      averageBillValue: 0,
      cashCollected: 0,
      digitalAndCardCollected: 0,
      creditIssued: 0,
    };
  });

  const resolveStaffEntry = (id?: string, name?: string, locId?: string): StaffSalesRow => {
    if (id && map[id]) return map[id];
    const byName = name
      ? Object.values(map).find((r) => r.staffName.toLowerCase() === name.toLowerCase())
      : undefined;
    if (byName) return byName;

    const fallbackId = id || (name ? `name_${name.toLowerCase()}` : 'unassigned_cashier');
    if (!map[fallbackId]) {
      map[fallbackId] = {
        staffId: fallbackId,
        staffName: name || 'Cashier Desk',
        role: 'staff',
        assignedLocationName: getLocName(locId),
        billsCount: 0,
        returnCount: 0,
        returnRatePercent: 0,
        metersCut: 0,
        grossSales: 0,
        discountsGranted: 0,
        returnsDeducted: 0,
        netRevenue: 0,
        cogs: 0,
        grossProfit: 0,
        marginPercent: 0,
        averageBillValue: 0,
        cashCollected: 0,
        digitalAndCardCollected: 0,
        creditIssued: 0,
      };
    }
    return map[fallbackId];
  };

  filteredSales.forEach((sale) => {
    if (!sale) return;
    const row = resolveStaffEntry(sale.cashierId, sale.cashierName, sale.locationId);
    row.billsCount += 1;
    row.grossSales += Number(sale.subtotal || 0);
    row.discountsGranted += Number(sale.discountTotal || 0) + Number(sale.loyaltyDiscount || 0);
    row.netRevenue += Number(sale.grandTotal || 0);

    const pm = sale.payments;
    if (pm) {
      row.cashCollected += Number(pm.cash || 0);
      row.digitalAndCardCollected +=
        Number(pm.card || 0) + Number(pm.upiOnline || 0) + Number((pm as any).bank_transfer || 0) + Number(pm.cheque || 0);
      row.creditIssued += Number(pm.creditHandExchange || 0);
    }

    const items = Array.isArray(sale.items) ? sale.items : [];
    items.forEach((it) => {
      const sign = it.isReturn ? -1 : 1;
      const qty = Number(it.quantity || 0);
      row.metersCut += qty * sign;
      row.cogs += resolveCartItemCostPrice(it, fabrics) * qty * sign;
      if (it.isReturn) {
        const retVal = Number((it as any).total ?? qty * Number(it.unitPrice ?? it.fabric?.retailPrice ?? 0));
        row.returnsDeducted += retVal;
      }
    });
  });

  filteredReturns.forEach((ret) => {
    if (!ret) return;
    const row = resolveStaffEntry(undefined, ret.processedBy, ret.locationId);
    row.returnCount += 1;
    const refundVal = Number(ret.totalRefundValue || 0);
    const exchangeVal = ret.type === 'exchange' ? Number(ret.exchangeItemsTotal || 0) : 0;
    const netReturnImpact = refundVal - exchangeVal;
    row.returnsDeducted += Math.max(0, netReturnImpact);
    row.netRevenue -= netReturnImpact;
    (ret.returnedItems || []).forEach((ri) => {
      const qty = Number(ri.quantity || 0);
      row.metersCut -= qty;
      row.cogs -= resolveReturnedItemCostPrice(ri, fabrics) * qty;
    });
    if (ret.type === 'exchange' && Array.isArray(ret.exchangeItems)) {
      ret.exchangeItems.forEach((ei) => {
        const qty = Number(ei.quantity || 0);
        row.metersCut += qty;
        row.cogs += resolveCartItemCostPrice(ei, fabrics) * qty;
      });
    }
  });

  const q = searchQuery.trim().toLowerCase();
  return Object.values(map)
    .map((r) => {
      r.grossProfit = r.netRevenue - r.cogs;
      r.marginPercent = r.netRevenue > 0 ? (r.grossProfit / r.netRevenue) * 100 : 0;
      r.averageBillValue = r.billsCount > 0 ? r.netRevenue / r.billsCount : 0;
      r.returnRatePercent = r.billsCount > 0 ? (r.returnCount / r.billsCount) * 100 : 0;
      return r;
    })
    .filter((r) => {
      if (staffIdFilter !== 'all' && r.staffId !== staffIdFilter) return false;
      if (q && !`${r.staffName} ${r.role} ${r.assignedLocationName}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.netRevenue - a.netRevenue || b.billsCount - a.billsCount);
}

// ============================================================================
// 5. STOREFRONT WEB VISITOR FILTERING
// ============================================================================

export function formatLocalDateKey(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatHourLabel12h(hour: number): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h === 0) return '12 AM';
  if (h < 12) return `${h} AM`;
  if (h === 12) return '12 PM';
  return `${h - 12} PM`;
}

export function filterStorefrontSessions(params: {
  sessions: StorefrontVisitorSession[];
  datePreset: ReportDatePreset;
  customStartDate?: string;
  customEndDate?: string;
  timeOfDay?: TimeOfDayFilter;
  deviceType?: 'all' | 'mobile' | 'tablet' | 'desktop';
  entryMode?: 'all' | 'landing_page' | 'embedded_tab';
  includeStaffPreviews?: boolean;
  searchQuery?: string;
  nowRef?: Date;
}): {
  filteredSessions: StorefrontVisitorSession[];
  staffPreviewExcludedCount: number;
} {
  const {
    sessions,
    datePreset,
    customStartDate,
    customEndDate,
    timeOfDay = 'all',
    deviceType = 'all',
    entryMode = 'all',
    includeStaffPreviews = false,
    searchQuery = '',
    nowRef = new Date(),
  } = params;

  const bounds = computeDateBounds(datePreset, customStartDate, customEndDate, nowRef);
  const q = searchQuery.trim().toLowerCase();

  let staffPreviewExcludedCount = 0;
  const filteredSessions: StorefrontVisitorSession[] = [];

  for (const s of sessions || []) {
    if (!s || !s.id) continue;
    const dt = parseReportDateSafe(s.startedAt || s.lastActiveAt);
    if (datePreset !== 'all' && dt && (dt < bounds.start || dt > bounds.end)) {
      continue;
    }
    if (dt && timeOfDay !== 'all') {
      const hr = dt.getHours();
      if (timeOfDay === 'morning' && hr >= 12) continue;
      if (timeOfDay === 'afternoon' && (hr < 12 || hr >= 17)) continue;
      if (timeOfDay === 'evening' && hr < 17) continue;
    }
    if (!includeStaffPreviews && s.isStaffPreview) {
      staffPreviewExcludedCount += 1;
      continue;
    }
    if (deviceType !== 'all' && s.deviceType !== deviceType) continue;
    if (entryMode !== 'all' && s.entryMode !== entryMode) continue;

    if (q) {
      const productHay = Object.values(s.productViews || {})
        .map((pv) => `${pv.fabricName} ${pv.fabricCode} ${pv.category}`)
        .join(' ');
      const hay = `${s.visitorId} ${(s.categoriesBrowsed || []).join(' ')} ${(s.searchQueries || []).join(' ')} ${productHay}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    filteredSessions.push(s);
  }

  return { filteredSessions, staffPreviewExcludedCount };
}

// ============================================================================
// 6. PEAK HOURS, PEAK DAYS & DAYPART TRAFFIC ANALYTICS
// ============================================================================

export interface HourlyTrafficBucket {
  hour: number;
  label: string;
  bills: number;
  grossRevenue: number;
  netRevenue: number;
  returnsCount: number;
  unitsSold: number;
  avgTicket: number;
  webSessions: number;
  webProductViews: number;
  webInquiries: number;
}

export interface DayOfWeekStat {
  dayIndex: number; // 0 = Sun ... 6 = Sat
  dayName: string;
  shortName: string;
  isWeekend: boolean;
  bills: number;
  netRevenue: number;
  grossProfit: number;
  unitsSold: number;
  avgTicket: number;
  revenueSharePercent: number;
  webSessions: number;
  webProductViews: number;
  webInquiries: number;
}

export interface DaypartStat {
  id: 'morning' | 'afternoon' | 'evening' | 'late';
  label: string;
  windowLabel: string;
  bills: number;
  netRevenue: number;
  revenueSharePercent: number;
  avgTicket: number;
  webSessions: number;
  webProductViews: number;
}

export interface PeakCalendarDay {
  dateKey: string;
  displayDate: string;
  dayName: string;
  bills: number;
  netRevenue: number;
  unitsSold: number;
  webSessions: number;
  webProductViews: number;
}

export interface PeakTimeAnalyticsReport {
  hourly24: HourlyTrafficBucket[];
  dayOfWeekStats: DayOfWeekStat[]; // Ordered Monday -> Sunday
  dayparts: DaypartStat[];
  peakCalendarDays: PeakCalendarDay[];
  peakSalesHour: HourlyTrafficBucket | null;
  quietestActiveSalesHour: HourlyTrafficBucket | null;
  peakSalesDay: DayOfWeekStat | null;
  slowestActiveSalesDay: DayOfWeekStat | null;
  peakWebHour: HourlyTrafficBucket | null;
  peakWebDay: DayOfWeekStat | null;
  weekendVsWeekday: {
    weekendRevenue: number;
    weekdayRevenue: number;
    weekendBills: number;
    weekdayBills: number;
    weekendRevenueSharePercent: number;
    weekendWebSessions: number;
    weekdayWebSessions: number;
    weekendWebSharePercent: number;
  };
}

const WEEKDAY_NAMES = [
  { full: 'Sunday', short: 'Sun', isWeekend: true },
  { full: 'Monday', short: 'Mon', isWeekend: false },
  { full: 'Tuesday', short: 'Tue', isWeekend: false },
  { full: 'Wednesday', short: 'Wed', isWeekend: false },
  { full: 'Thursday', short: 'Thu', isWeekend: false },
  { full: 'Friday', short: 'Fri', isWeekend: false },
  { full: 'Saturday', short: 'Sat', isWeekend: true },
];

export function buildPeakTimeAnalytics(params: {
  filteredSales: SaleTransaction[];
  filteredReturns: ReturnExchangeRecord[];
  filteredWebSessions: StorefrontVisitorSession[];
  fabrics: FabricItem[];
}): PeakTimeAnalyticsReport {
  const { filteredSales, filteredReturns, filteredWebSessions, fabrics } = params;

  const hourly24: HourlyTrafficBucket[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: formatHourLabel12h(hour),
    bills: 0,
    grossRevenue: 0,
    netRevenue: 0,
    returnsCount: 0,
    unitsSold: 0,
    avgTicket: 0,
    webSessions: 0,
    webProductViews: 0,
    webInquiries: 0,
  }));

  const dowMap: DayOfWeekStat[] = WEEKDAY_NAMES.map((d, idx) => ({
    dayIndex: idx,
    dayName: d.full,
    shortName: d.short,
    isWeekend: d.isWeekend,
    bills: 0,
    netRevenue: 0,
    grossProfit: 0,
    unitsSold: 0,
    avgTicket: 0,
    revenueSharePercent: 0,
    webSessions: 0,
    webProductViews: 0,
    webInquiries: 0,
  }));

  const daypartMap: Record<'morning' | 'afternoon' | 'evening' | 'late', DaypartStat> = {
    morning: {
      id: 'morning',
      label: 'Morning Session',
      windowLabel: '06:00 AM – 11:59 AM',
      bills: 0,
      netRevenue: 0,
      revenueSharePercent: 0,
      avgTicket: 0,
      webSessions: 0,
      webProductViews: 0,
    },
    afternoon: {
      id: 'afternoon',
      label: 'Afternoon Session',
      windowLabel: '12:00 PM – 04:59 PM',
      bills: 0,
      netRevenue: 0,
      revenueSharePercent: 0,
      avgTicket: 0,
      webSessions: 0,
      webProductViews: 0,
    },
    evening: {
      id: 'evening',
      label: 'Evening Prime Time',
      windowLabel: '05:00 PM – 08:59 PM',
      bills: 0,
      netRevenue: 0,
      revenueSharePercent: 0,
      avgTicket: 0,
      webSessions: 0,
      webProductViews: 0,
    },
    late: {
      id: 'late',
      label: 'Late Night / After Hours',
      windowLabel: '09:00 PM – 05:59 AM',
      bills: 0,
      netRevenue: 0,
      revenueSharePercent: 0,
      avgTicket: 0,
      webSessions: 0,
      webProductViews: 0,
    },
  };

  const resolveDaypart = (hour: number): 'morning' | 'afternoon' | 'evening' | 'late' => {
    if (hour >= 6 && hour < 12) return 'morning';
    if (hour >= 12 && hour < 17) return 'afternoon';
    if (hour >= 17 && hour < 21) return 'evening';
    return 'late';
  };

  const calendarMap: Record<string, PeakCalendarDay> = {};
  const ensureCalDay = (dt: Date): PeakCalendarDay => {
    const key = formatLocalDateKey(dt);
    if (!calendarMap[key]) {
      calendarMap[key] = {
        dateKey: key,
        displayDate: dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
        dayName: WEEKDAY_NAMES[dt.getDay()].full,
        bills: 0,
        netRevenue: 0,
        unitsSold: 0,
        webSessions: 0,
        webProductViews: 0,
      };
    }
    return calendarMap[key];
  };

  let totalNetSalesRev = 0;

  for (const sale of filteredSales || []) {
    if (!sale) continue;
    const dt = parseReportDateSafe(sale.date || (sale as any).timestamp || (sale as any).createdAt);
    if (!dt) continue;

    const hr = dt.getHours();
    const dow = dt.getDay();
    const netExTax = Number(sale.grandTotal || 0) - Number(sale.taxTotal || 0);
    const grossVal = Number(sale.subtotal || sale.grandTotal || 0);
    let saleCost = 0;
    let saleUnits = 0;

    for (const it of sale.items || []) {
      if (!it) continue;
      const sign = it.isReturn ? -1 : 1;
      const qty = Number(it.quantity || 0);
      saleUnits += qty * sign;
      saleCost += resolveCartItemCostPrice(it, fabrics) * qty * sign;
    }

    totalNetSalesRev += netExTax;

    const hBucket = hourly24[hr];
    hBucket.bills += 1;
    hBucket.grossRevenue += grossVal;
    hBucket.netRevenue += netExTax;
    hBucket.unitsSold += saleUnits;

    const dBucket = dowMap[dow];
    dBucket.bills += 1;
    dBucket.netRevenue += netExTax;
    dBucket.grossProfit += netExTax - saleCost;
    dBucket.unitsSold += saleUnits;

    const dp = daypartMap[resolveDaypart(hr)];
    dp.bills += 1;
    dp.netRevenue += netExTax;

    const cal = ensureCalDay(dt);
    cal.bills += 1;
    cal.netRevenue += netExTax;
    cal.unitsSold += saleUnits;
  }

  for (const ret of filteredReturns || []) {
    if (!ret) continue;
    const dt = parseReportDateSafe(ret.date);
    if (!dt) continue;
    const hr = dt.getHours();
    const dow = dt.getDay();
    const netReturn =
      Number(ret.totalRefundValue || 0) -
      (ret.type === 'exchange' ? Number(ret.exchangeItemsTotal || 0) : 0);

    hourly24[hr].returnsCount += 1;
    hourly24[hr].netRevenue -= netReturn;
    dowMap[dow].netRevenue -= netReturn;
    totalNetSalesRev -= netReturn;
  }

  for (const s of filteredWebSessions || []) {
    if (!s) continue;
    const dt = parseReportDateSafe(s.startedAt || s.lastActiveAt);
    if (!dt) continue;
    const hr = dt.getHours();
    const dow = dt.getDay();
    const views = Math.max(
      Number(s.totalProductViews || 0),
      Object.values(s.productViews || {}).reduce((acc, pv) => acc + Number(pv?.views || 0), 0)
    );
    const inq = Number(s.totalInquiries || 0);

    hourly24[hr].webSessions += 1;
    hourly24[hr].webProductViews += views;
    hourly24[hr].webInquiries += inq;

    dowMap[dow].webSessions += 1;
    dowMap[dow].webProductViews += views;
    dowMap[dow].webInquiries += inq;

    const dp = daypartMap[resolveDaypart(hr)];
    dp.webSessions += 1;
    dp.webProductViews += views;

    const cal = ensureCalDay(dt);
    cal.webSessions += 1;
    cal.webProductViews += views;
  }

  hourly24.forEach((h) => {
    h.avgTicket = h.bills > 0 ? h.netRevenue / h.bills : 0;
  });

  const absRevDenom = Math.max(1, totalNetSalesRev);
  dowMap.forEach((d) => {
    d.avgTicket = d.bills > 0 ? d.netRevenue / d.bills : 0;
    d.revenueSharePercent = totalNetSalesRev > 0 ? (d.netRevenue / absRevDenom) * 100 : 0;
  });

  const dayparts = (['morning', 'afternoon', 'evening', 'late'] as const).map((k) => {
    const dp = daypartMap[k];
    dp.avgTicket = dp.bills > 0 ? dp.netRevenue / dp.bills : 0;
    dp.revenueSharePercent = totalNetSalesRev > 0 ? (dp.netRevenue / absRevDenom) * 100 : 0;
    return dp;
  });

  // Order Mon(1)..Sat(6), Sun(0)
  const dayOfWeekStats = [1, 2, 3, 4, 5, 6, 0].map((idx) => dowMap[idx]);

  const activeSalesHours = hourly24.filter((h) => h.bills > 0);
  const peakSalesHour =
    activeSalesHours.length > 0
      ? [...activeSalesHours].sort((a, b) => b.netRevenue - a.netRevenue || b.bills - a.bills)[0]
      : null;
  const quietestActiveSalesHour =
    activeSalesHours.length > 1
      ? [...activeSalesHours].sort((a, b) => a.netRevenue - b.netRevenue || a.bills - b.bills)[0]
      : null;

  const activeWebHours = hourly24.filter((h) => h.webSessions > 0 || h.webProductViews > 0);
  const peakWebHour =
    activeWebHours.length > 0
      ? [...activeWebHours].sort(
          (a, b) => b.webSessions - a.webSessions || b.webProductViews - a.webProductViews
        )[0]
      : null;

  const activeSalesDays = dayOfWeekStats.filter((d) => d.bills > 0);
  const peakSalesDay =
    activeSalesDays.length > 0
      ? [...activeSalesDays].sort((a, b) => b.netRevenue - a.netRevenue || b.bills - a.bills)[0]
      : null;
  const slowestActiveSalesDay =
    activeSalesDays.length > 1
      ? [...activeSalesDays].sort((a, b) => a.netRevenue - b.netRevenue || a.bills - b.bills)[0]
      : null;

  const activeWebDays = dayOfWeekStats.filter((d) => d.webSessions > 0 || d.webProductViews > 0);
  const peakWebDay =
    activeWebDays.length > 0
      ? [...activeWebDays].sort(
          (a, b) => b.webSessions - a.webSessions || b.webProductViews - a.webProductViews
        )[0]
      : null;

  const weekendDays = dayOfWeekStats.filter((d) => d.isWeekend);
  const weekdayDays = dayOfWeekStats.filter((d) => !d.isWeekend);
  const weekendRevenue = weekendDays.reduce((s, d) => s + d.netRevenue, 0);
  const weekdayRevenue = weekdayDays.reduce((s, d) => s + d.netRevenue, 0);
  const weekendBills = weekendDays.reduce((s, d) => s + d.bills, 0);
  const weekdayBills = weekdayDays.reduce((s, d) => s + d.bills, 0);
  const weekendWebSessions = weekendDays.reduce((s, d) => s + d.webSessions, 0);
  const weekdayWebSessions = weekdayDays.reduce((s, d) => s + d.webSessions, 0);

  const totalRevAll = weekendRevenue + weekdayRevenue;
  const totalWebAll = weekendWebSessions + weekdayWebSessions;

  const peakCalendarDays = Object.values(calendarMap)
    .sort((a, b) => b.netRevenue - a.netRevenue || b.webSessions - a.webSessions)
    .slice(0, 10);

  return {
    hourly24,
    dayOfWeekStats,
    dayparts,
    peakCalendarDays,
    peakSalesHour,
    quietestActiveSalesHour,
    peakSalesDay,
    slowestActiveSalesDay,
    peakWebHour,
    peakWebDay,
    weekendVsWeekday: {
      weekendRevenue,
      weekdayRevenue,
      weekendBills,
      weekdayBills,
      weekendRevenueSharePercent: totalRevAll > 0 ? (weekendRevenue / totalRevAll) * 100 : 0,
      weekendWebSessions,
      weekdayWebSessions,
      weekendWebSharePercent: totalWebAll > 0 ? (weekendWebSessions / totalWebAll) * 100 : 0,
    },
  };
}

// ============================================================================
// 7. ALL-OPERATIONS ENTERPRISE PULSE SUMMARY
// ============================================================================

export interface OperationalPulseSummary {
  wholesale: {
    orderCount: number;
    activePipelineCount: number;
    deliveredCount: number;
    cancelledCount: number;
    totalValue: number;
    collectedAmount: number;
    outstandingBalance: number;
    totalMetersOrRolls: number;
  };
  tailoring: {
    orderCount: number;
    activeWorkshopCount: number;
    readyCount: number;
    deliveredCount: number;
    overdueCount: number;
    totalValue: number;
    advanceCollected: number;
    balanceDue: number;
    byGarmentType: Array<{ garmentType: string; count: number; totalAmount: number }>;
  };
  cheques: {
    totalCount: number;
    receivedPendingCount: number;
    receivedPendingValue: number;
    issuedPendingCount: number;
    issuedPendingValue: number;
    clearedValue: number;
    bouncedCount: number;
    bouncedValue: number;
  };
  handExchanges: {
    totalCount: number;
    openCount: number;
    givenPendingBalance: number;
    takenPendingBalance: number;
    netHandPosition: number;
  };
  shifts: {
    totalShifts: number;
    openShiftsCount: number;
    closedShiftsCount: number;
    totalCashDiscrepancy: number;
    shortageShiftsCount: number;
    surplusShiftsCount: number;
    unresolvedFloatAlertsCount: number;
    floatDiscrepancyTotal: number;
  };
  transfers: {
    totalTransfersCount: number;
    inTransitCount: number;
    receivedCount: number;
    discrepancyTransfersCount: number;
    totalTransferredMeters: number;
    totalVarianceMeters: number;
  };
  remnants: {
    totalCount: number;
    availableCount: number;
    soldCount: number;
    availableLengthMeters: number;
    availableValue: number;
    soldRecoveredValue: number;
  };
  chats: {
    totalCount: number;
    pendingCashierCount: number;
    repliedCount: number;
    resolvedCount: number;
    responseRatePercent: number;
  };
  returnsSummary: {
    totalReturns: number;
    cashRefundCount: number;
    exchangeCount: number;
    creditAdjustmentCount: number;
    exchangeConversionPercent: number;
    crossBranchCount: number;
    totalRefundValue: number;
    exchangeRecoveredValue: number;
    netOutflow: number;
    topReasons: Array<{ reason: string; count: number; value: number }>;
  };
}

export function buildOperationalPulseSummary(params: {
  wholesaleOrders: WholesaleOrder[];
  tailoringOrders: TailoringOrder[];
  cheques: ChequeRecord[];
  handExchanges: HandExchange[];
  shifts: PosShift[];
  floatDiscrepancyAlerts: FloatDiscrepancyAlert[];
  stockTransfers: StockTransfer[];
  stockTransferNotes: StockTransferNote[];
  fabricRemnants: FabricRemnant[];
  branchChats: BranchChatInquiry[];
  filteredReturns: ReturnExchangeRecord[];
  datePreset: ReportDatePreset;
  customStartDate?: string;
  customEndDate?: string;
  locationId: string;
  nowRef?: Date;
}): OperationalPulseSummary {
  const {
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
    locationId,
    nowRef = new Date(),
  } = params;

  const bounds = computeDateBounds(datePreset, customStartDate, customEndDate, nowRef);
  const inDateScope = (raw?: string): boolean => {
    if (datePreset === 'all') return true;
    const dt = parseReportDateSafe(raw);
    if (!dt) return true;
    return dt >= bounds.start && dt <= bounds.end;
  };

  // Wholesale Orders (enterprise-wide since WholesaleOrder doesn't carry locationId)
  const scopedWholesale = (wholesaleOrders || []).filter((w) => w && inDateScope(w.orderDate));
  const wsMeters = scopedWholesale.reduce(
    (sum, w) => sum + (w.items || []).reduce((s, it) => s + Number(it?.metersOrRolls || 0), 0),
    0
  );
  const wsTotal = scopedWholesale
    .filter((w) => w.status !== 'cancelled')
    .reduce((sum, w) => sum + Number(w.totalAmount || 0), 0);
  const wsPaid = scopedWholesale
    .filter((w) => w.status !== 'cancelled')
    .reduce((sum, w) => sum + Number(w.paidAmount || 0), 0);

  // Tailoring Orders
  const scopedTailoring = (tailoringOrders || []).filter(
    (t) =>
      t &&
      inDateScope(t.bookingDate) &&
      (locationId === 'all' || !t.locationId || t.locationId === locationId)
  );
  const garmentMap: Record<string, { garmentType: string; count: number; totalAmount: number }> = {};
  let overdueTailoring = 0;
  let activeWorkshop = 0;
  let readyTailoring = 0;
  let deliveredTailoring = 0;
  let tlTotal = 0;
  let tlAdvance = 0;
  let tlDue = 0;

  for (const t of scopedTailoring) {
    if (t.status === 'cancelled') continue;
    tlTotal += Number(t.totalAmount || 0);
    tlAdvance += Number(t.advancePaid || 0);
    tlDue += Number(t.balanceDue || 0);
    if (t.status === 'delivered') deliveredTailoring += 1;
    else if (t.status === 'ready_for_delivery') readyTailoring += 1;
    else activeWorkshop += 1;

    const dueDt = parseReportDateSafe(t.deliveryDate);
    if (dueDt && dueDt < nowRef && t.status !== 'delivered') {
      overdueTailoring += 1;
    }

    const gt = t.garmentType || 'Custom';
    if (!garmentMap[gt]) garmentMap[gt] = { garmentType: gt, count: 0, totalAmount: 0 };
    garmentMap[gt].count += 1;
    garmentMap[gt].totalAmount += Number(t.totalAmount || 0);
  }

  // Cheques
  const scopedCheques = (cheques || []).filter(
    (c) =>
      c &&
      inDateScope(c.issueDate || c.dueDate) &&
      (locationId === 'all' || !c.locationId || c.locationId === locationId)
  );
  let rxPendingCount = 0;
  let rxPendingVal = 0;
  let txPendingCount = 0;
  let txPendingVal = 0;
  let clearedVal = 0;
  let bouncedCount = 0;
  let bouncedVal = 0;
  for (const chq of scopedCheques) {
    const amt = Number(chq.amount || 0);
    if (chq.status === 'cleared') clearedVal += amt;
    else if (chq.status === 'bounced') {
      bouncedCount += 1;
      bouncedVal += amt;
    } else if (chq.status === 'pending' || chq.status === 'deposited') {
      if (chq.type === 'received') {
        rxPendingCount += 1;
        rxPendingVal += amt;
      } else {
        txPendingCount += 1;
        txPendingVal += amt;
      }
    }
  }

  // Hand Exchanges
  const scopedHand = (handExchanges || []).filter(
    (h) =>
      h &&
      inDateScope(h.date) &&
      (locationId === 'all' || !h.locationId || h.locationId === locationId)
  );
  let givenPendingBalance = 0;
  let takenPendingBalance = 0;
  let openHandCount = 0;
  for (const h of scopedHand) {
    const rem = Math.max(0, Number(h.amount || 0) - Number(h.settledAmount || 0));
    if (h.status !== 'settled' && rem > 0) openHandCount += 1;
    if (h.direction === 'given') givenPendingBalance += rem;
    else takenPendingBalance += rem;
  }

  // POS Shifts & Float Alerts
  const scopedShifts = (shifts || []).filter(
    (sh) =>
      sh &&
      inDateScope(sh.startTime) &&
      (locationId === 'all' || !sh.locationId || sh.locationId === locationId)
  );
  const closedShifts = scopedShifts.filter((s) => s.status === 'closed');
  const openShiftsCount = scopedShifts.filter((s) => s.status === 'open').length;
  const totalCashDiscrepancy = closedShifts.reduce(
    (sum, s) => sum + Number(s.cashDiscrepancy || 0),
    0
  );
  const shortageShiftsCount = closedShifts.filter((s) => Number(s.cashDiscrepancy || 0) < -0.01).length;
  const surplusShiftsCount = closedShifts.filter((s) => Number(s.cashDiscrepancy || 0) > 0.01).length;

  const scopedAlerts = (floatDiscrepancyAlerts || []).filter(
    (al) =>
      al &&
      inDateScope(al.timestamp) &&
      (locationId === 'all' || !al.locationId || al.locationId === locationId)
  );
  const unresolvedFloatAlerts = scopedAlerts.filter((a) => !a.resolved);
  const floatDiscrepancyTotal = unresolvedFloatAlerts.reduce(
    (sum, a) => sum + Math.abs(Number(a.discrepancyAmount || 0)),
    0
  );

  // Stock Transfers (combine legacy StockTransfer & enterprise StockTransferNote without double counting by id)
  const seenTransferIds = new Set<string>();
  let totalTransfersCount = 0;
  let inTransitCount = 0;
  let receivedCount = 0;
  let discrepancyTransfersCount = 0;
  let totalTransferredMeters = 0;
  let totalVarianceMeters = 0;

  for (const stn of stockTransferNotes || []) {
    if (!stn || !inDateScope(stn.dispatchDate || stn.date)) continue;
    const matchesLoc =
      locationId === 'all' ||
      stn.fromLocationId === locationId ||
      stn.sourceLocationId === locationId ||
      stn.toLocationId === locationId ||
      stn.destinationLocationId === locationId;
    if (!matchesLoc) continue;
    seenTransferIds.add(stn.id);
    totalTransfersCount += 1;
    if (
      stn.status === 'confirmed_received' ||
      stn.status === 'received'
    ) {
      receivedCount += 1;
    } else if (stn.status !== 'cancelled') {
      inTransitCount += 1;
    }
    if (stn.hasDiscrepancy || Math.abs(Number(stn.totalVarianceMeters || 0)) > 0) {
      discrepancyTransfersCount += 1;
      totalVarianceMeters += Number(stn.totalVarianceMeters || 0);
    }
    totalTransferredMeters += Number(stn.totalMeters || 0);
  }

  for (const st of stockTransfers || []) {
    if (!st || seenTransferIds.has(st.id) || !inDateScope(st.date)) continue;
    if (
      locationId !== 'all' &&
      st.fromLocationId !== locationId &&
      st.toLocationId !== locationId
    ) {
      continue;
    }
    totalTransfersCount += 1;
    if (st.status === 'received') receivedCount += 1;
    else inTransitCount += 1;
    totalTransferredMeters += (st.items || []).reduce((s, i) => s + Number(i?.quantity || 0), 0);
  }

  // Remnants
  const scopedRemnants = (fabricRemnants || []).filter(
    (r) =>
      r &&
      inDateScope(r.createdAt) &&
      (locationId === 'all' || !r.locationId || r.locationId === locationId)
  );
  const availRemnants = scopedRemnants.filter((r) => r.status === 'available');
  const soldRemnants = scopedRemnants.filter((r) => r.status === 'sold');

  // Branch Chats
  const scopedChats = (branchChats || []).filter(
    (ch) =>
      ch &&
      inDateScope(ch.createdAt) &&
      (locationId === 'all' || !ch.locationId || ch.locationId === locationId)
  );
  const pendingChats = scopedChats.filter((c) => c.status === 'pending_cashier').length;
  const repliedChats = scopedChats.filter((c) => c.hasCashierReplied || c.status === 'cashier_replied').length;
  const resolvedChats = scopedChats.filter((c) => c.status === 'resolved').length;

  // Returns Breakdown
  let cashRefundCount = 0;
  let exchangeCount = 0;
  let creditAdjustmentCount = 0;
  let crossBranchCount = 0;
  let totalRefundValue = 0;
  let exchangeRecoveredValue = 0;
  const reasonMap: Record<string, { reason: string; count: number; value: number }> = {};

  for (const ret of filteredReturns || []) {
    if (!ret) continue;
    if (ret.type === 'exchange') exchangeCount += 1;
    else if (ret.type === 'credit_adjustment') creditAdjustmentCount += 1;
    else cashRefundCount += 1;

    if (ret.isCrossBranchReturn) crossBranchCount += 1;
    const rfVal = Number(ret.totalRefundValue || 0);
    const exVal = ret.type === 'exchange' ? Number(ret.exchangeItemsTotal || 0) : 0;
    totalRefundValue += rfVal;
    exchangeRecoveredValue += exVal;

    const reasonLabel = (ret.notes || '').trim() || (ret.type === 'exchange' ? 'Size / Shade Exchange' : 'Standard Return');
    const shortReason = reasonLabel.length > 42 ? `${reasonLabel.slice(0, 39)}...` : reasonLabel;
    if (!reasonMap[shortReason]) reasonMap[shortReason] = { reason: shortReason, count: 0, value: 0 };
    reasonMap[shortReason].count += 1;
    reasonMap[shortReason].value += rfVal;
  }

  return {
    wholesale: {
      orderCount: scopedWholesale.length,
      activePipelineCount: scopedWholesale.filter(
        (w) => w.status !== 'delivered' && w.status !== 'cancelled'
      ).length,
      deliveredCount: scopedWholesale.filter((w) => w.status === 'delivered').length,
      cancelledCount: scopedWholesale.filter((w) => w.status === 'cancelled').length,
      totalValue: wsTotal,
      collectedAmount: wsPaid,
      outstandingBalance: Math.max(0, wsTotal - wsPaid),
      totalMetersOrRolls: wsMeters,
    },
    tailoring: {
      orderCount: scopedTailoring.length,
      activeWorkshopCount: activeWorkshop,
      readyCount: readyTailoring,
      deliveredCount: deliveredTailoring,
      overdueCount: overdueTailoring,
      totalValue: tlTotal,
      advanceCollected: tlAdvance,
      balanceDue: tlDue,
      byGarmentType: Object.values(garmentMap).sort((a, b) => b.count - a.count || b.totalAmount - a.totalAmount),
    },
    cheques: {
      totalCount: scopedCheques.length,
      receivedPendingCount: rxPendingCount,
      receivedPendingValue: rxPendingVal,
      issuedPendingCount: txPendingCount,
      issuedPendingValue: txPendingVal,
      clearedValue: clearedVal,
      bouncedCount,
      bouncedValue: bouncedVal,
    },
    handExchanges: {
      totalCount: scopedHand.length,
      openCount: openHandCount,
      givenPendingBalance,
      takenPendingBalance,
      netHandPosition: givenPendingBalance - takenPendingBalance,
    },
    shifts: {
      totalShifts: scopedShifts.length,
      openShiftsCount,
      closedShiftsCount: closedShifts.length,
      totalCashDiscrepancy,
      shortageShiftsCount,
      surplusShiftsCount,
      unresolvedFloatAlertsCount: unresolvedFloatAlerts.length,
      floatDiscrepancyTotal,
    },
    transfers: {
      totalTransfersCount,
      inTransitCount,
      receivedCount,
      discrepancyTransfersCount,
      totalTransferredMeters,
      totalVarianceMeters,
    },
    remnants: {
      totalCount: scopedRemnants.length,
      availableCount: availRemnants.length,
      soldCount: soldRemnants.length,
      availableLengthMeters: availRemnants.reduce((s, r) => s + Number(r.lengthMeters || 0), 0),
      availableValue: availRemnants.reduce((s, r) => s + Number(r.totalDiscountedPrice || 0), 0),
      soldRecoveredValue: soldRemnants.reduce((s, r) => s + Number(r.totalDiscountedPrice || 0), 0),
    },
    chats: {
      totalCount: scopedChats.length,
      pendingCashierCount: pendingChats,
      repliedCount: repliedChats,
      resolvedCount: resolvedChats,
      responseRatePercent:
        scopedChats.length > 0 ? (repliedChats / scopedChats.length) * 100 : 0,
    },
    returnsSummary: {
      totalReturns: filteredReturns.length,
      cashRefundCount,
      exchangeCount,
      creditAdjustmentCount,
      exchangeConversionPercent:
        filteredReturns.length > 0 ? (exchangeCount / filteredReturns.length) * 100 : 0,
      crossBranchCount,
      totalRefundValue,
      exchangeRecoveredValue,
      netOutflow: totalRefundValue - exchangeRecoveredValue,
      topReasons: Object.values(reasonMap)
        .sort((a, b) => b.count - a.count || b.value - a.value)
        .slice(0, 6),
    },
  };
}

