/**
 * Server-Authoritative Sale Pricing, Payment Reconciliation & Financial Side-Effect Engine
 *
 * Security principle: The browser is completely untrusted.
 * Clients submit intent (product/variant IDs, quantities, requested price tier, payment intent,
 * and optional manager override token). The server resolves authoritative product/variant/pricing
 * data from the database and computes/enforces:
 *   1. Authoritative unit price & permitted tier (retail / wholesale / offer / pricingRule)
 *   2. Quantity pricing & authorized discounts (rejecting silent price reductions without override)
 *   3. Tax calculation & grand total reconciliation
 *   4. Payment reconciliation (preventing underpayment / negative payments)
 *   5. Return voucher balance & status verification
 *   6. Server-derived cash movement, credit tx, cheque amount, and atomic shift deltas
 */

import {
  AuthoritativeSaleChannel,
  CashTransaction,
  CustomerCreditTransaction,
  FabricItem,
  PricingRule,
  ReturnVoucher,
  SaleChannel,
  SaleTransaction,
} from '../types';

export function roundMoney(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

export function roundQty(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 10000) / 10000;
}

export const SECURITY_TOLERANCE = 0.05;

export interface SaleReconciliationContext {
  fabricsById: Map<string, FabricItem | Record<string, any>>;
  pricingRules?: Array<PricingRule | Record<string, any>>;
  storeSettings?: Record<string, any> | null;
  vouchersById?: Map<string, ReturnVoucher | Record<string, any>>;
  hasDiscountOverride: boolean;
  actorId: string;
  actorName: string;
  branchId: string;
}

export interface ReconciledSaleResult {
  sale: SaleTransaction;
  serverSubtotal: number;
  serverDiscountTotal: number;
  serverTaxTotal: number;
  serverGrandTotal: number;
  serverNetCashReceived: number;
  serverCardTotal: number;
  serverUpiTotal: number;
  serverChequeTotal: number;
  serverCreditTotal: number;
  serverVoucherTotal: number;
  serverBalanceGiven: number;
  requiresDiscountOverride: boolean;
  verifiedVoucherRedemptions: Array<{
    voucherId: string;
    voucherNumber: string;
    redeemedAmount: number;
    remainingAfter: number;
    nextStatus: 'partially_redeemed' | 'redeemed';
  }>;
}

export interface SaleSecurityError {
  code:
    | 'PRODUCT_NOT_FOUND'
    | 'VARIANT_NOT_FOUND'
    | 'INVALID_QUANTITY'
    | 'INVALID_PRICE'
    | 'PRICE_TAMPERING_DETECTED'
    | 'DISCOUNT_OVERRIDE_REQUIRED'
    | 'DISCOUNT_INVALID'
    | 'TAX_TAMPERING_DETECTED'
    | 'SALE_TOTAL_MISMATCH'
    | 'PAYMENT_SHORTFALL'
    | 'PAYMENT_INVALID'
    | 'VOUCHER_INVALID'
    | 'VOUCHER_INSUFFICIENT_BALANCE'
    | 'COST_TAMPERING_BLOCKED'
    | 'INVALID_SALE_CHANNEL';
  message: string;
  statusCode: number;
}

export class SaleValidationSecurityError extends Error {
  public readonly code: SaleSecurityError['code'];
  public readonly statusCode: number;
  constructor(code: SaleSecurityError['code'], message: string, statusCode = 400) {
    super(`${code}: ${message}`);
    this.code = code;
    this.statusCode = statusCode;
  }
}

