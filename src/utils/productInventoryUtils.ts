import {
  FabricItem,
  InwardPurchaseOrder,
  Location,
  ProductVariant,
  ReturnExchangeRecord,
  SaleTransaction,
  VendorReturn,
} from '../types';

const PLACEHOLDER_CODES = new Set(['', 'sku-000', '0000000000', 'n/a', 'na', 'none', 'null', 'undefined']);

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
  return token.length > 0 && !PLACEHOLDER_CODES.has(token);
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
  fabric: Pick<FabricItem, 'id' | 'code' | 'name'>,
  poItem: {
    fabricId?: string | null;
    fabricCode?: string | null;
    fabricName?: string | null;
  }
): boolean {
  const candId = String(poItem.fabricId || '').trim();
  const fabId = String(fabric.id || '').trim();
  if (candId.length > 0 && fabId.length > 0) {
    return candId === fabId;
  }

  const fabCode = normalizeToken(fabric.code);
  const candCode = normalizeToken(poItem.fabricCode);
  if (isUsableCodeToken(fabCode) && isUsableCodeToken(candCode)) {
    return candCode === fabCode;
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
  locations?: Location[];
}): ProductAuditMetrics {
  const { fabric, sales, returns, vendorReturns, inwardPurchaseOrders, locations } = params;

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
    };
  }

  const fabricSales: ProductAuditSaleRow[] = [];
  const fabricCustomerReturns: ProductAuditCustomerReturnRow[] = [];

  (sales || []).forEach((sale) => {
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
        fabricCustomerReturns.push({
          returnId: `${sale.id}_posret`,
          returnNumber: sale.invoiceNumber || 'EXCH',
          originalInvoiceNumber: item.returnSourceInvoice || sale.returnedInvoiceRef || sale.invoiceNumber || 'POS',
          date: sale.date || 'N/A',
          customerName: sale.customerName || 'Walk-in Customer',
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

  (returns || []).forEach((ret) => {
    ret.returnedItems?.forEach((item) => {
      if (!item) return;
      const matches = matchesProductIdentity(fabric, {
        fabricId: item.fabricId,
        fabricCode: item.fabricCode,
      });
      if (!matches) return;

      fabricCustomerReturns.push({
        returnId: ret.id,
        returnNumber: ret.returnNumber || 'RET',
        originalInvoiceNumber: ret.originalInvoiceNumber || 'INV',
        date: ret.date || 'N/A',
        customerName: ret.customerName || 'Customer',
        quantity: Math.abs(Number(item.quantity || 0)),
        refundAmount: Number(item.refundAmount || 0),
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
  (inwardPurchaseOrders || []).forEach((po) => {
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
  const totalCameQty = parseFloat(Math.max(currentTotalStock, currentTotalStock + netMovedOut).toFixed(2));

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
  };
}

/**
 * Non-destructively merges remote Firestore fabrics with local IndexedDB / memory fabrics.
 * Returns the combined array plus `missingInRemote` so any local fabrics that failed earlier
 * cloud sync (e.g., >500 batch error or offline import) can be automatically pushed to Firestore.
 */
export function mergeAndDedupeFabrics(
  remoteFabrics: FabricItem[],
  localFabrics: FabricItem[]
): { merged: FabricItem[]; missingInRemote: FabricItem[] } {
  const mergedMap = new Map<string, FabricItem>();
  const remoteIds = new Set<string>();

  (remoteFabrics || []).forEach((rf) => {
    if (!rf || !rf.id) return;
    mergedMap.set(rf.id, rf);
    remoteIds.add(rf.id);
  });

  const missingInRemote: FabricItem[] = [];
  (localFabrics || []).forEach((lf) => {
    if (!lf || !lf.id) return;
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


