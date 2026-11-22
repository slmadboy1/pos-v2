import {
  CartItem,
  Location,
  ReturnExchangeRecord,
  ReturnVoucher,
  SaleTransaction,
} from '../types';
import { distributeAdditionalDiscount } from './discountUtils';
import { extractCleanBranchCode } from './invoiceNumberUtils';

export interface ReturnItemPricingBreakdown {
  originalUnitPrice: number;
  netUnitPrice: number;
  quantity: number;
  lineGross: number;
  itemDiscount: number;
  allocatedBillDiscount: number;
  allocatedLoyaltyDiscount: number;
  totalDiscountApplied: number;
  netLinePaid: number;
}

/**
 * Computes the exact net paid unit rate of a sold item after ALL discounts:
 * 1) Line-level fixed or percentage discount
 * 2) Invoice-level additional discount (allocated proportionally or persisted on the item)
 * 3) Loyalty points discount redeemed on the bill (allocated proportionally across sold items)
 */
export function computeSaleItemNetReturnPricing(
  sale: SaleTransaction,
  item: CartItem
): ReturnItemPricingBreakdown {
  const qty = Math.max(0.0001, Number(item.quantity || 1));
  const originalUnitPrice = Number(
    item.unitPrice ?? (item as any).price ?? item.fabric?.retailPrice ?? 0
  );
  const lineGross = Number((qty * originalUnitPrice).toFixed(2));

  if (item.isReturn) {
    return {
      originalUnitPrice,
      netUnitPrice: originalUnitPrice,
      quantity: qty,
      lineGross,
      itemDiscount: 0,
      allocatedBillDiscount: 0,
      allocatedLoyaltyDiscount: 0,
      totalDiscountApplied: 0,
      netLinePaid: lineGross,
    };
  }

  // 1. Item-level discount
  let itemDiscount = 0;
  if (item.discountType === 'fixed') {
    itemDiscount = Math.min(lineGross, Math.max(0, Number(item.discountAmount || 0)));
  } else {
    const pct = Math.min(100, Math.max(0, Number(item.discountPercent || 0)));
    itemDiscount = lineGross * (pct / 100);
  }
  itemDiscount = Number(itemDiscount.toFixed(2));

  // 2. Invoice-level additional discount
  let allocatedBillDiscount = Number(item.allocatedAdditionalDiscount || 0);
  const saleItems = Array.isArray(sale.items) ? sale.items : [];
  if (allocatedBillDiscount <= 0 && (sale.additionalDiscount?.amount || 0) > 0 && saleItems.length > 0) {
    const allocatedItems = distributeAdditionalDiscount(saleItems, sale.additionalDiscount || null);
    let matchedIdx = saleItems.indexOf(item);
    if (matchedIdx < 0) {
      matchedIdx = saleItems.findIndex(
        (si) =>
          si.fabric?.id === item.fabric?.id &&
          Number(si.unitPrice ?? (si as any).price ?? 0) === originalUnitPrice &&
          Number(si.quantity || 1) === qty &&
          Boolean(si.isReturn) === Boolean(item.isReturn)
      );
    }
    if (matchedIdx < 0) {
      matchedIdx = saleItems.findIndex(
        (si) => si.fabric?.id === item.fabric?.id && Boolean(si.isReturn) === Boolean(item.isReturn)
      );
    }
    if (matchedIdx >= 0 && allocatedItems[matchedIdx]) {
      allocatedBillDiscount = Number(allocatedItems[matchedIdx].allocatedAdditionalDiscount || 0);
    }
  }
  allocatedBillDiscount = Math.min(
    Math.max(0, lineGross - itemDiscount),
    Number(allocatedBillDiscount.toFixed(2))
  );

  const afterBillDiscount = Math.max(0, lineGross - itemDiscount - allocatedBillDiscount);

  // 3. Loyalty discount proportional allocation (if bill had loyaltyDiscount redeemed)
  let allocatedLoyaltyDiscount = 0;
  const totalLoyaltyDisc = Math.max(0, Number(sale.loyaltyDiscount || 0));
  if (totalLoyaltyDisc > 0 && saleItems.length > 0) {
    const allocatedAll =
      (sale.additionalDiscount?.amount || 0) > 0
        ? distributeAdditionalDiscount(saleItems, sale.additionalDiscount || null)
        : saleItems;
    const totalPostBillNet = allocatedAll.reduce((sum, si) => {
      if (si.isReturn) return sum;
      const g = Number(si.quantity || 1) * Number(si.unitPrice ?? (si as any).price ?? si.fabric?.retailPrice ?? 0);
      const d =
        si.discountType === 'fixed'
          ? Math.min(g, Math.max(0, Number(si.discountAmount || 0)))
          : g * (Math.min(100, Math.max(0, Number(si.discountPercent || 0))) / 100);
      const a = Number(si.allocatedAdditionalDiscount || 0);
      return sum + Math.max(0, g - d - a);
    }, 0);

    if (totalPostBillNet > 0) {
      allocatedLoyaltyDiscount = Math.min(
        afterBillDiscount,
        Number(((totalLoyaltyDisc * afterBillDiscount) / totalPostBillNet).toFixed(2))
      );
    }
  }

  const totalDiscountApplied = Number(
    Math.min(lineGross, itemDiscount + allocatedBillDiscount + allocatedLoyaltyDiscount).toFixed(2)
  );
  const netLinePaid = Number(Math.max(0, lineGross - totalDiscountApplied).toFixed(2));
  const netUnitPrice = Number((netLinePaid / qty).toFixed(2));

  return {
    originalUnitPrice,
    netUnitPrice,
    quantity: qty,
    lineGross,
    itemDiscount,
    allocatedBillDiscount,
    allocatedLoyaltyDiscount,
    totalDiscountApplied,
    netLinePaid,
  };
}

export interface ParsedBranchInvoice {
  valid: boolean;
  normalized: string;
  branchCode?: string;
  datePart?: string;
  serial?: string;
  matchedLocation?: Location;
  error?: string;
}

/**
 * Validates invoice number against the `branchcodeyymmddxxx` specification.
 * Example: MFS261110001 -> branchCode: MFS, datePart: 261110, serial: 001
 */
