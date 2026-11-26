import {
  ActiveTab,
  BarcodePriceVariant,
  FabricItem,
  GoodsReceivedNote,
  InwardPurchaseOrder,
  Location,
  ProductVariant,
  PurchaseOrder,
  ReturnExchangeRecord,
  ReturnVoucher,
  SaleTransaction,
  SupplierTransaction,
  VendorReturn,
} from '../types';

const PLACEHOLDER_CODES = new Set([
  '',
  '-',
  '--',
  '---',
  '0',
  '00',
  '000',
  '0000',
  'sku',
  'sku-000',
  '0000000000',
  'n/a',
  'na',
  'n.a',
  'not applicable',
  'none',
  'nil',
  'no',
  'null',
  'undefined',
  'tbd',
  'unknown',
  'default',
  'temp',
]);

/**
 * Parses numeric values from CSV / user strings cleanly, stripping thousands commas,
 * currency symbols, and whitespace (e.g. "1,250.50" -> 1250.5, "Rs 1,200" -> 1200).
 */
export function parseCsvNumber(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  if (raw === null || raw === undefined) return NaN;
  const trimmed = String(raw).trim();
  if (!trimmed) return NaN;
  // Remove commas used as thousands separators and strip leading/trailing currency tokens
  const withoutCommas = trimmed.replace(/,/g, '');
  const numericMatch = withoutCommas.match(/-?\d+(?:\.\d+)?/);
  if (!numericMatch) return NaN;
  const parsed = Number(numericMatch[0]);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function isValidCalendarYmd(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(year, month - 1, day);
  return dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day;
}

/**
 * Normalizes product MFD / EXP date inputs (YYYY-MM-DD, YYYY/MM/DD, DD/MM/YYYY, DD-MM-YYYY)
 * to strict ISO calendar string YYYY-MM-DD, or returns undefined if blank/invalid.
 */
export function normalizeProductDateInput(raw: string | null | undefined): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed) return undefined;

  const isoPrefix = trimmed.slice(0, 10);
  const ymd = isoPrefix.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const d = Number(ymd[3]);
    if (isValidCalendarYmd(y, m, d)) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return undefined;
  }

  const dmy = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (isValidCalendarYmd(y, m, d)) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    return undefined;
  }

  return undefined;
}

export type ProductExpiryState = 'none' | 'fresh' | 'expiring_soon' | 'expired';

export interface ProductExpiryStatusInfo {
  status: ProductExpiryState;
  daysRemaining: number | null;
  normalizedExpiry?: string;
}

/**
 * Evaluates a product's shelf-life / expiry status relative to a reference date and lookahead window.
 */
export function getProductExpiryStatus(
  expiryDate?: string | null,
  lookaheadDays: number = 30,
  referenceDate: Date = new Date()
): ProductExpiryStatusInfo {
  const normalized = normalizeProductDateInput(expiryDate);
  if (!normalized) {
    return { status: 'none', daysRemaining: null };
  }
  const [y, m, d] = normalized.split('-').map(Number);
  const expMidnight = new Date(y, m - 1, d);
  const todayMidnight = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const daysRemaining = Math.round(
    (expMidnight.getTime() - todayMidnight.getTime()) / (24 * 60 * 60 * 1000)
  );
  const safeLookahead = Math.max(1, Number(lookaheadDays) || 30);

  if (daysRemaining <= 0) {
    return { status: 'expired', daysRemaining, normalizedExpiry: normalized };
  }
  if (daysRemaining <= safeLookahead) {
    return { status: 'expiring_soon', daysRemaining, normalizedExpiry: normalized };
  }
  return { status: 'fresh', daysRemaining, normalizedExpiry: normalized };
}

/**
 * Returns sanitized non-negative finite branch stock for a single location.
 */
export function getFabricBranchStock(fabric: FabricItem | null | undefined, locationId: string): number {
  if (!fabric || !fabric.stockByLocation || !locationId) return 0;
  const num = Number(fabric.stockByLocation[locationId]);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return parseFloat(num.toFixed(2));
}

/**
 * Sums total stock across active system locations (or all stockByLocation entries when locations omitted).
 * Guarantees row totals, KPI cards, and table footer branch sums match 100%.
 */
export function getFabricTotalStock(
  fabric: FabricItem | null | undefined,
  locations?: Location[]
): number {
  if (!fabric || !fabric.stockByLocation || typeof fabric.stockByLocation !== 'object') {
    return 0;
  }
  if (locations && locations.length > 0) {
    const activeSum = locations.reduce((sum, loc) => {
      const val = Number(fabric.stockByLocation[loc.id]);
      return sum + (Number.isFinite(val) && val > 0 ? val : 0);
    }, 0);
    // Include any positive legacy/unmapped location keys only if they aren't duplicates of active IDs
    const activeIds = new Set(locations.map((l) => l.id));
    const extraSum = Object.entries(fabric.stockByLocation).reduce((sum, [locId, rawVal]) => {
      if (activeIds.has(locId)) return sum;
      const val = Number(rawVal);
      return sum + (Number.isFinite(val) && val > 0 ? val : 0);
    }, 0);
    return parseFloat((activeSum + extraSum).toFixed(2));
  }

  const total = Object.values(fabric.stockByLocation).reduce((sum, rawVal) => {
    const val = Number(rawVal);
    return sum + (Number.isFinite(val) && val > 0 ? val : 0);
  }, 0);
  return parseFloat(total.toFixed(2));
}

function normalizeToken(val: string | undefined | null): string {
  return String(val || '').trim().toLowerCase();
}

