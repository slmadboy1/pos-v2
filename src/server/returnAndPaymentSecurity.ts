/**
 * Red-Team Hardened Return, Payment, Allocation & Idempotency Security Engine
 *
 * Shared pure validation and authoritative-derivation helpers used by BOTH
 * MySQL (`erpRoutes.ts`) and Firestore (`firestoreErpEngine.ts`) ERP transaction handlers.
 *
 * Security principle: The browser submits intent only. Historical sales, prior returns,
 * invoice ownership, remaining balances, cheque details, and cash movements are always
 * derived from authoritative server database state inside the atomic transaction.
 */

import crypto from 'crypto';
import {
  CashTransaction,
  ChequeRecord,
  CustomerCreditTransaction,
  InterBranchSettlementEntry,
  ReturnExchangeRecord,
  ReturnVoucher,
  SaleTransaction,
} from '../types';
import { roundMoney, roundQty, SECURITY_TOLERANCE } from './saleSecurityEngine';

export const MAX_SINGLE_MONEY_AMOUNT = 100_000_000;

export class RedTeamSecurityError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  constructor(code: string, message: string, statusCode = 400) {
    super(`${code}: ${message}`);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function computeCanonicalPayloadHash(payload: unknown): string {
  const stableStringify = (val: any): string => {
    if (val === null || val === undefined) return 'null';
    if (typeof val !== 'object') return JSON.stringify(val);
    if (Array.isArray(val)) return `[${val.map(stableStringify).join(',')}]`;
    const keys = Object.keys(val).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(val[k])}`).join(',')}}`;
  };
  return crypto.createHash('sha256').update(stableStringify(payload)).digest('hex').slice(0, 32);
}

export function validatePositiveMoneyAmount(
  rawAmount: unknown,
  label = 'amount'
): number {
  const num = Number(rawAmount);
  if (!Number.isFinite(num) || num <= 0) {
    throw new RedTeamSecurityError(
      'INVALID_AMOUNT',
      `${label} must be a finite positive number.`,
      400
    );
  }
  if (num > MAX_SINGLE_MONEY_AMOUNT) {
    throw new RedTeamSecurityError(
      'AMOUNT_EXCEEDS_LIMIT',
      `${label} (${num.toFixed(2)}) exceeds maximum single-transaction safety limit.`,
      400
    );
  }
  return roundMoney(num);
}

export function validateNonNegativeMoneyAmount(
  rawAmount: unknown,
  label = 'amount'
): number {
  const num = Number(rawAmount ?? 0);
  if (!Number.isFinite(num) || num < 0) {
    throw new RedTeamSecurityError(
      'INVALID_AMOUNT',
      `${label} must be a finite non-negative number.`,
      400
    );
  }
  if (num > MAX_SINGLE_MONEY_AMOUNT) {
    throw new RedTeamSecurityError(
      'AMOUNT_EXCEEDS_LIMIT',
      `${label} (${num.toFixed(2)}) exceeds maximum single-transaction safety limit.`,
      400
    );
  }
  return roundMoney(num);
}

export interface ReturnValidationResult {
  sanitizedReturn: ReturnExchangeRecord;
  serverTotalRefundValue: number;
  serverTaxReversedTotal: number;
  nextOrigReturnStatus: 'partial_return' | 'full_return' | 'exchanged';
  derivedCashTx: CashTransaction | null;
  derivedVoucher: ReturnVoucher | null;
  derivedCreditTx: CustomerCreditTransaction | null;
  derivedInterBranchSettlement: InterBranchSettlementEntry | null;
  verifiedItemCostsByKey: Map<string, number>;
  isCrossBranch: boolean;
}

function getLineItemKey(fabricId: string, variantId?: string): string {
  return `${String(fabricId || '').trim()}__${String(variantId || 'base').trim() || 'base'}`;
}

/**
 * Validates a return/refund strictly against the authoritative original sale and all
 * previously committed returns for that sale. Blocks:
 *   - returning voided or already fully returned sales
 *   - returning another customer's sale
 *   - returning items/variants that were never in the original sale
 *   - returning more quantity than remaining unreturned quantity
 *   - refunding more than the remaining refundable value of the original sale
 *   - trusting client-supplied costAtSale, restockCogs, voucher balance, or cashTx amounts
 */
