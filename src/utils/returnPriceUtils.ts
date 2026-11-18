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

