import { isFirestoreActive, isMySqlActive, isProductionEnvironment } from '../lib/databaseRouter';
import { callAuthoritativeErpEndpoint } from '../lib/erpPersistence';
import {
  CreatePostedJournalInput,
} from '../erp/accountingEngine';
import { postBalancedJournalEntry } from '../erp/accountingEngine';
import { buildImmutableAuditEvent } from '../erp/auditEngine';
import {
  ErpExecutionPolicy,
  ErpLedgerContextSnapshot,
  ErpMutationDelta,
} from '../erp/erpOrchestrator';
import { createOfflineQueueEnvelope } from '../erp/offlineSyncEngine';
import { enqueueOfflineAction } from '../utils/indexedDBStorage';
import {
  BankAccount,
  CashTransaction,
  ChartOfAccount,
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  CustomerCreditTransaction,
  FiscalPeriod,
  GoodsReceivedNote,
  InterBranchSettlementEntry,
  InwardPurchaseOrder,
  JournalEntry,
  JournalLine,
  OfflineQueueActionType,
  OfflineQueueItem,
  PosShift,
  ReturnExchangeRecord,
  ReturnVoucher,
  SaleTransaction,
  StockMovementType,
  StockTransferNote,
  Supplier,
  SupplierInvoice,
  SupplierTransaction,
  TailoringOrder,
} from '../types';

export type ErpTxMode = 'mysql' | 'firestore' | 'offline_queued' | 'local';

export interface ErpExecutionResult<T = any> {
  success: boolean;
  mode: ErpTxMode;
  duplicate?: boolean;
  data?: T;
  delta?: ErpMutationDelta;
  offlineItem?: OfflineQueueItem;
  error?: string;
}

const EMPTY_DELTA: ErpMutationDelta = {
  newBalances: [],
  newMovements: [],
  newCostSnapshots: [],
  newJournalEntries: [],
  newJournalLines: [],
  newAuditEvents: [],
};

function normalizeServerDelta(raw?: ErpMutationDelta | null): ErpMutationDelta {
  if (!raw) return EMPTY_DELTA;
  return {
    newBalances: Array.isArray(raw.newBalances) ? raw.newBalances : [],
    newMovements: Array.isArray(raw.newMovements) ? raw.newMovements : [],
    newCostSnapshots: Array.isArray(raw.newCostSnapshots) ? raw.newCostSnapshots : [],
    newJournalEntries: Array.isArray(raw.newJournalEntries) ? raw.newJournalEntries : [],
    newJournalLines: Array.isArray(raw.newJournalLines) ? raw.newJournalLines : [],
    newAuditEvents: Array.isArray(raw.newAuditEvents) ? raw.newAuditEvents : [],
  };
}

function getActiveServerMode(): 'mysql' | 'firestore' | null {
  if (isMySqlActive()) return 'mysql';
  if (isFirestoreActive()) return 'firestore';
  return null;
}

function failClosedIfProductionWithoutBackend<T = any>(
  serverMode: 'mysql' | 'firestore' | null
): ErpExecutionResult<T> | null {
  if (!serverMode && isProductionEnvironment()) {
    return {
      success: false,
      mode: 'local',
      error:
        'AUTHORITATIVE_BACKEND_REQUIRED: Financial and inventory operations cannot run in local mode when neither MySQL nor Firestore authoritative backend is active.',
    };
  }
  return null;
}

export function isTerminalOffline(isOnlineFlag: boolean): boolean {
  if (!isOnlineFlag) return true;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return false;
}

async function stageOfflineAction(params: {
  actionType: OfflineQueueActionType;
  referenceId: string;
  summary: string;
  payload: any;
  locationId?: string;
  cashierName?: string;
  idempotencyKey?: string;
}): Promise<OfflineQueueItem> {
  const envelope = createOfflineQueueEnvelope({
    actionType: params.actionType,
    referenceId: params.referenceId,
    summary: params.summary,
    payload: params.payload,
    idempotencyKey: params.idempotencyKey,
  });
  return enqueueOfflineAction({
    actionType: envelope.actionType,
    referenceId: envelope.referenceId,
    summary: envelope.summary,
    payload: envelope.payload,
    idempotencyKey: envelope.idempotencyKey,
    locationId: params.locationId,
    cashierName: params.cashierName,
  });
}