function getFinitePositive(val: unknown): number | null {
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function getFiniteNonNeg(val: unknown): number | null {
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/**
 * Normalizes a persisted DB saleChannel value for reporting.
 * Never fabricates 'RETAIL' for historical rows that lack channel data.
 */
export function normalizeStoredSaleChannel(raw: unknown): SaleChannel {
  if (typeof raw !== 'string') return 'UNKNOWN';
  const upper = raw.trim().toUpperCase();
  if (upper === 'RETAIL' || upper === 'WHOLESALE') return upper;
  return 'UNKNOWN';
}

/**
 * Resolves the server-authoritative saleChannel for a NEW sale transaction.
 * Rejects malformed/invalid client-supplied channel values outright.
 */
export function resolveAuthoritativeSaleChannel(
  rawSale: Record<string, any>,
  reconciledItems: Array<Record<string, any>>
): AuthoritativeSaleChannel {
  const rawChannel = rawSale?.saleChannel;
  if (rawChannel !== undefined && rawChannel !== null && rawChannel !== '') {
    if (typeof rawChannel !== 'string') {
      throw new SaleValidationSecurityError(
        'INVALID_SALE_CHANNEL',
        'saleChannel must be "RETAIL" or "WHOLESALE".',
        400
      );
    }
    const upper = rawChannel.trim().toUpperCase();
    if (upper === 'RETAIL' || upper === 'WHOLESALE') {
      return upper;
    }
    throw new SaleValidationSecurityError(
      'INVALID_SALE_CHANNEL',
      `Invalid saleChannel "${rawChannel}". Allowed values: RETAIL, WHOLESALE.`,
      400
    );
  }

  // Infer ONLY for brand-new sales that carry an explicit server-verified wholesale signal.
  const saleType = String(rawSale?.saleType || '').trim().toLowerCase();
  if (saleType === 'wholesale' || saleType === 'bulk') {
    return 'WHOLESALE';
  }
  const hasWholesaleTierItem = reconciledItems.some(
    (it) => String(it?.pricingTierApplied || it?.priceType || '').trim().toLowerCase() === 'wholesale'
  );
  if (hasWholesaleTierItem) {
    return 'WHOLESALE';
  }
  return 'RETAIL';
}

/**
 * Resolves the authoritative unit price for a line item from the server database catalog record.
 * Never trusts client-submitted unitPrice unless authorized override allows reduction.
 */
export function resolveAuthoritativeUnitPrice(params: {
  fabric: Record<string, any>;
  variantId?: string;
  quantity: number;
  requestedPriceType?: string;
  pricingRules?: Array<Record<string, any>>;
  branchId: string;
}): { baseRetailPrice: number; permittedTierPrice: number; tierUsed: string } {
  const { fabric, variantId, quantity, requestedPriceType, pricingRules = [], branchId } = params;

  let baseRetailPrice = Number(fabric.retailPrice ?? fabric.sellingPrice ?? fabric.price ?? 0);
  let wholesalePrice = Number(fabric.wholesalePrice ?? 0);
  let offerPrice = Number(fabric.offerPrice ?? fabric.salePrice ?? 0);
  const isOfferActive = Boolean(fabric.isOffer || fabric.onOffer || offerPrice > 0);

  // Variant override if the textile has colour/size variants
  const variants = Array.isArray(fabric.variants) ? fabric.variants : [];
  if (variantId && variantId !== 'base' && variants.length > 0) {
    const matchedVariant = variants.find(
      (v: any) =>
        String(v?.id || '') === variantId ||
        String(v?.sku || '') === variantId ||
        String(v?.color || '') === variantId
    );
    if (matchedVariant) {
      const varRetail = getFinitePositive(matchedVariant.retailPrice ?? matchedVariant.price);
      if (varRetail !== null) baseRetailPrice = varRetail;
      const varWholesale = getFinitePositive(matchedVariant.wholesalePrice);
      if (varWholesale !== null) wholesalePrice = varWholesale;
      const varOffer = getFinitePositive(matchedVariant.offerPrice ?? matchedVariant.salePrice);
      if (varOffer !== null) offerPrice = varOffer;
    }
  }

  if (!Number.isFinite(baseRetailPrice) || baseRetailPrice <= 0) {
    throw new SaleValidationSecurityError(
      'INVALID_PRICE',
      `Authoritative catalog price for product "${fabric.id}" is missing or invalid.`,
      400
    );
  }

  let permittedTierPrice = baseRetailPrice;
  let tierUsed = 'retail';

  const priceType = String(requestedPriceType || '').toLowerCase().trim();
  if ((priceType === 'wholesale' || priceType === 'bulk') && wholesalePrice > 0 && wholesalePrice < baseRetailPrice) {
    permittedTierPrice = wholesalePrice;
    tierUsed = 'wholesale';
  } else if ((priceType === 'offer' || priceType === 'sale' || isOfferActive) && offerPrice > 0 && offerPrice < baseRetailPrice) {
    permittedTierPrice = offerPrice;
    tierUsed = 'offer';
  }

  // Apply authoritative pricingRules (quantity / branch / category rules) if they grant a lower permitted price
  const today = new Date().toISOString().slice(0, 10);
  for (const rule of pricingRules) {
    if (!rule || rule.active === false) continue;
    if (rule.branchId && rule.branchId !== 'all' && rule.branchId !== branchId) continue;
    if (rule.startDate && today < String(rule.startDate).slice(0, 10)) continue;
    if (rule.endDate && today > String(rule.endDate).slice(0, 10)) continue;
    if (rule.fabricId && rule.fabricId !== fabric.id) continue;
    if (rule.category && fabric.category && rule.category !== fabric.category) continue;

    const minQty = Number(rule.minQty ?? rule.minQuantity ?? 0);
    if (quantity < minQty) continue;

    const ruleTier = String(rule.priceTier || rule.type || '').toLowerCase();
    if (ruleTier === 'wholesale' && priceType !== 'wholesale' && minQty <= 1) continue;

    if (rule.discountPercent !== undefined) {
      const pct = Number(rule.discountPercent);
      if (Number.isFinite(pct) && pct > 0 && pct <= 100) {
        const candidate = roundMoney(baseRetailPrice * (1 - pct / 100));
        if (candidate > 0 && candidate < permittedTierPrice) {
          permittedTierPrice = candidate;
          tierUsed = `rule:${rule.id || rule.name || 'promo'}`;
        }
      }
    } else if (rule.fixedPrice !== undefined) {
      const fp = Number(rule.fixedPrice);
      if (Number.isFinite(fp) && fp > 0 && fp < permittedTierPrice) {
        permittedTierPrice = roundMoney(fp);
        tierUsed = `rule:${rule.id || rule.name || 'fixed'}`;
      }
    }
  }

  return {
    baseRetailPrice: roundMoney(baseRetailPrice),
    permittedTierPrice: roundMoney(permittedTierPrice),
    tierUsed,
  };
}

/**
 * Fully re-computes and reconciles a sale against authoritative server catalog, tax, voucher,
 * discount override, and payment invariants.
 */
export function reconcileSaleAgainstServerAuthority(
  rawSale: Record<string, any>,
  ctx: SaleReconciliationContext
): ReconciledSaleResult {
  if (!rawSale || typeof rawSale !== 'object') {
    throw new SaleValidationSecurityError('INVALID_PRICE', 'Sale payload is required.');
  }

  const rawItems = Array.isArray(rawSale.items) ? rawSale.items : [];
  if (rawItems.length === 0) {
    throw new SaleValidationSecurityError('INVALID_QUANTITY', 'Sale requires at least one line item.');
  }

  const defaultTaxRate = Number(
    ctx.storeSettings?.taxRatePercent ??
      ctx.storeSettings?.defaultTaxRate ??
      ctx.storeSettings?.gstRate ??
      0
  );
  const taxInclusive = Boolean(ctx.storeSettings?.taxInclusivePricing);

  let serverSubtotal = 0;
  let serverLineDiscountTotal = 0;
  let serverTaxTotal = 0;
  let anyDiscountOrPriceReduction = false;
  const reconciledItems: any[] = [];

  for (let idx = 0; idx < rawItems.length; idx += 1) {
    const item = rawItems[idx];
    const fabricId = String(item?.fabric?.id || item?.fabricId || '').trim();
    const variantId = String(item?.selectedVariantId || item?.variantId || 'base').trim() || 'base';
    const isReturn = Boolean(item?.isReturn);
    const rawQty = Number(item?.quantity ?? item?.qty ?? 0);

    if (!Number.isFinite(rawQty) || rawQty <= 0) {
      throw new SaleValidationSecurityError(
        'INVALID_QUANTITY',
        `Line #${idx + 1} (${fabricId || 'unknown'}) has zero, negative, or non-finite quantity.`
      );
    }
    const qty = roundQty(rawQty);

    const authFabric = ctx.fabricsById.get(fabricId);
    if (!authFabric) {
      throw new SaleValidationSecurityError(
        'PRODUCT_NOT_FOUND',
        `Product "${fabricId}" does not exist in the authoritative catalog.`,
        400
      );
    }

    const { permittedTierPrice, tierUsed } = resolveAuthoritativeUnitPrice({
      fabric: authFabric,
      variantId,
      quantity: qty,
      requestedPriceType: item?.priceType || item?.pricingTier || rawSale.saleType,
      pricingRules: ctx.pricingRules,
      branchId: ctx.branchId,
    });

    const clientUnitPriceRaw = item?.unitPrice ?? item?.fabric?.retailPrice;
    const clientUnitPrice =
      clientUnitPriceRaw !== undefined ? getFiniteNonNeg(clientUnitPriceRaw) : permittedTierPrice;
    if (clientUnitPrice === null) {
      throw new SaleValidationSecurityError(
        'INVALID_PRICE',
        `Line #${idx + 1} (${fabricId}) has an invalid or negative unitPrice.`
      );
    }

    // Reject client lowering unitPrice below authoritative tier price without override
    let authoritativeUnitPrice = permittedTierPrice;
    if (clientUnitPrice + SECURITY_TOLERANCE < permittedTierPrice) {
      if (!ctx.hasDiscountOverride) {
        throw new SaleValidationSecurityError(
          'PRICE_TAMPERING_DETECTED',
          `Line #${idx + 1} (${fabricId}) submitted unitPrice ${clientUnitPrice.toFixed(2)} below authoritative price ${permittedTierPrice.toFixed(2)}.`,
          403
        );
      }
      authoritativeUnitPrice = roundMoney(clientUnitPrice);
      anyDiscountOrPriceReduction = true;
    } else if (clientUnitPrice > permittedTierPrice + SECURITY_TOLERANCE) {
      // Allow legitimate manual markup only if explicitly higher than catalog price (never lowers revenue)
      authoritativeUnitPrice = roundMoney(clientUnitPrice);
    }

    // Validate line-level discountPercent
    const lineDiscPctRaw = item?.discountPercent ?? 0;
    const lineDiscPct = Number(lineDiscPctRaw);
    if (!Number.isFinite(lineDiscPct) || lineDiscPct < 0 || lineDiscPct > 100) {
      throw new SaleValidationSecurityError(
        'DISCOUNT_INVALID',
        `Line #${idx + 1} (${fabricId}) has invalid discountPercent (${lineDiscPctRaw}).`
      );
    }
    if (lineDiscPct > 0) {
      if (!ctx.hasDiscountOverride) {
        throw new SaleValidationSecurityError(
          'DISCOUNT_OVERRIDE_REQUIRED',
          `Line #${idx + 1} (${fabricId}) requests a ${lineDiscPct}% discount without manager override authorization.`,
          403
        );
      }
      anyDiscountOrPriceReduction = true;
    }

    const grossLine = roundMoney(qty * authoritativeUnitPrice);
    const lineDiscAmt = roundMoney(grossLine * (lineDiscPct / 100));
    const netLine = roundMoney(grossLine - lineDiscAmt);

    // Authoritative tax rate from catalog record or global settings (never trust client taxRatePercent if lower)
    const authTaxRate = Number(
      (authFabric as Record<string, any>).taxRatePercent ??
        (authFabric as Record<string, any>).gstRate ??
        defaultTaxRate ??
        0
    );
    const effectiveTaxRate = Number.isFinite(authTaxRate) && authTaxRate >= 0 && authTaxRate <= 100
      ? authTaxRate
      : 0;
    const lineTax = taxInclusive
      ? roundMoney(netLine - netLine / (1 + effectiveTaxRate / 100))
      : roundMoney(netLine * (effectiveTaxRate / 100));

    const sign = isReturn ? -1 : 1;
    serverSubtotal = roundMoney(serverSubtotal + sign * grossLine);
    serverLineDiscountTotal = roundMoney(serverLineDiscountTotal + sign * lineDiscAmt);
    serverTaxTotal = roundMoney(serverTaxTotal + sign * lineTax);

    // Never preserve untrusted costAtSale from client payload
    const { costAtSale: _untrustedCost, ...safeRawItem } = item || {};
    reconciledItems.push({
      ...safeRawItem,
      fabricId,
      variantId,
      quantity: qty,
      unitPrice: authoritativeUnitPrice,
      pricingTierResolved: tierUsed,
      discountPercent: lineDiscPct,
      discountAmount: lineDiscAmt,
      taxRatePercent: effectiveTaxRate,
      lineTotal: netLine,
      isReturn,
    });
  }

  // Validate header-level additional discount
  const clientHeaderDiscount = getFiniteNonNeg(
    rawSale.discountTotal ?? rawSale.discountAmount ?? 0
  );
  if (clientHeaderDiscount === null) {
    throw new SaleValidationSecurityError(
      'DISCOUNT_INVALID',
      'Discount amount cannot be negative or non-finite.'
    );
  }
  const effectiveDiscountTotal = Math.max(serverLineDiscountTotal, roundMoney(clientHeaderDiscount));
  if (effectiveDiscountTotal > Math.max(0, serverSubtotal)) {
    throw new SaleValidationSecurityError(
      'DISCOUNT_INVALID',
      `Discount total (${effectiveDiscountTotal.toFixed(2)}) cannot exceed subtotal (${serverSubtotal.toFixed(2)}).`
    );
  }
  if (effectiveDiscountTotal > SECURITY_TOLERANCE) {
    if (!ctx.hasDiscountOverride) {
      throw new SaleValidationSecurityError(
        'DISCOUNT_OVERRIDE_REQUIRED',
        `Discount of ${effectiveDiscountTotal.toFixed(2)} requires manager override authorization.`,
        403
      );
    }
    anyDiscountOrPriceReduction = true;
  }

  // If header discount exceeds line discounts, re-scale taxable base proportionally
  const extraHeaderDiscount = roundMoney(Math.max(0, effectiveDiscountTotal - serverLineDiscountTotal));
  if (extraHeaderDiscount > 0 && serverSubtotal > 0) {
    const taxableAfterLine = Math.max(0, serverSubtotal - serverLineDiscountTotal);
    const ratio = taxableAfterLine > 0 ? Math.max(0, (taxableAfterLine - extraHeaderDiscount) / taxableAfterLine) : 0;
    serverTaxTotal = roundMoney(serverTaxTotal * ratio);
  }

  const serverGrandTotal = roundMoney(
    Math.max(
      0,
      taxInclusive
        ? serverSubtotal - effectiveDiscountTotal
        : serverSubtotal - effectiveDiscountTotal + serverTaxTotal
    )
  );

  // Reject client tax tampering
  if (rawSale.taxTotal !== undefined) {
    const clientTax = getFiniteNonNeg(rawSale.taxTotal);
    if (clientTax === null || Math.abs(clientTax - serverTaxTotal) > SECURITY_TOLERANCE) {
      throw new SaleValidationSecurityError(
        'TAX_TAMPERING_DETECTED',
        `Submitted taxTotal (${String(rawSale.taxTotal)}) does not match server-calculated tax (${serverTaxTotal.toFixed(2)}).`,
        400
      );
    }
  }

  // Reject client grandTotal tampering
  if (rawSale.grandTotal !== undefined) {
    const clientGrand = getFiniteNonNeg(rawSale.grandTotal);
    if (clientGrand === null || Math.abs(clientGrand - serverGrandTotal) > SECURITY_TOLERANCE) {
      throw new SaleValidationSecurityError(
        'SALE_TOTAL_MISMATCH',
        `Submitted grandTotal (${String(rawSale.grandTotal)}) does not match server-calculated total (${serverGrandTotal.toFixed(2)}).`,
        400
      );
    }
  }

  // Verify applied return vouchers against live DB state (never trust client remainingBalance)
  const rawAppliedVouchers = Array.isArray(rawSale.appliedReturnVouchers)
    ? rawSale.appliedReturnVouchers
    : [];
  const verifiedVoucherRedemptions: ReconciledSaleResult['verifiedVoucherRedemptions'] = [];
  let serverVoucherTotal = 0;

  for (const av of rawAppliedVouchers) {
    const voucherId = String(av?.voucherId || av?.id || '').trim();
    const requestedAmt = getFinitePositive(av?.redeemedAmount ?? av?.amount);
    if (!voucherId || requestedAmt === null) {
      throw new SaleValidationSecurityError(
        'VOUCHER_INVALID',
        'Applied return voucher requires a valid voucherId and positive amount.'
      );
    }
    const liveVoucher = ctx.vouchersById?.get(voucherId);
    if (!liveVoucher) {
      throw new SaleValidationSecurityError(
        'VOUCHER_INVALID',
        `Return voucher "${voucherId}" does not exist.`
      );
    }
    if (liveVoucher.status !== 'active' && liveVoucher.status !== 'partially_redeemed') {
      throw new SaleValidationSecurityError(
        'VOUCHER_INVALID',
        `Return voucher "${voucherId}" is not redeemable (status: ${liveVoucher.status}).`
      );
    }
    const liveRem = roundMoney(Number(liveVoucher.remainingBalance || 0));
    if (requestedAmt > liveRem + SECURITY_TOLERANCE) {
      throw new SaleValidationSecurityError(
        'VOUCHER_INSUFFICIENT_BALANCE',
        `Return voucher "${voucherId}" has remaining balance ${liveRem.toFixed(2)}, cannot redeem ${requestedAmt.toFixed(2)}.`
      );
    }
    const safeRedeem = Math.min(roundMoney(requestedAmt), liveRem);
    const remainingAfter = roundMoney(Math.max(0, liveRem - safeRedeem));
    verifiedVoucherRedemptions.push({
      voucherId,
      voucherNumber: String(liveVoucher.voucherNumber || voucherId),
      redeemedAmount: safeRedeem,
      remainingAfter,
      nextStatus: remainingAfter <= 0.01 ? 'redeemed' : 'partially_redeemed',
    });
    serverVoucherTotal = roundMoney(serverVoucherTotal + safeRedeem);
  }

  // Reconcile payment tenders
  const payments = rawSale.payments && typeof rawSale.payments === 'object' ? rawSale.payments : {};
  const cash = getFiniteNonNeg(payments.cash ?? 0);
  const card = getFiniteNonNeg(payments.card ?? 0);
  const upiOnline = getFiniteNonNeg(payments.upiOnline ?? 0);
  const cheque = getFiniteNonNeg(payments.cheque ?? 0);
  const creditHandExchange = getFiniteNonNeg(payments.creditHandExchange ?? 0);
  const balanceGiven = getFiniteNonNeg(rawSale.balanceGiven ?? 0);

  if (
    cash === null ||
    card === null ||
    upiOnline === null ||
    cheque === null ||
    creditHandExchange === null ||
    balanceGiven === null
  ) {
    throw new SaleValidationSecurityError(
      'PAYMENT_INVALID',
      'Payment tenders and balanceGiven must be finite non-negative numbers.'
    );
  }

  const grossTendered = roundMoney(
    cash + card + upiOnline + cheque + creditHandExchange + serverVoucherTotal
  );
  // Change/balance given can only come from cash overpayment
  if (balanceGiven > cash + SECURITY_TOLERANCE) {
    throw new SaleValidationSecurityError(
      'PAYMENT_INVALID',
      `Change returned (${balanceGiven.toFixed(2)}) cannot exceed cash tendered (${cash.toFixed(2)}).`
    );
  }
  const serverNetCashReceived = roundMoney(Math.max(0, cash - balanceGiven));
  const netSettled = roundMoney(
    serverNetCashReceived + card + upiOnline + cheque + creditHandExchange + serverVoucherTotal
  );

  if (serverGrandTotal > 0 && netSettled + SECURITY_TOLERANCE < serverGrandTotal) {
    throw new SaleValidationSecurityError(
      'PAYMENT_SHORTFALL',
      `Net payment (${netSettled.toFixed(2)}) is less than authoritative grandTotal (${serverGrandTotal.toFixed(2)}).`,
      400
    );
  }

  if (serverGrandTotal > 0 && grossTendered + SECURITY_TOLERANCE < serverGrandTotal) {
    throw new SaleValidationSecurityError(
      'PAYMENT_SHORTFALL',
      `Gross tendered (${grossTendered.toFixed(2)}) is less than authoritative grandTotal (${serverGrandTotal.toFixed(2)}).`,
      400
    );
  }

  // Strip untrusted client accounting fields and stamp authoritative server-computed totals
  const authoritativeChannel = resolveAuthoritativeSaleChannel(rawSale, reconciledItems);
  const {
    costOfGoodsSold: _untrustedCogs,
    journalEntryId: _untrustedJe,
    cashierName: _untrustedCashier,
    saleChannel: _untrustedChannel,
    ...safeSaleBase
  } = rawSale;

  const authoritativeSale: SaleTransaction = {
    ...(safeSaleBase as SaleTransaction),
    locationId: ctx.branchId,
    saleChannel: authoritativeChannel,
    items: reconciledItems,
    subtotal: serverSubtotal,
    discountTotal: effectiveDiscountTotal,
    taxTotal: serverTaxTotal,
    grandTotal: serverGrandTotal,
    balanceGiven,
    cashierName: ctx.actorName,
    payments: {
      cash: roundMoney(cash),
      card: roundMoney(card),
      upiOnline: roundMoney(upiOnline),
      cheque: roundMoney(cheque),
      creditHandExchange: roundMoney(creditHandExchange),
      ...(serverVoucherTotal > 0 ? { returnVoucher: serverVoucherTotal } : {}),
    } as SaleTransaction['payments'],
  };

  return {
    sale: authoritativeSale,
    serverSubtotal,
    serverDiscountTotal: effectiveDiscountTotal,
    serverTaxTotal,
    serverGrandTotal,
    serverNetCashReceived,
    serverCardTotal: roundMoney(card),
    serverUpiTotal: roundMoney(upiOnline),
    serverChequeTotal: roundMoney(cheque),
    serverCreditTotal: roundMoney(creditHandExchange),
    serverVoucherTotal,
    serverBalanceGiven: roundMoney(balanceGiven),
    requiresDiscountOverride: anyDiscountOrPriceReduction,
    verifiedVoucherRedemptions,
  };
}

/**
 * Derives a server-authoritative CashTransaction solely from reconciled sale math.
 */
export function buildServerSaleCashTx(params: {
  sale: SaleTransaction;
  netCashAmount: number;
  shiftId?: string;
  actorId: string;
  actorName: string;
}): CashTransaction | null {
  const amt = roundMoney(params.netCashAmount);
  if (amt <= 0) return null;
  return {
    id: `ctx_sale_${params.sale.id}`,
    locationId: params.sale.locationId,
    shiftId: params.shiftId,
    type: 'cash_in',
    category: 'sale',
    amount: amt,
    description: `POS Sale ${params.sale.invoiceNumber}`,
    referenceId: params.sale.id,
    paymentMode: 'cash',
    handledBy: params.actorName,
    performedBy: params.actorName,
    operatorId: params.actorId,
    date: params.sale.date || new Date().toISOString(),
    timestamp: new Date().toISOString(),
  } as unknown as CashTransaction;
}

/**
 * Derives a server-authoritative CustomerCreditTransaction solely from reconciled credit tender.
 */
export function buildServerSaleCreditTx(params: {
  sale: SaleTransaction;
  creditAmount: number;
  balanceAfter: number;
  actorName: string;
}): CustomerCreditTransaction | null {
  const amt = roundMoney(params.creditAmount);
  if (amt <= 0 || !params.sale.customerId) return null;
  return {
    id: `crtx_sale_${params.sale.id}`,
    customerId: params.sale.customerId,
    locationId: params.sale.locationId,
    type: 'sale_credit',
    amount: amt,
    balanceAfter: roundMoney(params.balanceAfter),
    referenceNumber: params.sale.invoiceNumber,
    saleId: params.sale.id,
    description: `Credit Sale ${params.sale.invoiceNumber}`,
    handledBy: params.actorName,
    createdBy: params.actorName,
    date: params.sale.date || new Date().toISOString(),
    timestamp: new Date().toISOString(),
  } as unknown as CustomerCreditTransaction;
}

/**
 * Strips all internal ERP, supplier, cost, margin, and branch-stock fields from a fabric record
 * for public storefront catalog responses.
 */
export function sanitizeFabricForPublicCatalog(raw: Record<string, any>): Record<string, any> {
  if (!raw || typeof raw !== 'object') return {};
  const stockByLoc = raw.stockByLocation && typeof raw.stockByLocation === 'object' ? raw.stockByLocation : {};
  const totalStock = Object.values(stockByLoc).reduce<number>(
    (acc, v) => acc + (Number.isFinite(Number(v)) ? Number(v) : 0),
    0
  );
  const publicVariants = Array.isArray(raw.variants)
    ? raw.variants.map((v: any) => ({
        id: v?.id,
        sku: v?.sku,
        color: v?.color,
        colorHex: v?.colorHex,
        size: v?.size,
        pattern: v?.pattern,
        retailPrice: v?.retailPrice ?? v?.price,
        offerPrice: v?.offerPrice ?? v?.salePrice,
        imageUrl: v?.imageUrl,
        inStock:
          v?.stock !== undefined
            ? Number(v.stock) > 0
            : v?.stockByLocation && typeof v.stockByLocation === 'object'
            ? Object.values(v.stockByLocation).some((q) => Number(q) > 0)
            : totalStock > 0,
      }))
    : undefined;

  return {
    id: raw.id,
    name: raw.name,
    sku: raw.sku || raw.code,
    code: raw.code || raw.sku,
    barcode: raw.barcode,
    category: raw.category,
    subCategory: raw.subCategory,
    weave: raw.weave,
    color: raw.color,
    colorHex: raw.colorHex,
    description: raw.description,
    composition: raw.composition,
    gsm: raw.gsm,
    width: raw.width ?? raw.widthInches,
    widthInches: raw.widthInches ?? raw.width,
    unit: raw.unit || 'meter',
    colors: raw.colors,
    sizes: raw.sizes,
    brand: raw.brand,
    tags: raw.tags,
    retailPrice: Number(raw.retailPrice || 0),
    salePrice: raw.salePrice !== undefined ? Number(raw.salePrice) : undefined,
    offerPrice: raw.offerPrice !== undefined ? Number(raw.offerPrice) : undefined,
    discountType: raw.discountType,
    discountValue: raw.discountValue !== undefined ? Number(raw.discountValue) : undefined,
    isOffer: Boolean(raw.isOffer || raw.onOffer || raw.isOfferItem),
    isOfferItem: Boolean(raw.isOfferItem || raw.isOffer || raw.onOffer),
    offerDiscountPercent:
      raw.offerDiscountPercent !== undefined ? Number(raw.offerDiscountPercent) : undefined,
    featured: Boolean(raw.featured),
    imageUrl: raw.imageUrl || raw.featuredImage,
    featuredImage: raw.featuredImage || raw.imageUrl,
    images: raw.images,
    sameBarcodeMultiPrice: Boolean(raw.sameBarcodeMultiPrice),
    barcodePriceVariants: Array.isArray(raw.barcodePriceVariants)
      ? raw.barcodePriceVariants.map((bp: any) => ({
          id: bp?.id,
          label: bp?.label,
          price: bp?.price !== undefined ? Number(bp.price) : undefined,
          retailPrice: bp?.retailPrice !== undefined ? Number(bp.retailPrice) : undefined,
          offerPrice: bp?.offerPrice !== undefined ? Number(bp.offerPrice) : undefined,
          color: bp?.color,
          size: bp?.size,
        }))
      : undefined,
    inStock: raw.stockByLocation ? totalStock > 0 : Boolean(raw.inStock ?? true),
    ...(publicVariants ? { variants: publicVariants } : {}),
  };
}

/**
 * Strips all internal ERP credentials, secrets, tax/negative-stock flags, and private settings
 * from storeSettings for unauthenticated storefront display.
 */
export function sanitizeStoreSettingsForPublic(raw: Record<string, any>): Record<string, any> {
  if (!raw || typeof raw !== 'object') return {};
  const fm = raw.featureModules && typeof raw.featureModules === 'object' ? raw.featureModules : undefined;
  return {
    id: raw.id || 'global_config',
    storeName: raw.storeName || raw.businessName,
    businessName: raw.businessName || raw.storeName,
    brandName: raw.brandName || raw.businessName || raw.storeName,
    tagline: raw.tagline,
    logoUrl: raw.logoUrl || raw.websiteLogoUrl || raw.dashboardLogoUrl,
    dashboardLogoUrl: raw.dashboardLogoUrl,
    websiteLogoUrl: raw.websiteLogoUrl,
    faviconUrl: raw.faviconUrl,
    primaryColor: raw.primaryColor,
    accentColor: raw.accentColor,
    currency: raw.currency || raw.currencyCode,
    currencyCode: raw.currencyCode || raw.currency,
    currencySymbol: raw.currencySymbol,
    contactPhone: raw.contactPhone || raw.phone,
    phone: raw.phone || raw.contactPhone,
    contactEmail: raw.contactEmail || raw.email,
    email: raw.email || raw.contactEmail,
    website: raw.website,
    whatsappNumber: raw.whatsappNumber,
    address: raw.address,
    socialLinks: raw.socialLinks,
    branchPhoneContacts: Array.isArray(raw.branchPhoneContacts) ? raw.branchPhoneContacts : undefined,
    storefrontEnabled: raw.storefrontEnabled ?? (fm ? fm.enableStorefront !== false : undefined),
    featureModules: fm ? { enableStorefront: fm.enableStorefront !== false } : undefined,
    webCustomizer: raw.webCustomizer && typeof raw.webCustomizer === 'object' ? raw.webCustomizer : undefined,
    webTheme: raw.webTheme,
    heroBannerUrl: raw.heroBannerUrl,
    heroTitle: raw.heroTitle,
    heroSubtitle: raw.heroSubtitle,
    taxLabel: raw.taxLabel,
    taxInclusivePricing: raw.taxInclusivePricing !== undefined ? Boolean(raw.taxInclusivePricing) : undefined,
  };
}
