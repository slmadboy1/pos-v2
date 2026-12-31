import {
  CartItem,
  CashTransaction,
  FabricItem,
  ReturnExchangeRecord,
  SaleTransaction,
} from '../types';

export interface ProfitMetricsSummary {
  grossSales: number;
  totalDiscounts: number;
  posReturns: number;
  standaloneReturns: number;
  totalReturns: number;
  netSalesExclTax: number;
  totalTaxCollected: number;
  netSalesInclTax: number;
  soldCogs: number;
  returnedCogs: number;
  netCogs: number;
  grossProfit: number;
  grossMarginPercent: number;
  operatingExpenses: number;
  netProfit: number;
  netMarginPercent: number;
}

export function resolveCartItemCostPrice(
  item: CartItem,
  fabrics: FabricItem[]
): number {
  const inlineCost = item?.fabric?.costPrice;
  if (typeof inlineCost === 'number' && !isNaN(inlineCost) && inlineCost > 0) {
    return inlineCost;
  }
  const fabId = item?.fabric?.id || (item as any)?.fabricId;
  const fabCode = item?.fabric?.code || (item as any)?.fabricCode;
  const matched = fabrics.find(
    (f) => (fabId && f.id === fabId) || (fabCode && f.code === fabCode)
  );
  return Number(matched?.costPrice ?? inlineCost ?? 0) || 0;
}

export function resolveReturnedItemCostPrice(
  ri: { fabricId: string; fabricCode?: string },
  fabrics: FabricItem[]
): number {
  const matched = fabrics.find(
    (f) =>
      (ri.fabricId && f.id === ri.fabricId) ||
      (ri.fabricCode && f.code === ri.fabricCode)
  );
  return Number(matched?.costPrice ?? 0) || 0;
}

export function isSaleVoided(sale: Partial<SaleTransaction> | null | undefined): boolean {
  if (!sale) return false;
  if ((sale as any).isVoided === true) return true;
  const st = String((sale as any).status || '').trim().toLowerCase();
  const pst = String((sale as any).paymentStatus || '').trim().toLowerCase();
  return (
    st === 'voided' ||
    st === 'cancelled' ||
    st === 'canceled' ||
    st === 'void' ||
    pst === 'voided' ||
    pst === 'cancelled' ||
    pst === 'canceled' ||
    pst === 'void'
  );
}

