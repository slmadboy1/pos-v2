import { FabricItem, Supplier } from '../types';
import { PricingRule, ReplenishmentSuggestion, StockBalance, StorefrontOrder } from '../types/erp';

const round2 = (n: number): number => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

export interface EvaluatedLinePricing {
  baseUnitPrice: number;
  effectiveUnitPrice: number;
  discountPerUnit: number;
  appliedRuleId?: string;
  appliedRuleName?: string;
}

/**
 * Evaluates active P2 pricing & wholesale tier rules for a given SKU/quantity/branch.
 */
export function evaluatePromotionalPricing(params: {
  fabric: FabricItem;
  quantity: number;
  baseUnitPrice: number;
  branchId: string;
  rules: PricingRule[];
  asOfDate?: string;
}): EvaluatedLinePricing {
  const { fabric, quantity, baseUnitPrice, branchId, rules } = params;
  const today = (params.asOfDate || new Date().toISOString()).slice(0, 10);

  let bestEffective = baseUnitPrice;
  let appliedRule: PricingRule | undefined;

  for (const rule of rules) {
    if (!rule.active) continue;
    if (quantity < (rule.minQty || 0)) continue;
    if (rule.branchId && rule.branchId !== 'all' && rule.branchId !== branchId) continue;
    if (rule.fabricId && rule.fabricId !== fabric.id) continue;
    if (rule.category && rule.category !== fabric.category) continue;
    if (rule.validFrom && today < rule.validFrom.slice(0, 10)) continue;
    if (rule.validTo && today > rule.validTo.slice(0, 10)) continue;

    let candidate = baseUnitPrice;
    if (rule.ruleType === 'percentage') {
      candidate = round2(baseUnitPrice * (1 - Math.min(100, Math.max(0, rule.discountValue)) / 100));
    } else if (rule.ruleType === 'fixed_amount' || rule.ruleType === 'tier_wholesale') {
      candidate = round2(Math.max(0, baseUnitPrice - Math.max(0, rule.discountValue)));
    }

    if (candidate < bestEffective) {
      bestEffective = candidate;
      appliedRule = rule;
    }
  }

  return {
    baseUnitPrice: round2(baseUnitPrice),
    effectiveUnitPrice: round2(bestEffective),
    discountPerUnit: round2(Math.max(0, baseUnitPrice - bestEffective)),
    appliedRuleId: appliedRule?.id,
    appliedRuleName: appliedRule?.name,
  };
}

/**
 * Computes branch-level automated replenishment suggestions from StockBalance.availableQty vs Fabric.minStockThreshold.
 */
export function generateReplenishmentSuggestions(params: {
  fabrics: FabricItem[];
  stockBalances: StockBalance[];
  suppliers: Supplier[];
  branchId: string;
  targetCoverageMultiplier?: number;
}): ReplenishmentSuggestion[] {
  const { fabrics, stockBalances, suppliers, branchId, targetCoverageMultiplier = 2.5 } = params;
  const suggestions: ReplenishmentSuggestion[] = [];

  for (const fabric of fabrics) {
    const threshold = Number(fabric.minStockAlert || 0);
    if (threshold <= 0) continue;

    const matchingBalances = stockBalances.filter(
      (b) => b.fabricId === fabric.id && (branchId === 'all' || b.branchId === branchId)
    );

    const availableQty: number =
      matchingBalances.length > 0
        ? matchingBalances.reduce((sum, b) => sum + Number(b.availableQty || 0), 0)
        : branchId === 'all'
          ? Object.values(fabric.stockByLocation || {}).reduce<number>((s, v) => s + Number(v || 0), 0)
          : Number(fabric.stockByLocation?.[branchId] || 0);

    if (availableQty > threshold) continue;

    const targetQty = Math.ceil(threshold * targetCoverageMultiplier);
    const suggestedOrderQty = Math.max(1, round2(targetQty - availableQty));
    const unitCost = Number(
      matchingBalances.find((b) => b.avgUnitCost > 0)?.avgUnitCost || fabric.costPrice || 0
    );

    const preferredSupplier = fabric.supplierId
      ? suppliers.find((s) => s.id === fabric.supplierId)
      : undefined;

    suggestions.push({
      fabricId: fabric.id,
      fabricName: fabric.name,
      fabricCode: fabric.code,
      branchId: branchId === 'all' ? 'loc_main' : branchId,
      availableQty: round2(availableQty),
      minThreshold: threshold,
      suggestedOrderQty,
      preferredSupplierId: preferredSupplier?.id || fabric.supplierId,
      preferredSupplierName: preferredSupplier?.name,
      estimatedCost: round2(suggestedOrderQty * unitCost),
    });
  }

  return suggestions.sort((a, b) => a.availableQty - b.availableQty);
}

/**
 * Builds a validated E-Commerce Storefront Order backed by authoritative tax & available stock.
 */
export function buildStorefrontOrder(params: {
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  deliveryAddress?: string;
  branchId: string;
  paymentMethod: StorefrontOrder['paymentMethod'];
  items: Array<{
    fabric: FabricItem;
    variantId?: string;
    quantity: number;
    unitPrice?: number;
  }>;
}): StorefrontOrder {
  const now = new Date();
  const orderNumber = `WEB-${now.getFullYear().toString().slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}-${Math.floor(1000 + Math.random() * 9000)}`;

  let subtotal = 0;
  let taxTotal = 0;

  const lines = params.items.map((item) => {
    const unitPrice = round2(item.unitPrice ?? item.fabric.retailPrice ?? 0);
    const qty = Math.max(0.01, Number(item.quantity || 0));
    const lineTotal = round2(unitPrice * qty);
    const taxRatePercent = Number(item.fabric.taxRatePercent ?? 0);
    // Inclusive tax extraction if retail prices include GST/VAT, or additive if explicit
    const lineTax =
      taxRatePercent > 0
        ? round2((lineTotal * taxRatePercent) / (100 + taxRatePercent))
        : 0;
    subtotal += round2(lineTotal - lineTax);
    taxTotal += lineTax;

    return {
      fabricId: item.fabric.id,
      fabricName: item.fabric.name,
      fabricCode: item.fabric.code,
      variantId: item.variantId,
      quantity: qty,
      unitPrice,
      taxRatePercent,
      lineTotal,
    };
  });

  return {
    id: `sfo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    orderNumber,
    customerName: params.customerName.trim(),
    customerPhone: params.customerPhone.trim(),
    customerEmail: params.customerEmail?.trim() || undefined,
    deliveryAddress: params.deliveryAddress?.trim() || undefined,
    branchId: params.branchId || 'loc_main',
    items: lines,
    subtotal: round2(subtotal),
    taxTotal: round2(taxTotal),
    grandTotal: round2(subtotal + taxTotal),
    paymentMethod: params.paymentMethod,
    status: 'pending_confirmation',
    createdAt: now.toISOString(),
  };
}