function isUsableCodeToken(token: string): boolean {
  return token.length >= 2 && !PLACEHOLDER_CODES.has(token) && !/^[-_0.\s]+$/.test(token);
}

/**
 * Strictly checks whether a transaction line item belongs to a specific FabricItem.
 * Critical rule:
 * - If candidate has a non-empty fabricId (`itemId`), it MUST equal `fabric.id` directly.
 *   We NEVER fall back to code/barcode matching when two distinct IDs differ!
 * - Only when `fabricId` is absent do we match by non-empty non-placeholder code or barcode.
 */
export function matchesProductIdentity(
  fabric: Pick<FabricItem, 'id' | 'code' | 'barcode'>,
  candidate: {
    fabricId?: string | null;
    fabricCode?: string | null;
    fabricSku?: string | null;
    barcode?: string | null;
  }
): boolean {
  const fabId = String(fabric.id || '').trim();
  const candId = String(candidate.fabricId || '').trim();

  if (candId.length > 0 && fabId.length > 0) {
    return candId === fabId;
  }

  const fabCode = normalizeToken(fabric.code);
  const fabBarcode = normalizeToken(fabric.barcode);
  const candCode = normalizeToken(candidate.fabricCode || candidate.fabricSku);
  const candBarcode = normalizeToken(candidate.barcode);

  if (isUsableCodeToken(fabCode) && isUsableCodeToken(candCode) && candCode === fabCode) {
    return true;
  }
  if (isUsableCodeToken(fabBarcode) && isUsableCodeToken(candBarcode) && candBarcode === fabBarcode) {
    return true;
  }
  if (isUsableCodeToken(fabBarcode) && isUsableCodeToken(candCode) && candCode === fabBarcode) {
    return true;
  }
  return false;
}

/**
 * Strictly checks whether an Inward Purchase Order item belongs to a specific FabricItem.
 * NEVER matches by color (which previously caused all Red / Natural products to bleed across items).
 */
export function matchesPurchaseOrderItem(
  fabric: Pick<FabricItem, 'id' | 'code' | 'name' | 'barcode'>,
  poItem: {
    fabricId?: string | null;
    fabricIdTarget?: string | null;
    fabricCode?: string | null;
    barcode?: string | null;
    fabricName?: string | null;
  }
): boolean {
  const candId = String(poItem.fabricId || poItem.fabricIdTarget || '').trim();
  const fabId = String(fabric.id || '').trim();
  if (candId.length > 0 && fabId.length > 0) {
    return candId === fabId;
  }

  const fabCode = normalizeToken(fabric.code);
  const candCode = normalizeToken(poItem.fabricCode);
  if (isUsableCodeToken(fabCode) && isUsableCodeToken(candCode)) {
    return candCode === fabCode;
  }

  const fabBarcode = normalizeToken(fabric.barcode);
  const candBarcode = normalizeToken(poItem.barcode);
  if (isUsableCodeToken(fabBarcode) && isUsableCodeToken(candBarcode) && candBarcode === fabBarcode) {
    return true;
  }

  const fabName = normalizeToken(fabric.name);
  const candName = normalizeToken(poItem.fabricName);
  return fabName.length > 0 && candName.length > 0 && candName === fabName;
}

export interface ProductAuditSaleRow {
  saleId: string;
  invoiceNumber: string;
  date: string;
  customerName: string;
  quantity: number;
  unitPrice: number;
  total: number;
  cashier: string;
}

export interface ProductAuditCustomerReturnRow {
  returnId: string;
  returnNumber: string;
  originalInvoiceNumber: string;
  date: string;
  customerName: string;
  processedBy?: string;
  branchName?: string;
  returnType?: string;
  returnVoucherNumber?: string;
  quantity: number;
  refundAmount: number;
}

export interface ProductAuditVendorReturnRow {
  rtvId: string;
  returnNumber: string;
  debitNoteNumber: string;
  date: string;
  supplierName: string;
  quantity: number;
  reason: string;
  totalDebit: number;
}

export interface ProductAuditInwardPoRow {
  poNumber: string;
  date: string;
  supplierName: string;
  orderedQty: number;
  receivedQty: number;
  costRate: number;
  sourceType?: 'Purchase Bill' | 'GRN' | 'Inward PO' | 'Purchase Order';
}

export interface ProductAuditMetrics {
  fabricSales: ProductAuditSaleRow[];
  totalSoldQty: number;
  totalSalesRevenue: number;
  fabricCustomerReturns: ProductAuditCustomerReturnRow[];
  totalCustomerReturnedQty: number;
  fabricVendorReturns: ProductAuditVendorReturnRow[];
  totalVendorReturnedQty: number;
  totalReturnedQty: number;
  fabricInwardPOs: ProductAuditInwardPoRow[];
  currentTotalStock: number;
  totalCameQty: number;
  purchaseBillArrivedQty: number;
}

/**
 * Computes completely isolated, return-aware product audit lifecycle metrics for a single FabricItem.
 */