export function computePnlMetrics(params: {
  sales: SaleTransaction[];
  returns?: ReturnExchangeRecord[];
  fabrics: FabricItem[];
  cashTransactions: CashTransaction[];
}): ProfitMetricsSummary {
  const { sales = [], returns = [], fabrics = [], cashTransactions = [] } = params;

  let grossSales = 0;
  let totalDiscounts = 0;
  let posReturns = 0;
  let standaloneReturns = 0;
  let totalTaxCollected = 0;
  let soldCogs = 0;
  let returnedCogs = 0;

  sales.forEach((sale) => {
    if (!sale || isSaleVoided(sale)) {
      return;
    }

    const rawDiscount = Number(sale.discountTotal) || 0;
    const loyaltyDiscount = Number(sale.loyaltyDiscount) || 0;
    const saleTax = Number(sale.taxTotal) || 0;
    const grandTotal = Number(sale.grandTotal) || 0;
    const creditReturnAmt = Number(sale.creditReturnAmount) || 0;
    const items = Array.isArray(sale.items) ? sale.items : [];

    let soldLineValue = 0;
    let returnedLineValue = 0;
    let hasReturnLines = false;

    items.forEach((item) => {
      if (!item) return;
      const qty = Number(item.quantity) || 0;
      const unitPrice = Number(
        item.unitPrice ?? (item as any).price ?? item.fabric?.retailPrice ?? 0
      );
      const lineValue = qty * unitPrice;
      const costPerUnit = resolveCartItemCostPrice(item, fabrics);
      const lineCost = qty * costPerUnit;

      if (item.isReturn) {
        hasReturnLines = true;
        returnedLineValue += lineValue;
        returnedCogs += lineCost;
      } else {
        soldLineValue += lineValue;
        soldCogs += lineCost;
      }
    });

    const netGrossBase = hasReturnLines
      ? soldLineValue - returnedLineValue
      : Number(sale.subtotal ?? soldLineValue);

    // Prevent double-subtraction on historical POS bills where discountTotal already included loyaltyDiscount
    const loyaltyAlreadyInsideDiscountTotal =
      loyaltyDiscount > 0 &&
      rawDiscount >= loyaltyDiscount - 0.01 &&
      grandTotal >= 0 &&
      Math.abs(netGrossBase - rawDiscount + saleTax - grandTotal) < 0.5 &&
      Math.abs(netGrossBase - rawDiscount - loyaltyDiscount + saleTax - grandTotal) >= 0.5;

    const saleDiscount = loyaltyAlreadyInsideDiscountTotal
      ? rawDiscount
      : rawDiscount + loyaltyDiscount;

    totalDiscounts += saleDiscount;
    totalTaxCollected += saleTax;

    if (hasReturnLines) {
      grossSales += soldLineValue;
      posReturns += returnedLineValue;
    } else if (grandTotal < 0) {
      // Legacy pure refund invoice with negative grandTotal
      posReturns += Math.abs(grandTotal);
    } else if (creditReturnAmt > 0 && grandTotal === 0) {
      // Credit adjustment return receipt with grandTotal clamped to 0
      posReturns += creditReturnAmt;
    } else {
      const baseGross =
        sale.subtotal !== undefined && sale.subtotal !== null
          ? Number(sale.subtotal) || 0
          : Math.max(0, grandTotal + saleDiscount - saleTax);
      grossSales += Math.max(0, baseGross);
    }
  });

  // Standalone Return & Exchange Terminal records
  returns.forEach((ret) => {
    if (!ret) return;
    const returnedVal =
      Number(ret.totalRefundValue) ||
      (Array.isArray(ret.returnedItems)
        ? ret.returnedItems.reduce(
            (sum, ri) => sum + (Number(ri?.refundAmount) || 0),
            0
          )
        : 0);

    standaloneReturns += Math.max(0, returnedVal);

    if (Array.isArray(ret.returnedItems)) {
      ret.returnedItems.forEach((ri) => {
        if (!ri) return;
        const qty = Number(ri.quantity) || 0;
        const costPerUnit = resolveReturnedItemCostPrice(ri, fabrics);
        returnedCogs += qty * costPerUnit;
      });
    }

    if (
      ret.type === 'exchange' &&
      Array.isArray(ret.exchangeItems) &&
      ret.exchangeItems.length > 0
    ) {
      const exchVal =
        ret.exchangeItemsTotal !== undefined
          ? Number(ret.exchangeItemsTotal) || 0
          : ret.exchangeItems.reduce((sum, ei) => {
              const qty = Number(ei?.quantity) || 0;
              const price = Number(
                ei?.unitPrice ?? (ei as any)?.price ?? ei?.fabric?.retailPrice ?? 0
              );
              return sum + qty * price;
            }, 0);

      grossSales += Math.max(0, exchVal);

      ret.exchangeItems.forEach((ei) => {
        if (!ei) return;
        const qty = Number(ei.quantity) || 0;
        const costPerUnit = resolveCartItemCostPrice(ei, fabrics);
        soldCogs += qty * costPerUnit;
      });
    }
  });

  const totalReturns = posReturns + standaloneReturns;
  const netSalesExclTax = grossSales - totalDiscounts - totalReturns;
  const netSalesInclTax = netSalesExclTax + totalTaxCollected;
  const netCogs = Math.max(0, soldCogs - returnedCogs);
  const grossProfit = netSalesExclTax - netCogs;
  const grossMarginPercent =
    netSalesExclTax > 0 ? (grossProfit / netSalesExclTax) * 100 : 0;

  // Strict operating expenses only (exclude cash refunds with category='sale', bank deposits, supplier payments)
  const operatingExpenses = cashTransactions
    .filter(
      (tx) =>
        tx &&
        tx.type === 'cash_out' &&
        (tx.category === 'petty_cash' || tx.category === 'expense')
    )
    .reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);

  const netProfit = grossProfit - operatingExpenses;
  const netMarginPercent =
    netSalesExclTax > 0 ? (netProfit / netSalesExclTax) * 100 : 0;

  return {
    grossSales: parseFloat(grossSales.toFixed(2)),
    totalDiscounts: parseFloat(totalDiscounts.toFixed(2)),
    posReturns: parseFloat(posReturns.toFixed(2)),
    standaloneReturns: parseFloat(standaloneReturns.toFixed(2)),
    totalReturns: parseFloat(totalReturns.toFixed(2)),
    netSalesExclTax: parseFloat(netSalesExclTax.toFixed(2)),
    totalTaxCollected: parseFloat(totalTaxCollected.toFixed(2)),
    netSalesInclTax: parseFloat(netSalesInclTax.toFixed(2)),
    soldCogs: parseFloat(soldCogs.toFixed(2)),
    returnedCogs: parseFloat(returnedCogs.toFixed(2)),
    netCogs: parseFloat(netCogs.toFixed(2)),
    grossProfit: parseFloat(grossProfit.toFixed(2)),
    grossMarginPercent: parseFloat(grossMarginPercent.toFixed(2)),
    operatingExpenses: parseFloat(operatingExpenses.toFixed(2)),
    netProfit: parseFloat(netProfit.toFixed(2)),
    netMarginPercent: parseFloat(netMarginPercent.toFixed(2)),
  };
}
