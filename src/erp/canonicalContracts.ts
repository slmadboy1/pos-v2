/**
 * Canonical ERP Payload Contracts & Pre-Ledger Validators
 *
 * Bridges UI domain objects (e.g. POS CartItem, GRNItem, StockTransferItem, TailoringOrder)
 * and backend transactional routes so line normalization, variant resolution, and strict
 * validation share one single deterministic implementation.
 */

export interface CanonicalSaleLineItem {
  fabricId: string;
  fabricName: string;
  variantId: string;
  quantity: number;
  unitPrice: number;
  costAtSale?: number;
  taxRatePercent: number;
  discountPercent: number;
  isReturn: boolean;
  raw: any;
}

export function normalizeSaleLineItem(item: any): CanonicalSaleLineItem {
  const fabricId = String(item?.fabric?.id || item?.fabricId || '').trim();
  const fabricName = String(
    item?.fabric?.name || item?.fabricName || fabricId || 'Unknown Fabric'
  ).trim();
  const variantId =
    String(item?.selectedVariantId || item?.variantId || 'base').trim() || 'base';
  const rawQty = Number(item?.quantity ?? item?.qty ?? 0);
  const quantity = Number.isFinite(rawQty) ? Math.abs(rawQty) : 0;
  const rawUnitPrice = item?.unitPrice ?? item?.fabric?.retailPrice ?? 0;
  const unitPrice = Number.isFinite(Number(rawUnitPrice)) ? Number(rawUnitPrice) : 0;
  const costAtSale =
    item?.costAtSale !== undefined && Number.isFinite(Number(item.costAtSale))
      ? Number(item.costAtSale)
      : undefined;
  const taxRatePercent = Number(
    item?.taxRatePercent ?? item?.fabric?.taxRatePercent ?? 0
  );
  const discountPercent = Number(item?.discountPercent ?? 0);

  return {
    fabricId,
    fabricName,
    variantId,
    quantity,
    unitPrice,
    costAtSale,
    taxRatePercent: Number.isFinite(taxRatePercent) ? taxRatePercent : 0,
    discountPercent: Number.isFinite(discountPercent) ? discountPercent : 0,
    isReturn: Boolean(item?.isReturn),
    raw: item,
  };
}

export function validateSalePayloadPreLedger(sale: any): {
  saleId: string;
  invoiceNumber: string;
  locationId: string;
  lines: CanonicalSaleLineItem[];
} {
  if (!sale || typeof sale !== 'object') {
    throw new Error('Sale payload object is required.');
  }
  const saleId = String(sale.id || '').trim();
  const invoiceNumber = String(sale.invoiceNumber || '').trim();
  const locationId = String(sale.locationId || '').trim();
  if (!saleId) throw new Error('Sale validation failed: missing sale id.');
  if (!invoiceNumber) throw new Error('Sale validation failed: missing invoiceNumber.');
  if (!locationId) throw new Error('Sale validation failed: missing branch locationId.');

  const rawItems = Array.isArray(sale.items) ? sale.items : [];
  if (rawItems.length === 0) {
    throw new Error(`Sale ${invoiceNumber} requires at least one line item.`);
  }

  const lines = rawItems.map((raw, idx) => {
    const norm = normalizeSaleLineItem(raw);
    if (!norm.fabricId) {
      throw new Error(`Sale ${invoiceNumber} line #${idx + 1} is missing fabricId.`);
    }
    if (!Number.isFinite(norm.quantity) || norm.quantity <= 0) {
      throw new Error(
        `Sale ${invoiceNumber} line "${norm.fabricName}" requires a positive quantity.`
      );
    }
    if (!Number.isFinite(norm.unitPrice) || norm.unitPrice < 0) {
      throw new Error(
        `Sale ${invoiceNumber} line "${norm.fabricName}" has an invalid unitPrice.`
      );
    }
    return norm;
  });

  const grandTotal = Number(sale.grandTotal ?? 0);
  if (!Number.isFinite(grandTotal) || grandTotal < 0) {
    throw new Error(`Sale ${invoiceNumber} has an invalid negative or non-finite grandTotal.`);
  }

  if (sale.payments && typeof sale.payments === 'object') {
    for (const key of ['cash', 'card', 'upiOnline', 'cheque', 'creditHandExchange'] as const) {
      const val = Number(sale.payments[key] ?? 0);
      if (!Number.isFinite(val) || val < 0) {
        throw new Error(`Sale ${invoiceNumber} has invalid payment amount for "${key}".`);
      }
    }
  }

  return { saleId, invoiceNumber, locationId, lines };
}

export interface CanonicalGrnLineItem {
  fabricId: string;
  fabricName: string;
  variantId: string;
  acceptedMeters: number;
  unitCostRate: number;
}

export function normalizeGrnLineItem(item: any): CanonicalGrnLineItem {
  const fabricId = String(item?.fabricIdTarget || item?.fabricId || '').trim();
  const fabricName = String(item?.fabricName || fabricId || 'Unknown Item').trim();
  const variantId = String(item?.variantId || 'base').trim() || 'base';
  const acceptedMeters = Number(item?.acceptedMeters ?? item?.acceptedQty ?? 0);
  const unitCostRate = Number(item?.unitCostRate ?? item?.unitCost ?? item?.costPerUnit ?? 0);
  return {
    fabricId,
    fabricName,
    variantId,
    acceptedMeters: Number.isFinite(acceptedMeters) ? acceptedMeters : 0,
    unitCostRate: Number.isFinite(unitCostRate) ? unitCostRate : 0,
  };
}

export interface CanonicalTransferLineItem {
  fabricId: string;
  fabricName: string;
  variantId: string;
  dispatchedQty: number;
  receivedQty: number;
  unitCostPrice?: number;
}

export function normalizeTransferLineItem(
  item: any,
  verifiedItems?: Array<{ fabricId: string; metersReceived?: number; receivedQty?: number }>
): CanonicalTransferLineItem {
  const fabricId = String(item?.fabricId || '').trim();
  const fabricName = String(item?.fabricName || fabricId || 'Unknown Fabric').trim();
  const variantId = String(item?.variantId || 'base').trim() || 'base';
  const dispatchedQty = Number(
    item?.metersToTransfer ?? item?.metersTransferred ?? item?.dispatchedQty ?? item?.quantity ?? 0
  );
  const match = Array.isArray(verifiedItems)
    ? verifiedItems.find((v) => v.fabricId === fabricId)
    : undefined;
  const receivedQty =
    match !== undefined
      ? Number(match.metersReceived ?? match.receivedQty ?? 0)
      : dispatchedQty;

  return {
    fabricId,
    fabricName,
    variantId,
    dispatchedQty: Number.isFinite(dispatchedQty) ? dispatchedQty : 0,
    receivedQty: Number.isFinite(receivedQty) ? receivedQty : 0,
    unitCostPrice:
      item?.unitCostPrice !== undefined && Number.isFinite(Number(item.unitCostPrice))
        ? Number(item.unitCostPrice)
        : undefined,
  };
}

export function normalizeTailoringOrderConsumption(order: any): {
  fabricId: string;
  variantId: string;
  meters: number;
} {
  const fabricId = String(order?.linkedFabricId || order?.fabricId || order?.fabric?.id || '').trim();
  const variantId =
    String(order?.linkedFabricVariantId || order?.variantId || 'base').trim() || 'base';
  const meters = Number(
    order?.fabricMetersConsumed ??
      order?.metersConsumed ??
      order?.storeFabricMeters ??
      order?.clothMetersRequired ??
      0
  );
  return {
    fabricId,
    variantId,
    meters: Number.isFinite(meters) ? meters : 0,
  };
}