export function validateAndBuildAuthoritativeReturn(params: {
  rawReturn: Record<string, any>;
  origSale?: SaleTransaction | Record<string, any> | null;
  priorReturns: Array<Record<string, any>>;
  actorId: string;
  actorName: string;
  shiftId?: string;
  allowStandaloneReturn?: boolean;
}): ReturnValidationResult {
  const { rawReturn, origSale, priorReturns, actorId, actorName, shiftId } = params;

  if (!rawReturn || typeof rawReturn !== 'object' || !rawReturn.id || !rawReturn.locationId) {
    throw new RedTeamSecurityError('INVALID_RETURN', 'Valid returnRecord with id and locationId is required.');
  }

  const returnBranchId = String(rawReturn.locationId).trim();
  const returnType = String(rawReturn.type || 'refund').trim();
  const settlementMethod = String(rawReturn.settlementMethod || rawReturn.refundMethod || 'cash').trim();
  const rawReturnedItems = Array.isArray(rawReturn.returnedItems) ? rawReturn.returnedItems : [];

  if (rawReturnedItems.length === 0) {
    throw new RedTeamSecurityError('INVALID_RETURN', 'Return must include at least one returned item.');
  }

  const clientRefundTotal = validateNonNegativeMoneyAmount(
    rawReturn.totalRefundValue,
    'totalRefundValue'
  );
  const clientTaxReversed = validateNonNegativeMoneyAmount(
    rawReturn.taxReversedTotal ?? rawReturn.taxReversed ?? rawReturn.taxTotal ?? 0,
    'taxReversedTotal'
  );

  // Build cumulative prior returned qty & value maps
  const priorQtyByKey = new Map<string, number>();
  let totalPriorRefunded = 0;
  for (const pr of priorReturns) {
    if (!pr || pr.id === rawReturn.id) continue;
    totalPriorRefunded = roundMoney(totalPriorRefunded + Math.max(0, Number(pr.totalRefundValue || 0)));
    const pItems = Array.isArray(pr.returnedItems) ? pr.returnedItems : [];
    for (const pi of pItems) {
      const fId = String(pi?.fabricId || pi?.fabric?.id || '').trim();
      if (!fId) continue;
      const vId = String(pi?.variantId || pi?.selectedVariantId || 'base').trim() || 'base';
      const q = Math.abs(Number(pi?.quantity || 0));
      if (Number.isFinite(q) && q > 0) {
        const key = getLineItemKey(fId, vId);
        priorQtyByKey.set(key, roundQty((priorQtyByKey.get(key) || 0) + q));
      }
    }
  }

  const verifiedItemCostsByKey = new Map<string, number>();
  let isCrossBranch = false;
  let nextOrigReturnStatus: 'partial_return' | 'full_return' | 'exchanged' =
    returnType === 'exchange' ? 'exchanged' : 'partial_return';

  let serverTotalRefundValue = clientRefundTotal;
  let serverTaxReversedTotal = clientTaxReversed;
  const sanitizedReturnedItems: any[] = [];

  if (origSale) {
    const origStatus = String(origSale.status || origSale.returnStatus || '').toLowerCase();
    if (origStatus === 'voided' || origSale.returnStatus === 'voided') {
      throw new RedTeamSecurityError(
        'SALE_NOT_RETURNABLE',
        `Original sale "${origSale.id}" has been voided and cannot be returned.`,
        409
      );
    }
    const origReturnStatus = String(origSale.returnStatus || '').toLowerCase();
    if (origReturnStatus === 'full_return' || origReturnStatus === 'fully_returned') {
      throw new RedTeamSecurityError(
        'SALE_ALREADY_FULLY_RETURNED',
        `Original sale "${origSale.id}" has already been fully returned.`,
        409
      );
    }

    // Customer ownership match check when original sale is bound to a customer account
    if (origSale.customerId && rawReturn.customerId && String(rawReturn.customerId) !== String(origSale.customerId)) {
      throw new RedTeamSecurityError(
        'CUSTOMER_MISMATCH',
        `Return customerId "${rawReturn.customerId}" does not match original sale customer "${origSale.customerId}".`,
        403
      );
    }

    if (origSale.locationId && String(origSale.locationId) !== returnBranchId) {
      isCrossBranch = true;
    }

    const origItems = Array.isArray(origSale.items) ? origSale.items : [];
    const origByKey = new Map<string, { qty: number; unitPrice: number; discountPct: number; taxRate: number; costAtSale?: number; raw: any }>();

    for (const ol of origItems) {
      if (ol?.isReturn) continue;
      const fId = String(ol?.fabric?.id || ol?.fabricId || '').trim();
      if (!fId) continue;
      const vId = String(ol?.selectedVariantId || ol?.variantId || 'base').trim() || 'base';
      const key = getLineItemKey(fId, vId);
      const q = roundQty(Math.abs(Number(ol?.quantity || 0)));
      const unitPrice = Math.max(0, Number(ol?.unitPrice ?? ol?.fabric?.retailPrice ?? 0));
      const discountPct = Math.max(0, Math.min(100, Number(ol?.discountPercent || 0)));
      const taxRate = Math.max(0, Math.min(100, Number(ol?.taxRatePercent ?? ol?.fabric?.taxRatePercent ?? 0)));
      const costAtSale =
        ol?.costAtSale !== undefined && Number.isFinite(Number(ol.costAtSale)) && Number(ol.costAtSale) > 0
          ? Number(ol.costAtSale)
          : undefined;
      const existing = origByKey.get(key);
      if (existing) {
        existing.qty = roundQty(existing.qty + q);
      } else {
        origByKey.set(key, { qty: q, unitPrice, discountPct, taxRate, costAtSale, raw: ol });
      }
    }

    const origGrandTotal = roundMoney(Math.max(0, Number(origSale.grandTotal || 0)));
    const remainingSaleRefundable = roundMoney(Math.max(0, origGrandTotal - totalPriorRefunded));

    let computedLineValueSum = 0;
    let computedLineTaxSum = 0;
    const requestedQtyByKey = new Map<string, number>();

    for (let idx = 0; idx < rawReturnedItems.length; idx += 1) {
      const ri = rawReturnedItems[idx];
      const fId = String(ri?.fabricId || ri?.fabric?.id || '').trim();
      const vId = String(ri?.variantId || ri?.selectedVariantId || 'base').trim() || 'base';
      const qty = Number(ri?.quantity ?? 0);

      if (!fId || !Number.isFinite(qty) || qty <= 0) {
        throw new RedTeamSecurityError(
          'INVALID_QUANTITY',
          `Returned line #${idx + 1} requires a valid fabricId and positive quantity.`
        );
      }
      const cleanQty = roundQty(qty);
      const key = getLineItemKey(fId, vId);
      const origLine = origByKey.get(key);

      if (!origLine) {
        throw new RedTeamSecurityError(
          'RETURN_ITEM_NOT_IN_SALE',
          `Product "${fId}" (variant "${vId}") was not present in original sale "${origSale.id}".`,
          400
        );
      }

      const alreadyReturned = priorQtyByKey.get(key) || 0;
      const reqSoFar = requestedQtyByKey.get(key) || 0;
      const cumulativeReq = roundQty(alreadyReturned + reqSoFar + cleanQty);
      if (cumulativeReq > origLine.qty + 0.0001) {
        const remaining = roundQty(Math.max(0, origLine.qty - alreadyReturned - reqSoFar));
        throw new RedTeamSecurityError(
          'RETURN_QTY_EXCEEDED',
          `Cannot return ${cleanQty} of "${fId}" (variant "${vId}"). Only ${remaining} remaining returnable from original sale "${origSale.id}".`,
          409
        );
      }
      requestedQtyByKey.set(key, roundQty(reqSoFar + cleanQty));

      if (origLine.costAtSale !== undefined) {
        verifiedItemCostsByKey.set(key, origLine.costAtSale);
      }

      const grossLine = roundMoney(cleanQty * origLine.unitPrice);
      const netLine = roundMoney(grossLine * (1 - origLine.discountPct / 100));
      const lineTax = roundMoney(netLine * (origLine.taxRate / 100));
      const maxLineRefund = roundMoney(netLine + lineTax);

      // Strip untrusted client cost fields from stored return record
      const { costAtSale: _c1, unitCost: _c2, ...safeRi } = ri;
      sanitizedReturnedItems.push({
        ...safeRi,
        fabricId: fId,
        variantId: vId,
        quantity: cleanQty,
        unitPrice: origLine.unitPrice,
        refundAmount: Math.min(
          Math.max(0, Number(ri?.refundAmount ?? maxLineRefund)),
          maxLineRefund + SECURITY_TOLERANCE
        ),
      });

      computedLineValueSum = roundMoney(computedLineValueSum + maxLineRefund);
      computedLineTaxSum = roundMoney(computedLineTaxSum + lineTax);
    }

    const maxAllowedRefund = Math.min(computedLineValueSum, remainingSaleRefundable);
    if (clientRefundTotal > maxAllowedRefund + SECURITY_TOLERANCE) {
      throw new RedTeamSecurityError(
        'REFUND_EXCEEDS_ORIGINAL_SALE',
        `Requested refund (${clientRefundTotal.toFixed(2)}) exceeds maximum refundable amount (${maxAllowedRefund.toFixed(2)}) for sale "${origSale.id}".`,
        400
      );
    }

    // Clamp strictly to verified original-sale refundable value if client omitted/zeroed or matched within tolerance
    serverTotalRefundValue = roundMoney(Math.min(clientRefundTotal, maxAllowedRefund));
    serverTaxReversedTotal = roundMoney(Math.min(clientTaxReversed, computedLineTaxSum));

    // Determine whether sale is now fully returned
    let allReturned = origByKey.size > 0;
    for (const [k, info] of origByKey.entries()) {
      const totalRet = roundQty((priorQtyByKey.get(k) || 0) + (requestedQtyByKey.get(k) || 0));
      if (totalRet + 0.0001 < info.qty) {
        allReturned = false;
        break;
      }
    }
    if (returnType !== 'exchange') {
      nextOrigReturnStatus = allReturned ? 'full_return' : 'partial_return';
    }
  } else {
    // Reject unlinked refund with client-supplied reference ID that wasn't found in DB!
    if (rawReturn.originalSaleId) {
      throw new RedTeamSecurityError(
        'ORIGINAL_SALE_NOT_FOUND',
        `Original sale "${rawReturn.originalSaleId}" does not exist.`,
        404
      );
    }
    if (params.allowStandaloneReturn !== true) {
      throw new RedTeamSecurityError(
        'ORIGINAL_SALE_REQUIRED',
        'Return/refund requires a verified originalSaleId from an authoritative sale.',
        400
      );
    }
    for (let idx = 0; idx < rawReturnedItems.length; idx += 1) {
      const ri = rawReturnedItems[idx];
      const fId = String(ri?.fabricId || ri?.fabric?.id || '').trim();
      const vId = String(ri?.variantId || ri?.selectedVariantId || 'base').trim() || 'base';
      const qty = Number(ri?.quantity ?? 0);
      if (!fId || !Number.isFinite(qty) || qty <= 0) {
        throw new RedTeamSecurityError(
          'INVALID_QUANTITY',
          `Returned line #${idx + 1} requires a valid fabricId and positive quantity.`
        );
      }
      const { costAtSale: _c1, unitCost: _c2, ...safeRi } = ri;
      sanitizedReturnedItems.push({ ...safeRi, fabricId: fId, variantId: vId, quantity: roundQty(qty) });
    }
  }

  const now = new Date().toISOString();
  const returnDate = String(rawReturn.date || now);
  const rawOrigChannel =
    origSale && typeof origSale.saleChannel === 'string'
      ? origSale.saleChannel.trim().toUpperCase()
      : '';
  const inheritedChannel: 'RETAIL' | 'WHOLESALE' | 'UNKNOWN' =
    rawOrigChannel === 'RETAIL' || rawOrigChannel === 'WHOLESALE'
      ? rawOrigChannel
      : 'UNKNOWN';
  const { saleChannel: _untrustedRetChannel, ...safeRawReturn } = rawReturn as Record<string, any>;

  const sanitizedReturn: ReturnExchangeRecord = {
    ...(safeRawReturn as ReturnExchangeRecord),
    locationId: returnBranchId,
    customerId: origSale?.customerId || rawReturn.customerId,
    date: returnDate,
    returnedItems: sanitizedReturnedItems,
    totalRefundValue: serverTotalRefundValue,
    taxReversedTotal: serverTaxReversedTotal,
    processedBy: actorName,
    saleChannel: inheritedChannel,
  } as ReturnExchangeRecord;

  const isVoucherSettlement =
    settlementMethod === 'voucher' ||
    settlementMethod === 'return_voucher' ||
    returnType === 'voucher' ||
    returnType === 'deferred_voucher';
  const isCreditSettlement =
    settlementMethod === 'store_credit' || returnType === 'credit_adjustment';
  const isCashRefund =
    settlementMethod === 'cash' && serverTotalRefundValue > 0 && returnType !== 'credit_adjustment';

  const derivedCashTx: CashTransaction | null = isCashRefund
    ? ({
        id: `ctx_ret_${sanitizedReturn.id}`,
        locationId: returnBranchId,
        shiftId,
        type: 'cash_out',
        category: 'refund',
        amount: serverTotalRefundValue,
        description: `Refund ${sanitizedReturn.returnNumber || sanitizedReturn.id}`,
        referenceId: sanitizedReturn.id,
        paymentMode: 'cash',
        handledBy: actorName,
        performedBy: actorName,
        operatorId: actorId,
        date: returnDate,
        timestamp: now,
      } as unknown as CashTransaction)
    : null;

  const derivedVoucher: ReturnVoucher | null =
    isVoucherSettlement && serverTotalRefundValue > 0
      ? ({
          id: `vch_ret_${sanitizedReturn.id}`,
          voucherNumber: `RV-${sanitizedReturn.returnNumber || sanitizedReturn.id}`,
          originalInvoiceNumber: origSale?.invoiceNumber || sanitizedReturn.originalInvoiceNumber || '',
          originLocationId: returnBranchId,
          totalCreditAmount: serverTotalRefundValue,
          remainingBalance: serverTotalRefundValue,
          status: 'active',
          issuedAt: now,
        } as unknown as ReturnVoucher)
      : null;

  const derivedCreditTx: CustomerCreditTransaction | null =
    isCreditSettlement && sanitizedReturn.customerId && serverTotalRefundValue > 0
      ? ({
          id: `crtx_ret_${sanitizedReturn.id}`,
          customerId: sanitizedReturn.customerId,
          locationId: returnBranchId,
          type: 'credit_note_return',
          amount: serverTotalRefundValue,
          balanceAfter: 0, // overwritten with authoritative DB balance inside tx
          referenceNumber: sanitizedReturn.returnNumber || sanitizedReturn.id,
          description: `Credit Return ${sanitizedReturn.returnNumber || sanitizedReturn.id}`,
          handledBy: actorName,
          createdBy: actorName,
          date: returnDate,
        } as unknown as CustomerCreditTransaction)
      : null;

  const derivedInterBranchSettlement: InterBranchSettlementEntry | null =
    isCrossBranch && origSale?.locationId && serverTotalRefundValue > 0
      ? ({
          id: `ibs_ret_${sanitizedReturn.id}`,
          originLocationId: String(origSale.locationId),
          returningLocationId: returnBranchId,
          amount: serverTotalRefundValue,
          status: 'pending',
          referenceId: sanitizedReturn.id,
          createdBy: actorName,
          date: returnDate,
        } as unknown as InterBranchSettlementEntry)
      : null;

  return {
    sanitizedReturn,
    serverTotalRefundValue,
    serverTaxReversedTotal,
    nextOrigReturnStatus,
    derivedCashTx,
    derivedVoucher,
    derivedCreditTx,
    derivedInterBranchSettlement,
    verifiedItemCostsByKey,
    isCrossBranch,
  };
}

