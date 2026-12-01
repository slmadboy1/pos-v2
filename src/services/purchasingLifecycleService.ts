import {
  ErpLedgerContextSnapshot,
  orchestrateGrnErpEffects,
  orchestrateSupplierInvoiceErpEffects,
  orchestrateSupplierPaymentErpEffects,
} from '../erp/erpOrchestrator';
import {
  buildGrnItemsFromPo,
  buildPoFromQuotation,
  normalizeLegacyPurchaseOrders,
} from '../erp/purchasingEngine';
import {
  BankAccount,
  CashTransaction,
  ChequeRecord,
  GoodsReceivedNote,
  InwardPurchaseOrder,
  Supplier,
  SupplierInvoice,
  SupplierTransaction,
} from '../types';
import {
  ErpExecutionResult,
  runAuthoritativeGrnTx,
  runAuthoritativeSupplierInvoiceTx,
  runAuthoritativeSupplierPaymentTx,
} from './erpTransactionExecutor';

export { buildGrnItemsFromPo, buildPoFromQuotation, normalizeLegacyPurchaseOrders };

export async function executeGrnReceipt(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  grn: GoodsReceivedNote;
  linkedPo?: InwardPurchaseOrder;
  overrideToken?: string;
}): Promise<ErpExecutionResult<GoodsReceivedNote>> {
  return runAuthoritativeGrnTx({
    isOnline: params.isOnline,
    snapshot: params.snapshot,
    grn: params.grn,
    linkedPo: params.linkedPo,
    overrideToken: params.overrideToken,
    localFallback: () => orchestrateGrnErpEffects(params.snapshot, params.grn),
  });
}

export async function executeSupplierInvoicePost(params: {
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
}): Promise<ErpExecutionResult<{ invoice: SupplierInvoice }>> {
  return runAuthoritativeSupplierInvoiceTx({
    isOnline: params.isOnline,
    snapshot: params.snapshot,
    invoiceInput: params.invoiceInput,
    existingCount: params.existingCount,
    po: params.po,
    grn: params.grn,
    existingInvoices: params.existingInvoices,
    approveOverride: params.approveOverride,
    overrideToken: params.overrideToken,
    localFallback: () =>
      orchestrateSupplierInvoiceErpEffects(params.snapshot, {
        invoiceInput: params.invoiceInput,
        existingCount: params.existingCount,
        po: params.po,
        grn: params.grn,
        existingInvoices: params.existingInvoices,
        approveOverride: params.approveOverride,
      }),
  });
}

export async function executeSupplierPaymentPost(params: {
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
}): Promise<
  ErpExecutionResult<{ updatedInvoices: SupplierInvoice[]; newAllocations: any[] }>
> {
  return runAuthoritativeSupplierPaymentTx({
    isOnline: params.isOnline,
    snapshot: params.snapshot,
    txRecord: params.txRecord,
    supplier: params.supplier,
    locationId: params.locationId,
    paymentMethod: params.paymentMethod,
    referenceNumber: params.referenceNumber,
    existingInvoices: params.existingInvoices,
    bankAccount: params.bankAccount,
    cashTx: params.cashTx,
    chequeRecord: params.chequeRecord,
    overrideToken: params.overrideToken,
    localFallback: () =>
      orchestrateSupplierPaymentErpEffects(params.snapshot, {
        txId: params.txRecord.id,
        supplier: params.supplier,
        locationId: params.locationId,
        date: params.txRecord.date,
        amount: params.txRecord.amount,
        paymentMethod: params.paymentMethod,
        referenceNumber: params.referenceNumber,
        existingInvoices: params.existingInvoices,
      }),
  });
}
