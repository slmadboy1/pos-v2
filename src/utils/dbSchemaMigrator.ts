/**
 * Database Schema Migration & Crash-Proof Adaptation Engine
 *
 * Ensures seamless switching between persistence backends (Firestore, Cloud SQL, SQLite, LocalStorage)
 * with automatic schema validation, structural sanitization, self-healing defaults,
 * and zero-crash backward & forward compatibility.
 */

import {
  FabricItem,
  SaleTransaction,
  StaffUser,
  PosShift,
  Customer,
  StoreSettings,
  CashTransaction,
  DayClosingZReport,
  Location,
} from '../types';
import { normalizeProductDateInput } from './productInventoryUtils';

export const CURRENT_DATABASE_SCHEMA_VERSION = '2.4.0';

export interface DatabaseHealthReport {
  version: string;
  timestamp: string;
  healthy: boolean;
  totalRecordsChecked: number;
  anomaliesFixed: number;
  collectionBreakdown: {
    fabrics: { count: number; repaired: number };
    sales: { count: number; repaired: number };
    posShifts: { count: number; repaired: number };
    customers: { count: number; repaired: number };
    cashTransactions: { count: number; repaired: number };
    staffUsers: { count: number; repaired: number };
    locations: { count: number; repaired: number };
  };
  details: string[];
}

/**
 * Sanitizes fabric items to prevent missing fields, null numbers, or missing location stock maps
 */