/**
 * Validates client-supplied supplier payment allocations against live open invoices for that supplier.
 * Prevents cross-supplier invoice wiping, negative allocations, and over-allocation beyond balanceDue or payment amount.
 */
export function validateSupplierAllocationsAgainstLiveInvoices(params: {
  rawAllocations: Array<Record<string, any>>;
  liveInvoices: Array<Record<string, any>>;
  supplierId: string;
  paymentId: string;
  paymentAmount: number;
  payDate: string;
  actorName: string;
  isBranchAllowed?: (branchId: string) => boolean;
}): {
  allocations: Array<any>;
  updatedInvoices: Array<any>;
} {
  const {
    rawAllocations,
    liveInvoices,
    supplierId,
    paymentId,
    paymentAmount,
    payDate,
    actorName,
    isBranchAllowed,
  } = params;
  const invById = new Map<string, Record<string, any>>();
  for (const inv of liveInvoices) {
    if (inv && inv.id) invById.set(String(inv.id), inv);
  }

  let totalAllocated = 0;
  const allocations: Array<any> = [];
  const updatedById = new Map<string, Record<string, any>>();

  for (const raw of rawAllocations) {
    const invId = String(raw?.supplierInvoiceId || '').trim();
    const allocAmt = validatePositiveMoneyAmount(raw?.allocatedAmount, `allocation for ${invId}`);
    const liveInv = invById.get(invId);
    if (!liveInv) {
      throw new RedTeamSecurityError(
        'INVOICE_OWNERSHIP_DENIED',
        `Supplier invoice "${invId}" does not belong to supplier "${supplierId}" or is already closed.`,
        403
      );
    }
    if (isBranchAllowed && liveInv.locationId && !isBranchAllowed(String(liveInv.locationId))) {
      throw new RedTeamSecurityError(
        'BRANCH_SCOPE_DENIED',
        `Supplier invoice "${invId}" belongs to branch "${liveInv.locationId}" outside authorized scope.`,
        403
      );
    }
    const baseInv = updatedById.get(invId) || liveInv;
    const due = roundMoney(Number(baseInv.balanceDue ?? Math.max(0, Number(baseInv.grandTotal || 0) - Number(baseInv.paidAmount || 0))));
    if (allocAmt > due + SECURITY_TOLERANCE) {
      throw new RedTeamSecurityError(
        'ALLOCATION_EXCEEDS_DUE',
        `Allocation (${allocAmt.toFixed(2)}) exceeds invoice "${invId}" balanceDue (${due.toFixed(2)}).`,
        400
      );
    }
    totalAllocated = roundMoney(totalAllocated + allocAmt);
    if (totalAllocated > paymentAmount + SECURITY_TOLERANCE) {
      throw new RedTeamSecurityError(
        'ALLOCATION_EXCEEDS_PAYMENT',
        `Total allocations (${totalAllocated.toFixed(2)}) exceed payment amount (${paymentAmount.toFixed(2)}).`,
        400
      );
    }

    const nextPaid = roundMoney(Number(baseInv.paidAmount || 0) + allocAmt);
    const nextDue = Math.max(0, roundMoney(Number(baseInv.grandTotal || 0) - nextPaid));
    updatedById.set(invId, {
      ...baseInv,
      paidAmount: nextPaid,
      balanceDue: nextDue,
      status: nextDue <= 0.01 ? 'paid' : 'partially_paid',
    });

    allocations.push({
      id: `palloc_${paymentId}_${invId}`,
      paymentTransactionId: paymentId,
      supplierInvoiceId: invId,
      supplierId,
      allocatedAmount: allocAmt,
      allocatedDate: payDate,
      createdBy: actorName,
    });
  }

  return {
    allocations,
    updatedInvoices: Array.from(updatedById.values()),
  };
}