export function computeProductAuditMetrics(params: {
  fabric: FabricItem | null | undefined;
  sales: SaleTransaction[];
  returns: ReturnExchangeRecord[];
  vendorReturns: VendorReturn[];
  inwardPurchaseOrders: InwardPurchaseOrder[];
  goodsReceivedNotes?: GoodsReceivedNote[];
  purchaseOrders?: PurchaseOrder[];
  supplierTransactions?: SupplierTransaction[];
  returnVouchers?: ReturnVoucher[];
  locations?: Location[];
}): ProductAuditMetrics {
  const {
    fabric,
    sales,
    returns,
    vendorReturns,
    inwardPurchaseOrders,
    goodsReceivedNotes = [],
    purchaseOrders = [],
    supplierTransactions = [],
    returnVouchers = [],
    locations = [],
  } = params;

  if (!fabric) {
    return {
      fabricSales: [],
      totalSoldQty: 0,
      totalSalesRevenue: 0,
      fabricCustomerReturns: [],
      totalCustomerReturnedQty: 0,
      fabricVendorReturns: [],
      totalVendorReturnedQty: 0,
      totalReturnedQty: 0,
      fabricInwardPOs: [],
      currentTotalStock: 0,
      totalCameQty: 0,
      purchaseBillArrivedQty: 0,
    };
  }

  const locNameMap = new Map((locations || []).map((l) => [l.id, l.name]));
  const fabricSales: ProductAuditSaleRow[] = [];
  const fabricCustomerReturns: ProductAuditCustomerReturnRow[] = [];

  (sales || []).forEach((sale) => {
    if (sale.status === 'voided') return;
    sale.items?.forEach((item) => {
      if (!item) return;
      const matches = matchesProductIdentity(fabric, {
        fabricId: item.fabric?.id || (item as any).fabricId,
        fabricCode: item.fabric?.code || (item as any).fabricCode,
        barcode: item.fabric?.barcode || (item as any).barcode,
      });
      if (!matches) return;

      const qty = Math.abs(Number(item.quantity || 0));
      const price = Number(item.unitPrice || 0);

      if (item.isReturn) {
        if (item.isReturnVoucherRedemption) return;
        fabricCustomerReturns.push({
          returnId: `${sale.id}_posret`,
          returnNumber: sale.invoiceNumber || 'EXCH',
          originalInvoiceNumber: item.returnSourceInvoice || sale.returnedInvoiceRef || sale.invoiceNumber || 'POS',
          date: sale.date || 'N/A',
          customerName: sale.customerName || 'Walk-in Customer',
          processedBy: sale.cashierName || 'Cashier',
          branchName: locNameMap.get(sale.locationId) || 'Branch',
          returnType: 'POS Receipt Deduction',
          quantity: qty,
          refundAmount: parseFloat((qty * price).toFixed(2)),
        });
      } else {
        fabricSales.push({
          saleId: sale.id,
          invoiceNumber: sale.invoiceNumber || 'INV',
          date: sale.date || 'N/A',
          customerName: sale.customerName || 'Walk-in Customer',
          quantity: qty,
          unitPrice: price,
          total: parseFloat((qty * price).toFixed(2)),
          cashier: sale.cashierName || 'Cashier',
        });
      }
    });
  });

  fabricSales.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const seenReturnIds = new Set<string>();
  const seenVoucherIds = new Set<string>();
  (returns || []).forEach((ret) => {
    seenReturnIds.add(ret.id);
    if (ret.returnVoucherId) seenVoucherIds.add(ret.returnVoucherId);
    ret.returnedItems?.forEach((item) => {
      if (!item) return;
      const matches = matchesProductIdentity(fabric, {
        fabricId: item.fabricId,
        fabricCode: item.fabricCode,
      });
      if (!matches) return;

      const retLocName =
        ret.restockedLocationName ||
        (ret.locationId ? locNameMap.get(ret.locationId) : undefined) ||
        'Branch';

      fabricCustomerReturns.push({
        returnId: ret.id,
        returnNumber: ret.returnVoucherNumber || ret.returnNumber || 'RET',
        originalInvoiceNumber: ret.originalInvoiceNumber || 'INV',
        date: ret.date || 'N/A',
        customerName: ret.customerName || 'Customer',
        processedBy: ret.processedBy || 'Staff',
        branchName: retLocName,
        returnType:
          ret.type === 'deferred_voucher'
            ? 'Return Voucher'
            : ret.type === 'exchange'
            ? 'Exchange'
            : ret.isManualReturn
            ? 'Manual Refund'
            : 'Cash/Credit Refund',
        returnVoucherNumber: ret.returnVoucherNumber,
        quantity: Math.abs(Number(item.quantity || 0)),
        refundAmount: Number(item.refundAmount || 0),
      });
    });
  });

  // Include any orphan ReturnVouchers whose ReturnExchangeRecord is absent
  (returnVouchers || []).forEach((rv) => {
    if (!rv || rv.status === 'voided') return;
    if (seenVoucherIds.has(rv.id)) return;
    if (rv.returnRecordId && seenReturnIds.has(rv.returnRecordId)) return;
    (rv.returnedItems || []).forEach((item) => {
      if (!item) return;
      const matches = matchesProductIdentity(fabric, {
        fabricId: item.fabricId,
        fabricCode: item.fabricCode,
      });
      if (!matches) return;
      fabricCustomerReturns.push({
        returnId: rv.id,
        returnNumber: rv.voucherNumber,
        originalInvoiceNumber: rv.originalInvoiceNumber || 'MANUAL',
        date: rv.issuedDate || rv.issuedAt || 'N/A',
        customerName: rv.customerName || 'Customer',
        processedBy: rv.issuedBy || 'Cashier',
        branchName: rv.originLocationName || locNameMap.get(rv.originLocationId) || 'Branch',
        returnType: 'Return Voucher',
        returnVoucherNumber: rv.voucherNumber,
        quantity: Math.abs(Number(item.quantity || 0)),
        refundAmount: Number(item.refundSubtotal || 0),
      });
    });
  });

  const fabricVendorReturns: ProductAuditVendorReturnRow[] = [];
  (vendorReturns || []).forEach((vr) => {
    vr.items?.forEach((item) => {
      if (!item) return;
      const matches = matchesProductIdentity(fabric, {
        fabricId: item.fabricId,
        fabricCode: item.fabricCode,
        fabricSku: item.fabricSku,
      });
      if (!matches) return;

      fabricVendorReturns.push({
        rtvId: vr.id,
        returnNumber: vr.returnNumber || 'RTV',
        debitNoteNumber: vr.debitNoteNumber || 'DN',
        date: vr.date || 'N/A',
        supplierName: vr.supplierName || 'Supplier',
        quantity: Math.abs(Number(item.metersOrUnits || 0)),
        reason: item.returnReason || 'Return',
        totalDebit: Number(item.totalDebitAmount || 0),
      });
    });
  });

  const fabricInwardPOs: ProductAuditInwardPoRow[] = [];
  const countedGrnPoIds = new Set<string>();
  const countedBillRefs = new Set<string>();

  // 1. Purchase bills from supplierTransactions
  (supplierTransactions || []).forEach((tx) => {
    if (!tx || tx.type !== 'purchase_bill' || !Array.isArray(tx.lineItems)) return;
    tx.lineItems.forEach((li) => {
      if (
        matchesProductIdentity(fabric, {
          fabricId: li.fabricId,
          fabricCode: li.fabricCode,
          barcode: li.barcode,
        })
      ) {
        if (tx.referenceNumber) countedBillRefs.add(String(tx.referenceNumber).trim().toUpperCase());
        fabricInwardPOs.push({
          poNumber: tx.referenceNumber || tx.id,
          date: tx.date || 'N/A',
          supplierName: tx.supplierName || 'Supplier',
          orderedQty: Number(li.quantity || 0),
          receivedQty: Number(li.quantity || 0),
          costRate: Number(li.unitCost || fabric.costPrice || 0),
          sourceType: 'Purchase Bill',
        });
      }
    });
  });

  // 2. Goods Received Notes (GRNs)
  (goodsReceivedNotes || []).forEach((grn) => {
    grn.items?.forEach((gi) => {
      if (matchesPurchaseOrderItem(fabric, gi)) {
        if (grn.purchaseOrderId) countedGrnPoIds.add(grn.purchaseOrderId);
        if (grn.poNumber) countedGrnPoIds.add(String(grn.poNumber).trim().toUpperCase());
        const invRef = String(grn.supplierInvoiceNumber || grn.vendorInvoiceNumber || '').trim().toUpperCase();
        if (invRef && countedBillRefs.has(invRef)) return;
        const recv = Number(gi.acceptedQuantity ?? gi.acceptedMeters ?? gi.receivedQuantity ?? gi.actualMetersReceived ?? 0);
        if (recv > 0) {
          fabricInwardPOs.push({
            poNumber: grn.grnNumber || grn.id,
            date: grn.receivedDate || grn.date || 'N/A',
            supplierName: grn.supplierName || 'Supplier',
            orderedQty: Number(gi.orderedQuantity ?? gi.billedMeters ?? recv),
            receivedQty: recv,
            costRate: Number(gi.unitCostPrice ?? gi.unitCostRate ?? fabric.costPrice ?? 0),
            sourceType: 'GRN',
          });
        }
      }
    });
  });

  // 3. Inward Purchase Orders (not already covered by GRN)
  (inwardPurchaseOrders || []).forEach((po) => {
    if (countedGrnPoIds.has(po.id) || (po.poNumber && countedGrnPoIds.has(String(po.poNumber).trim().toUpperCase()))) {
      return;
    }
    po.items?.forEach((it) => {
      if (!it) return;
      if (matchesPurchaseOrderItem(fabric, it)) {
        fabricInwardPOs.push({
          poNumber: po.poNumber || 'PO',
          date: po.date || 'N/A',
          supplierName: po.supplierName || 'Supplier',
          orderedQty: Number(it.orderedMeters || 0),
          receivedQty: Number(it.receivedMeters || it.orderedMeters || 0),
          costRate: Number(it.unitCostRate || 0),
          sourceType: 'Inward PO',
        });
      }
    });
  });

  // 4. Standard Purchase Orders (received_partial / received_full, not already covered by GRN)
  (purchaseOrders || []).forEach((po) => {
    if (po.status !== 'received_partial' && po.status !== 'received_full') return;
    if (countedGrnPoIds.has(po.id) || (po.poNumber && countedGrnPoIds.has(String(po.poNumber).trim().toUpperCase()))) {
      return;
    }
    po.items?.forEach((it) => {
      if (matchesPurchaseOrderItem(fabric, it)) {
        fabricInwardPOs.push({
          poNumber: po.poNumber || 'PO',
          date: po.orderDate || 'N/A',
          supplierName: po.supplierName || 'Supplier',
          orderedQty: Number(it.orderedQuantity || 0),
          receivedQty: Number(it.receivedQuantity || it.orderedQuantity || 0),
          costRate: Number(it.unitCostPrice || 0),
          sourceType: 'Purchase Order',
        });
      }
    });
  });

  const totalSoldQty = parseFloat(fabricSales.reduce((acc, s) => acc + s.quantity, 0).toFixed(2));
  const totalSalesRevenue = parseFloat(fabricSales.reduce((acc, s) => acc + s.total, 0).toFixed(2));
  const totalCustomerReturnedQty = parseFloat(
    fabricCustomerReturns.reduce((acc, r) => acc + r.quantity, 0).toFixed(2)
  );
  const totalVendorReturnedQty = parseFloat(
    fabricVendorReturns.reduce((acc, vr) => acc + vr.quantity, 0).toFixed(2)
  );
  const totalReturnedQty = parseFloat((totalCustomerReturnedQty + totalVendorReturnedQty).toFixed(2));

  const currentTotalStock = getFabricTotalStock(fabric, locations);
  const netMovedOut = totalSoldQty - totalCustomerReturnedQty + totalVendorReturnedQty;
  const purchaseBillArrivedQty = parseFloat(
    fabricInwardPOs.reduce((acc, r) => acc + Number(r.receivedQty || 0), 0).toFixed(2)
  );
  const totalCameQty = parseFloat(
    Math.max(currentTotalStock, currentTotalStock + netMovedOut, purchaseBillArrivedQty).toFixed(2)
  );

  return {
    fabricSales,
    totalSoldQty,
    totalSalesRevenue,
    fabricCustomerReturns,
    totalCustomerReturnedQty,
    fabricVendorReturns,
    totalVendorReturnedQty,
    totalReturnedQty,
    fabricInwardPOs,
    currentTotalStock,
    totalCameQty,
    purchaseBillArrivedQty,
  };
}