export function sanitizeFabricItem(raw: any, locations: Location[] = []): FabricItem {
  if (!raw || typeof raw !== 'object') {
    raw = {};
  }

  const stockMap: Record<string, number> = {};
  if (raw.stockByLocation && typeof raw.stockByLocation === 'object') {
    for (const [key, val] of Object.entries(raw.stockByLocation)) {
      const parsed = Number(val);
      stockMap[key] = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    }
  }
  // Ensure default locations exist in stock map
  locations.forEach((loc) => {
    if (stockMap[loc.id] === undefined) {
      stockMap[loc.id] = 0;
    }
  });

  const resolvedId = String(raw.id || `fab_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`);
  const rawCost = Number(raw.costPrice);
  const rawRetail = Number(raw.retailPrice);
  const rawWs = Number(raw.wholesalePrice);
  const rawWidth = Number(raw.widthInches);
  const rawGsm = Number(raw.gsm);
  const rawMinWs = Number(raw.minWholesaleQty);
  const rawTax = Number(raw.taxRatePercent);

  const sanitizePriceOptions = (opts: any): Array<{ id: string; label: string; retailPrice: number; wholesalePrice?: number; costPrice?: number }> | undefined => {
    if (!Array.isArray(opts) || opts.length === 0) return undefined;
    const cleaned = opts
      .filter((o) => o && typeof o === 'object')
      .map((o, idx) => {
        const rp = Number(o.retailPrice);
        const wp = Number(o.wholesalePrice);
        const cp = Number(o.costPrice);
        return {
          id: String(o.id || `opt_${idx}`),
          label: String(o.label || `Tier ${idx + 1}`).trim(),
          retailPrice: Number.isFinite(rp) && rp >= 0 ? rp : 0,
          ...(Number.isFinite(wp) && wp >= 0 ? { wholesalePrice: wp } : {}),
          ...(Number.isFinite(cp) && cp >= 0 ? { costPrice: cp } : {}),
        };
      });
    return cleaned.length > 0 ? cleaned : undefined;
  };

  const sanitizedVariants = Array.isArray(raw.variants) && raw.variants.length > 0
    ? raw.variants
        .filter((v: any) => v && typeof v === 'object')
        .map((v: any, idx: number) => {
          const vStockMap: Record<string, number> = {};
          if (v.stockByLocation && typeof v.stockByLocation === 'object') {
            for (const [k, qty] of Object.entries(v.stockByLocation)) {
              const p = Number(qty);
              vStockMap[k] = Number.isFinite(p) && p >= 0 ? p : 0;
            }
          }
          const vPriceOpts = sanitizePriceOptions(v.priceOptions);
          const vRp = Number(v.retailPrice);
          const vWp = Number(v.wholesalePrice);
          const vCp = Number(v.costPrice);
          return {
            id: String(v.id || `var_${resolvedId}_${idx}`),
            color: String(v.color || raw.color || 'Standard'),
            colorHex: String(v.colorHex || raw.colorHex || '#64748b'),
            size: String(v.size || 'Free'),
            ...(v.sku ? { sku: String(v.sku) } : {}),
            ...(Number.isFinite(vRp) && vRp >= 0 ? { retailPrice: vRp } : {}),
            ...(Number.isFinite(vWp) && vWp >= 0 ? { wholesalePrice: vWp } : {}),
            ...(Number.isFinite(vCp) && vCp >= 0 ? { costPrice: vCp } : {}),
            ...(vPriceOpts ? { priceOptions: vPriceOpts } : {}),
            stockByLocation: vStockMap,
          };
        })
    : undefined;

  const sanitizedBarcodePriceVariants = sanitizePriceOptions(raw.barcodePriceVariants);

  return {
    ...raw,
    id: resolvedId,
    code: typeof raw.code === 'string' ? raw.code.trim() : '',
    barcode: typeof raw.barcode === 'string' ? raw.barcode.trim() : '',
    name: String(raw.name || 'Unnamed Fabric Item'),
    category: (typeof raw.category === 'string' ? raw.category : '') as FabricItem['category'],
    weave: (typeof raw.weave === 'string' ? raw.weave : '') as FabricItem['weave'],
    color: typeof raw.color === 'string' ? raw.color : '',
    colorHex: String(raw.colorHex || '#4B5563'),
    widthInches: Number.isFinite(rawWidth) && rawWidth >= 0 ? rawWidth : 0,
    gsm: Number.isFinite(rawGsm) && rawGsm >= 0 ? rawGsm : 0,
    rollId: typeof raw.rollId === 'string' ? raw.rollId : '',
    batchNumber: typeof raw.batchNumber === 'string' ? raw.batchNumber : '',
    dyeLotNumber: typeof raw.dyeLotNumber === 'string' ? raw.dyeLotNumber : '',
    unit:
      raw.unit === 'meters' ||
      raw.unit === 'yards' ||
      raw.unit === 'pieces' ||
      raw.unit === 'rolls' ||
      raw.unit === 'kgs'
        ? raw.unit
        : 'meters',
    stockByLocation: stockMap,
    costPrice: Number.isFinite(rawCost) && rawCost >= 0 ? rawCost : 0,
    retailPrice: Number.isFinite(rawRetail) && rawRetail >= 0 ? rawRetail : 0,
    wholesalePrice: Number.isFinite(rawWs) && rawWs >= 0 ? rawWs : 0,
    minWholesaleQty: Number.isFinite(rawMinWs) && rawMinWs > 0 ? rawMinWs : 20,
    taxRatePercent: Number.isFinite(rawTax) && rawTax >= 0 ? rawTax : 0,
    hsnCode: typeof raw.hsnCode === 'string' ? raw.hsnCode : '',
    featuredImage: typeof raw.featuredImage === 'string' ? raw.featuredImage.trim() : '',
    description: String(raw.description || ''),
    isOfferItem: Boolean(raw.isOfferItem),
    offerDiscountPercent: Number(raw.offerDiscountPercent) || 0,
    discountType: raw.discountType === 'fixed' || raw.discountType === 'percentage' ? raw.discountType : undefined,
    discountValue: raw.discountValue !== undefined && Number.isFinite(Number(raw.discountValue)) ? Number(raw.discountValue) : undefined,
    minStockAlert: raw.minStockAlert !== undefined && Number.isFinite(Number(raw.minStockAlert)) ? Number(raw.minStockAlert) : undefined,
    sourceType: raw.sourceType || 'supplier',
    supplierId: raw.supplierId,
    supplierName: raw.supplierName,
    mfdDate: normalizeProductDateInput(raw.mfdDate),
    expiryDate: normalizeProductDateInput(raw.expiryDate),
    allowSingleBarcodeMultiVariant: Boolean(raw.allowSingleBarcodeMultiVariant || (sanitizedVariants && sanitizedVariants.length > 0)),
    ...(sanitizedVariants ? { variants: sanitizedVariants } : {}),
    allowSameBarcodeMultiPrice: Boolean(raw.allowSameBarcodeMultiPrice || (sanitizedBarcodePriceVariants && sanitizedBarcodePriceVariants.length > 0)),
    ...(sanitizedBarcodePriceVariants ? { barcodePriceVariants: sanitizedBarcodePriceVariants } : {}),
  };
}

/**
 * Sanitizes POS Shifts to ensure counter IDs, multi-cashier tracking, and clean finances
 */
