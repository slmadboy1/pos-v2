import { CartItem } from '../types';

/**
 * Applies a manually entered product line total (not bill net total) to a specific cart item.
 * - If newLineTotal <= lineGross: keeps catalog unitPrice intact, converts the remaining difference
 *   into a fixed discount, and locks per-unit effective price = newLineTotal / quantity.
 * - If newLineTotal > lineGross: updates unitPrice = newLineTotal / quantity, clears discounts,
 *   and locks per-unit effective price = newLineTotal / quantity.
 * Subsequent quantity changes keep using that derived per-unit price until a new line total or
 * manual discount is entered.
 */
export function applyCartLineTotalOverride(item: CartItem, rawNewTotal: number): CartItem {
  const qty = Math.max(0.01, Number(item.quantity || 1));
  const safeTotal = Number.isFinite(rawNewTotal) && rawNewTotal >= 0 ? Number(rawNewTotal.toFixed(2)) : 0;
  const derivedUnitPrice = Number((safeTotal / qty).toFixed(6));
  const lineGross = Number((qty * Number(item.unitPrice || 0)).toFixed(2));

  if (safeTotal <= lineGross) {
    const fixedDiscount = Number(Math.max(0, lineGross - safeTotal).toFixed(2));
    return {
      ...item,
      discountType: 'fixed',
      discountAmount: fixedDiscount,
      discountPercent: 0,
      lockedUnitPriceAfterDiscount: derivedUnitPrice,
      customLineTotal: safeTotal,
    };
  }

  return {
    ...item,
    unitPrice: Number((safeTotal / qty).toFixed(2)),
    discountType: 'fixed',
    discountAmount: 0,
    discountPercent: 0,
    lockedUnitPriceAfterDiscount: derivedUnitPrice,
    customLineTotal: safeTotal,
  };
}

/**
 * Recalculates a cart item when its quantity changes.
 * If the item has a locked per-unit rate from a prior custom line-total edit
 * (e.g. 4 goods set to 2000 -> 500/unit; reduced to 3 goods -> 3 * 500 = 1500),
 * preserves that exact per-unit effective price until a new value is entered.
 */
export function recalculateCartItemForQuantityChange(item: CartItem, newQty: number): CartItem {
  const validQty = Math.max(0.01, Number(newQty || 1));

  if (
    !item.isReturn &&
    item.lockedUnitPriceAfterDiscount !== undefined &&
    Number.isFinite(item.lockedUnitPriceAfterDiscount)
  ) {
    const unitRate = Number(item.unitPrice || 0);
    const newLineGross = Number((validQty * unitRate).toFixed(2));
    const targetLineTotal = Number((validQty * item.lockedUnitPriceAfterDiscount).toFixed(2));

    if (targetLineTotal <= newLineGross) {
      const nextDiscount = Number(Math.max(0, newLineGross - targetLineTotal).toFixed(2));
      return {
        ...item,
        quantity: validQty,
        discountType: 'fixed',
        discountAmount: nextDiscount,
        discountPercent: 0,
        customLineTotal: targetLineTotal,
      };
    }

    return {
      ...item,
      quantity: validQty,
      unitPrice: Number(item.lockedUnitPriceAfterDiscount.toFixed(2)),
      discountType: 'fixed',
      discountAmount: 0,
      discountPercent: 0,
      customLineTotal: targetLineTotal,
    };
  }

  let discountAmount = item.discountAmount;
  if (item.discountType === 'fixed' && item.fabric.discountType === 'fixed' && item.fabric.discountValue) {
    discountAmount = Number((item.fabric.discountValue * validQty).toFixed(2));
  } else if (item.discountType === 'fixed' && discountAmount) {
    discountAmount = Math.min(Number((validQty * item.unitPrice).toFixed(2)), discountAmount);
  }

  return {
    ...item,
    quantity: validQty,
    discountAmount,
  };
}