/**
 * Non-destructively merges remote Firestore fabrics with local IndexedDB / memory fabrics.
 * Returns the combined array plus `missingInRemote` so any local fabrics that failed earlier
 * cloud sync (e.g., >500 batch error or offline import) can be automatically pushed to Firestore.
 */
export function mergeAndDedupeFabrics(
  remoteFabrics: FabricItem[],
  localFabrics: FabricItem[],
  excludedIds?: ReadonlySet<string>
): { merged: FabricItem[]; missingInRemote: FabricItem[] } {
  const mergedMap = new Map<string, FabricItem>();
  const remoteIds = new Set<string>();

  (remoteFabrics || []).forEach((rf) => {
    if (!rf || !rf.id) return;
    if (excludedIds && excludedIds.has(rf.id)) return;
    mergedMap.set(rf.id, rf);
    remoteIds.add(rf.id);
  });

  const missingInRemote: FabricItem[] = [];
  (localFabrics || []).forEach((lf) => {
    if (!lf || !lf.id) return;
    if (excludedIds && excludedIds.has(lf.id)) return;
    if (!mergedMap.has(lf.id)) {
      mergedMap.set(lf.id, lf);
    }
    if (!remoteIds.has(lf.id)) {
      missingInRemote.push(lf);
    }
  });

  return {
    merged: Array.from(mergedMap.values()),
    missingInRemote,
  };
}