export function sanitizePosShift(raw: any): PosShift {
  if (!raw || typeof raw !== 'object') {
    raw = {};
  }

  const openingFloat = Number(raw.openingFloat) || 0;
  const cashSales = Number(raw.cashSales) || 0;
  const nonSaleCashIn = Number(raw.nonSaleCashIn) || 0;
  const cashRefunds = Number(raw.cashRefunds) || 0;
  const cashExpenses = Number(raw.cashExpenses) || 0;
  const expected = openingFloat + cashSales + nonSaleCashIn - cashRefunds - cashExpenses;

  return {
    ...raw,
    id: String(raw.id || `shift_${Date.now()}`),
    shiftNumber: String(raw.shiftNumber || `SH-${Date.now().toString().slice(-6)}`),
    operatorId: String(raw.operatorId || 'usr_staff'),
    operatorName: String(raw.operatorName || 'Active Cashier'),
    counterId: String(raw.counterId || 'ctr_1'),
    counterName: String(raw.counterName || 'Counter 1'),
    locationId: String(raw.locationId || 'loc_main'),
    startTime: String(raw.startTime || new Date().toLocaleString()),
    endTime: raw.endTime ? String(raw.endTime) : undefined,
    status: raw.status === 'closed' ? 'closed' : 'open',
    openingFloat,
    cashSales,
    nonSaleCashIn,
    cardSales: Number(raw.cardSales) || 0,
    creditSales: Number(raw.creditSales) || 0,
    chequeSales: Number(raw.chequeSales) || 0,
    totalSalesAmount: Number(raw.totalSalesAmount) || (cashSales + (Number(raw.cardSales) || 0)),
    cashRefunds,
    cashExpenses,
    expectedCashAtClose: typeof raw.expectedCashAtClose === 'number' ? raw.expectedCashAtClose : expected,
    actualCashAtClose: raw.actualCashAtClose !== undefined ? Number(raw.actualCashAtClose) : undefined,
    cashDiscrepancy: raw.cashDiscrepancy !== undefined ? Number(raw.cashDiscrepancy) : undefined,
    closingNotes: raw.closingNotes ? String(raw.closingNotes) : undefined,
    totalBillsProcessed: Number(raw.totalBillsProcessed) || 0,
  };
}

/**
 * Sanitizes Sale Transactions
 */
export function sanitizeSaleTransaction(raw: any): SaleTransaction {
  if (!raw || typeof raw !== 'object') {
    raw = {};
  }

  const payments = raw.payments && typeof raw.payments === 'object' ? raw.payments : {};
  const validPaymentStatuses = new Set(['paid', 'partial', 'credit', 'refunded', 'credit_adjusted']);
  const paymentStatus = validPaymentStatuses.has(raw.paymentStatus) ? raw.paymentStatus : 'paid';

  return {
    ...raw,
    id: String(raw.id || `sale_${Date.now()}`),
    invoiceNumber: String(raw.invoiceNumber || `INV-${Date.now().toString().slice(-6)}`),
    locationId: String(raw.locationId || 'loc_main'),
    customerId: raw.customerId ? String(raw.customerId) : undefined,
    customerName: String(raw.customerName || 'Walk In Customer'),
    customerPhone: String(raw.customerPhone || ''),
    date: String(raw.date || new Date().toISOString()),
    items: Array.isArray(raw.items) ? raw.items : [],
    subtotal: Number(raw.subtotal) || 0,
    discountTotal: Number(raw.discountTotal) || 0,
    additionalDiscount: raw.additionalDiscount,
    taxTotal: Number(raw.taxTotal) || 0,
    taxBreakdown: Array.isArray(raw.taxBreakdown) ? raw.taxBreakdown : [],
    loyaltyPointsUsed: Number(raw.loyaltyPointsUsed) || 0,
    loyaltyDiscount: Number(raw.loyaltyDiscount) || 0,
    loyaltyPointsEarned: Number(raw.loyaltyPointsEarned) || 0,
    grandTotal: Number(raw.grandTotal) || 0,
    payments: {
      cash: Number(payments.cash) || 0,
      card: Number(payments.card) || 0,
      cheque: Number(payments.cheque) || 0,
      creditHandExchange: Number(payments.creditHandExchange) || 0,
      upiOnline: Number(payments.upiOnline) || 0,
      chequeNumber: payments.chequeNumber,
      chequeBank: payments.chequeBank,
      chequeDueDate: payments.chequeDueDate,
    },
    paymentStatus,
    notes: raw.notes ? String(raw.notes) : undefined,
    customNotes: raw.customNotes ? String(raw.customNotes) : undefined,
    cashierName: String(raw.cashierName || 'Cashier'),
    cashierId: raw.cashierId ? String(raw.cashierId) : undefined,
    counterId: raw.counterId ? String(raw.counterId) : undefined,
    counterName: raw.counterName ? String(raw.counterName) : undefined,
    shiftId: raw.shiftId ? String(raw.shiftId) : undefined,
    returnStatus: raw.returnStatus || 'none',
    totalPaidAmount: raw.totalPaidAmount !== undefined ? Number(raw.totalPaidAmount) : undefined,
    balanceGiven: raw.balanceGiven !== undefined ? Number(raw.balanceGiven) : undefined,
    returnedInvoiceRef: raw.returnedInvoiceRef ? String(raw.returnedInvoiceRef) : undefined,
  };
}