/**
 * Validates and sanitizes an incoming cash expense/petty-cash movement.
 */
export function validateAndSanitizeCashTx(
  rawCashTx: Record<string, any>,
  actorId: string,
  actorName: string
): CashTransaction {
  if (!rawCashTx || !rawCashTx.id || !rawCashTx.locationId) {
    throw new RedTeamSecurityError('INVALID_CASH_TX', 'Valid cashTx with id and locationId is required.');
  }
  const type = String(rawCashTx.type || '').trim();
  if (type !== 'cash_in' && type !== 'cash_out') {
    throw new RedTeamSecurityError('INVALID_CASH_TX', `cashTx.type must be "cash_in" or "cash_out", got "${type}".`);
  }
  const amount = validatePositiveMoneyAmount(rawCashTx.amount, 'cashTx.amount');
  return {
    ...rawCashTx,
    type,
    amount,
    locationId: String(rawCashTx.locationId).trim(),
    handledBy: actorName,
    performedBy: actorName,
    operatorId: actorId,
  } as unknown as CashTransaction;
}

/**
 * Validates cheque record values match the authoritative payment amount/branch/party.
 */
export function buildServerVerifiedChequeRecord(params: {
  rawCheque: Record<string, any>;
  authoritativeAmount: number;
  locationId: string;
  partyId: string;
  partyName: string;
  expectedType: 'received' | 'issued';
}): ChequeRecord {
  const { rawCheque, authoritativeAmount, locationId, partyId, partyName, expectedType } = params;
  const chqNumber = String(rawCheque?.chequeNumber || '').trim();
  if (!rawCheque?.id || !chqNumber) {
    throw new RedTeamSecurityError('INVALID_CHEQUE', 'Cheque record requires id and chequeNumber.');
  }
  return {
    ...rawCheque,
    id: String(rawCheque.id).trim(),
    chequeNumber: chqNumber,
    type: expectedType,
    partyId,
    partyName,
    locationId,
    amount: roundMoney(authoritativeAmount),
    status: 'pending',
  } as ChequeRecord;
}