/**
 * Returns sanitized branch stock for a single color/size variant at a location.
 */
export function getVariantBranchStock(variant: ProductVariant | null | undefined, locationId: string): number {
  if (!variant || !variant.stockByLocation || !locationId) return 0;
  const num = Number(variant.stockByLocation[locationId]);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return parseFloat(num.toFixed(2));
}

/**
 * Recomputes stockByLocation from an array of color/size variants (optionally seeding 0 for all locations)
 * OR recomputes a FabricItem's parent stockByLocation when passed a FabricItem.
 */
export function recomputeFabricStockFromVariants(fabric: FabricItem): FabricItem;
export function recomputeFabricStockFromVariants(
  variants: ProductVariant[],
  locations?: Location[]
): Record<string, number>;
export function recomputeFabricStockFromVariants(
  fabricOrVariants: FabricItem | ProductVariant[],
  locations?: Location[]
): FabricItem | Record<string, number> {
  if (Array.isArray(fabricOrVariants)) {
    const rolledStock: Record<string, number> = {};
    (locations || []).forEach((loc) => {
      if (loc?.id) rolledStock[loc.id] = 0;
    });
    fabricOrVariants.forEach((v) => {
      if (!v || !v.stockByLocation) return;
      Object.entries(v.stockByLocation).forEach(([locId, qty]) => {
        const val = Number(qty);
        if (Number.isFinite(val) && val > 0) {
          rolledStock[locId] = parseFloat(((rolledStock[locId] || 0) + val).toFixed(2));
        } else if (rolledStock[locId] === undefined) {
          rolledStock[locId] = 0;
        }
      });
    });
    return rolledStock;
  }

  const fabric = fabricOrVariants;
  if (!fabric.allowSingleBarcodeMultiVariant || !Array.isArray(fabric.variants) || fabric.variants.length === 0) {
    return fabric;
  }
  const rolledStock = recomputeFabricStockFromVariants(fabric.variants, locations);

  // Preserve location keys existing on parent even if zero
  Object.keys(fabric.stockByLocation || {}).forEach((locId) => {
    if (rolledStock[locId] === undefined) {
      rolledStock[locId] = 0;
    }
  });

  return {
    ...fabric,
    stockByLocation: rolledStock,
  };
}

/**
 * Applies a stock delta (+restock or -deduct) to a specific variant (or parent stock when no variantId).
 * Automatically recomputes parent stockByLocation when variants are present.
 */