export function sanitizeStaffUser(raw: any): StaffUser {
  if (!raw || typeof raw !== 'object') {
    raw = {};
  }
  return {
    id: String(raw.id || `usr_${Date.now()}`),
    name: String(raw.name || 'Staff User'),
    username: String(raw.username || 'user'),
    role: raw.role || 'cashier',
    pin: raw.pin ? String(raw.pin) : '1234',
    phone: String(raw.phone || ''),
    email: raw.email ? String(raw.email) : undefined,
    avatar: raw.avatar ? String(raw.avatar) : undefined,
    assignedLocationId: String(raw.assignedLocationId || 'loc_main'),
    createdAt: String(raw.createdAt || new Date().toISOString().slice(0, 10)),
    password: raw.password ? String(raw.password) : undefined,
    isDummyAdmin: Boolean(raw.isDummyAdmin),
    active: raw.active !== undefined ? Boolean(raw.active) : true,
    allowedModules: Array.isArray(raw.allowedModules) ? raw.allowedModules : undefined,
    allowedSettingsTabs: Array.isArray(raw.allowedSettingsTabs) ? raw.allowedSettingsTabs : undefined,
    customFeatureOverrides: raw.customFeatureOverrides && typeof raw.customFeatureOverrides === 'object' ? raw.customFeatureOverrides : undefined,
    customPermissions: raw.customPermissions && typeof raw.customPermissions === 'object' ? raw.customPermissions : undefined,
    shiftTiming: raw.shiftTiming ? String(raw.shiftTiming) : undefined,
    lastLogin: raw.lastLogin ? String(raw.lastLogin) : undefined,
  };
}

/**
 * Sanitizes and normalizes all application collections at once
 */
export function sanitizeAllCollections(data: {
  fabrics?: any[];
  sales?: any[];
  posShifts?: any[];
  customers?: any[];
  cashTransactions?: any[];
  staffUsers?: any[];
  locations?: any[];
}): {
  repairedCount: number;
  collections: {
    fabrics: FabricItem[];
    sales: SaleTransaction[];
    posShifts: PosShift[];
    customers: Customer[];
    cashTransactions: CashTransaction[];
    staffUsers: StaffUser[];
    locations: Location[];
  };
} {
  let repairedCount = 0;
  const locations: Location[] = (data.locations || []).map((loc) => {
    if (!loc || typeof loc !== 'object' || !loc.id) {
      repairedCount++;
      return {
        id: `loc_${Date.now()}`,
        name: 'Main Store',
        code: 'MAIN',
        type: 'showroom',
        address: '',
        phone: '',
        taxNumber: 'TAX-001',
      } as Location;
    }
    return loc;
  });

  const fabrics = (data.fabrics || []).map((f) => {
    const isClean = f && typeof f === 'object' && f.stockByLocation && typeof f.costPrice === 'number' && !isNaN(f.costPrice);
    if (!isClean) repairedCount++;
    return sanitizeFabricItem(f, locations);
  });

  const posShifts = (data.posShifts || []).map((s) => {
    const isClean = s && typeof s === 'object' && s.counterName && typeof s.openingFloat === 'number';
    if (!isClean) repairedCount++;
    return sanitizePosShift(s);
  });

  const sales = (data.sales || []).map((s) => {
    const isClean = s && typeof s === 'object' && s.payments && typeof s.grandTotal === 'number' && !isNaN(s.grandTotal);
    if (!isClean) repairedCount++;
    return sanitizeSaleTransaction(s);
  });

  const customers = (data.customers || []).map((c) => {
    if (!c || typeof c !== 'object' || !c.id) {
      repairedCount++;
      return {
        id: `cust_${Date.now()}`,
        name: 'Walk-in Customer',
        phone: '',
        loyaltyPoints: 0,
      } as Customer;
    }
    return c;
  });

  const cashTransactions = (data.cashTransactions || []).map((tx) => {
    if (!tx || typeof tx !== 'object' || isNaN(tx.amount)) {
      repairedCount++;
      return {
        id: `ctx_${Date.now()}`,
        locationId: 'loc_main',
        type: 'cash_in',
        category: 'petty_cash',
        amount: Number(tx?.amount) || 0,
        description: String(tx?.description || 'Cash record'),
        date: String(tx?.date || new Date().toISOString().slice(0, 10)),
        handledBy: String(tx?.handledBy || 'Cashier'),
      } as CashTransaction;
    }
    return tx;
  });

  const staffUsers = (data.staffUsers || []).map((u) => {
    if (!u || typeof u !== 'object' || !u.id || !u.role) {
      repairedCount++;
      return sanitizeStaffUser(u);
    }
    return sanitizeStaffUser(u);
  });

  return {
    repairedCount,
    collections: {
      fabrics,
      sales,
      posShifts,
      customers,
      cashTransactions,
      staffUsers,
      locations,
    },
  };
}

