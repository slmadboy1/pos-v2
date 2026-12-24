import { LOYALTY_TIERS } from '../data/initialData';
import {
  CartItem,
  CashTransaction,
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  CustomerCreditTransaction,
  FabricItem,
  GoodsReceivedNote,
  InterBranchSettlementEntry,
  InwardPurchaseOrder,
  Location,
  PaymentBreakdown,
  PosShift,
  PurchaseOrder,
  ReturnExchangeRecord,
  ReturnVoucher,
  ReturnVoucherRedemption,
  SaleTransaction,
  StoreSettings,
  Supplier,
  SupplierTransaction,
  VendorReturn,
} from '../types';
import { computeChequeRegistrationPlan } from '../utils/chequeAccountingUtils';
import { getCurrencySymbol } from '../utils/currencyUtils';
import { generateStandardInvoiceNumber } from '../utils/invoiceNumberUtils';
import {
  computeSaleReturnStatus,
  validateBillReturnQuantities,
  validateManualReturnEligibility,
} from '../utils/returnPriceUtils';

export interface SaleCheckoutDraftInput {
  saleChannel?: 'RETAIL' | 'WHOLESALE' | 'UNKNOWN';
  customerId?: string;
  customerName: string;
  customerPhone: string;
  items: CartItem[];
  subtotal: number;
  discountTotal: number;
  additionalDiscount?: any;
  taxTotal: number;
  isTaxEnabled?: boolean;
  appliedTaxCategoryId?: string;
  taxBreakdown: { taxRate: number; taxableAmount: number; taxAmount: number }[];
  loyaltyPointsUsed: number;
  loyaltyDiscount: number;
  loyaltyPointsEarned: number;
  grandTotal: number;
  payments: PaymentBreakdown;
  paymentStatus: 'paid' | 'partial' | 'credit' | 'refunded' | 'credit_adjusted';
  creditReturnAmount?: number;
  notes?: string;
  customNotes?: string;
  totalPaidAmount?: number;
  balanceGiven?: number;
  returnedInvoiceRef?: string;
  creditDueDate?: string;
  customerCreditLimit?: number;
  customerOutstandingBalance?: number;
  appliedReturnVouchers?: Array<{
    voucherId: string;
    voucherNumber: string;
    redeemedAmount: number;
    originLocationId: string;
    originLocationName: string;
  }>;
  returnVoucherCreditUsed?: number;
}

export interface SaleReturnAnomalyReport {
  summary: string;
  details: string;
  referenceId: string;
  metadata: Record<string, any>;
}

export interface PreparedPosSaleArtifacts {
  newSale: SaleTransaction;
  effectiveCustomerId?: string;
  effectiveLoyaltyPointsEarned: number;
  activeShift?: PosShift;
  preparedRedeemedVouchers: ReturnVoucher[];
  preparedCustomerUpdate?: Customer;
  preparedCreditAccountUpdate?: CustomerCreditAccount;
  preparedCreditTx?: CustomerCreditTransaction;
  preparedCashTx?: CashTransaction;
  preparedChequeRecord?: ChequeRecord;
  allPreparedIbs: InterBranchSettlementEntry[];
  crossBranchActivityLogs: Array<{ summary: string; details: string }>;
  preparedOrigSaleUpdates: Array<{ id: string; returnStatus: SaleTransaction['returnStatus'] }>;
}