/**
 * Verifies a requested warehouse belongs to the authorized branch.
 * Checks both live DB warehouse row (when present) and deterministic `wh_<branch>_...` ID encoding.
 */
export function assertWarehouseBelongsToBranch(params: {
  warehouseLocationId: string;
  branchId: string;
  warehouseRow?: Record<string, any> | null;
}): void {
  const { warehouseLocationId, branchId, warehouseRow } = params;
  const whId = String(warehouseLocationId || '').trim();
  const bId = String(branchId || '').trim();
  if (!whId || !bId) return;

  if (warehouseRow) {
    const ownerBranch = String(warehouseRow.branchId || warehouseRow.locationId || '').trim();
    if (ownerBranch && ownerBranch !== bId) {
      throw new RedTeamSecurityError(
        'WAREHOUSE_BRANCH_MISMATCH',
        `Warehouse "${whId}" belongs to branch "${ownerBranch}", not "${bId}".`,
        403
      );
    }
    return;
  }

  // Deterministic warehouse naming guard even when warehouse_locations table is unseeded
  if (whId.startsWith('wh_')) {
    const isKnownForBranch =
      whId === `wh_branch_${bId}` ||
      whId === `wh_main_${bId}` ||
      whId.startsWith(`wh_${bId}_`);
    if (!isKnownForBranch) {
      throw new RedTeamSecurityError(
        'WAREHOUSE_BRANCH_MISMATCH',
        `Warehouse "${whId}" does not belong to branch "${bId}".`,
        403
      );
    }
  }
}