export function applyVariantStockDelta(
  fabric: FabricItem,
  variantId: string | undefined,
  locationId: string,
  delta: number
): FabricItem {
  if (
    variantId &&
    fabric.allowSingleBarcodeMultiVariant &&
    Array.isArray(fabric.variants) &&
    fabric.variants.length > 0
  ) {
    const hasMatch = fabric.variants.some((v) => v.id === variantId);
    if (hasMatch) {
      const nextVariants = fabric.variants.map((v) => {
        if (v.id !== variantId) return v;
        const cur = Number(v.stockByLocation?.[locationId] || 0) || 0;
        const nextQty = Math.max(0, parseFloat((cur + delta).toFixed(2)));
        return {
          ...v,
          stockByLocation: {
            ...(v.stockByLocation || {}),
            [locationId]: nextQty,
          },
        };
      });
      return recomputeFabricStockFromVariants({
        ...fabric,
        variants: nextVariants,
      });
    }
  }

  const cur = Number(fabric.stockByLocation?.[locationId] || 0) || 0;
  const nextQty = Math.max(0, parseFloat((cur + delta).toFixed(2)));
  return {
    ...fabric,
    stockByLocation: {
      ...(fabric.stockByLocation || {}),
      [locationId]: nextQty,
    },
  };
}

/**
 * Restricts POS Web Offers product visibility strictly to the active branch's stocked products.
 * Only super_admin operating in Global All-Branches mode (`isGlobalLocation === true`) sees all products.
 */
export function filterWebOfferProductsForTerminal(params: {
  fabrics: FabricItem[];
  operationalLocationId: string;
  isGlobalLocation: boolean;
  userRole: string;
}): FabricItem[] {
  const { fabrics, operationalLocationId, isGlobalLocation, userRole } = params;
  const canSeeAllBranches = userRole === 'super_admin' && isGlobalLocation;
  if (canSeeAllBranches) {
    return fabrics;
  }
  return fabrics.filter((f) => getFabricBranchStock(f, operationalLocationId) > 0);
}

export interface PurchaseDocumentDestination {
  tab: ActiveTab;
  subTab?: string;
  filter?: string;
  billNumber?: string;
}

/**
 * Resolves the exact destination tab & sub-tab for a product's Purchase Bill / GRN / PO reference.
 * Prevents dead-end redirects to an empty Inward PO table when a document is actually a
 * Supplier Purchase Bill (Accounting/Vendors), a GRN, or a Wholesale Mill PO, and gracefully
 * falls back when the primary module is disabled for the current user.
 */
export function resolvePurchaseDocumentDestination(params: {
  docNumber: string;
  sourceTypeHint?: 'Purchase Bill' | 'GRN' | 'Inward PO' | 'Purchase Order';
  supplierName?: string;
  inwardPurchaseOrders?: InwardPurchaseOrder[];
  goodsReceivedNotes?: GoodsReceivedNote[];
  purchaseOrders?: PurchaseOrder[];
  supplierTransactions?: SupplierTransaction[];
  canAccess?: {
    purchaseOrders?: boolean;
    accounting?: boolean;
    vendors?: boolean;
    wholesale?: boolean;
  };
}): PurchaseDocumentDestination | null {
  const {
    docNumber,
    sourceTypeHint,
    supplierName,
    inwardPurchaseOrders = [],
    goodsReceivedNotes = [],
    purchaseOrders = [],
    supplierTransactions = [],
    canAccess = {
      purchaseOrders: true,
      accounting: true,
      vendors: true,
      wholesale: true,
    },
  } = params;

  const rawDoc = String(docNumber || '').trim();
  const normDoc = rawDoc.toUpperCase();
  const allowPO = canAccess.purchaseOrders !== false;
  const allowAccounting = canAccess.accounting !== false;
  const allowVendors = canAccess.vendors !== false;
  const allowWholesale = canAccess.wholesale !== false;

  const matchesGrn = goodsReceivedNotes.some(
    (g) =>
      g &&
      [g.grnNumber, g.vendorInvoiceNumber, g.supplierInvoiceNumber, g.id]
        .filter(Boolean)
        .some((v) => String(v).trim().toUpperCase() === normDoc)
  );

  const matchesInwardPo = inwardPurchaseOrders.some(
    (p) =>
      p &&
      [p.poNumber, p.id].filter(Boolean).some((v) => String(v).trim().toUpperCase() === normDoc)
  );

  const matchesWholesalePo = purchaseOrders.some(
    (p) =>
      p &&
      [p.poNumber, p.id].filter(Boolean).some((v) => String(v).trim().toUpperCase() === normDoc)
  );

  const matchesPurchaseBillTx = supplierTransactions.some(
    (t) =>
      t &&
      t.type === 'purchase_bill' &&
      [t.referenceNumber, t.id].filter(Boolean).some((v) => String(v).trim().toUpperCase() === normDoc)
  );

  const pickPurchaseBillDestination = (filterVal: string): PurchaseDocumentDestination | null => {
    if (allowAccounting) {
      return { tab: 'accounting', subTab: 'purchases', filter: filterVal, billNumber: rawDoc || undefined };
    }
    if (allowVendors) {
      return { tab: 'vendors', subTab: 'ledger', filter: filterVal, billNumber: rawDoc || undefined };
    }
    if (allowPO) {
      return { tab: 'purchase_orders', subTab: 'po', filter: filterVal, billNumber: rawDoc || undefined };
    }
    return null;
  };

  // 1. Explicit exact document matches take highest precedence
  if (matchesGrn || sourceTypeHint === 'GRN') {
    if (allowPO) {
      return { tab: 'purchase_orders', subTab: 'grn', filter: rawDoc, billNumber: rawDoc };
    }
    return pickPurchaseBillDestination(rawDoc || supplierName || '');
  }

  if (matchesInwardPo || sourceTypeHint === 'Inward PO') {
    if (allowPO) {
      return { tab: 'purchase_orders', subTab: 'po', filter: rawDoc, billNumber: rawDoc };
    }
    return pickPurchaseBillDestination(rawDoc || supplierName || '');
  }

  if (matchesWholesalePo || sourceTypeHint === 'Purchase Order') {
    if (allowWholesale) {
      return { tab: 'wholesale', subTab: 'supply_chain', filter: rawDoc, billNumber: rawDoc };
    }
    if (allowPO) {
      return { tab: 'purchase_orders', subTab: 'po', filter: rawDoc, billNumber: rawDoc };
    }
    return pickPurchaseBillDestination(rawDoc || supplierName || '');
  }

  if (matchesPurchaseBillTx || sourceTypeHint === 'Purchase Bill') {
    return pickPurchaseBillDestination(rawDoc || supplierName || '');
  }

  // 2. Prefix heuristics when no exact record was matched (e.g. PB-DIRECT, PB-MAN-..., GRN-...)
  if (normDoc.startsWith('GRN-')) {
    if (allowPO) {
      return { tab: 'purchase_orders', subTab: 'grn', filter: rawDoc, billNumber: rawDoc };
    }
  }

  if (normDoc.startsWith('IPO-')) {
    if (allowPO) {
      return { tab: 'purchase_orders', subTab: 'po', filter: rawDoc, billNumber: rawDoc };
    }
  }

  // Direct/manual/batch/supplier purchase bill references live in Accounting Purchases or Vendor Ledger
  if (
    normDoc === 'PB-DIRECT' ||
    normDoc.startsWith('PB-') ||
    normDoc.startsWith('BILL-') ||
    normDoc.startsWith('CSV-') ||
    Boolean(supplierName)
  ) {
    const searchToken =
      normDoc && normDoc !== 'PB-DIRECT' ? rawDoc : String(supplierName || rawDoc || '').trim();
    const dest = pickPurchaseBillDestination(searchToken);
    if (dest) return dest;
  }

  if (allowPO) {
    return { tab: 'purchase_orders', subTab: 'po', filter: rawDoc, billNumber: rawDoc };
  }
  return pickPurchaseBillDestination(rawDoc || supplierName || '');
}

