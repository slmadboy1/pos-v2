import { CartItem, Location, SaleTransaction } from '../types';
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