/**
 * Validates positive stock adjustment valuation so clients cannot manufacture inventory value.
 * - If existing balance has avgUnitCost > 0: defaults to existing avgUnitCost; if client supplies a
 *   unitCost deviating > 50% from existing avgUnitCost, requires an authorized manager override.
 * - If balance is uninitialized: requires positive finite unitCost and rejects absurd unit costs (> 1,000,000)
 *   without explicit manager override.
 */
export function validatePositiveAdjustmentUnitCost(params: {
  existingAvgCost?: number;
  clientUnitCost?: number;
  hasOverride: boolean;
  isManagerOrAbove: boolean;
}): number | undefined {
  const { existingAvgCost, clientUnitCost, hasOverride, isManagerOrAbove } = params;
  const hasExisting = existingAvgCost !== undefined && Number.isFinite(existingAvgCost) && existingAvgCost > 0;
  const hasClient = clientUnitCost !== undefined && Number.isFinite(clientUnitCost);

  if (hasClient && Number(clientUnitCost) < 0) {
    throw new RedTeamSecurityError('INVALID_AMOUNT', 'Adjustment unitCost cannot be negative.', 400);
  }
  if (hasClient && Number(clientUnitCost) > MAX_SINGLE_MONEY_AMOUNT) {
    throw new RedTeamSecurityError('AMOUNT_EXCEEDS_LIMIT', 'Adjustment unitCost exceeds safety limit.', 400);
  }

  if (hasExisting) {
    if (!hasClient || Number(clientUnitCost) <= 0) {
      return roundMoney(Number(existingAvgCost));
    }
    const cleanClient = roundMoney(Number(clientUnitCost));
    const ratio = cleanClient / Number(existingAvgCost);
    if ((ratio > 1.5 || ratio < 0.5) && !hasOverride) {
      throw new RedTeamSecurityError(
        'COST_OVERRIDE_REQUIRED',
        `Adjustment unitCost (${cleanClient}) deviates >50% from authoritative avg cost (${existingAvgCost}). Manager override is required.`,
        403
      );
    }
    return cleanClient;
  }

  if (hasClient && Number(clientUnitCost) > 0) {
    const cleanClient = roundMoney(Number(clientUnitCost));
    if (cleanClient > 1_000_000 && !hasOverride && !isManagerOrAbove) {
      throw new RedTeamSecurityError(
        'COST_OVERRIDE_REQUIRED',
        `Initial adjustment unitCost (${cleanClient}) exceeds safe threshold without manager override.`,
        403
      );
    }
    return cleanClient;
  }

  return undefined;
}