/**
 * Returns ALL products matching an exact scanned barcode or SKU/product code (case-insensitive).
 * Supports multi-variety products sharing the same manufacturer/store barcode.
 */
export function findExactBarcodeOrCodeMatches(fabrics: FabricItem[], rawQuery: string): FabricItem[] {
  const query = String(rawQuery || '').trim().toLowerCase();
  if (!query || !Array.isArray(fabrics)) return [];

  const barcodeMatches: FabricItem[] = [];
  const codeMatches: FabricItem[] = [];
  const seenIds = new Set<string>();

  for (const fab of fabrics) {
    if (!fab || !fab.id) continue;
    const fabBarcode = String(fab.barcode || '').trim().toLowerCase();
    const fabCode = String(fab.code || '').trim().toLowerCase();
    if (fabBarcode && fabBarcode === query) {
      if (!seenIds.has(fab.id)) {
        seenIds.add(fab.id);
        barcodeMatches.push(fab);
      }
    } else if (fabCode && fabCode === query) {
      if (!seenIds.has(fab.id)) {
        seenIds.add(fab.id);
        codeMatches.push(fab);
      }
    }
  }

  return barcodeMatches.length > 0 ? [...barcodeMatches, ...codeMatches] : codeMatches;
}

/**
 * Returns true if selecting/scanning this product must open the POS Variant & Multi-Price picker modal
 * (has Color/Size variants, variant-level priceOptions, or item-level same-barcode price tiers).
 */
export function doesFabricRequireScanPicker(fabric: FabricItem | null | undefined): boolean {
  if (!fabric) return false;
  const hasColorSizeVariants = Boolean(
    fabric.allowSingleBarcodeMultiVariant && Array.isArray(fabric.variants) && fabric.variants.length > 0
  );
  const hasVariantPriceOptions = Boolean(
    Array.isArray(fabric.variants) &&
      fabric.variants.some((v) => Array.isArray(v.priceOptions) && v.priceOptions.length > 0)
  );
  const hasMultiPriceVariants = Boolean(
    fabric.allowSameBarcodeMultiPrice &&
      Array.isArray(fabric.barcodePriceVariants) &&
      fabric.barcodePriceVariants.length > 0
  );
  return hasColorSizeVariants || hasVariantPriceOptions || hasMultiPriceVariants;
}

/**
 * Serializes variant multi-price tiers into CSV-safe compact format:
 * Label=Retail~Wholesale~Cost^Label2=Retail~Wholesale~Cost
 */
export function serializeColorSizeVariantPriceOptions(options?: BarcodePriceVariant[]): string {
  if (!Array.isArray(options) || options.length === 0) return '';
  return options
    .filter((o) => o && (o.label || Number.isFinite(Number(o.retailPrice))))
    .map((o) => {
      const cleanLabel = String(o.label || 'Tier').replace(/[|;:=^~]/g, ' ').trim() || 'Tier';
      const retail = Number(o.retailPrice || 0).toFixed(2);
      const wholesale = Number(o.wholesalePrice ?? o.retailPrice ?? 0).toFixed(2);
      const cost = Number(o.costPrice || 0).toFixed(2);
      return `${cleanLabel}=${retail}~${wholesale}~${cost}`;
    })
    .join('^');
}

/**
 * Parses CSV 7th pipe field `Label=Retail~Wholesale~Cost^...` back into BarcodePriceVariant[].
 */