export async function runAuthoritativeSaleTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  sale: SaleTransaction;
  policy: ErpExecutionPolicy;
  overrideToken?: string;
  activeShift?: PosShift;
  cashTx?: CashTransaction;
  customerCreditTx?: CustomerCreditTransaction;
  customerUpdate?: Customer;
  creditAccountUpdate?: CustomerCreditAccount;
  redeemedVouchers?: ReturnVoucher[];
  chequeRecord?: ChequeRecord;
  interBranchSettlements?: InterBranchSettlementEntry[];
  updatedOrigSales?: Array<{ id: string; returnStatus: SaleTransaction['returnStatus'] }>;
  localFallback: () => { updatedSale: SaleTransaction; delta: ErpMutationDelta };
}): Promise<ErpExecutionResult<{ updatedSale: SaleTransaction }>> {
  const idemKey = params.sale.idempotencyKey || `sale_${params.sale.id}`;
  const saleWithIdem: SaleTransaction = { ...params.sale, idempotencyKey: idemKey };
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<{ updatedSale: SaleTransaction }>(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    const { updatedSale, delta } = params.localFallback();
    const offlineItem = await stageOfflineAction({
      actionType: 'sale',
      referenceId: updatedSale.invoiceNumber,
      summary: `Sale ${updatedSale.invoiceNumber} • ${updatedSale.customerName}`,
      payload: updatedSale,
      locationId: updatedSale.locationId,
      cashierName: updatedSale.cashierName,
      idempotencyKey: idemKey,
    });
    return { success: true, mode: 'offline_queued', data: { updatedSale }, delta, offlineItem };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      sale?: SaleTransaction;
      costOfGoodsSold?: number;
      journalEntryId?: string;
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/sales/post',
      {
        sale: saleWithIdem,
        idempotencyKey: idemKey,
        allowNegativeOverride: params.policy.allowNegativeStock,
        overrideReason: params.policy.overrideMetadata?.reason,
        activeShift: params.activeShift,
        cashTx: params.cashTx,
        customerCreditTx: params.customerCreditTx,
        customerUpdate: params.customerUpdate,
        creditAccountUpdate: params.creditAccountUpdate,
        redeemedVouchers: params.redeemedVouchers,
        chequeRecord: params.chequeRecord,
        interBranchSettlements: params.interBranchSettlements,
        updatedOrigSales: params.updatedOrigSales,
      },
      params.overrideToken
    );
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected sale transaction.`,
      };
    }
    const authoritativeSale: SaleTransaction = res.data?.sale
      ? res.data.sale
      : {
          ...saleWithIdem,
          costOfGoodsSold: res.data?.costOfGoodsSold ?? saleWithIdem.costOfGoodsSold,
          journalEntryId: res.data?.journalEntryId ?? saleWithIdem.journalEntryId,
        };
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: { updatedSale: authoritativeSale },
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const { updatedSale, delta } = params.localFallback();
  return { success: true, mode: 'local', data: { updatedSale }, delta };
}

export async function runAuthoritativeSaleVoidTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  sale: SaleTransaction;
  reason: string;
  policy?: ErpExecutionPolicy;
  overrideToken?: string;
  localFallback: () => { voidedSale: SaleTransaction; delta: ErpMutationDelta };
}): Promise<ErpExecutionResult<{ voidedSale: SaleTransaction }>> {
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<{ voidedSale: SaleTransaction }>(serverMode);
  if (prodGuard) return prodGuard;
  if (isTerminalOffline(params.isOnline) && serverMode) {
    return {
      success: false,
      mode: 'offline_queued',
      error: 'Voiding a posted invoice requires live online server verification.',
    };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      voidedSale?: SaleTransaction;
      journalEntryId?: string;
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/sales/void',
      {
        saleId: params.sale.id,
        locationId: params.sale.locationId,
        reason: params.reason,
        idempotencyKey: `void_sale_${params.sale.id}`,
      },
      params.overrideToken
    );
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected sale void transaction.`,
      };
    }
    const voidedSale = res.data?.voidedSale || {
      ...params.sale,
      status: 'VOIDED' as const,
      paymentStatus: 'VOIDED' as const,
      voidReason: params.reason,
    };
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: { voidedSale },
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const { voidedSale, delta } = params.localFallback();
  return { success: true, mode: 'local', data: { voidedSale }, delta };
}

export async function runAuthoritativeReturnTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  returnRecord: ReturnExchangeRecord;
  origSale?: SaleTransaction;
  policy: ErpExecutionPolicy;
  overrideToken?: string;
  updatedOrigSale?: SaleTransaction;
  issuedVoucher?: ReturnVoucher;
  creditAccountFallback?: CustomerCreditAccount;
  cashTx?: CashTransaction;
  customerCreditTx?: CustomerCreditTransaction;
  shiftUpdate?: PosShift;
  interBranchSettlement?: InterBranchSettlementEntry;
  localFallback: () => ErpMutationDelta;
}): Promise<ErpExecutionResult<ReturnExchangeRecord>> {
  const idemKey = `ret_${params.returnRecord.id}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<ReturnExchangeRecord>(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    const delta = params.localFallback();
    const offlineItem = await stageOfflineAction({
      actionType: 'return',
      referenceId: params.returnRecord.returnNumber,
      summary: `Return ${params.returnRecord.returnNumber}`,
      payload: params.returnRecord,
      locationId: params.returnRecord.locationId,
      idempotencyKey: idemKey,
    });
    return {
      success: true,
      mode: 'offline_queued',
      data: params.returnRecord,
      delta,
      offlineItem,
    };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      returnRecord?: ReturnExchangeRecord;
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/returns/post',
      {
        returnRecord: params.returnRecord,
        idempotencyKey: idemKey,
        allowNegativeOverride: params.policy.allowNegativeStock,
        origReturnStatus: params.updatedOrigSale?.returnStatus,
        issuedVoucher: params.issuedVoucher,
        creditAccountFallback: params.creditAccountFallback,
        cashTx: params.cashTx,
        customerCreditTx: params.customerCreditTx,
        shiftUpdate: params.shiftUpdate,
        interBranchSettlement: params.interBranchSettlement,
      },
      params.overrideToken
    );
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected return transaction.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: res.data?.returnRecord || params.returnRecord,
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const delta = params.localFallback();
  return { success: true, mode: 'local', data: params.returnRecord, delta };
}

export async function runAuthoritativeGrnTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  grn: GoodsReceivedNote;
  linkedPo?: InwardPurchaseOrder;
  overrideToken?: string;
  localFallback: () => ErpMutationDelta;
}): Promise<ErpExecutionResult<GoodsReceivedNote>> {
  const idemKey = `grn_${params.grn.id}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<GoodsReceivedNote>(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    const delta = params.localFallback();
    const offlineItem = await stageOfflineAction({
      actionType: 'po_receive',
      referenceId: params.grn.grnNumber,
      summary: `GRN ${params.grn.grnNumber} (${params.grn.supplierName})`,
      payload: params.grn,
      locationId: params.grn.locationId,
      idempotencyKey: idemKey,
    });
    return { success: true, mode: 'offline_queued', data: params.grn, delta, offlineItem };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      grn?: GoodsReceivedNote;
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/purchasing/grn',
      {
        grn: params.grn,
        linkedPo: params.linkedPo,
        idempotencyKey: idemKey,
      },
      params.overrideToken
    );
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected GRN receipt.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: res.data?.grn || params.grn,
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const delta = params.localFallback();
  return { success: true, mode: 'local', data: params.grn, delta };
}

export async function runAuthoritativeSupplierInvoiceTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  invoiceInput: Omit<
    SupplierInvoice,
    | 'id'
    | 'invoiceNumber'
    | 'threeWayMatchStatus'
    | 'matchVarianceAmount'
    | 'createdAt'
    | 'createdBy'
    | 'journalEntryId'
  >;
  existingCount: number;
  po?: InwardPurchaseOrder;
  grn?: GoodsReceivedNote;
  existingInvoices?: SupplierInvoice[];
  approveOverride?: boolean;
  overrideToken?: string;
  localFallback: () => ErpMutationDelta & { invoice: SupplierInvoice };
}): Promise<ErpExecutionResult<{ invoice: SupplierInvoice }>> {
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<{ invoice: SupplierInvoice }>(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    const res = params.localFallback();
    const offlineItem = await stageOfflineAction({
      actionType: 'general',
      referenceId: res.invoice.invoiceNumber,
      summary: `Supplier Invoice ${res.invoice.invoiceNumber}`,
      payload: { ...res.invoice, collectionKey: 'supplierInvoices' },
      locationId: res.invoice.locationId,
      idempotencyKey: `sinv_${res.invoice.id}`,
    });
    return {
      success: true,
      mode: 'offline_queued',
      data: { invoice: res.invoice },
      delta: res,
      offlineItem,
    };
  }

  if (serverMode) {
    const idemKey = params.invoiceInput.grnId
      ? `sinv_grn_${params.invoiceInput.grnId}`
      : `sinv_${params.invoiceInput.supplierId}_${params.invoiceInput.supplierBillNumber || Date.now()}`;
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      invoice?: SupplierInvoice;
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/purchasing/invoice',
      {
        invoiceInput: params.invoiceInput,
        existingCount: params.existingCount,
        approveOverride: params.approveOverride,
        idempotencyKey: idemKey,
      },
      params.overrideToken
    );
    if (!res.success || !res.data?.invoice) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected supplier invoice.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: { invoice: res.data.invoice },
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const localDelta = params.localFallback();
  return { success: true, mode: 'local', data: { invoice: localDelta.invoice }, delta: localDelta };
}

export async function runAuthoritativeSupplierPaymentTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  txRecord: SupplierTransaction;
  supplier: Supplier;
  locationId: string;
  paymentMethod: 'cash' | 'bank_transfer' | 'cheque';
  referenceNumber?: string;
  existingInvoices: SupplierInvoice[];
  bankAccount?: BankAccount;
  cashTx?: CashTransaction;
  chequeRecord?: ChequeRecord;
  overrideToken?: string;
  localFallback: () => ErpMutationDelta & {
    updatedInvoices: SupplierInvoice[];
    newAllocations: any[];
  };
}): Promise<ErpExecutionResult<{ updatedInvoices: SupplierInvoice[]; newAllocations: any[] }>> {
  const idemKey = `spay_${params.txRecord.id}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<{ updatedInvoices: SupplierInvoice[]; newAllocations: any[] }>(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    const res = params.localFallback();
    const offlineItem = await stageOfflineAction({
      actionType: 'general',
      referenceId: params.txRecord.referenceNumber || params.txRecord.id,
      summary: `Supplier Payment ${params.supplier.name}`,
      payload: { ...params.txRecord, collectionKey: 'supplierTransactions' },
      locationId: params.locationId,
      idempotencyKey: idemKey,
    });
    return {
      success: true,
      mode: 'offline_queued',
      data: { updatedInvoices: res.updatedInvoices, newAllocations: res.newAllocations },
      delta: res,
      offlineItem,
    };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      updatedInvoices?: SupplierInvoice[];
      newAllocations?: any[];
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/purchasing/payment',
      {
        paymentId: params.txRecord.id,
        supplierId: params.supplier.id,
        supplierName: params.supplier.name,
        locationId: params.locationId,
        date: params.txRecord.date,
        amount: params.txRecord.amount,
        paymentMethod: params.paymentMethod,
        referenceNumber: params.referenceNumber,
        txRecord: params.txRecord,
        bankAccountId: params.bankAccount?.id,
        cashTx: params.cashTx,
        chequeRecord: params.chequeRecord,
        idempotencyKey: idemKey,
      },
      params.overrideToken
    );
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected supplier payment.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: {
        updatedInvoices: res.data?.updatedInvoices || params.existingInvoices,
        newAllocations: res.data?.newAllocations || [],
      },
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const localRes = params.localFallback();
  return {
    success: true,
    mode: 'local',
    data: { updatedInvoices: localRes.updatedInvoices, newAllocations: localRes.newAllocations },
    delta: localRes,
  };
}

export async function runAuthoritativeCustomerPaymentTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  creditTx: CustomerCreditTransaction;
  customer: Customer;
  creditAccount?: CustomerCreditAccount;
  locationId: string;
  paymentMode: 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque';
  destinationType: 'cash_drawer' | 'bank_account';
  bankAccount?: BankAccount;
  cashTx?: CashTransaction;
  activeShift?: PosShift;
  chequeRecord?: ChequeRecord;
  overrideToken?: string;
  localFallback: () => ErpMutationDelta;
}): Promise<ErpExecutionResult<{ creditTx: CustomerCreditTransaction }>> {
  const idemKey = `ar_pay_${params.creditTx.id}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<{ creditTx: CustomerCreditTransaction }>(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    const delta = params.localFallback();
    const offlineItem = await stageOfflineAction({
      actionType: 'customer_credit_payment',
      referenceId: params.creditTx.receiptNumber || params.creditTx.id,
      summary: `AR Payment ${params.customer.name}`,
      payload: {
        txId: params.creditTx.id,
        creditTxId: params.creditTx.id,
        customerId: params.customer.id,
        customerName: params.customer.name,
        locationId: params.locationId,
        amount: params.creditTx.amount,
        paymentMode: params.paymentMode,
        referenceNumber: params.creditTx.receiptNumber,
        notes: params.creditTx.notes,
      },
      locationId: params.locationId,
      idempotencyKey: idemKey,
    });
    return {
      success: true,
      mode: 'offline_queued',
      data: { creditTx: params.creditTx },
      delta,
      offlineItem,
    };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      creditTx?: CustomerCreditTransaction;
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/credit/payment',
      {
        txId: params.creditTx.id,
        customerId: params.customer.id,
        customerName: params.customer.name,
        locationId: params.locationId,
        amount: params.creditTx.amount,
        paymentMode: params.paymentMode,
        referenceNumber: params.creditTx.receiptNumber,
        notes: params.creditTx.notes,
        creditTx: params.creditTx,
        creditAccountFallback: params.creditAccount,
        bankAccountId: params.bankAccount?.id,
        cashTx: params.cashTx,
        activeShift: params.activeShift,
        chequeRecord: params.chequeRecord,
        idempotencyKey: idemKey,
      },
      params.overrideToken
    );
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected AR payment.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: { creditTx: res.data?.creditTx || params.creditTx },
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const delta = params.localFallback();
  return { success: true, mode: 'local', data: { creditTx: params.creditTx }, delta };
}

export async function runAuthoritativeTransferDispatchTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  stn: StockTransferNote;
  policy: ErpExecutionPolicy;
  collectionName?: 'stockTransferNotes' | 'stockTransfers';
  overrideToken?: string;
  localFallback: () => ErpMutationDelta & { updatedStn: StockTransferNote };
}): Promise<ErpExecutionResult<{ updatedStn: StockTransferNote }>> {
  const idemKey = `stn_dispatch_${params.stn.id}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<{ updatedStn: StockTransferNote }>(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    const res = params.localFallback();
    const offlineItem = await stageOfflineAction({
      actionType: 'stock_transfer',
      referenceId: params.stn.stnNumber || params.stn.transferNumber,
      summary: `Transfer Dispatch ${params.stn.stnNumber || params.stn.transferNumber}`,
      payload: { stage: 'dispatch', stn: res.updatedStn, collectionName: params.collectionName },
      locationId: params.stn.fromLocationId || params.stn.sourceLocationId,
      idempotencyKey: idemKey,
    });
    return {
      success: true,
      mode: 'offline_queued',
      data: { updatedStn: res.updatedStn },
      delta: res,
      offlineItem,
    };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      updatedStn?: StockTransferNote;
      stampedItems?: any[];
      totalTransferCost?: number;
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/transfers/dispatch',
      {
        stn: params.stn,
        collectionName: params.collectionName,
        idempotencyKey: idemKey,
        allowNegativeOverride: params.policy.allowNegativeStock,
      },
      params.overrideToken
    );
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected transfer dispatch.`,
      };
    }
    const updatedStn: StockTransferNote = res.data?.updatedStn || {
      ...params.stn,
      items: res.data?.stampedItems || params.stn.items,
      inTransitDispatched: true,
      inTransitTotalCost: res.data?.totalTransferCost ?? params.stn.inTransitTotalCost,
    };
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: { updatedStn },
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const localRes = params.localFallback();
  return {
    success: true,
    mode: 'local',
    data: { updatedStn: localRes.updatedStn },
    delta: localRes,
  };
}

export async function runAuthoritativeTransferReceiptTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  stn: StockTransferNote;
  verifiedItems?: { fabricId: string; metersReceived: number }[];
  collectionName?: 'stockTransferNotes' | 'stockTransfers';
  overrideToken?: string;
  localFallback: () => ErpMutationDelta & { updatedStn: StockTransferNote };
}): Promise<ErpExecutionResult<{ updatedStn: StockTransferNote }>> {
  const idemKey = `stn_receive_${params.stn.id}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<{ updatedStn: StockTransferNote }>(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    const res = params.localFallback();
    const offlineItem = await stageOfflineAction({
      actionType: 'stock_transfer',
      referenceId: params.stn.stnNumber || params.stn.transferNumber,
      summary: `Transfer Receipt ${params.stn.stnNumber || params.stn.transferNumber}`,
      payload: {
        stage: 'receive',
        stn: res.updatedStn,
        verifiedItems: params.verifiedItems,
        collectionName: params.collectionName,
      },
      locationId: params.stn.toLocationId || params.stn.destinationLocationId,
      idempotencyKey: idemKey,
    });
    return {
      success: true,
      mode: 'offline_queued',
      data: { updatedStn: res.updatedStn },
      delta: res,
      offlineItem,
    };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      updatedStn?: StockTransferNote;
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/transfers/receive',
      {
        stn: params.stn,
        verifiedItems: params.verifiedItems,
        collectionName: params.collectionName,
        idempotencyKey: idemKey,
      },
      params.overrideToken
    );
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected transfer receipt.`,
      };
    }
    const updatedStn: StockTransferNote = res.data?.updatedStn || {
      ...params.stn,
      status: 'confirmed_received',
      receiptConfirmedAt: new Date().toISOString(),
    };
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: { updatedStn },
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const localRes = params.localFallback();
  return {
    success: true,
    mode: 'local',
    data: { updatedStn: localRes.updatedStn },
    delta: localRes,
  };
}

export async function runAuthoritativeTailoringTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  order: TailoringOrder;
  policy: ErpExecutionPolicy;
  overrideToken?: string;
  localFallback: () => ErpMutationDelta & { updatedOrder: TailoringOrder };
}): Promise<ErpExecutionResult<{ updatedOrder: TailoringOrder }>> {
  const idemKey = `tlr_${params.order.id}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<{ updatedOrder: TailoringOrder }>(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    const res = params.localFallback();
    const offlineItem = await stageOfflineAction({
      actionType: 'tailoring_consume',
      referenceId: params.order.orderNumber,
      summary: `Tailoring ${params.order.orderNumber}`,
      payload: res.updatedOrder,
      locationId: params.order.locationId,
      idempotencyKey: idemKey,
    });
    return {
      success: true,
      mode: 'offline_queued',
      data: { updatedOrder: res.updatedOrder },
      delta: res,
      offlineItem,
    };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      updatedOrder?: TailoringOrder;
      actualMaterialCost?: number;
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/tailoring/consume',
      {
        order: params.order,
        idempotencyKey: idemKey,
        allowNegativeOverride: params.policy.allowNegativeStock,
      },
      params.overrideToken
    );
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected tailoring consumption.`,
      };
    }
    const updatedOrder: TailoringOrder = res.data?.updatedOrder || {
      ...params.order,
      actualMaterialCost: res.data?.actualMaterialCost ?? params.order.actualMaterialCost,
    };
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: { updatedOrder },
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const localRes = params.localFallback();
  return {
    success: true,
    mode: 'local',
    data: { updatedOrder: localRes.updatedOrder },
    delta: localRes,
  };
}

export async function runAuthoritativeStockAdjustTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  fabricId: string;
  variantId?: string;
  branchId: string;
  warehouseLocationId?: string;
  deltaQty: number;
  unitCost?: number;
  movementType: StockMovementType;
  reason: string;
  allowNegativeStock?: boolean;
  overrideToken?: string;
  localFallback: () => ErpMutationDelta;
}): Promise<ErpExecutionResult> {
  const idemKey = `adj_${params.fabricId}_${params.variantId || 'base'}_${Date.now()}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    const delta = params.localFallback();
    const offlineItem = await stageOfflineAction({
      actionType: 'stock_adjustment',
      referenceId: params.fabricId,
      summary: `Stock Adjust ${params.fabricId} (${params.deltaQty > 0 ? '+' : ''}${params.deltaQty})`,
      payload: {
        fabricId: params.fabricId,
        variantId: params.variantId,
        branchId: params.branchId,
        warehouseLocationId: params.warehouseLocationId,
        deltaQty: params.deltaQty,
        unitCost: params.unitCost,
        movementType: params.movementType,
        reason: params.reason,
        balance: delta.newBalances[0],
        movement: delta.newMovements[0],
      },
      locationId: params.branchId,
      idempotencyKey: idemKey,
    });
    return { success: true, mode: 'offline_queued', delta, offlineItem };
  }

  if (serverMode) {
    const fabName = params.snapshot.fabrics.find((f) => f.id === params.fabricId)?.name;
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/stock/adjust',
      {
        fabricId: params.fabricId,
        fabricName: fabName,
        variantId: params.variantId || 'base',
        branchId: params.branchId,
        warehouseLocationId: params.warehouseLocationId,
        deltaQty: params.deltaQty,
        unitCost: params.unitCost,
        movementType: params.movementType,
        reason: params.reason,
        allowNegativeOverride: params.allowNegativeStock,
        idempotencyKey: idemKey,
      },
      params.overrideToken
    );
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected stock adjustment.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const delta = params.localFallback();
  return { success: true, mode: 'local', delta };
}

export async function runAuthoritativeCashExpenseTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  cashTx: CashTransaction;
  activeShift?: PosShift;
  bankAccount?: BankAccount;
  overrideToken?: string;
  localFallback: () => ErpMutationDelta;
}): Promise<ErpExecutionResult> {
  const idemKey = `cash_tx_${params.cashTx.id}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    const delta = params.localFallback();
    const offlineItem = await stageOfflineAction({
      actionType: 'cash_transaction',
      referenceId: params.cashTx.referenceId || params.cashTx.id,
      summary: `Cash ${params.cashTx.type}: ${params.cashTx.description}`,
      payload: params.cashTx,
      locationId: params.cashTx.locationId,
      idempotencyKey: idemKey,
    });
    return { success: true, mode: 'offline_queued', delta, offlineItem };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/cash/expense',
      {
        cashTx: params.cashTx,
        activeShift: params.activeShift,
        bankAccountId: params.bankAccount?.id,
        idempotencyKey: idemKey,
      },
      params.overrideToken
    );
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected cash transaction.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const delta = params.localFallback();
  return { success: true, mode: 'local', delta };
}

export async function runAuthoritativeChequeStatusTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  cheque: ChequeRecord;
  newStatus: ChequeRecord['status'];
  updatedCheque: ChequeRecord;
  bankAccount?: BankAccount;
  overrideToken?: string;
  localFallback: () => ErpMutationDelta;
}): Promise<ErpExecutionResult> {
  const idemKey = `cheque_${params.cheque.id}_${params.newStatus}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    const delta = params.localFallback();
    const offlineItem = await stageOfflineAction({
      actionType: 'general',
      referenceId: params.cheque.chequeNumber,
      summary: `Cheque ${params.cheque.chequeNumber} -> ${params.newStatus}`,
      payload: { ...params.updatedCheque, collectionKey: 'cheques' },
      locationId: params.cheque.locationId,
      idempotencyKey: idemKey,
    });
    return { success: true, mode: 'offline_queued', delta, offlineItem };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/cheques/status',
      {
        cheque: params.cheque,
        newStatus: params.newStatus,
        updatedCheque: params.updatedCheque,
        bankAccountId: params.bankAccount?.id,
        idempotencyKey: idemKey,
      },
      params.overrideToken
    );
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected cheque status update.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const delta = params.localFallback();
  return { success: true, mode: 'local', delta };
}

export async function runAuthoritativeChequeRegisterTx(params: {
  isOnline: boolean;
  cheque: ChequeRecord;
  deductImmediately?: boolean;
  isPosDirect?: boolean;
  localFallback?: () => void;
}): Promise<
  ErpExecutionResult<{
    cheque: ChequeRecord;
    updatedCustomer?: Partial<Customer>;
    updatedCreditAccount?: CustomerCreditAccount;
    newCreditTx?: CustomerCreditTransaction;
    updatedSupplier?: Partial<Supplier>;
    newSupplierTx?: SupplierTransaction;
  }>
> {
  const idemKey = `chq_reg_${params.cheque.id}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    params.localFallback?.();
    const offlineItem = await stageOfflineAction({
      actionType: 'general',
      referenceId: params.cheque.chequeNumber,
      summary: `Register Cheque ${params.cheque.chequeNumber} (${params.cheque.partyName})`,
      payload: {
        ...params.cheque,
        collectionKey: 'cheques',
        _offlineChequeOp: 'register',
        _deductImmediately: Boolean(params.deductImmediately),
        _isPosDirect: Boolean(params.isPosDirect),
      },
      locationId: params.cheque.locationId,
      idempotencyKey: idemKey,
    });
    return {
      success: true,
      mode: 'offline_queued',
      data: { cheque: params.cheque },
      offlineItem,
    };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      cheque?: ChequeRecord;
      updatedCustomer?: Partial<Customer>;
      updatedCreditAccount?: CustomerCreditAccount;
      newCreditTx?: CustomerCreditTransaction;
      updatedSupplier?: Partial<Supplier>;
      newSupplierTx?: SupplierTransaction;
      delta?: ErpMutationDelta;
    }>('/api/erp/cheques/register', {
      cheque: params.cheque,
      deductImmediately: Boolean(params.deductImmediately),
      isPosDirect: Boolean(params.isPosDirect),
      idempotencyKey: idemKey,
    });
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected cheque registration.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: {
        cheque: res.data?.cheque || params.cheque,
        updatedCustomer: res.data?.updatedCustomer,
        updatedCreditAccount: res.data?.updatedCreditAccount,
        newCreditTx: res.data?.newCreditTx,
        updatedSupplier: res.data?.updatedSupplier,
        newSupplierTx: res.data?.newSupplierTx,
      },
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  params.localFallback?.();
  return { success: true, mode: 'local', data: { cheque: params.cheque } };
}

export async function runAuthoritativeChequeEndorseTx(params: {
  isOnline: boolean;
  chequeId: string;
  supplierId: string;
  endorsedDate?: string;
  notes?: string;
  deductSupplierImmediately?: boolean;
  chequeSnapshot?: ChequeRecord;
  localFallback?: () => void;
}): Promise<
  ErpExecutionResult<{
    cheque?: ChequeRecord;
    updatedSupplier?: Partial<Supplier>;
    newSupplierTx?: SupplierTransaction;
  }>