/**
 * Validates GRN lines against an authoritative locked PO record.
 */
export function validateGrnAgainstAuthoritativePo(params: {
  grn: Record<string, any>;
  po: Record<string, any>;
}): Map<string, number> {
  const { grn, po } = params;
  if (po.status === 'cancelled') {
    throw new RedTeamSecurityError(
      'PO_CANCELLED',
      `PO "${po.poNumber || po.id}" is cancelled and cannot receive stock.`,
      409
    );
  }
  if (po.status === 'fully_received') {
    throw new RedTeamSecurityError(
      'PO_ALREADY_RECEIVED',
      `PO "${po.poNumber || po.id}" is already fully received and cannot receive additional stock.`,
      409
    );
  }
  if (po.supplierId && grn.supplierId && String(po.supplierId) !== String(grn.supplierId)) {
    throw new RedTeamSecurityError(
      'PO_SUPPLIER_MISMATCH',
      `GRN supplier "${grn.supplierId}" does not match PO supplier "${po.supplierId}".`,
      403
    );
  }
  if (po.locationId && grn.locationId && String(po.locationId) !== String(grn.locationId)) {
    throw new RedTeamSecurityError(
      'PO_BRANCH_MISMATCH',
      `GRN branch "${grn.locationId}" does not match PO branch "${po.locationId}".`,
      403
    );
  }

  const poItems: any[] = Array.isArray(po.items)
    ? po.items
    : typeof po.items === 'string'
      ? (() => { try { return JSON.parse(po.items); } catch { return []; } })()
      : [];

  const authoritativeUnitCostByKey = new Map<string, number>();
  for (const rawItem of Array.isArray(grn.items) ? grn.items : []) {
    const fId = String(rawItem?.fabricIdTarget || rawItem?.fabricId || '').trim();
    const qty = Number(rawItem?.acceptedMeters ?? rawItem?.acceptedQty ?? 0);
    if (!fId || qty <= 0) continue;
    const match = poItems.find(
      (p: any) =>
        (rawItem?.poItemId && p?.id === rawItem.poItemId) ||
        String(p?.fabricId || p?.fabricIdTarget || '').trim() === fId
    );
    if (!match) {
      throw new RedTeamSecurityError(
        'PO_ITEM_NOT_FOUND',
        `Product "${fId}" is not present on PO "${po.poNumber || po.id}".`,
        400
      );
    }
    const ordered = Number(match.orderedMeters ?? match.orderedQty ?? 0);
    const received = Number(match.receivedMeters ?? match.receivedQty ?? 0);
    const remaining = roundQty(Math.max(0, ordered - received));
    if (qty > remaining + 0.0001) {
      throw new RedTeamSecurityError(
        'GRN_EXCEEDS_PO',
        `Accepted qty (${qty}) for "${fId}" exceeds remaining PO qty (${remaining}) on PO "${po.poNumber || po.id}".`,
        409
      );
    }
    const poCost = Number(match.unitCostRate ?? match.unitCost ?? 0);
    if (Number.isFinite(poCost) && poCost > 0) {
      authoritativeUnitCostByKey.set(fId, roundMoney(poCost));
      if (rawItem?.poItemId) {
        authoritativeUnitCostByKey.set(String(rawItem.poItemId), roundMoney(poCost));
      }
    }
  }
  return authoritativeUnitCostByKey;
}