export function parseColorSizeVariantPriceOptions(raw: string | undefined | null): BarcodePriceVariant[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return [];
  const results: BarcodePriceVariant[] = [];
  trimmed
    .split('^')
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((token, idx) => {
      const eqIdx = token.indexOf('=');
      if (eqIdx < 0) return;
      const label = token.slice(0, eqIdx).trim() || `Tier ${idx + 1}`;
      const nums = token.slice(eqIdx + 1).split('~');
      const retailPrice = parseFloat(nums[0] || '');
      if (!Number.isFinite(retailPrice) || retailPrice < 0) return;
      const ws = nums[1] !== undefined ? parseFloat(nums[1]) : NaN;
      const cost = nums[2] !== undefined ? parseFloat(nums[2]) : NaN;
      results.push({
        id: `vp_${idx}_${Date.now().toString().slice(-4)}`,
        label,
        retailPrice: parseFloat(retailPrice.toFixed(2)),
        wholesalePrice: Number.isFinite(ws) && ws >= 0 ? parseFloat(ws.toFixed(2)) : undefined,
        costPrice: Number.isFinite(cost) && cost >= 0 ? parseFloat(cost.toFixed(2)) : undefined,
      });
    });
  return results;
}

export interface BarcodeProductGroup<T> {
  groupKey: string;
  barcode: string;
  normalizedBarcode: string;
  isSharedGroup: boolean;
  items: T[];
}

/**
 * Groups items (catalog products, Bulk CSV preview rows, etc.) that share the same non-empty barcode
 * into a single group while preserving original encounter order. Items without a barcode remain standalone.
 */
export function groupItemsBySharedBarcode<
  T extends { id?: string; rowNumber?: number; barcode?: string; name?: string }
>(items: T[]): BarcodeProductGroup<T>[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const groups: BarcodeProductGroup<T>[] = [];
  const byNormBarcode = new Map<string, BarcodeProductGroup<T>>();

  items.forEach((item, idx) => {
    const rawBarcode = String(item?.barcode || '').trim();
    const normBarcode = rawBarcode.toLowerCase();
    if (normBarcode) {
      const existing = byNormBarcode.get(normBarcode);
      if (existing) {
        existing.items.push(item);
        existing.isSharedGroup = existing.items.length > 1;
        return;
      }
      const created: BarcodeProductGroup<T> = {
        groupKey: `bc:${normBarcode}`,
        barcode: rawBarcode,
        normalizedBarcode: normBarcode,
        isSharedGroup: false,
        items: [item],
      };
      byNormBarcode.set(normBarcode, created);
      groups.push(created);
    } else {
      const fallbackId = item?.id || (item?.rowNumber != null ? `row_${item.rowNumber}` : `idx_${idx}`);
      groups.push({
        groupKey: `single:${fallbackId}`,
        barcode: '',
        normalizedBarcode: '',
        isSharedGroup: false,
        items: [item],
      });
    }
  });

  return groups;
}

/**
 * Computes total stock across locations for a single Color/Size ProductVariant.
 */
export function getVariantTotalStock(variant: ProductVariant, locations: Location[] = []): number {
  if (!variant || !variant.stockByLocation) return 0;
  if (locations.length > 0) {
    const knownIds = new Set(locations.map((l) => l.id));
    let sum = 0;
    Object.entries(variant.stockByLocation).forEach(([locId, qty]) => {
      if (knownIds.has(locId)) {
        sum += Math.max(0, Number(qty) || 0);
      }
    });
    return Number(sum.toFixed(2));
  }
  return Number(
    Object.values(variant.stockByLocation)
      .reduce((acc, q) => acc + Math.max(0, Number(q) || 0), 0)
      .toFixed(2)
  );
}

/**
 * Summarizes retail price spread across base item, variants, variant priceOptions, and barcodePriceVariants.
 */
export function getFabricPriceSummary(fabric: FabricItem): {
  minRetail: number;
  maxRetail: number;
  hasMultiplePrices: boolean;
  totalVariantCount: number;
  priceOptionCount: number;
} {
  const prices: number[] = [];
  const baseRet = Number(fabric.retailPrice || 0);
  if (baseRet > 0) prices.push(baseRet);

  const variants = Array.isArray(fabric.variants) ? fabric.variants : [];
  let optionCount = 0;

  variants.forEach((v) => {
    if (v.retailPrice != null && Number(v.retailPrice) > 0) {
      prices.push(Number(v.retailPrice));
    }
    if (Array.isArray(v.priceOptions)) {
      v.priceOptions.forEach((po) => {
        if (Number(po.retailPrice) > 0) {
          prices.push(Number(po.retailPrice));
          optionCount += 1;
        }
      });
    }
  });

  if (Array.isArray(fabric.barcodePriceVariants)) {
    fabric.barcodePriceVariants.forEach((bp) => {
      if (Number(bp.retailPrice) > 0) {
        prices.push(Number(bp.retailPrice));
        optionCount += 1;
      }
    });
  }

  if (prices.length === 0) {
    return {
      minRetail: 0,
      maxRetail: 0,
      hasMultiplePrices: false,
      totalVariantCount: variants.length,
      priceOptionCount: optionCount,
    };
  }

  const minRetail = Math.min(...prices);
  const maxRetail = Math.max(...prices);
  return {
    minRetail,
    maxRetail,
    hasMultiplePrices: maxRetail > minRetail + 0.001 || optionCount > 0,
    totalVariantCount: variants.length,
    priceOptionCount: optionCount,
  };
}




