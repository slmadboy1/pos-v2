import { CartItem, AdditionalDiscountConfig } from '../types';

/**
 * Distribute additional bill-level discount across cart items.
 * Supports:
 * 1. 'equal' split: Divides the discount equally among all products (with headroom adjustment).
 * 2. 'proportional' split: Divides the discount based on product price weight.
 */
export function distributeAdditionalDiscount(
  cart: CartItem[],
  config: AdditionalDiscountConfig | null
): CartItem[] {
  if (!cart || cart.length === 0 || !config || config.amount <= 0) {
    return cart.map((item) => ({ ...item, allocatedAdditionalDiscount: 0 }));
  }

  // Calculate net value of each line item before additional discount (line gross minus line discount)
  // Returned items are excluded from receiving additional bill discounts
  const lineNets = cart.map((item) => {
    if (item.isReturn) return 0;
    const lineGross = item.quantity * item.unitPrice;
    let lineDisc = 0;
    if (item.discountType === 'fixed') {
      lineDisc = Math.min(lineGross, Math.max(0, item.discountAmount || 0));
    } else {
      const pct = Math.min(100, Math.max(0, item.discountPercent || 0));
      lineDisc = lineGross * (pct / 100);
    }
    return Math.max(0, lineGross - lineDisc);
  });

  const totalNet = lineNets.reduce((sum, n) => sum + n, 0);
  const targetDiscount = Math.min(totalNet, Math.max(0, config.amount));

  if (targetDiscount <= 0 || totalNet <= 0) {
    return cart.map((item) => ({ ...item, allocatedAdditionalDiscount: 0 }));
  }

  const allocations: number[] = new Array(cart.length).fill(0);

  if (config.distributionMethod === 'equal') {
    // Equal distribution with boundary clamping
    let remainingDiscount = targetDiscount;
    let activeIndices = cart.map((_, idx) => idx);

    let loopGuard = 0;
    while (remainingDiscount > 0.005 && activeIndices.length > 0 && loopGuard < 20) {
      loopGuard++;
      const equalShare = remainingDiscount / activeIndices.length;
      const saturatedIndices: number[] = [];

      for (const idx of activeIndices) {
        const headroom = lineNets[idx] - allocations[idx];
        if (headroom <= 0) {
          saturatedIndices.push(idx);
          continue;
        }

        if (equalShare >= headroom) {
          allocations[idx] += headroom;
          remainingDiscount -= headroom;
          saturatedIndices.push(idx);
        } else {
          allocations[idx] += equalShare;
          remainingDiscount -= equalShare;
        }
      }

      if (saturatedIndices.length === 0 || saturatedIndices.length === activeIndices.length) {
        break;
      }
      activeIndices = activeIndices.filter((i) => !saturatedIndices.includes(i));
    }
  } else {
    // Proportional distribution based on item value
    for (let i = 0; i < cart.length; i++) {
      const ratio = lineNets[i] / totalNet;
      allocations[i] = Math.min(lineNets[i], targetDiscount * ratio);
    }
  }

  // Round to 2 decimal places
  const roundedAllocations = allocations.map((a) => Math.round(a * 100) / 100);
  const sumRounded = roundedAllocations.reduce((sum, a) => sum + a, 0);
  const diff = Math.round((targetDiscount - sumRounded) * 100) / 100;

  // Distribute penny rounding difference to the first item that has capacity
  if (Math.abs(diff) >= 0.01 && roundedAllocations.length > 0) {
    for (let i = 0; i < roundedAllocations.length; i++) {
      const candidate = Math.round((roundedAllocations[i] + diff) * 100) / 100;
      if (candidate <= lineNets[i] && candidate >= 0) {
        roundedAllocations[i] = candidate;
        break;
      }
    }
  }

  return cart.map((item, idx) => ({
    ...item,
    allocatedAdditionalDiscount: roundedAllocations[idx] || 0,
  }));
}