/**
 * Validates supplier invoice relationships against locked PO/GRN rows and computes authoritative totals.
 */
export function validateSupplierInvoiceAgainstPoGrn(params: {
  invoice: Record<string, any>;
  po?: Record<string, any> | null;
  grn?: Record<string, any> | null;
}): { subtotal: number; taxTotal: number; grandTotal: number; balanceDue: number } {
  const { invoice, po, grn } = params;
  if (invoice.purchaseOrderId && !po) {
    throw new RedTeamSecurityError(
      'PO_NOT_FOUND',
      `Referenced PO "${invoice.purchaseOrderId}" does not exist.`,
      404
    );
  }
  if (invoice.grnId && !grn) {
    throw new RedTeamSecurityError(
      'GRN_NOT_FOUND',
      `Referenced GRN "${invoice.grnId}" does not exist.`,
      404
    );
  }
  if (po) {
    if (po.supplierId && String(po.supplierId) !== String(invoice.supplierId)) {
      throw new RedTeamSecurityError('PO_SUPPLIER_MISMATCH', 'Invoice supplier does not match PO supplier.', 403);
    }
    if (po.locationId && String(po.locationId) !== String(invoice.locationId)) {
      throw new RedTeamSecurityError('PO_BRANCH_MISMATCH', 'Invoice branch does not match PO branch.', 403);
    }
  }
  if (grn) {
    if (grn.supplierId && String(grn.supplierId) !== String(invoice.supplierId)) {
      throw new RedTeamSecurityError('GRN_SUPPLIER_MISMATCH', 'Invoice supplier does not match GRN supplier.', 403);
    }
    if (grn.locationId && String(grn.locationId) !== String(invoice.locationId)) {
      throw new RedTeamSecurityError('GRN_BRANCH_MISMATCH', 'Invoice branch does not match GRN branch.', 403);
    }
  }

  const lines: any[] = Array.isArray(invoice.lines) ? invoice.lines : [];
  if (lines.length > 0) {
    let subtotal = 0;
    let taxTotal = 0;
    for (const line of lines) {
      const qty = Math.max(0, Number(line?.billedQty ?? line?.quantity ?? 0));
      const unitCost = Math.max(0, Number(line?.billedUnitCost ?? line?.unitCost ?? 0));
      const taxRate = Math.max(0, Math.min(100, Number(line?.taxRatePercent ?? 0)));
      const lineSub = roundMoney(qty * unitCost);
      const lineTax =
        line?.taxAmount !== undefined && Number.isFinite(Number(line.taxAmount)) && Number(line.taxAmount) >= 0
          ? roundMoney(Math.min(Number(line.taxAmount), roundMoney(lineSub * 0.5) + 0.01))
          : roundMoney((lineSub * taxRate) / 100);
      subtotal = roundMoney(subtotal + lineSub);
      taxTotal = roundMoney(taxTotal + lineTax);
    }
    const grandTotal = roundMoney(subtotal + taxTotal);
    const paid = Math.max(0, Math.min(grandTotal, roundMoney(Number(invoice.paidAmount || 0))));
    return {
      subtotal,
      taxTotal,
      grandTotal,
      balanceDue: roundMoney(Math.max(0, grandTotal - paid)),
    };
  }

  const subtotal = validateNonNegativeMoneyAmount(invoice.subtotal ?? invoice.grandTotal ?? 0, 'invoice.subtotal');
  const taxTotal = validateNonNegativeMoneyAmount(invoice.taxTotal ?? 0, 'invoice.taxTotal');
  const grandTotal = roundMoney(subtotal + taxTotal);
  const paid = Math.max(0, Math.min(grandTotal, roundMoney(Number(invoice.paidAmount || 0))));
  return {
    subtotal,
    taxTotal,
    grandTotal,
    balanceDue: roundMoney(Math.max(0, grandTotal - paid)),
  };
}

/**
 * Policy limit for cashier petty-cash out transactions without a manager override.
 * Default is 0: any non-sale cash_out by a cashier requires an explicit manager override.
 */
export const CASHIER_MAX_CASH_OUT_WITHOUT_OVERRIDE = 0;