> {
  const idemKey = `chq_endorse_${params.chequeId}_${params.supplierId}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    params.localFallback?.();
    const offlineItem = params.chequeSnapshot
      ? await stageOfflineAction({
          actionType: 'general',
          referenceId: params.chequeSnapshot.chequeNumber,
          summary: `Endorse Cheque ${params.chequeSnapshot.chequeNumber} -> ${params.chequeSnapshot.endorsedToSupplierName || params.supplierId}`,
          payload: {
            ...params.chequeSnapshot,
            collectionKey: 'cheques',
            _offlineChequeOp: 'endorse',
            _chequeId: params.chequeId,
            _supplierId: params.supplierId,
            _endorsedDate: params.endorsedDate,
            _notes: params.notes,
            _deductSupplierImmediately: Boolean(params.deductSupplierImmediately),
          },
          locationId: params.chequeSnapshot.locationId,
          idempotencyKey: idemKey,
        })
      : undefined;
    return {
      success: true,
      mode: 'offline_queued',
      data: { cheque: params.chequeSnapshot },
      offlineItem,
    };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      cheque?: ChequeRecord;
      updatedSupplier?: Partial<Supplier>;
      newSupplierTx?: SupplierTransaction;
      delta?: ErpMutationDelta;
    }>('/api/erp/cheques/endorse', {
      chequeId: params.chequeId,
      supplierId: params.supplierId,
      endorsedDate: params.endorsedDate,
      notes: params.notes,
      deductSupplierImmediately: Boolean(params.deductSupplierImmediately),
      idempotencyKey: idemKey,
    });
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected third-party cheque endorsement.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: {
        cheque: res.data?.cheque || params.chequeSnapshot,
        updatedSupplier: res.data?.updatedSupplier,
        newSupplierTx: res.data?.newSupplierTx,
      },
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  params.localFallback?.();
  return { success: true, mode: 'local', data: { cheque: params.chequeSnapshot } };
}

export async function runAuthoritativeChequeDeleteTx(params: {
  isOnline: boolean;
  chequeId: string;
}): Promise<ErpExecutionResult<{ deletedChequeId: string }>> {
  const idemKey = `chq_del_${params.chequeId}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<{ deletedChequeId: string }>(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline) && serverMode) {
    return {
      success: false,
      mode: 'offline_queued',
      error: 'Deleting a cheque requires an active online server connection.',
    };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      deletedChequeId?: string;
      delta?: ErpMutationDelta;
    }>('/api/erp/cheques/delete', {
      chequeId: params.chequeId,
      idempotencyKey: idemKey,
    });
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected cheque deletion.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: { deletedChequeId: res.data?.deletedChequeId || params.chequeId },
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  return { success: true, mode: 'local', data: { deletedChequeId: params.chequeId } };
}