export function parseBranchInvoiceNumber(
  rawBillNumber: string,
  locations: Location[] = []
): ParsedBranchInvoice {
  const normalized = (rawBillNumber || '').trim().replace(/^#/, '').toUpperCase();
  if (!normalized) {
    return {
      valid: false,
      normalized: '',
      error: 'Please enter a bill number in format branchcodeyymmddxxx (e.g. MFS261110001).',
    };
  }

  const match = normalized.match(/^([A-Z]{2,10})(\d{2})(\d{2})(\d{2})(\d{3,})$/);
  if (!match) {
    return {
      valid: false,
      normalized,
      error: `Invalid bill number format "${normalized}". Expected branchcodeyymmddxxx (e.g. MFS261110001).`,
    };
  }

  const [, branchCode, yy, mm, dd, serial] = match;
  const monthNum = Number(mm);
  const dayNum = Number(dd);
  if (monthNum < 1 || monthNum > 12 || dayNum < 1 || dayNum > 31) {
    return {
      valid: false,
      normalized,
      error: `Invalid date segment (${yy}${mm}${dd}) in bill number "${normalized}".`,
    };
  }

  const matchedLocation = locations.find(
    (loc) => extractCleanBranchCode(loc).toUpperCase() === branchCode
  );

  return {
    valid: true,
    normalized,
    branchCode,
    datePart: `${yy}${mm}${dd}`,
    serial,
    matchedLocation,
  };
}

export interface ReturnHistoryReference {
  refNumber: string;
  date: string;
  branchName: string;
  quantity: number;
  typeLabel: string;
}

export interface SaleLineReturnStatus {
  itemIndex: number;
  isOriginalReturnLine: boolean;
  purchasedQty: number;
  alreadyReturnedQty: number;
  pendingInCartQty: number;
  remainingReturnableQty: number;
  effectiveRemainingQty: number;
  isFullyReturned: boolean;
  historyRefs: ReturnHistoryReference[];
}

export interface SaleReturnStatusSummary {
  saleId: string;
  invoiceNumber: string;
  lineStatuses: SaleLineReturnStatus[];
  totalPurchasedQty: number;
  totalAlreadyReturnedQty: number;
  totalRemainingReturnableQty: number;
  isBillFullyReturned: boolean;
  hasAnyReturn: boolean;
}

function normalizeInvoiceRef(inv?: string | null): string {
  return String(inv || '').trim().replace(/^#/, '').toUpperCase();
}

function normalizeToken(val?: string | null): string {
  return String(val || '').trim().toLowerCase();
}

interface ReturnedAllocationEvent {
  fabricId: string;
  fabricCode: string;
  fabricName: string;
  variantId?: string;
  quantity: number;
  refNumber: string;
  date: string;
  branchName: string;
  typeLabel: string;
}

function doesReturnEventMatchSaleLine(event: ReturnedAllocationEvent, line: CartItem): boolean {
  if (line.isReturn) return false;
  const lineFabId = String(line.fabric?.id || (line as any).fabricId || '').trim();
  const lineCode = normalizeToken(line.fabric?.code || (line as any).code);
  const lineName = normalizeToken(line.fabric?.name || (line as any).name);
  const evFabId = String(event.fabricId || '').trim();
  const evCode = normalizeToken(event.fabricCode);
  const evName = normalizeToken(event.fabricName);

  if (evFabId && lineFabId && evFabId !== lineFabId) {
    return false;
  }

  const productMatches =
    (evFabId && lineFabId && evFabId === lineFabId) ||
    (evCode && lineCode && evCode === lineCode) ||
    (!evFabId && !evCode && evName && lineName && evName === lineName);

  if (!productMatches) return false;

  // If both specify variantId, require variant match
  if (event.variantId && line.selectedVariantId) {
    return event.variantId === line.selectedVariantId;
  }
  return true;
}

/**
 * Computes line-by-line returnable quantities for any SaleTransaction across ALL branches,
 * aggregating:
 * 1) ReturnExchangeRecord[] (refunds, exchanges, credit adjustments, voucher returns)
 * 2) ReturnVoucher[] (deduplicated against linked ReturnExchangeRecord via returnVoucherId/returnRecordId, skipping voided)
 * 3) Inline POS return cart lines saved on subsequent SaleTransaction records (`isReturn === true` + `returnSourceInvoice`)
 * 4) Optional current unsaved POS cart return lines (`pendingCartItems`)
 */
export function computeSaleReturnStatus(params: {
  sale: SaleTransaction;
  allSales?: SaleTransaction[];
  returns?: ReturnExchangeRecord[];
  returnVouchers?: ReturnVoucher[];
  locations?: Location[];
  pendingCartItems?: CartItem[];
}): SaleReturnStatusSummary {
  const {
    sale,
    allSales = [],
    returns = [],
    returnVouchers = [],
    locations = [],
    pendingCartItems = [],
  } = params;

  const targetInv = normalizeInvoiceRef(sale.invoiceNumber);
  const resolveBranchName = (locId?: string, explicitName?: string): string => {
    if (explicitName) return explicitName;
    if (!locId) return 'Branch';
    return locations.find((l) => l.id === locId)?.name || locId;
  };

  const voidedVoucherIds = new Set(
    (returnVouchers || []).filter((v) => v.status === 'voided').map((v) => v.id)
  );
  const linkedVoucherIdsFromReturns = new Set<string>();
  const linkedReturnIdsFromReturns = new Set<string>();

  const events: ReturnedAllocationEvent[] = [];

  // 1. Collect from ReturnExchangeRecord[] across all branches
  (returns || []).forEach((r) => {
    if (!r || r.isManualReturn) return;
    if (r.returnVoucherId && voidedVoucherIds.has(r.returnVoucherId)) return;
    const sameId = Boolean(r.originalSaleId && sale.id && r.originalSaleId === sale.id);
    const sameInv = Boolean(targetInv && normalizeInvoiceRef(r.originalInvoiceNumber) === targetInv);
    if (!sameId && !sameInv) return;

    if (r.returnVoucherId) linkedVoucherIdsFromReturns.add(r.returnVoucherId);
    if (r.id) linkedReturnIdsFromReturns.add(r.id);

    const branchName = resolveBranchName(r.restockedLocationId || r.locationId, r.restockedLocationName);
    const typeLabel =
      r.type === 'deferred_voucher'
        ? `Voucher ${r.returnVoucherNumber || r.returnNumber}`
        : r.type === 'exchange'
        ? `Exchange ${r.returnNumber}`
        : r.type === 'credit_adjustment'
        ? `Credit Adj ${r.returnNumber}`
        : `Refund ${r.returnNumber}`;

    (r.returnedItems || []).forEach((ri) => {
      const qty = Math.max(0, Number(ri.quantity || 0));
      if (qty <= 0) return;
      events.push({
        fabricId: ri.fabricId || '',
        fabricCode: ri.fabricCode || '',
        fabricName: ri.fabricName || '',
        variantId: ri.variantId,
        quantity: qty,
        refNumber: r.returnVoucherNumber || r.returnNumber,
        date: r.date || '',
        branchName,
        typeLabel,
      });
    });
  });

  // 2. Collect from ReturnVoucher[] not already represented by a ReturnExchangeRecord
  (returnVouchers || []).forEach((v) => {
    if (!v || v.isManualReturn || v.status === 'voided') return;
    if (linkedVoucherIdsFromReturns.has(v.id)) return;
    if (v.returnRecordId && linkedReturnIdsFromReturns.has(v.returnRecordId)) return;
    const sameId = Boolean(v.originalSaleId && sale.id && v.originalSaleId === sale.id);
    const sameInv = Boolean(targetInv && normalizeInvoiceRef(v.originalInvoiceNumber) === targetInv);
    if (!sameId && !sameInv) return;

    const branchName = resolveBranchName(v.originLocationId, v.originLocationName);
    (v.returnedItems || []).forEach((ri) => {
      const qty = Math.max(0, Number(ri.quantity || 0));
      if (qty <= 0) return;
      events.push({
        fabricId: ri.fabricId || '',
        fabricCode: ri.fabricCode || '',
        fabricName: ri.fabricName || '',
        variantId: ri.variantId,
        quantity: qty,
        refNumber: v.voucherNumber,
        date: v.issuedDate || '',
        branchName,
        typeLabel: `Voucher ${v.voucherNumber}`,
      });
    });
  });

  // 3. Collect from completed POS sales carrying inline return lines referencing this invoice
  (allSales || []).forEach((s) => {
    if (!s || s.id === sale.id) return;
    const branchName = resolveBranchName(s.locationId);
    (s.items || []).forEach((it) => {
      if (!it || !it.isReturn) return;
      const srcInv = normalizeInvoiceRef(it.returnSourceInvoice || s.returnedInvoiceRef);
      if (!srcInv || !targetInv || srcInv !== targetInv) return;
      const qty = Math.max(0, Number(it.quantity || 0));
      if (qty <= 0) return;
      events.push({
        fabricId: it.fabric?.id || (it as any).fabricId || '',
        fabricCode: it.fabric?.code || (it as any).code || '',
        fabricName: it.fabric?.name || (it as any).name || '',
        variantId: it.selectedVariantId,
        quantity: qty,
        refNumber: s.invoiceNumber,
        date: s.date ? s.date.slice(0, 10) : '',
        branchName,
        typeLabel: `POS Deduct ${s.invoiceNumber}`,
      });
    });
  });

  // Initialize statuses for each line on the original sale
  const saleItems = Array.isArray(sale.items) ? sale.items : [];
  const lineStatuses: SaleLineReturnStatus[] = saleItems.map((item, idx) => {
    const isOrigReturn = Boolean(item.isReturn);
    const purchasedQty = isOrigReturn ? 0 : Math.max(0, Number(item.quantity || 0));
    return {
      itemIndex: idx,
      isOriginalReturnLine: isOrigReturn,
      purchasedQty,
      alreadyReturnedQty: 0,
      pendingInCartQty: 0,
      remainingReturnableQty: purchasedQty,
      effectiveRemainingQty: purchasedQty,
      isFullyReturned: isOrigReturn || purchasedQty <= 0,
      historyRefs: [],
    };
  });

  // Distribute returned quantities accurately across matching lines
  events.forEach((ev) => {
    let remainingToAllocate = ev.quantity;

    // Pass A: strict variantId match first if event specifies variantId
    if (ev.variantId) {
      for (let i = 0; i < saleItems.length && remainingToAllocate > 0.0001; i++) {
        const line = saleItems[i];
        const status = lineStatuses[i];
        if (!line || status.isOriginalReturnLine) continue;
        if (line.selectedVariantId === ev.variantId && doesReturnEventMatchSaleLine(ev, line)) {
          const cap = Math.max(0, status.purchasedQty - status.alreadyReturnedQty);
          const alloc = Math.min(cap, remainingToAllocate);
          if (alloc > 0.0001) {
            status.alreadyReturnedQty = Number((status.alreadyReturnedQty + alloc).toFixed(4));
            status.historyRefs.push({
              refNumber: ev.refNumber,
              date: ev.date,
              branchName: ev.branchName,
              quantity: Number(alloc.toFixed(2)),
              typeLabel: ev.typeLabel,
            });
            remainingToAllocate = Number((remainingToAllocate - alloc).toFixed(4));
          }
        }
      }
    }

    // Pass B: standard match across matching lines
    for (let i = 0; i < saleItems.length && remainingToAllocate > 0.0001; i++) {
      const line = saleItems[i];
      const status = lineStatuses[i];
      if (!line || status.isOriginalReturnLine) continue;
      if (!doesReturnEventMatchSaleLine(ev, line)) continue;
      const cap = Math.max(0, status.purchasedQty - status.alreadyReturnedQty);
      const alloc = Math.min(cap, remainingToAllocate);
      if (alloc > 0.0001) {
        status.alreadyReturnedQty = Number((status.alreadyReturnedQty + alloc).toFixed(4));
        status.historyRefs.push({
          refNumber: ev.refNumber,
          date: ev.date,
          branchName: ev.branchName,
          quantity: Number(alloc.toFixed(2)),
          typeLabel: ev.typeLabel,
        });
        remainingToAllocate = Number((remainingToAllocate - alloc).toFixed(4));
      }
    }
  });

  // Allocate pending unsaved POS cart return items (UI guard against stacking before checkout)
  (pendingCartItems || []).forEach((c) => {
    if (!c || !c.isReturn) return;
    if (normalizeInvoiceRef(c.returnSourceInvoice) !== targetInv) return;
    let remainingToAllocate = Math.max(0, Number(c.quantity || 0));
    const cartEv: ReturnedAllocationEvent = {
      fabricId: c.fabric?.id || '',
      fabricCode: c.fabric?.code || '',
      fabricName: c.fabric?.name || '',
      variantId: c.selectedVariantId,
      quantity: remainingToAllocate,
      refNumber: 'ACTIVE-CART',
      date: '',
      branchName: 'Current Cart',
      typeLabel: 'In Active Bill',
    };
    for (let i = 0; i < saleItems.length && remainingToAllocate > 0.0001; i++) {
      const line = saleItems[i];
      const status = lineStatuses[i];
      if (!line || status.isOriginalReturnLine) continue;
      if (!doesReturnEventMatchSaleLine(cartEv, line)) continue;
      const cap = Math.max(0, status.purchasedQty - status.alreadyReturnedQty - status.pendingInCartQty);
      const alloc = Math.min(cap, remainingToAllocate);
      if (alloc > 0.0001) {
        status.pendingInCartQty = Number((status.pendingInCartQty + alloc).toFixed(4));
        remainingToAllocate = Number((remainingToAllocate - alloc).toFixed(4));
      }
    }
  });

  // Finalize rounded counts
  let totalPurchasedQty = 0;
  let totalAlreadyReturnedQty = 0;
  let totalRemainingReturnableQty = 0;

  lineStatuses.forEach((st) => {
    st.alreadyReturnedQty = Number(st.alreadyReturnedQty.toFixed(2));
    st.pendingInCartQty = Number(st.pendingInCartQty.toFixed(2));
    st.remainingReturnableQty = Math.max(0, Number((st.purchasedQty - st.alreadyReturnedQty).toFixed(2)));
    st.effectiveRemainingQty = Math.max(
      0,
      Number((st.purchasedQty - st.alreadyReturnedQty - st.pendingInCartQty).toFixed(2))
    );
    st.isFullyReturned = st.isOriginalReturnLine || st.remainingReturnableQty <= 0.001;

    if (!st.isOriginalReturnLine) {
      totalPurchasedQty += st.purchasedQty;
      totalAlreadyReturnedQty += st.alreadyReturnedQty;
      totalRemainingReturnableQty += st.remainingReturnableQty;
    }
  });

  const nonReturnCount = lineStatuses.filter((l) => !l.isOriginalReturnLine).length;
  return {
    saleId: sale.id,
    invoiceNumber: sale.invoiceNumber,
    lineStatuses,
    totalPurchasedQty: Number(totalPurchasedQty.toFixed(2)),
    totalAlreadyReturnedQty: Number(totalAlreadyReturnedQty.toFixed(2)),
    totalRemainingReturnableQty: Number(totalRemainingReturnableQty.toFixed(2)),
    isBillFullyReturned: nonReturnCount > 0 && totalRemainingReturnableQty <= 0.001,
    hasAnyReturn: totalAlreadyReturnedQty > 0.001,
  };
}

/**
 * Authoritative validation before processing a bill-linked return, exchange, credit note,
 * return voucher, or POS cart deduction. Prevents returning more than remaining unreturned qty
 * across both same-branch and cross-branch transactions.
 */
export function validateBillReturnQuantities(params: {
  sale: SaleTransaction;
  requestedItems: Array<{
    fabricId?: string;
    fabricCode?: string;
    fabricName?: string;
    variantId?: string;
    quantity: number;
  }>;
  allSales?: SaleTransaction[];
  returns?: ReturnExchangeRecord[];
  returnVouchers?: ReturnVoucher[];
  locations?: Location[];
}): { valid: boolean; error?: string; status: SaleReturnStatusSummary } {
  const { sale, requestedItems, allSales, returns, returnVouchers, locations } = params;
  const status = computeSaleReturnStatus({
    sale,
    allSales,
    returns,
    returnVouchers,
    locations,
  });

  if (status.isBillFullyReturned) {
    return {
      valid: false,
      error: `All items on Bill #${sale.invoiceNumber} have already been returned across branch records. Duplicate returns are blocked.`,
      status,
    };
  }

  // Track pool of remaining quantities on matching lines
  const availablePool = status.lineStatuses.map((ls) => ({
    line: sale.items[ls.itemIndex],
    remaining: ls.remainingReturnableQty,
    purchased: ls.purchasedQty,
    returned: ls.alreadyReturnedQty,
  }));

  for (const req of requestedItems) {
    const reqQty = Math.max(0, Number(req.quantity || 0));
    if (reqQty <= 0) continue;

    const reqEv: ReturnedAllocationEvent = {
      fabricId: req.fabricId || '',
      fabricCode: req.fabricCode || '',
      fabricName: req.fabricName || '',
      variantId: req.variantId,
      quantity: reqQty,
      refNumber: '',
      date: '',
      branchName: '',
      typeLabel: '',
    };

    const matchingEntries = availablePool.filter(
      (entry) => entry.line && !entry.line.isReturn && doesReturnEventMatchSaleLine(reqEv, entry.line)
    );
    const totalAvail = Number(matchingEntries.reduce((s, e) => s + e.remaining, 0).toFixed(2));
    if (reqQty > totalAvail + 0.001) {
      const label = req.fabricName || req.fabricCode || 'Product';
      if (totalAvail <= 0) {
        return {
          valid: false,
          error: `"${label}" on Bill #${sale.invoiceNumber} has already been fully returned and cannot be returned again.`,
          status,
        };
      }
      return {
        valid: false,
        error: `Cannot return ${reqQty} of "${label}" on Bill #${sale.invoiceNumber}. Only ${totalAvail} remaining returnable.`,
        status,
      };
    }

    // Consume from pool
    let left = reqQty;
    for (const entry of matchingEntries) {
      if (left <= 0) break;
      const take = Math.min(entry.remaining, left);
      entry.remaining = Number((entry.remaining - take).toFixed(4));
      left = Number((left - take).toFixed(4));
    }
  }

  return { valid: true, status };
}

import type {
  FabricItem,
  GoodsReceivedNote,
  InwardPurchaseOrder,
  PurchaseOrder,
  SupplierTransaction,
  VendorReturn,
} from '../types';

const PLACEHOLDER_TOKENS = new Set([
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

function isUsableToken(val?: string | null): boolean {
  const token = normalizeToken(val);
  if (!token || token.length < 2) return false;
  if (PLACEHOLDER_TOKENS.has(token)) return false;
  if (/^[-_0.\s]+$/.test(token)) return false;
  return true;
}

export interface PurchaseArrivalDetail {
  source: 'Purchase Bill' | 'GRN' | 'Inward PO' | 'Purchase Order';
  refNumber: string;
  date: string;
  supplierName: string;
  quantity: number;
}

export interface BarcodeArrivalAndReturnStats {
  matchedProductIds: string[];
  normalizedBarcode: string;
  currentTotalStock: number;
  fromPurchaseBillsQty: number;
  fromGrnAndPoQty: number;
  vendorReturnedQty: number;
  explicitNetArrivedQty: number;
  effectiveTotalArrivedQty: number;
  hasPurchaseHistory: boolean;
  totalSoldQty: number;
  totalAlreadyReturnedQty: number;
  pendingCartReturnQty: number;
  maxReturnableBySales: number;
  maxReturnableByArrivals: number;
  maxAllowedManualReturnQty: number;
  arrivalEntries: PurchaseArrivalDetail[];
}

function getFabricTotalStockSum(fabric: FabricItem, locations?: Location[]): number {
  const stockEntries =
    fabric?.stockByLocation && typeof fabric.stockByLocation === 'object'
      ? Object.entries(fabric.stockByLocation)
      : [];
  const effectiveMap: Record<string, number> = {};

  if (stockEntries.length > 0) {
    stockEntries.forEach(([locId, qty]) => {
      effectiveMap[locId] = Number(qty || 0);
    });
  } else if (Array.isArray(fabric?.variants) && fabric.variants.length > 0) {
    fabric.variants.forEach((v) => {
      Object.entries(v.stockByLocation || {}).forEach(([locId, qty]) => {
        const val = Number(qty || 0);
        if (Number.isFinite(val) && val > 0) {
          effectiveMap[locId] = Number(((effectiveMap[locId] || 0) + val).toFixed(2));
        }
      });
    });
  }

  if (Object.keys(effectiveMap).length === 0) return 0;

  if (locations && locations.length > 0) {
    const activeIds = new Set(locations.map((l) => l.id));
    const activeSum = locations.reduce((s, l) => {
      const v = Number(effectiveMap[l.id] || 0);
      return s + (Number.isFinite(v) && v > 0 ? v : 0);
    }, 0);
    const extraSum = Object.entries(effectiveMap).reduce((s, [locId, raw]) => {
      if (activeIds.has(locId)) return s;
      const v = Number(raw || 0);
      return s + (Number.isFinite(v) && v > 0 ? v : 0);
    }, 0);
    return Number((activeSum + extraSum).toFixed(2));
  }
  return Number(
    Object.values(effectiveMap)
      .reduce((s, raw) => s + (Number.isFinite(Number(raw)) && Number(raw) > 0 ? Number(raw) : 0), 0)
      .toFixed(2)
  );
}

/**
 * Computes arrival quantities from purchase bills / GRNs / POs matched by barcode (or SKU/ID),
 * along with total sold, already returned, vendor returned, and current stock to enforce
 * manual return integrity across multiple deliveries & branches.
 */
export function computeBarcodeArrivalAndReturnStats(params: {
  fabric: FabricItem;
  fabrics?: FabricItem[];
  sales?: SaleTransaction[];
  returns?: ReturnExchangeRecord[];
  returnVouchers?: ReturnVoucher[];
  vendorReturns?: VendorReturn[];
  inwardPurchaseOrders?: InwardPurchaseOrder[];
  goodsReceivedNotes?: GoodsReceivedNote[];
  purchaseOrders?: PurchaseOrder[];
  supplierTransactions?: SupplierTransaction[];
  pendingCartItems?: CartItem[];
  locations?: Location[];
  isolateProduct?: boolean;
}): BarcodeArrivalAndReturnStats {
  const {
    fabric,
    fabrics = [],
    sales = [],
    returns = [],
    returnVouchers = [],
    vendorReturns = [],
    inwardPurchaseOrders = [],
    goodsReceivedNotes = [],
    purchaseOrders = [],
    supplierTransactions = [],
    pendingCartItems = [],
    locations = [],
    isolateProduct = false,
  } = params;

  const targetBarcode = normalizeToken(fabric.barcode);
  const targetCode = normalizeToken(fabric.code);
  const targetName = normalizeToken(fabric.name);
  const useBarcodeScope = isUsableToken(targetBarcode);

  // When isolateProduct is false (manual return check), group batch records that share a real barcode;
  // when isolateProduct is true (full-catalog fraud scan), evaluate each product row independently so
  // anomalies on one item never get blamed on another product sharing a barcode/code.
  const scopedFabrics = isolateProduct
    ? [fabric]
    : fabrics.filter((f) => {
        if (!f) return false;
        if (f.id === fabric.id) return true;
        if (useBarcodeScope && normalizeToken(f.barcode) === targetBarcode) return true;
        return false;
      });
  if (!scopedFabrics.some((f) => f.id === fabric.id)) {
    scopedFabrics.push(fabric);
  }

  const matchedProductIds = scopedFabrics.map((f) => f.id);
  const matchedIdSet = new Set(matchedProductIds);
  const matchedCodeSet = new Set(
    scopedFabrics.map((f) => normalizeToken(f.code)).filter((t) => isUsableToken(t))
  );
  if (isUsableToken(targetCode)) matchedCodeSet.add(targetCode);

  const otherOwnedCodeSet = new Set<string>();
  const otherCollidingBarcodeNames = new Set<string>();
  let hasBarcodeCollisionWithOtherProduct = false;

  (fabrics || []).forEach((f) => {
    if (!f || matchedIdSet.has(f.id)) return;
    const fCode = normalizeToken(f.code);
    if (isUsableToken(fCode) && !matchedCodeSet.has(fCode)) {
      otherOwnedCodeSet.add(fCode);
    }
    if (useBarcodeScope && normalizeToken(f.barcode) === targetBarcode) {
      hasBarcodeCollisionWithOtherProduct = true;
      const fn = normalizeToken(f.name);
      if (fn) otherCollidingBarcodeNames.add(fn);
    }
  });

  const matchesScope = (cand: {
    fabricId?: string | null;
    fabricCode?: string | null;
    fabricSku?: string | null;
    barcode?: string | null;
    fabricName?: string | null;
  }): boolean => {
    const cid = String(cand.fabricId || '').trim();
    // Strict fabricId precedence: if transaction carries a product ID, it MUST belong to this scope
    if (cid.length > 0) {
      return matchedIdSet.has(cid);
    }

    const cc = normalizeToken(cand.fabricCode || cand.fabricSku);
    if (isUsableToken(cc)) {
      if (matchedCodeSet.has(cc)) return true;
      if (otherOwnedCodeSet.has(cc)) return false;
    }

    const cb = normalizeToken(cand.barcode);
    const barcodeMatched =
      useBarcodeScope && ((isUsableToken(cb) && cb === targetBarcode) || (isUsableToken(cc) && cc === targetBarcode));

    if (barcodeMatched) {
      if (!isolateProduct || !hasBarcodeCollisionWithOtherProduct) {
        return true;
      }
      // If two distinct catalog rows collide on the same barcode and the transaction omitted fabricId,
      // disambiguate strictly by product name so unrelated items do not cross-contaminate.
      const cname = normalizeToken(cand.fabricName);
      if (cname && targetName) {
        return cname === targetName;
      }
      return false;
    }

    return false;
  };

  const currentTotalStock = Number(
    scopedFabrics.reduce((s, f) => s + getFabricTotalStockSum(f, locations), 0).toFixed(2)
  );

  // 1. Sales & Returns across all branches
  let totalSoldQty = 0;
  let posDirectReturnedQty = 0;

  (sales || []).forEach((sale) => {
    if (!sale || sale.status === 'voided' || !Array.isArray(sale.items)) return;
    sale.items.forEach((item) => {
      if (!item) return;
      const matches = matchesScope({
        fabricId: item.fabric?.id || (item as any).fabricId,
        fabricCode: item.fabric?.code || (item as any).fabricCode || (item as any).code,
        barcode: item.fabric?.barcode || (item as any).barcode,
        fabricName: item.fabric?.name || (item as any).fabricName || (item as any).name,
      });
      if (!matches) return;
      const q = Math.abs(Number(item.quantity || 0));
      if (q <= 0) return;
      if (item.isReturn) {
        // Ignore Return Voucher redemptions at checkout since physical return was already counted on voucher issuance
        if (!item.isReturnVoucherRedemption) {
          posDirectReturnedQty += q;
        }
      } else {
        totalSoldQty += q;
      }
    });
  });

  // Track all ReturnExchangeRecord quantities (includes voucher issuances & modal refunds/exchanges),
  // excluding any linked to voided return vouchers
  const voidedVoucherIds = new Set(
    (returnVouchers || []).filter((rv) => rv && rv.status === 'voided').map((rv) => rv.id)
  );
  let returnRecordsQty = 0;
  const countedVoucherIds = new Set<string>();
  (returns || []).forEach((ret) => {
    if (!ret || !Array.isArray(ret.returnedItems)) return;
    if (ret.returnVoucherId && voidedVoucherIds.has(ret.returnVoucherId)) return;
    if (ret.returnVoucherId) countedVoucherIds.add(ret.returnVoucherId);
    ret.returnedItems.forEach((ri) => {
      if (!ri) return;
      const matches = matchesScope({
        fabricId: ri.fabricId,
        fabricCode: ri.fabricCode,
        barcode: (ri as any).barcode,
        fabricName: ri.fabricName,
      });
      if (matches) {
        returnRecordsQty += Math.abs(Number(ri.quantity || 0));
      }
    });
  });

  // Add any orphan returnVouchers whose ReturnExchangeRecord is not in `returns`
  let extraVoucherQty = 0;
  (returnVouchers || []).forEach((rv) => {
    if (!rv || rv.status === 'voided') return;
    if (countedVoucherIds.has(rv.id)) return;
    if (rv.returnRecordId && returns.some((r) => r.id === rv.returnRecordId)) return;
    (rv.returnedItems || []).forEach((ri) => {
      if (
        matchesScope({
          fabricId: ri.fabricId,
          fabricCode: ri.fabricCode,
          barcode: (ri as any).barcode,
          fabricName: ri.fabricName,
        })
      ) {
        extraVoucherQty += Math.abs(Number(ri.quantity || 0));
      }
    });
  });

  const totalAlreadyReturnedQty = Number((posDirectReturnedQty + returnRecordsQty + extraVoucherQty).toFixed(2));
  totalSoldQty = Number(totalSoldQty.toFixed(2));

  // Pending return qty currently sitting unsaved in POS cart for this product/barcode
  const pendingCartReturnQty = Number(
    (pendingCartItems || [])
      .filter(
        (ci) =>
          ci &&
          ci.isReturn &&
          !ci.isReturnVoucherRedemption &&
          matchesScope({
            fabricId: ci.fabric?.id,
            fabricCode: ci.fabric?.code,
            barcode: ci.fabric?.barcode,
            fabricName: ci.fabric?.name,
          })
      )
      .reduce((s, ci) => s + Math.abs(Number(ci.quantity || 0)), 0)
      .toFixed(2)
  );

  // 2. Vendor Returns (RTV)
  let vendorReturnedQty = 0;
  (vendorReturns || []).forEach((vr) => {
    if (!vr || !Array.isArray(vr.items)) return;
    vr.items.forEach((it) => {
      if (
        matchesScope({
          fabricId: it.fabricId,
          fabricCode: it.fabricCode,
          fabricSku: it.fabricSku,
          fabricName: it.fabricName,
        })
      ) {
        vendorReturnedQty += Math.abs(Number(it.metersOrUnits || 0));
      }
    });
  });
  vendorReturnedQty = Number(vendorReturnedQty.toFixed(2));

  // 3. Purchase Arrivals (Purchase Bills + GRNs + Inward POs + Purchase Orders) without double-counting linked PO -> GRN
  const arrivalEntries: PurchaseArrivalDetail[] = [];
  const countedGrnPoRefs = new Set<string>();
  const countedBillRefs = new Set<string>();
  let fromPurchaseBillsQty = 0;
  let fromGrnAndPoQty = 0;

  // 3a. Supplier Purchase Bills (Inventory Add / Bulk CSV / Vendor Bills with lineItems)
  (supplierTransactions || []).forEach((tx) => {
    if (!tx || tx.type !== 'purchase_bill' || !Array.isArray(tx.lineItems)) return;
    let txMatchedQty = 0;
    tx.lineItems.forEach((li) => {
      if (
        matchesScope({
          fabricId: li.fabricId,
          fabricCode: li.fabricCode,
          barcode: li.barcode,
          fabricName: li.fabricName,
        })
      ) {
        txMatchedQty += Math.abs(Number(li.quantity || 0));
      }
    });
    if (txMatchedQty > 0) {
      fromPurchaseBillsQty += txMatchedQty;
      if (tx.referenceNumber) countedBillRefs.add(normalizeInvoiceRef(tx.referenceNumber));
      arrivalEntries.push({
        source: 'Purchase Bill',
        refNumber: tx.referenceNumber || tx.id,
        date: tx.date || '',
        supplierName: tx.supplierName || 'Supplier',
        quantity: Number(txMatchedQty.toFixed(2)),
      });
    }
  });

  // 3b. Goods Received Notes (GRNs) — supports both fabricId/fabricIdTarget and acceptedQuantity/acceptedMeters
  (goodsReceivedNotes || []).forEach((grn) => {
    if (!grn || !Array.isArray(grn.items)) return;
    let grnQty = 0;
    grn.items.forEach((gi) => {
      if (
        matchesScope({
          fabricId: gi.fabricId || gi.fabricIdTarget,
          fabricCode: gi.fabricCode,
          barcode: gi.barcode,
          fabricName: gi.fabricName,
        })
      ) {
        grnQty += Math.abs(
          Number(gi.acceptedQuantity ?? gi.acceptedMeters ?? gi.receivedQuantity ?? gi.actualMetersReceived ?? 0)
        );
      }
    });
    if (grnQty > 0) {
      if (grn.purchaseOrderId) countedGrnPoRefs.add(grn.purchaseOrderId);
      if (grn.poNumber) countedGrnPoRefs.add(normalizeInvoiceRef(grn.poNumber));
      // Avoid double counting if identical invoice ref was also posted in supplierTransactions with lineItems
      const invRef = normalizeInvoiceRef(grn.supplierInvoiceNumber || grn.vendorInvoiceNumber);
      if (invRef && countedBillRefs.has(invRef)) return;
      fromGrnAndPoQty += grnQty;
      arrivalEntries.push({
        source: 'GRN',
        refNumber: grn.grnNumber || grn.id,
        date: grn.receivedDate || grn.date || '',
        supplierName: grn.supplierName || 'Supplier',
        quantity: Number(grnQty.toFixed(2)),
      });
    }
  });

  // 3c. Inward Purchase Orders (not already covered by a GRN)
  (inwardPurchaseOrders || []).forEach((po) => {
    if (!po || !Array.isArray(po.items)) return;
    if (countedGrnPoRefs.has(po.id) || (po.poNumber && countedGrnPoRefs.has(normalizeInvoiceRef(po.poNumber)))) {
      return;
    }
    if (po.status === 'cancelled' || po.status === 'draft') return;
    let poQty = 0;
    po.items.forEach((it) => {
      if (
        matchesScope({
          fabricId: it.fabricId,
          fabricCode: it.fabricCode,
          barcode: it.barcode,
          fabricName: it.fabricName,
        })
      ) {
        const q = Number(it.receivedMeters || 0) > 0
          ? Number(it.receivedMeters)
          : po.status === 'partially_received' || po.status === 'fully_received'
          ? Number(it.orderedMeters || 0)
          : 0;
        poQty += Math.max(0, q);
      }
    });
    if (poQty > 0) {
      fromGrnAndPoQty += poQty;
      arrivalEntries.push({
        source: 'Inward PO',
        refNumber: po.poNumber || po.id,
        date: po.date || '',
        supplierName: po.supplierName || 'Supplier',
        quantity: Number(poQty.toFixed(2)),
      });
    }
  });

  // 3d. Standard Purchase Orders (received_partial / received_full, not already covered by a GRN)
  (purchaseOrders || []).forEach((po) => {
    if (!po || !Array.isArray(po.items)) return;
    if (countedGrnPoRefs.has(po.id) || (po.poNumber && countedGrnPoRefs.has(normalizeInvoiceRef(po.poNumber)))) {
      return;
    }
    if (po.status !== 'received_partial' && po.status !== 'received_full') return;
    let poQty = 0;
    po.items.forEach((it) => {
      if (
        matchesScope({
          fabricId: it.fabricId,
          fabricCode: it.fabricCode,
          fabricName: it.fabricName,
        })
      ) {
        poQty += Math.max(0, Number(it.receivedQuantity || it.orderedQuantity || 0));
      }
    });
    if (poQty > 0) {
      fromGrnAndPoQty += poQty;
      arrivalEntries.push({
        source: 'Purchase Order',
        refNumber: po.poNumber || po.id,
        date: po.orderDate || '',
        supplierName: po.supplierName || 'Supplier',
        quantity: Number(poQty.toFixed(2)),
      });
    }
  });

  fromPurchaseBillsQty = Number(fromPurchaseBillsQty.toFixed(2));
  fromGrnAndPoQty = Number(fromGrnAndPoQty.toFixed(2));

  const explicitGrossArrived = Number((fromPurchaseBillsQty + fromGrnAndPoQty).toFixed(2));
  const explicitNetArrivedQty = Number(Math.max(0, explicitGrossArrived - vendorReturnedQty).toFixed(2));
  const hasPurchaseHistory = explicitGrossArrived > 0;

  // When formal purchase records exist, arrival cap strictly uses net purchase arrivals (plus any already-unaccounted opening balance only when zero purchase bills exist)
  const netSalesFlowOut = Math.max(0, totalSoldQty - totalAlreadyReturnedQty);
  const openingStockBaseline = Number((currentTotalStock + netSalesFlowOut).toFixed(2));
  const effectiveTotalArrivedQty = hasPurchaseHistory
    ? explicitNetArrivedQty
    : openingStockBaseline;

  const maxReturnableBySales = Math.max(
    0,
    Number((totalSoldQty - totalAlreadyReturnedQty - pendingCartReturnQty).toFixed(2))
  );
  const maxReturnableByArrivals = Math.max(
    0,
    Number((effectiveTotalArrivedQty - currentTotalStock - pendingCartReturnQty).toFixed(2))
  );
  const maxAllowedManualReturnQty = Number(
    Math.min(maxReturnableBySales, maxReturnableByArrivals).toFixed(2)
  );

  return {
    matchedProductIds,
    normalizedBarcode: fabric.barcode || '',
    currentTotalStock,
    fromPurchaseBillsQty,
    fromGrnAndPoQty,
    vendorReturnedQty,
    explicitNetArrivedQty,
    effectiveTotalArrivedQty,
    hasPurchaseHistory,
    totalSoldQty,
    totalAlreadyReturnedQty,
    pendingCartReturnQty,
    maxReturnableBySales,
    maxReturnableByArrivals,
    maxAllowedManualReturnQty,
    arrivalEntries,
  };
}

/**
 * Blocks fraudulent or excessive Manual (No-Bill) Returns by checking:
 * 1) Already returned + requested <= Total Sold for that product/barcode
 * 2) Current Stock + requested <= Total Net Arrived across Purchase Bills / GRNs / POs
 */
export function validateManualReturnEligibility(params: {
  fabric: FabricItem;
  requestedQuantity: number;
  fabrics?: FabricItem[];
  sales?: SaleTransaction[];
  returns?: ReturnExchangeRecord[];
  returnVouchers?: ReturnVoucher[];
  vendorReturns?: VendorReturn[];
  inwardPurchaseOrders?: InwardPurchaseOrder[];
  goodsReceivedNotes?: GoodsReceivedNote[];
  purchaseOrders?: PurchaseOrder[];
  supplierTransactions?: SupplierTransaction[];
  pendingCartItems?: CartItem[];
  locations?: Location[];
}): {
  valid: boolean;
  error?: string;
  anomalyReason?: 'no_sales_history' | 'exceeds_sold_qty' | 'exceeds_total_arrived';
  stats: BarcodeArrivalAndReturnStats;
} {
  const qty = Math.max(0, Number(params.requestedQuantity || 0));
  const stats = computeBarcodeArrivalAndReturnStats(params);

  if (qty <= 0) {
    return {
      valid: false,
      error: 'Return quantity must be greater than zero.',
      stats,
    };
  }

  if (stats.totalSoldQty <= 0.001) {
    return {
      valid: false,
      anomalyReason: 'no_sales_history',
      error: `Blocked: "${params.fabric.name}" (Barcode: ${params.fabric.barcode || params.fabric.code}) has 0 recorded sales across all branches. Cannot process a manual return for an unsold item.`,
      stats,
    };
  }

  if (stats.totalAlreadyReturnedQty + stats.pendingCartReturnQty + qty > stats.totalSoldQty + 0.001) {
    return {
      valid: false,
      anomalyReason: 'exceeds_sold_qty',
      error: `Blocked: Returning ${qty} exceeds remaining sold balance for "${params.fabric.name}". Sold: ${stats.totalSoldQty}, Already Returned: ${stats.totalAlreadyReturnedQty}${stats.pendingCartReturnQty > 0 ? `, In Cart: ${stats.pendingCartReturnQty}` : ''}, Max Allowed: ${stats.maxReturnableBySales}.`,
      stats,
    };
  }

  if (stats.currentTotalStock + stats.pendingCartReturnQty + qty > stats.effectiveTotalArrivedQty + 0.001) {
    return {
      valid: false,
      anomalyReason: 'exceeds_total_arrived',
      error: `Blocked: Restocking ${qty} would raise total inventory to ${(stats.currentTotalStock + stats.pendingCartReturnQty + qty).toFixed(2)}, exceeding Total Arrived (${stats.effectiveTotalArrivedQty}) from purchase bills/GRNs. Max Returnable: ${stats.maxAllowedManualReturnQty}.`,
      stats,
    };
  }

  return { valid: true, stats };
}

export interface BelowCostViolation {
  fabricId: string;
  fabricName: string;
  fabricCode: string;
  barcode: string;
  variantLabel?: string;
  costPrice: number;
  attemptedPrice: number;
  lossPerUnit: number;
  quantity: number;
  priceType: 'pos_sale' | 'retail_price' | 'wholesale_price' | 'variant_retail' | 'variant_wholesale';
}

/**
 * Inspects non-return POS cart lines to detect any item whose effective net unit price
 * (after rate overrides, line-item discounts, or bill-level discounts) is strictly below costPrice.
 */
export function detectBelowCostCartLines(
  items: CartItem[],
  fabrics: FabricItem[] = [],
  billAdditionalDiscountAmount = 0
): BelowCostViolation[] {
  const violations: BelowCostViolation[] = [];
  const saleLines = (items || []).filter((i) => i && !i.isReturn && !i.isReturnVoucherRedemption);
  const grossAfterLineDisc = saleLines.reduce((sum, item) => {
    const q = Math.max(0.0001, Number(item.quantity || 1));
    const unit = Number(item.unitPrice ?? (item as any).price ?? item.fabric?.retailPrice ?? 0);
    const gross = q * unit;
    const disc =
      item.discountType === 'fixed'
        ? Math.min(gross, Math.max(0, Number(item.discountAmount || 0)))
        : gross * (Math.min(100, Math.max(0, Number(item.discountPercent || 0))) / 100);
    return sum + Math.max(0, gross - disc);
  }, 0);

  saleLines.forEach((item) => {
    const q = Math.max(0.0001, Number(item.quantity || 1));
    const unit = Number(item.unitPrice ?? (item as any).price ?? item.fabric?.retailPrice ?? 0);
    const matchedFab = fabrics.find((f) => f.id === item.fabric?.id) || item.fabric;
    const matchedVariant = item.selectedVariantId
      ? matchedFab?.variants?.find((v) => v.id === item.selectedVariantId)
      : undefined;
    const costPrice = Number(matchedVariant?.costPrice ?? matchedFab?.costPrice ?? 0);
    if (costPrice <= 0) return;

    const gross = q * unit;
    const lineDisc =
      item.discountType === 'fixed'
        ? Math.min(gross, Math.max(0, Number(item.discountAmount || 0)))
        : gross * (Math.min(100, Math.max(0, Number(item.discountPercent || 0))) / 100);
    const netAfterLine = Math.max(0, gross - lineDisc);
    const shareOfBillDisc =
      billAdditionalDiscountAmount > 0 && grossAfterLineDisc > 0
        ? (netAfterLine / grossAfterLineDisc) * billAdditionalDiscountAmount
        : Number(item.allocatedAdditionalDiscount || 0);
    const effectiveNetTotal = Math.max(0, netAfterLine - shareOfBillDisc);
    const effectiveUnitPrice = Number((effectiveNetTotal / q).toFixed(2));

    if (effectiveUnitPrice < costPrice - 0.009) {
      violations.push({
        fabricId: matchedFab?.id || item.fabric?.id || '',
        fabricName: matchedFab?.name || item.fabric?.name || 'Item',
        fabricCode: matchedFab?.code || item.fabric?.code || '',
        barcode: matchedFab?.barcode || item.fabric?.barcode || '',
        variantLabel:
          item.selectedVariantColor || item.selectedVariantSize
            ? [item.selectedVariantColor, item.selectedVariantSize].filter(Boolean).join(' / ')
            : undefined,
        costPrice: Number(costPrice.toFixed(2)),
        attemptedPrice: effectiveUnitPrice,
        lossPerUnit: Number((costPrice - effectiveUnitPrice).toFixed(2)),
        quantity: Number(q.toFixed(2)),
        priceType: 'pos_sale',
      });
    }
  });

  return violations;
}

/**
 * Inspects a product (and its variants) when created or updated in Inventory to detect
 * retailPrice or wholesalePrice set strictly below costPrice.
 */
export function detectBelowCostProductPricing(
  fabric: Partial<FabricItem>
): BelowCostViolation[] {
  const violations: BelowCostViolation[] = [];
  const baseCost = Number(fabric.costPrice || 0);
  const retail = Number(fabric.retailPrice ?? NaN);
  const wholesale = Number(fabric.wholesalePrice ?? NaN);

  if (baseCost > 0 && Number.isFinite(retail) && retail > 0 && retail < baseCost - 0.009) {
    violations.push({
      fabricId: fabric.id || '',
      fabricName: fabric.name || 'Product',
      fabricCode: fabric.code || '',
      barcode: fabric.barcode || '',
      costPrice: Number(baseCost.toFixed(2)),
      attemptedPrice: Number(retail.toFixed(2)),
      lossPerUnit: Number((baseCost - retail).toFixed(2)),
      quantity: 1,
      priceType: 'retail_price',
    });
  }

  if (baseCost > 0 && Number.isFinite(wholesale) && wholesale > 0 && wholesale < baseCost - 0.009) {
    violations.push({
      fabricId: fabric.id || '',
      fabricName: fabric.name || 'Product',
      fabricCode: fabric.code || '',
      barcode: fabric.barcode || '',
      costPrice: Number(baseCost.toFixed(2)),
      attemptedPrice: Number(wholesale.toFixed(2)),
      lossPerUnit: Number((baseCost - wholesale).toFixed(2)),
      quantity: 1,
      priceType: 'wholesale_price',
    });
  }

  (fabric.variants || []).forEach((v) => {
    const vCost = Number(v.costPrice ?? baseCost ?? 0);
    if (vCost <= 0) return;
    const vRetail = v.retailPrice !== undefined ? Number(v.retailPrice) : NaN;
    const vWholesale = v.wholesalePrice !== undefined ? Number(v.wholesalePrice) : NaN;
    const vLabel = [v.color, v.size].filter(Boolean).join(' / ');
    if (Number.isFinite(vRetail) && vRetail > 0 && vRetail < vCost - 0.009) {
      violations.push({
        fabricId: fabric.id || '',
        fabricName: fabric.name || 'Product',
        fabricCode: fabric.code || '',
        barcode: fabric.barcode || '',
        variantLabel: vLabel,
        costPrice: Number(vCost.toFixed(2)),
        attemptedPrice: Number(vRetail.toFixed(2)),
        lossPerUnit: Number((vCost - vRetail).toFixed(2)),
        quantity: 1,
        priceType: 'variant_retail',
      });
    }
    if (Number.isFinite(vWholesale) && vWholesale > 0 && vWholesale < vCost - 0.009) {
      violations.push({
        fabricId: fabric.id || '',
        fabricName: fabric.name || 'Product',
        fabricCode: fabric.code || '',
        barcode: fabric.barcode || '',
        variantLabel: vLabel,
        costPrice: Number(vCost.toFixed(2)),
        attemptedPrice: Number(vWholesale.toFixed(2)),
        lossPerUnit: Number((vCost - vWholesale).toFixed(2)),
        quantity: 1,
        priceType: 'variant_wholesale',
      });
    }
  });

  return violations;
}

export type FraudulentReturnReason =
  | 'returned_without_sales'
  | 'returned_exceeds_sold'
  | 'stock_exceeds_arrived'
  | 'duplicate_bill_return';

export interface FraudulentReturnFinding {
  id: string;
  fraudSignature: string;
  fabricId: string;
  fabricName: string;
  fabricCode: string;
  barcode: string;
  matchedProductIds: string[];
  currentStock: number;
  totalArrivedQty: number;
  hasPurchaseHistory: boolean;
  totalSoldQty: number;
  totalReturnedQty: number;
  excessQty: number;
  reasons: FraudulentReturnReason[];
  reasonLabels: string[];
  duplicateBills: Array<{
    invoiceNumber: string;
    purchasedQty: number;
    returnedQty: number;
  }>;
  lastReturnBy?: string;
  lastCustomerName?: string;
  primaryLocationId: string;
  severity: 'critical' | 'warning';
  summary: string;
  details: string;
}

export interface FraudScanReport {
  scannedAt: string;
  scannedProductsCount: number;
  flaggedCount: number;
  findings: FraudulentReturnFinding[];
}

/**
 * Scans every product in the inventory catalog to uncover false, duplicate, or mathematically
 * impossible returns & excess stock injections by cross-checking:
 * 1) Returned without any recorded sales (returned > 0 && sold == 0)
 * 2) Total returned > total sold across all bills, vouchers, and manual returns
 * 3) Current stock > total net arrived across Purchase Bills, GRNs, and POs (when purchase history exists)
 * 4) Single-invoice duplicate returns where cumulative returned qty exceeds purchased qty on that invoice
 */
export function scanInventoryForFraudulentReturns(params: {
  fabrics: FabricItem[];
  sales?: SaleTransaction[];
  returns?: ReturnExchangeRecord[];
  returnVouchers?: ReturnVoucher[];
  vendorReturns?: VendorReturn[];
  inwardPurchaseOrders?: InwardPurchaseOrder[];
  goodsReceivedNotes?: GoodsReceivedNote[];
  purchaseOrders?: PurchaseOrder[];
  supplierTransactions?: SupplierTransaction[];
  locations?: Location[];
}): FraudScanReport {
  const {
    fabrics = [],
    sales = [],
    returns = [],
    returnVouchers = [],
    vendorReturns = [],
    inwardPurchaseOrders = [],
    goodsReceivedNotes = [],
    purchaseOrders = [],
    supplierTransactions = [],
    locations = [],
  } = params;

  const scannedAt = new Date().toISOString();
  if (fabrics.length === 0) {
    return { scannedAt, scannedProductsCount: 0, flaggedCount: 0, findings: [] };
  }

  // Pre-compute invoice-level purchased vs raw un-capped returned quantities to detect duplicate bill returns
  const voidedVoucherIds = new Set(
    (returnVouchers || []).filter((v) => v.status === 'voided').map((v) => v.id)
  );
  const billBucketByInvoice = new Map<
    string,
    {
      invoiceNumber: string;
      purchasedLines: Array<{ fabricId: string; fabricCode: string; barcode: string; fabricName: string; qty: number }>;
      returnedEvents: Array<{ fabricId: string; fabricCode: string; barcode: string; fabricName: string; qty: number }>;
    }
  >();

  const ensureInvBucket = (invKey: string, invDisplay: string) => {
    let b = billBucketByInvoice.get(invKey);
    if (!b) {
      b = { invoiceNumber: invDisplay || invKey, purchasedLines: [], returnedEvents: [] };
      billBucketByInvoice.set(invKey, b);
    }
    return b;
  };

  (sales || []).forEach((s) => {
    if (!s || s.status === 'voided' || !Array.isArray(s.items)) return;
    const invKey = normalizeInvoiceRef(s.invoiceNumber || s.id);
    if (invKey) {
      const b = ensureInvBucket(invKey, s.invoiceNumber || s.id);
      s.items.forEach((it) => {
        if (!it || it.isReturn) return;
        const q = Math.max(0, Number(it.quantity || 0));
        if (q <= 0) return;
        b.purchasedLines.push({
          fabricId: String(it.fabric?.id || (it as any).fabricId || '').trim(),
          fabricCode: normalizeToken(it.fabric?.code || (it as any).fabricCode || (it as any).code),
          barcode: normalizeToken(it.fabric?.barcode || (it as any).barcode),
          fabricName: normalizeToken(it.fabric?.name || (it as any).fabricName || (it as any).name),
          qty: q,
        });
      });
    }

    // Inline POS returns attached to a later sale bill
    s.items.forEach((it) => {
      if (!it || !it.isReturn || it.isReturnVoucherRedemption) return;
      const srcInv = normalizeInvoiceRef(it.returnSourceInvoice);
      if (!srcInv) return;
      const b = ensureInvBucket(srcInv, it.returnSourceInvoice || srcInv);
      b.returnedEvents.push({
        fabricId: String(it.fabric?.id || (it as any).fabricId || '').trim(),
        fabricCode: normalizeToken(it.fabric?.code || (it as any).fabricCode || (it as any).code),
        barcode: normalizeToken(it.fabric?.barcode || (it as any).barcode),
        fabricName: normalizeToken(it.fabric?.name || (it as any).fabricName || (it as any).name),
        qty: Math.abs(Number(it.quantity || 0)),
      });
    });
  });

  const seenVoucherIdsForBills = new Set<string>();
  const seenReturnIdsForBills = new Set<string>();

  (returns || []).forEach((r) => {
    if (!r || r.isManualReturn) return;
    if (r.returnVoucherId && voidedVoucherIds.has(r.returnVoucherId)) return;
    const srcInv = normalizeInvoiceRef(r.originalInvoiceNumber || r.originalSaleId);
    if (!srcInv) return;
    if (r.returnVoucherId) seenVoucherIdsForBills.add(r.returnVoucherId);
    if (r.id) seenReturnIdsForBills.add(r.id);
    const b = ensureInvBucket(srcInv, r.originalInvoiceNumber || srcInv);
    (r.returnedItems || []).forEach((ri) => {
      if (!ri) return;
      b.returnedEvents.push({
        fabricId: String(ri.fabricId || '').trim(),
        fabricCode: normalizeToken(ri.fabricCode),
        barcode: normalizeToken((ri as any).barcode),
        fabricName: normalizeToken(ri.fabricName),
        qty: Math.abs(Number(ri.quantity || 0)),
      });
    });
  });

  (returnVouchers || []).forEach((rv) => {
    if (!rv || rv.status === 'voided' || rv.isManualReturn) return;
    if (seenVoucherIdsForBills.has(rv.id)) return;
    if (rv.returnRecordId && seenReturnIdsForBills.has(rv.returnRecordId)) return;
    const srcInv = normalizeInvoiceRef(rv.originalInvoiceNumber || rv.originalSaleId);
    if (!srcInv) return;
    const b = ensureInvBucket(srcInv, rv.originalInvoiceNumber || srcInv);
    (rv.returnedItems || []).forEach((ri) => {
      if (!ri) return;
      b.returnedEvents.push({
        fabricId: String(ri.fabricId || '').trim(),
        fabricCode: normalizeToken(ri.fabricCode),
        barcode: normalizeToken((ri as any).barcode),
        fabricName: normalizeToken(ri.fabricName),
        qty: Math.abs(Number(ri.quantity || 0)),
      });
    });
  });

  const findings: FraudulentReturnFinding[] = [];
  const scannedProductIds = new Set<string>();

  for (const fab of fabrics) {
    if (!fab || scannedProductIds.has(fab.id)) continue;
    scannedProductIds.add(fab.id);

    const normBarcode = normalizeToken(fab.barcode);
    const normCode = normalizeToken(fab.code);
    const normName = normalizeToken(fab.name);

    // Evaluate each FabricItem independently so a fraud or duplicate return on one item
    // is ALWAYS attributed to that exact product and never mis-blamed on another item.
    const stats = computeBarcodeArrivalAndReturnStats({
      fabric: fab,
      fabrics,
      sales,
      returns,
      returnVouchers,
      vendorReturns,
      inwardPurchaseOrders,
      goodsReceivedNotes,
      purchaseOrders,
      supplierTransactions,
      locations,
      isolateProduct: true,
    });

    const idSet = new Set([fab.id]);
    const codeSet = new Set<string>();
    if (isUsableToken(normCode)) codeSet.add(normCode);

    const otherCodeSet = new Set<string>();
    let hasBarcodeCollision = false;
    for (const other of fabrics) {
      if (!other || other.id === fab.id) continue;
      const oc = normalizeToken(other.code);
      if (isUsableToken(oc) && !codeSet.has(oc)) {
        otherCodeSet.add(oc);
      }
      if (isUsableToken(normBarcode) && normalizeToken(other.barcode) === normBarcode) {
        hasBarcodeCollision = true;
      }
    }

    const matchesProduct = (c: {
      fabricId?: string;
      fabricCode?: string;
      barcode?: string;
      fabricName?: string;
    }) => {
      const cid = String(c.fabricId || '').trim();
      if (cid.length > 0) {
        return idSet.has(cid);
      }
      const cc = normalizeToken(c.fabricCode);
      if (isUsableToken(cc)) {
        if (codeSet.has(cc)) return true;
        if (otherCodeSet.has(cc)) return false;
      }
      const cb = normalizeToken(c.barcode);
      if (
        isUsableToken(normBarcode) &&
        ((isUsableToken(cb) && cb === normBarcode) || (isUsableToken(cc) && cc === normBarcode))
      ) {
        if (!hasBarcodeCollision) return true;
        const cname = normalizeToken(c.fabricName);
        if (cname && normName) return cname === normName;
        return false;
      }
      return false;
    };

    // Check per-invoice duplicate returns for this exact product
    const duplicateBills: Array<{ invoiceNumber: string; purchasedQty: number; returnedQty: number }> = [];
    billBucketByInvoice.forEach((bucket) => {
      const purchased = bucket.purchasedLines
        .filter((l) => matchesProduct(l))
        .reduce((s, l) => s + l.qty, 0);
      const returnedOnBill = bucket.returnedEvents
        .filter((e) => matchesProduct(e))
        .reduce((s, e) => s + e.qty, 0);
      if (returnedOnBill > purchased + 0.001) {
        duplicateBills.push({
          invoiceNumber: bucket.invoiceNumber,
          purchasedQty: Number(purchased.toFixed(2)),
          returnedQty: Number(returnedOnBill.toFixed(2)),
        });
      }
    });

    const reasons: FraudulentReturnReason[] = [];
    const reasonLabels: string[] = [];
    let excessQty = 0;

    if (stats.totalAlreadyReturnedQty > 0.001 && stats.totalSoldQty <= 0.001) {
      reasons.push('returned_without_sales');
      reasonLabels.push(
        `Returned ${stats.totalAlreadyReturnedQty} without any recorded sale`
      );
      excessQty = Math.max(excessQty, stats.totalAlreadyReturnedQty);
    } else if (stats.totalAlreadyReturnedQty > stats.totalSoldQty + 0.001) {
      const diff = Number((stats.totalAlreadyReturnedQty - stats.totalSoldQty).toFixed(2));
      reasons.push('returned_exceeds_sold');
      reasonLabels.push(
        `Total returned (${stats.totalAlreadyReturnedQty}) exceeds total sold (${stats.totalSoldQty}) by ${diff}`
      );
      excessQty = Math.max(excessQty, diff);
    }

    if (stats.hasPurchaseHistory && stats.currentTotalStock > stats.explicitNetArrivedQty + 0.001) {
      const diff = Number((stats.currentTotalStock - stats.explicitNetArrivedQty).toFixed(2));
      reasons.push('stock_exceeds_arrived');
      reasonLabels.push(
        `Current stock (${stats.currentTotalStock}) exceeds net arrived (${stats.explicitNetArrivedQty}) by ${diff}`
      );
      excessQty = Math.max(excessQty, diff);
    }

    if (duplicateBills.length > 0) {
      reasons.push('duplicate_bill_return');
      const first = duplicateBills[0];
      const billDiff = Number((first.returnedQty - first.purchasedQty).toFixed(2));
      reasonLabels.push(
        `Duplicate return on Bill #${first.invoiceNumber} (${first.returnedQty} returned vs ${first.purchasedQty} billed)`
      );
      excessQty = Math.max(excessQty, billDiff);
    }

    if (reasons.length === 0) continue;

    // Resolve last returnee attribution for audit visibility
    let lastReturnBy: string | undefined;
    let lastCustomerName: string | undefined;
    const sortedReturns = [...(returns || [])]
      .filter(
        (r) =>
          !(r.returnVoucherId && voidedVoucherIds.has(r.returnVoucherId)) &&
          (r.returnedItems || []).some((ri) =>
            matchesProduct({
              fabricId: ri.fabricId,
              fabricCode: ri.fabricCode,
              barcode: (ri as any).barcode,
              fabricName: ri.fabricName,
            })
          )
      )
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    if (sortedReturns.length > 0) {
      lastReturnBy = sortedReturns[0].processedBy;
      lastCustomerName = sortedReturns[0].customerName;
    } else {
      const sortedVouchers = [...(returnVouchers || [])]
        .filter(
          (rv) =>
            rv.status !== 'voided' &&
            (rv.returnedItems || []).some((ri) =>
              matchesProduct({
                fabricId: ri.fabricId,
                fabricCode: ri.fabricCode,
                barcode: (ri as any).barcode,
                fabricName: ri.fabricName,
              })
            )
        )
        .sort((a, b) => new Date(b.issuedAt || b.issuedDate).getTime() - new Date(a.issuedAt || a.issuedDate).getTime());
      if (sortedVouchers.length > 0) {
        lastReturnBy = sortedVouchers[0].issuedBy;
        lastCustomerName = sortedVouchers[0].customerName;
      } else {
        const inlineReturnSale = [...(sales || [])]
          .filter(
            (s) =>
              s &&
              s.status !== 'voided' &&
              (s.items || []).some(
                (it) =>
                  it.isReturn &&
                  !it.isReturnVoucherRedemption &&
                  matchesProduct({
                    fabricId: it.fabric?.id || (it as any).fabricId,
                    fabricCode: it.fabric?.code || (it as any).fabricCode || (it as any).code,
                    barcode: it.fabric?.barcode || (it as any).barcode,
                    fabricName: it.fabric?.name || (it as any).fabricName || (it as any).name,
                  })
              )
          )
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];
        if (inlineReturnSale) {
          lastReturnBy = inlineReturnSale.cashierName;
          lastCustomerName = inlineReturnSale.customerName;
        }
      }
    }

    const primaryLocEntry = Object.entries(fab.stockByLocation || {}).find(([, q]) => Number(q) > 0);
    const primaryLocationId = primaryLocEntry?.[0] || locations[0]?.id || 'all';
    const fraudSignature = `${fab.id}:${reasons.join('+')}:${stats.totalAlreadyReturnedQty}:${stats.currentTotalStock}`;
    const displayId = fab.barcode || fab.code || fab.id;

    findings.push({
      id: `fraud_${fab.id}_${reasons[0]}`,
      fraudSignature,
      fabricId: fab.id,
      fabricName: fab.name,
      fabricCode: fab.code,
      barcode: fab.barcode || '',
      matchedProductIds: stats.matchedProductIds,
      currentStock: stats.currentTotalStock,
      totalArrivedQty: stats.hasPurchaseHistory ? stats.explicitNetArrivedQty : stats.effectiveTotalArrivedQty,
      hasPurchaseHistory: stats.hasPurchaseHistory,
      totalSoldQty: stats.totalSoldQty,
      totalReturnedQty: stats.totalAlreadyReturnedQty,
      excessQty: Number(excessQty.toFixed(2)),
      reasons,
      reasonLabels,
      duplicateBills,
      lastReturnBy,
      lastCustomerName,
      primaryLocationId,
      severity: 'critical',
      summary: `Fraud Scan: ${fab.name} (${displayId}) — ${reasonLabels[0]}`,
      details: `${reasonLabels.join(' | ')} • Arrived: ${stats.hasPurchaseHistory ? stats.explicitNetArrivedQty : stats.effectiveTotalArrivedQty}, Sold: ${stats.totalSoldQty}, Returned: ${stats.totalAlreadyReturnedQty}, Current Stock: ${stats.currentTotalStock}${lastReturnBy ? ` • Last Return Processed By: ${lastReturnBy}` : ''}${lastCustomerName ? ` (${lastCustomerName})` : ''}`,
    });
  }

  return {
    scannedAt,
    scannedProductsCount: fabrics.length,
    flaggedCount: findings.length,
    findings,
  };
}

export interface ManualStockAdjustmentBranchChange {
  locationId: string;
  locationName: string;
  previousQty: number;
  newQty: number;
  delta: number;
}

export interface ManualStockAdjustmentAnomaly {
  fabricId: string;
  fabricName: string;
  fabricCode: string;
  barcode: string;
  direction: 'increase' | 'decrease' | 'rebalance';
  netDelta: number;
  totalPreviousQty: number;
  totalNewQty: number;
  branchChanges: ManualStockAdjustmentBranchChange[];
  summary: string;
  details: string;
}

/**
 * Detects manual increases or decreases to product stock quantities across branches or variants
 * so managers & super admins receive an immediate Dashboard audit alert.
 */
export function detectManualStockAdjustment(
  existing: FabricItem,
  updates: Partial<FabricItem>,
  locations: Location[] = []
): ManualStockAdjustmentAnomaly | null {
  if (!existing || (updates.stockByLocation === undefined && updates.variants === undefined)) {
    return null;
  }

  const computeEffectiveStockMap = (
    stockMap?: Record<string, number>,
    variants?: FabricItem['variants']
  ): Record<string, number> => {
    if (stockMap && Object.keys(stockMap).length > 0) {
      return { ...stockMap };
    }
    if (variants && variants.length > 0) {
      const rolled: Record<string, number> = {};
      variants.forEach((v) => {
        Object.entries(v.stockByLocation || {}).forEach(([locId, qty]) => {
          rolled[locId] = Number(((rolled[locId] || 0) + Number(qty || 0)).toFixed(2));
        });
      });
      return rolled;
    }
    return { ...(stockMap || {}) };
  };

  const prevMap = computeEffectiveStockMap(existing.stockByLocation, existing.variants);
  const nextMap =
    updates.stockByLocation !== undefined
      ? updates.stockByLocation
      : computeEffectiveStockMap(undefined, updates.variants);

  const allLocIds = new Set([...Object.keys(prevMap), ...Object.keys(nextMap)]);
  const branchChanges: ManualStockAdjustmentBranchChange[] = [];
  let totalPreviousQty = 0;
  let totalNewQty = 0;

  allLocIds.forEach((locId) => {
    const previousQty = Number(Number(prevMap[locId] || 0).toFixed(2));
    const newQty = Number(Number(nextMap[locId] || 0).toFixed(2));
    totalPreviousQty += previousQty;
    totalNewQty += newQty;
    const delta = Number((newQty - previousQty).toFixed(2));
    if (Math.abs(delta) > 0.0001) {
      const locName = locations.find((l) => l.id === locId)?.name || locId;
      branchChanges.push({
        locationId: locId,
        locationName: locName,
        previousQty,
        newQty,
        delta,
      });
    }
  });

  if (branchChanges.length === 0) {
    return null;
  }

  totalPreviousQty = Number(totalPreviousQty.toFixed(2));
  totalNewQty = Number(totalNewQty.toFixed(2));
  const netDelta = Number((totalNewQty - totalPreviousQty).toFixed(2));
  const direction: ManualStockAdjustmentAnomaly['direction'] =
    netDelta > 0.0001 ? 'increase' : netDelta < -0.0001 ? 'decrease' : 'rebalance';

  const unitLabel = existing.unit === 'pieces' ? 'pcs' : 'm';
  const signDelta = `${netDelta > 0 ? '+' : ''}${netDelta}${unitLabel}`;
  const actionVerb =
    direction === 'increase'
      ? `increased (${signDelta})`
      : direction === 'decrease'
      ? `decreased (${signDelta})`
      : 'rebalanced across branches';

  const branchSummary = branchChanges
    .map(
      (b) =>
        `${b.locationName}: ${b.previousQty}${unitLabel} -> ${b.newQty}${unitLabel} (${b.delta > 0 ? '+' : ''}${b.delta}${unitLabel})`
    )
    .join(' | ');

  return {
    fabricId: existing.id,
    fabricName: existing.name,
    fabricCode: existing.code,
    barcode: existing.barcode || '',
    direction,
    netDelta,
    totalPreviousQty,
    totalNewQty,
    branchChanges,
    summary: `Manual stock ${actionVerb}: ${existing.name} (${existing.code || existing.barcode || existing.id})`,
    details: `${branchSummary} • Total Stock: ${totalPreviousQty}${unitLabel} -> ${totalNewQty}${unitLabel}`,
  };
}