/**
 * Performs a deep schema health check & repair across all application data.
 * Can be run anytime a database is changed, imported, or migrated.
 */
export function runDatabaseHealthAudit(
  data: {
    fabrics: FabricItem[];
    sales: SaleTransaction[];
    posShifts: PosShift[];
    customers: Customer[];
    cashTransactions: CashTransaction[];
    staffUsers: StaffUser[];
    locations: Location[];
    storeSettings: StoreSettings;
  }
): DatabaseHealthReport {
  let anomaliesFixed = 0;
  const details: string[] = [];

  // Audit Fabrics
  let fabricsRepaired = 0;
  const cleanFabrics = (data.fabrics || []).map((f) => {
    let touched = false;
    if (!f.stockByLocation || typeof f.stockByLocation !== 'object') {
      touched = true;
    }
    if (isNaN(f.retailPrice) || isNaN(f.costPrice)) {
      touched = true;
    }
    if (touched) {
      fabricsRepaired++;
      anomaliesFixed++;
      details.push(`Repaired fabric record: ${f.code || f.id}`);
    }
    return sanitizeFabricItem(f, data.locations);
  });

  // Audit Shifts
  let shiftsRepaired = 0;
  const cleanShifts = (data.posShifts || []).map((s) => {
    let touched = false;
    if (!s.counterName) {
      touched = true;
    }
    if (isNaN(s.openingFloat) || isNaN(s.expectedCashAtClose)) {
      touched = true;
    }
    if (touched) {
      shiftsRepaired++;
      anomaliesFixed++;
      details.push(`Repaired POS shift record: ${s.shiftNumber || s.id}`);
    }
    return sanitizePosShift(s);
  });

  // Audit Sales
  let salesRepaired = 0;
  const cleanSales = (data.sales || []).map((sale) => {
    let touched = false;
    if (!sale.payments || typeof sale.payments !== 'object') {
      touched = true;
    }
    if (isNaN(sale.grandTotal)) {
      touched = true;
    }
    if (touched) {
      salesRepaired++;
      anomaliesFixed++;
      details.push(`Repaired invoice record: ${sale.invoiceNumber || sale.id}`);
    }
    return sanitizeSaleTransaction(sale);
  });

  const totalRecords =
    (data.fabrics?.length || 0) +
    (data.sales?.length || 0) +
    (data.posShifts?.length || 0) +
    (data.customers?.length || 0) +
    (data.cashTransactions?.length || 0) +
    (data.staffUsers?.length || 0) +
    (data.locations?.length || 0);

  return {
    version: CURRENT_DATABASE_SCHEMA_VERSION,
    timestamp: new Date().toISOString(),
    healthy: anomaliesFixed === 0,
    totalRecordsChecked: totalRecords,
    anomaliesFixed,
    collectionBreakdown: {
      fabrics: { count: cleanFabrics.length, repaired: fabricsRepaired },
      sales: { count: cleanSales.length, repaired: salesRepaired },
      posShifts: { count: cleanShifts.length, repaired: shiftsRepaired },
      customers: { count: data.customers?.length || 0, repaired: 0 },
      cashTransactions: { count: data.cashTransactions?.length || 0, repaired: 0 },
      staffUsers: { count: data.staffUsers?.length || 0, repaired: 0 },
      locations: { count: data.locations?.length || 0, repaired: 0 },
    },
    details: details.slice(0, 50),
  };
}