export async function runAuthoritativeChequeReturnToHandTx(params: {
  isOnline: boolean;
  chequeId: string;
  notes?: string;
}): Promise<ErpExecutionResult<{ cheque?: ChequeRecord; updatedSupplier?: Supplier; newSupplierTx?: SupplierTransaction }>> {
  const idemKey = `chq_return_${params.chequeId}_${Date.now()}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<{ cheque?: ChequeRecord; updatedSupplier?: Supplier; newSupplierTx?: SupplierTransaction }>(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline) && serverMode) {
    return {
      success: false,
      mode: 'offline_queued',
      error: 'Returning an endorsed cheque to hand requires an active online server connection.',
    };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      cheque?: ChequeRecord;
      updatedSupplier?: Supplier;
      newSupplierTx?: SupplierTransaction;
      delta?: ErpMutationDelta;
    }>('/api/erp/cheques/return-to-hand', {
      chequeId: params.chequeId,
      notes: params.notes,
      idempotencyKey: idemKey,
    });
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected return-to-hand.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      data: {
        cheque: res.data?.cheque,
        updatedSupplier: res.data?.updatedSupplier,
        newSupplierTx: res.data?.newSupplierTx,
      },
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  return { success: true, mode: 'local', data: {} };
}

export async function runAuthoritativeChequeBulkStatusTx(params: {
  isOnline: boolean;
  chequeIds: string[];
  newStatus: 'deposited' | 'presented' | 'on_hold' | 'pending';
  notes?: string;
}): Promise<ErpExecutionResult<{ updatedCheques: ChequeRecord[]; skipped: Array<{ id: string; reason: string }> }>> {
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<{ updatedCheques: ChequeRecord[]; skipped: Array<{ id: string; reason: string }> }>(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline) && serverMode) {
    return {
      success: false,
      mode: 'offline_queued',
      error: 'Bulk cheque updates require an active online server connection.',
    };
  }

  if (serverMode === 'mysql') {
    const res = await callAuthoritativeErpEndpoint<{
      updatedCheques?: ChequeRecord[];
      skipped?: Array<{ id: string; reason: string }>;
    }>('/api/erp/cheques/bulk-status', {
      chequeIds: params.chequeIds,
      newStatus: params.newStatus,
      notes: params.notes,
      idempotencyKey: `chq_bulk_${params.newStatus}_${Date.now()}`,
    });
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || 'Failed to bulk-update cheques.',
      };
    }
    return {
      success: true,
      mode: serverMode,
      data: {
        updatedCheques: res.data?.updatedCheques || [],
        skipped: res.data?.skipped || [],
      },
    };
  }

  return { success: true, mode: 'local', data: { updatedCheques: [], skipped: [] } };
}

export async function runAuthoritativePeriodCloseTx(params: {
  isOnline: boolean;
  coa: ChartOfAccount[];
  fiscalPeriod: FiscalPeriod;
  entries: JournalEntry[];
  lines: JournalLine[];
  locationId: string;
  closedBy: string;
  actorId: string;
  overrideToken?: string;
  localFallback: () => {
    closedPeriod: FiscalPeriod;
    closingEntry?: JournalEntry;
    closingLines: JournalLine[];
  };
}): Promise<
  ErpExecutionResult<{
    closedPeriod: FiscalPeriod;
    closingEntry?: JournalEntry;
    closingLines: JournalLine[];
  }>
> {
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<{
    closedPeriod: FiscalPeriod;
    closingEntry?: JournalEntry;
    closingLines: JournalLine[];
  }>(serverMode);
  if (prodGuard) return prodGuard;

  if (isTerminalOffline(params.isOnline)) {
    return {
      success: false,
      mode: 'offline_queued',
      error: 'Fiscal period closing requires live online server verification.',
    };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      closedPeriod?: FiscalPeriod;
      closingEntry?: JournalEntry;
      closingLines?: JournalLine[];
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/accounting/close-period',
      {
        fiscalPeriod: params.fiscalPeriod,
        locationId: params.locationId,
        idempotencyKey: `close_${params.fiscalPeriod.id}`,
      },
      params.overrideToken
    );
    if (!res.success || !res.data?.closedPeriod) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected fiscal period close.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: {
        closedPeriod: res.data.closedPeriod,
        closingEntry: res.data.closingEntry,
        closingLines: res.data.closingLines || [],
      },
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const localRes = params.localFallback();
  const audit = buildImmutableAuditEvent({
    actorId: params.actorId,
    actorName: params.closedBy,
    actorRole: 'accountant',
    branchId: params.locationId,
    action: 'FISCAL_PERIOD_CLOSED',
    targetEntity: 'fiscalPeriods',
    targetId: localRes.closedPeriod.id,
    newValue: {
      code: localRes.closedPeriod.code,
      closingJournalEntryId: localRes.closingEntry?.id,
    },
    referenceTxId: localRes.closedPeriod.code,
  });
  return {
    success: true,
    mode: 'local',
    data: localRes,
    delta: {
      newBalances: [],
      newMovements: [],
      newCostSnapshots: [],
      newJournalEntries: localRes.closingEntry ? [localRes.closingEntry] : [],
      newJournalLines: localRes.closingLines || [],
      newAuditEvents: [audit],
    },
  };
}

export async function runAuthoritativeManualJournalTx(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  input: CreatePostedJournalInput;
  overrideToken?: string;
}): Promise<ErpExecutionResult<{ entry: JournalEntry; lines: JournalLine[] }>> {
  const idemKey = params.input.idempotencyKey || `man_je_${Date.now()}`;
  const serverMode = getActiveServerMode();
  const prodGuard = failClosedIfProductionWithoutBackend<{ entry: JournalEntry; lines: JournalLine[] }>(serverMode);
  if (prodGuard) return prodGuard;
  if (isTerminalOffline(params.isOnline) && serverMode) {
    return {
      success: false,
      mode: 'offline_queued',
      error: 'Manual general ledger journal posting requires live server connection.',
    };
  }

  if (serverMode) {
    const res = await callAuthoritativeErpEndpoint<{
      status?: string;
      entry?: JournalEntry;
      lines?: JournalLine[];
      delta?: ErpMutationDelta;
    }>(
      '/api/erp/accounting/journal',
      { entry: { ...params.input, idempotencyKey: idemKey }, idempotencyKey: idemKey },
      params.overrideToken
    );
    if (!res.success) {
      return {
        success: false,
        mode: serverMode,
        error: res.error || `${serverMode.toUpperCase()} rejected manual journal entry.`,
      };
    }
    return {
      success: true,
      mode: serverMode,
      duplicate: res.data?.status === 'duplicate_ignored',
      data: res.data?.entry ? { entry: res.data.entry, lines: res.data.lines || [] } : undefined,
      delta: normalizeServerDelta(res.data?.delta),
    };
  }

  const posted = postBalancedJournalEntry({
    coa: params.snapshot.coa,
    fiscalPeriods: params.snapshot.fiscalPeriods,
    existingEntries: params.snapshot.journalEntries,
    input: { ...params.input, idempotencyKey: idemKey },
  });
  const audit = buildImmutableAuditEvent({
    actorId: params.snapshot.actorId,
    actorName: params.snapshot.actorName,
    actorRole: params.snapshot.actorRole,
    branchId: params.input.locationId,
    action: 'JOURNAL_ENTRY_POSTED',
    targetEntity: 'journalEntries',
    targetId: posted.entry.id,
    newValue: { entryNumber: posted.entry.entryNumber, totalDebit: posted.entry.totalDebit },
    referenceTxId: posted.entry.entryNumber,
  });
  return {
    success: true,
    mode: 'local',
    duplicate: posted.isDuplicate,
    data: { entry: posted.entry, lines: posted.lines },
    delta: posted.isDuplicate
      ? EMPTY_DELTA
      : {
          newBalances: [],
          newMovements: [],
          newCostSnapshots: [],
          newJournalEntries: [posted.entry],
          newJournalLines: posted.lines,
          newAuditEvents: [audit],
        },
  };
}