export function validatePosCartReturns(params: {
  saleData: SaleCheckoutDraftInput;
  sales: SaleTransaction[];
  returns: ReturnExchangeRecord[];
  returnVouchers: ReturnVoucher[];
  fabrics: FabricItem[];
  vendorReturns: VendorReturn[];
  inwardPurchaseOrders: InwardPurchaseOrder[];
  goodsReceivedNotes: GoodsReceivedNote[];
  purchaseOrders: PurchaseOrder[];
  supplierTransactions: SupplierTransaction[];
  locations: Location[];
}): {
  valid: boolean;
  referencedInvoicesUpper: Set<string>;
  anomaly?: SaleReturnAnomalyReport;
  error?: string;
} {
  const { saleData, sales, returns, returnVouchers, fabrics, vendorReturns, inwardPurchaseOrders, goodsReceivedNotes, purchaseOrders, supplierTransactions, locations } = params;
  const inlineReturnGroups = new Map<string, CartItem[]>();
  const manualReturnCartLines: CartItem[] = [];

  saleData.items.forEach((it) => {
    if (!it.isReturn || it.isReturnVoucherRedemption) return;
    const srcInv = (it.returnSourceInvoice || saleData.returnedInvoiceRef || '')
      .trim()
      .replace(/^#/, '')
      .toUpperCase();
    if (!srcInv || srcInv.startsWith('MANUAL')) {
      manualReturnCartLines.push(it);
      return;
    }
    const list = inlineReturnGroups.get(srcInv) || [];
    list.push(it);
    inlineReturnGroups.set(srcInv, list);
  });

  for (const [srcInv, retLines] of inlineReturnGroups.entries()) {
    const matchedOrig = sales.find(
      (s) => (s.invoiceNumber || '').trim().replace(/^#/, '').toUpperCase() === srcInv
    );
    if (matchedOrig) {
      const check = validateBillReturnQuantities({
        sale: matchedOrig,
        requestedItems: retLines.map((rl) => ({
          fabricId: rl.fabric?.id || '',
          fabricCode: rl.fabric?.code || '',
          fabricName: rl.fabric?.name || '',
          variantId: rl.selectedVariantId,
          quantity: Number(rl.quantity || 0),
        })),
        allSales: sales,
        returns,
        returnVouchers,
        locations,
      });
      if (!check.valid) {
        const msg = check.error || `Duplicate return blocked for Bill #${matchedOrig.invoiceNumber}.`;
        return {
          valid: false,
          referencedInvoicesUpper: new Set(inlineReturnGroups.keys()),
          error: msg,
          anomaly: {
            summary: `Blocked duplicate POS bill return on #${matchedOrig.invoiceNumber}`,
            details: check.error || `Blocked duplicate bill return during POS checkout.`,
            referenceId: matchedOrig.invoiceNumber,
            metadata: { invoiceNumber: matchedOrig.invoiceNumber },
          },
        };
      }
    }
  }

  for (const mLine of manualReturnCartLines) {
    const targetFab = fabrics.find((f) => f.id === mLine.fabric?.id) || mLine.fabric;
    if (targetFab) {
      const manualCheck = validateManualReturnEligibility({
        fabric: targetFab,
        requestedQuantity: Number(mLine.quantity || 0),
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
      });
      if (!manualCheck.valid) {
        const msg = manualCheck.error || `False manual return blocked for "${targetFab.name}".`;
        return {
          valid: false,
          referencedInvoicesUpper: new Set(inlineReturnGroups.keys()),
          error: msg,
          anomaly: {
            summary: `Blocked false POS manual return: ${targetFab.name} (Qty ${mLine.quantity})`,
            details: `${manualCheck.error} | Sold: ${manualCheck.stats.totalSoldQty}, Arrived: ${manualCheck.stats.effectiveTotalArrivedQty}, Stock: ${manualCheck.stats.currentTotalStock}`,
            referenceId: targetFab.barcode || targetFab.code || targetFab.id,
            metadata: {
              fabricId: targetFab.id,
              fabricCode: targetFab.code,
              barcode: targetFab.barcode,
              anomalyReason: manualCheck.anomalyReason,
            },
          },
        };
      }
    }
  }

  return { valid: true, referencedInvoicesUpper: new Set(inlineReturnGroups.keys()) };
}

export function buildPosSaleArtifacts(params: {
  saleData: SaleCheckoutDraftInput;
  referencedInvoicesUpper: Set<string>;
  operationalLocation: Location;
  locations: Location[];
  sales: SaleTransaction[];
  returns: ReturnExchangeRecord[];
  returnVouchers: ReturnVoucher[];
  customers: Customer[];
  customerCreditAccounts: CustomerCreditAccount[];
  suppliers: Supplier[];
  shifts: PosShift[];
  currentShiftId: string;
  currentUserId: string;
  cashierName: string;
  storeSettings: StoreSettings;
  effectiveStoreSettings: StoreSettings;
  now?: Date;
}): PreparedPosSaleArtifacts {
  const {
    saleData,
    referencedInvoicesUpper,
    operationalLocation,
    locations,
    sales,
    returns,
    returnVouchers,
    customers,
    customerCreditAccounts,
    suppliers,
    shifts,
    currentShiftId,
    currentUserId,
    cashierName,
    storeSettings,
    effectiveStoreSettings,
    now = new Date(),
  } = params;

  const operationalLocationId = operationalLocation.id;
  const invoiceNumber = generateStandardInvoiceNumber(operationalLocation, sales, storeSettings, now);
  const dateStr = now.toISOString().replace('T', ' ').slice(0, 19);

  const trackingLogs = [
    {
      timestamp: dateStr,
      note: `Receipt issued (${invoiceNumber}) by ${cashierName}`,
      operator: cashierName,
    },
  ];
  if (saleData.returnedInvoiceRef) {
    trackingLogs.push({
      timestamp: dateStr,
      note: `Linked exchange/return from original receipt #${saleData.returnedInvoiceRef}`,
      operator: cashierName,
    });
  }
  if (saleData.customNotes || saleData.notes) {
    trackingLogs.push({
      timestamp: dateStr,
      note: `Custom Note: ${saleData.customNotes || saleData.notes}`,
      operator: cashierName,
    });
  }

  const activeShift =
    shifts.find((s) => s.id === currentShiftId && s.status === 'open') ||
    shifts.find(
      (s) => s.operatorId === currentUserId && s.locationId === operationalLocationId && s.status === 'open'
    );

  const isCashPaymentLoyaltyEligible =
    Number(saleData.payments?.cash || 0) > 0 &&
    Number(saleData.payments?.creditHandExchange || 0) <= 0 &&
    saleData.paymentStatus !== 'credit' &&
    saleData.paymentStatus !== 'refunded' &&
    saleData.paymentStatus !== 'credit_adjusted';
  const effectiveLoyaltyPointsEarned = isCashPaymentLoyaltyEligible
    ? Math.max(0, Number(saleData.loyaltyPointsEarned || 0))
    : 0;

  const saleId = `sale_${now.getTime()}`;
  const hasWholesaleItem = Array.isArray(saleData.items)
    ? saleData.items.some((it: any) => {
        const tier = String(it?.pricingTierApplied || it?.priceType || '').trim().toLowerCase();
        return tier === 'wholesale';
      })
    : false;
  const draftChannelRaw = String(saleData.saleChannel || '').trim().toUpperCase();
  const initialSaleChannel =
    draftChannelRaw === 'WHOLESALE' || hasWholesaleItem ? 'WHOLESALE' : 'RETAIL';

  const newSale: SaleTransaction = {
    id: saleId,
    invoiceNumber,
    locationId: operationalLocationId,
    saleChannel: initialSaleChannel,
    customerId: saleData.customerId,
    customerName: saleData.customerName,
    customerPhone: saleData.customerPhone,
    date: dateStr,
    items: saleData.items,
    subtotal: saleData.subtotal,
    discountTotal: saleData.discountTotal,
    additionalDiscount: saleData.additionalDiscount,
    taxTotal: saleData.taxTotal,
    isTaxEnabled: saleData.isTaxEnabled !== undefined ? saleData.isTaxEnabled : saleData.taxTotal > 0,
    appliedTaxCategoryId: saleData.appliedTaxCategoryId,
    taxBreakdown: saleData.taxBreakdown,
    loyaltyPointsUsed: saleData.loyaltyPointsUsed,
    loyaltyDiscount: saleData.loyaltyDiscount,
    loyaltyPointsEarned: effectiveLoyaltyPointsEarned,
    grandTotal: saleData.grandTotal,
    payments: saleData.payments,
    paymentStatus: saleData.paymentStatus,
    creditReturnAmount: saleData.creditReturnAmount,
    notes: saleData.notes,
    customNotes: saleData.customNotes || saleData.notes,
    cashierName,
    cashierId: currentUserId,
    counterId: activeShift?.counterId || 'ctr_1',
    counterName: activeShift?.counterName || 'Counter 1',
    shiftId: activeShift?.id,
    returnStatus: 'none',
    trackingLogs,
    totalPaidAmount: saleData.totalPaidAmount,
    balanceGiven: saleData.balanceGiven,
    returnedInvoiceRef: saleData.returnedInvoiceRef,
    creditDueDate: saleData.creditDueDate,
    customerCreditLimit: saleData.customerCreditLimit,
    customerOutstandingBalance: saleData.customerOutstandingBalance,
    appliedReturnVouchers: saleData.appliedReturnVouchers,
    returnVoucherCreditUsed: saleData.returnVoucherCreditUsed,
  };

  const preparedRedeemedVouchers: ReturnVoucher[] = [];
  const preparedVoucherIbs: InterBranchSettlementEntry[] = [];
  if (saleData.appliedReturnVouchers && saleData.appliedReturnVouchers.length > 0) {
    const rvDateStr = `${now.toISOString().slice(0, 10)} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const currSymRv = effectiveStoreSettings.currencySymbol || 'Rs';
    for (const rv of saleData.appliedReturnVouchers) {
      const existing = returnVouchers.find((v) => v.id === rv.voucherId);
      if (!existing || existing.status === 'voided' || existing.status === 'expired' || existing.remainingBalance <= 0) {
        continue;
      }
      const redeemAmount = parseFloat(Math.min(existing.remainingBalance, Math.max(0, rv.redeemedAmount)).toFixed(2));
      if (redeemAmount <= 0) continue;
      const isCrossBranch = Boolean(existing.originLocationId && existing.originLocationId !== operationalLocationId);
      const nextRemaining = parseFloat(Math.max(0, existing.remainingBalance - redeemAmount).toFixed(2));
      const nextStatus: ReturnVoucher['status'] = nextRemaining <= 0.01 ? 'redeemed' : 'partially_redeemed';
      const redemption: ReturnVoucherRedemption = {
        id: `rvr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        date: rvDateStr,
        invoiceNumber,
        saleId,
        redeemedAmount: redeemAmount,
        redeemedAtLocationId: operationalLocationId,
        redeemedAtLocationName: operationalLocation.name,
        cashierName,
        isCrossBranch,
      };
      preparedRedeemedVouchers.push({
        ...existing,
        remainingBalance: nextRemaining <= 0.01 ? 0 : nextRemaining,
        status: nextStatus,
        redemptions: [...(existing.redemptions || []), redemption],
      });
      if (isCrossBranch) {
        preparedVoucherIbs.push({
          id: `ibs_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          date: rvDateStr,
          type: 'cross_branch_return',
          invoiceNumber,
          returnNumber: existing.voucherNumber,
          customerName: existing.customerName,
          customerPhone: existing.customerPhone,
          originLocationId: existing.originLocationId,
          originLocationName: existing.originLocationName,
          returningLocationId: operationalLocationId,
          returningLocationName: operationalLocation.name,
          itemSummary: `Return Voucher #${existing.voucherNumber} Redeemed at ${operationalLocation.name}`,
          amount: redeemAmount,
          status: 'pending',
          notes: `Customer redeemed ${currSymRv}${redeemAmount.toFixed(2)} of Return Voucher #${existing.voucherNumber} (issued at ${existing.originLocationName}) on Bill #${invoiceNumber} at ${operationalLocation.name}. ${existing.originLocationName} owes ${operationalLocation.name} ${currSymRv}${redeemAmount.toFixed(2)}.`,
        });
      }
    }
  }

  const creditAmount = Number(saleData.payments.creditHandExchange || 0);
  let effectiveCustomerId = saleData.customerId;
  if (creditAmount !== 0 && !effectiveCustomerId && saleData.customerName) {
    const matchCust = customers.find(
      (c) =>
        c.name.toLowerCase() === saleData.customerName.toLowerCase() ||
        (saleData.customerPhone && c.phone === saleData.customerPhone)
    );
    if (matchCust) effectiveCustomerId = matchCust.id;
  }

  let preparedCustomerUpdate: Customer | undefined;
  let preparedCreditAccountUpdate: CustomerCreditAccount | undefined;
  let preparedCreditTx: CustomerCreditTransaction | undefined;

  if (effectiveCustomerId) {
    const cust = customers.find((c) => c.id === effectiveCustomerId);
    if (cust) {
      const nextPoints = Math.max(0, cust.loyaltyPoints - saleData.loyaltyPointsUsed + effectiveLoyaltyPointsEarned);
      let nextTier = cust.loyaltyTier;
      if (nextPoints >= LOYALTY_TIERS['Platinum Brocade'].minPoints) nextTier = 'Platinum Brocade';
      else if (nextPoints >= LOYALTY_TIERS['Gold Silk'].minPoints) nextTier = 'Gold Silk';
      else if (nextPoints >= LOYALTY_TIERS['Silver Loom'].minPoints) nextTier = 'Silver Loom';
      else nextTier = 'Bronze Weaver';

      const existingAcc = customerCreditAccounts.find((a) => a.customerId === effectiveCustomerId);
      const curBal = Number(existingAcc?.outstandingBalance !== undefined ? existingAcc.outstandingBalance : cust.outstandingBalance || 0);
      const nextOutstanding = parseFloat(Math.max(0, curBal + creditAmount).toFixed(2));

      preparedCustomerUpdate = {
        ...cust,
        loyaltyPoints: nextPoints,
        loyaltyTier: nextTier,
        totalPurchases: Math.max(0, cust.totalPurchases + saleData.grandTotal - (saleData.creditReturnAmount || 0)),
        outstandingBalance: nextOutstanding,
      };

      if (creditAmount > 0) {
        const prevSales = Number(existingAcc?.totalCreditSales || 0);
        const paymentsRec = Number(existingAcc?.totalPaymentsReceived || 0);
        preparedCreditAccountUpdate = existingAcc
          ? {
              ...existingAcc,
              customerName: cust.name,
              customerPhone: cust.phone,
              outstandingBalance: nextOutstanding,
              totalCreditSales: Math.max(prevSales + creditAmount, nextOutstanding + paymentsRec),
            }
          : {
              customerId: effectiveCustomerId,
              customerName: cust.name,
              customerPhone: cust.phone || '',
              creditLimit: cust.creditLimit || storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
              creditPeriodDays: storeSettings.featureModules?.defaultCreditPeriodDays || 30,
              totalCreditSales: nextOutstanding,
              totalPaymentsReceived: 0,
              outstandingBalance: nextOutstanding,
              isBlocked: false,
            };
        preparedCreditTx = {
          id: `cctx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          customerId: effectiveCustomerId,
          date: dateStr,
          type: 'sale_credit',
          amount: creditAmount,
          balanceAfter: nextOutstanding,
          invoiceNumber,
          creditDueDate: saleData.creditDueDate,
          notes: saleData.notes || 'POS Sale charged to customer credit account',
          handledBy: cashierName,
          fromType: 'cash_drawer',
          fromDetails: 'POS Showroom Billing',
          toType: 'customer',
          toDetails: `${cust.name} Credit Ledger`,
        };
      } else if (creditAmount < 0) {
        const absRet = Math.abs(creditAmount);
        const appliedCredit = parseFloat(Math.min(curBal, absRet).toFixed(2));
        const retBal = parseFloat(Math.max(0, curBal - appliedCredit).toFixed(2));
        preparedCustomerUpdate.outstandingBalance = retBal;
        preparedCreditAccountUpdate = existingAcc
          ? {
              ...existingAcc,
              customerName: cust.name,
              customerPhone: cust.phone,
              outstandingBalance: retBal,
              lastPaymentDate: dateStr.slice(0, 10),
              lastPaymentAmount: appliedCredit,
            }
          : {
              customerId: effectiveCustomerId,
              customerName: cust.name,
              customerPhone: cust.phone || '',
              creditLimit: cust.creditLimit || storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
              creditPeriodDays: storeSettings.featureModules?.defaultCreditPeriodDays || 30,
              totalCreditSales: curBal,
              totalPaymentsReceived: 0,
              outstandingBalance: retBal,
              isBlocked: false,
              lastPaymentDate: dateStr.slice(0, 10),
              lastPaymentAmount: appliedCredit,
            };
        if (appliedCredit > 0) {
          preparedCreditTx = {
            id: `cctx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            customerId: effectiveCustomerId,
            date: dateStr,
            type: 'credit_note_return',
            amount: appliedCredit,
            balanceAfter: retBal,
            invoiceNumber: saleData.returnedInvoiceRef,
            returnNumber: invoiceNumber,
            receiptNumber: invoiceNumber,
            notes: saleData.notes || `Credit Note Return on POS Receipt #${invoiceNumber}`,
            handledBy: cashierName,
            fromType: 'customer',
            fromDetails: `${cust.name} (Returned Goods)`,
            toType: 'credit_ledger',
            toDetails: `Credit Balance Adjustment (Bal: ${(storeSettings.currencySymbol || 'Rs')} ${retBal.toFixed(2)})`,
          };
        }
      }
    }
  }

  const cashNet = saleData.payments.cash || 0;
  const preparedCashTx: CashTransaction | undefined =
    cashNet !== 0
      ? {
          id: `csh_${now.getTime()}`,
          date: now.toISOString().slice(0, 10),
          locationId: operationalLocationId,
          type: cashNet > 0 ? 'cash_in' : 'cash_out',
          category: 'sale',
          amount: Math.abs(cashNet),
          description:
            cashNet > 0
              ? `POS sale invoice ${invoiceNumber} cash receipt (${activeShift?.counterName || 'Counter 1'}) from ${saleData.customerName}`
              : `POS return/exchange invoice ${invoiceNumber} cash refund (${activeShift?.counterName || 'Counter 1'}) to ${saleData.customerName}`,
          handledBy: cashierName,
          cashierId: currentUserId,
          cashierName,
          counterId: activeShift?.counterId || 'ctr_1',
          counterName: activeShift?.counterName || 'Counter 1',
          shiftId: activeShift?.id,
          referenceId: invoiceNumber,
          fromType: cashNet > 0 ? 'customer' : 'cash_drawer',
          fromName:
            cashNet > 0
              ? saleData.customerName || 'Walk-in Customer'
              : `${operationalLocation.name} Drawer (${activeShift?.counterName || 'Counter 1'})`,
          toType: cashNet > 0 ? 'cash_drawer' : 'customer',
          toName:
            cashNet > 0
              ? `${operationalLocation.name} Drawer (${activeShift?.counterName || 'Counter 1'})`
              : saleData.customerName || 'Walk-in Customer',
        }
      : undefined;

  let preparedChequeRecord: ChequeRecord | undefined;
  if (saleData.payments.cheque > 0 && saleData.payments.chequeNumber) {
    const matchedPosCustomerId =
      effectiveCustomerId ||
      customers.find(
        (c) =>
          c.name.toLowerCase() === (saleData.customerName || '').trim().toLowerCase() ||
          (saleData.customerPhone && c.phone === saleData.customerPhone)
      )?.id;
    const chequePlan = computeChequeRegistrationPlan({
      chequeInput: {
        chequeNumber: saleData.payments.chequeNumber,
        bankName: saleData.payments.chequeBank || 'Customer Bank',
        type: 'received',
        partyId: matchedPosCustomerId,
        partyType: 'customer',
        partyName: saleData.customerName,
        amount: saleData.payments.cheque,
        issueDate: now.toISOString().slice(0, 10),
        dueDate: saleData.payments.chequeDueDate || now.toISOString().slice(0, 10),
        status: 'pending',
        locationId: operationalLocationId,
        notes: `Cheque payment received for POS invoice ${invoiceNumber}`,
        relatedInvoiceOrPo: invoiceNumber,
      },
      chequeId: `chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      customers,
      customerCreditAccounts,
      suppliers,
      actorName: cashierName,
      currencySymbol: storeSettings.currencySymbol || 'Rs',
      isPosDirect: true,
    });
    preparedChequeRecord = chequePlan.cheque;
  }

  const crossBranchItems = saleData.items.filter(
    (item) =>
      item.isReturn &&
      (item.isCrossBranchReturn || (item.returnOriginLocationId && item.returnOriginLocationId !== operationalLocationId))
  );
  const preparedCrossBranchIbs: InterBranchSettlementEntry[] = [];
  const crossBranchActivityLogs: Array<{ summary: string; details: string }> = [];
  if (crossBranchItems.length > 0) {
    const groupedByOrigin = crossBranchItems.reduce((acc, item) => {
      const origId = item.returnOriginLocationId || 'unknown';
      if (!acc[origId]) acc[origId] = [];
      acc[origId].push(item);
      return acc;
    }, {} as Record<string, typeof crossBranchItems>);

    Object.entries(groupedByOrigin).forEach(([originId, items]) => {
      const originLoc = locations.find((l) => l.id === originId);
      const originName = items[0]?.returnOriginLocationName || originLoc?.name || 'Origin Branch';
      const totalCrossReturnVal = items.reduce((sum, it) => sum + it.quantity * it.unitPrice, 0);
      const itemSummary = items.map((it) => `${it.fabric.name} (${it.quantity}${it.fabric.unit || 'm'})`).join(', ');
      const isExchange = saleData.items.some((it) => !it.isReturn);

      preparedCrossBranchIbs.push({
        id: `ibs_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        date: dateStr,
        type: isExchange ? 'cross_branch_exchange' : 'cross_branch_return',
        invoiceNumber: items[0]?.returnSourceInvoice || invoiceNumber,
        returnNumber: invoiceNumber,
        customerName: saleData.customerName,
        customerPhone: saleData.customerPhone,
        originLocationId: originId,
        originLocationName: originName,
        returningLocationId: operationalLocationId,
        returningLocationName: operationalLocation.name,
        itemSummary,
        amount: parseFloat(totalCrossReturnVal.toFixed(2)),
        status: 'pending',
        notes: `Customer bought at ${originName} and returned/exchanged at ${operationalLocation.name}. Goods restocked into ${operationalLocation.name}. Origin branch ${originName} owes ${operationalLocation.name} ${getCurrencySymbol(storeSettings)} ${totalCrossReturnVal.toFixed(2)}.`,
      });
      crossBranchActivityLogs.push({
        summary: `Cross-Branch ${isExchange ? 'Exchange' : 'Return'} Recorded (${originName} ➔ ${operationalLocation.name})`,
        details: `Bill #${invoiceNumber} • ${itemSummary} • Total Value: ${getCurrencySymbol(storeSettings)} ${totalCrossReturnVal.toFixed(2)} restocked at ${operationalLocation.name}`,
      });
    });
  }

  const allPreparedIbs = [...preparedVoucherIbs, ...preparedCrossBranchIbs];
  const preparedOrigSaleUpdates: Array<{ id: string; returnStatus: SaleTransaction['returnStatus'] }> = [];
  if (referencedInvoicesUpper.size > 0) {
    const candidateAllSales = [{ ...newSale, customerId: effectiveCustomerId }, ...sales];
    sales.forEach((orig) => {
      const invUpper = (orig.invoiceNumber || '').trim().replace(/^#/, '').toUpperCase();
      if (!referencedInvoicesUpper.has(invUpper)) return;
      const postStatus = computeSaleReturnStatus({
        sale: orig,
        allSales: candidateAllSales,
        returns,
        returnVouchers,
        locations,
      });
      preparedOrigSaleUpdates.push({
        id: orig.id,
        returnStatus: postStatus.isBillFullyReturned ? 'fully_returned' : 'partial_return',
      });
    });
  }

  return {
    newSale: { ...newSale, customerId: effectiveCustomerId },
    effectiveCustomerId,
    effectiveLoyaltyPointsEarned,
    activeShift,
    preparedRedeemedVouchers,
    preparedCustomerUpdate,
    preparedCreditAccountUpdate,
    preparedCreditTx,
    preparedCashTx,
    preparedChequeRecord,
    allPreparedIbs,
    crossBranchActivityLogs,
    preparedOrigSaleUpdates,
  };
}
