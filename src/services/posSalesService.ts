import {
  ErpExecutionPolicy,
  ErpLedgerContextSnapshot,
  ErpMutationDelta,
  orchestrateCustomerPaymentErpEffects,
  orchestrateReturnErpEffects,
  orchestrateSaleErpEffects,
  orchestrateSaleVoidErpEffects,
} from '../erp/erpOrchestrator';
import {
  BankAccount,
  CashTransaction,
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  CustomerCreditTransaction,
  InterBranchSettlementEntry,
  PosShift,
  ReturnExchangeRecord,
  ReturnVoucher,
  SaleTransaction,
} from '../types';
import {
  ErpExecutionResult,
  runAuthoritativeCustomerPaymentTx,
  runAuthoritativeReturnTx,
  runAuthoritativeSaleTx,
  runAuthoritativeSaleVoidTx,
} from './erpTransactionExecutor';

export async function executePosSale(params: {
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
}): Promise<ErpExecutionResult<{ updatedSale: SaleTransaction }>> {
  return runAuthoritativeSaleTx({
    isOnline: params.isOnline,
    snapshot: params.snapshot,
    sale: params.sale,
    policy: params.policy,
    overrideToken: params.overrideToken,
    activeShift: params.activeShift,
    cashTx: params.cashTx,
    customerCreditTx: params.customerCreditTx,
    customerUpdate: params.customerUpdate,
    creditAccountUpdate: params.creditAccountUpdate,
    redeemedVouchers: params.redeemedVouchers,
    chequeRecord: params.chequeRecord,
    interBranchSettlements: params.interBranchSettlements,
    updatedOrigSales: params.updatedOrigSales,
    localFallback: () => {
      const delta = orchestrateSaleErpEffects(params.snapshot, params.sale, params.policy);
      return { updatedSale: delta.updatedSale, delta };
    },
  });
}

export async function executePosSaleVoid(params: {
  isOnline: boolean;
  snapshot: ErpLedgerContextSnapshot;
  sale: SaleTransaction;
  reason: string;
  policy?: ErpExecutionPolicy;
  overrideToken?: string;
}): Promise<ErpExecutionResult<{ voidedSale: SaleTransaction }>> {
  return runAuthoritativeSaleVoidTx({
    isOnline: params.isOnline,
    snapshot: params.snapshot,
    sale: params.sale,
    reason: params.reason,
    policy: params.policy,
    overrideToken: params.overrideToken,
    localFallback: () => {
      const delta = orchestrateSaleVoidErpEffects(
        params.snapshot,
        params.sale,
        params.reason,
        params.policy || {}
      );
      return { voidedSale: delta.voidedSale, delta };
    },
  });
}

export async function executePosReturnOrExchange(params: {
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
}): Promise<ErpExecutionResult<ReturnExchangeRecord>> {
  return runAuthoritativeReturnTx({
    isOnline: params.isOnline,
    snapshot: params.snapshot,
    returnRecord: params.returnRecord,
    origSale: params.origSale,
    policy: params.policy,
    overrideToken: params.overrideToken,
    updatedOrigSale: params.updatedOrigSale,
    issuedVoucher: params.issuedVoucher,
    creditAccountFallback: params.creditAccountFallback,
    cashTx: params.cashTx,
    customerCreditTx: params.customerCreditTx,
    shiftUpdate: params.shiftUpdate,
    interBranchSettlement: params.interBranchSettlement,
    localFallback: () =>
      orchestrateReturnErpEffects(
        params.snapshot,
        params.returnRecord,
        params.origSale,
        params.policy
      ),
  });
}

export async function executeCustomerCreditPayment(params: {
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
}): Promise<ErpExecutionResult<{ creditTx: CustomerCreditTransaction }>> {
  return runAuthoritativeCustomerPaymentTx({
    isOnline: params.isOnline,
    snapshot: params.snapshot,
    creditTx: params.creditTx,
    customer: params.customer,
    creditAccount: params.creditAccount,
    locationId: params.locationId,
    paymentMode: params.paymentMode,
    destinationType: params.destinationType,
    bankAccount: params.bankAccount,
    cashTx: params.cashTx,
    activeShift: params.activeShift,
    chequeRecord: params.chequeRecord,
    overrideToken: params.overrideToken,
    localFallback: (): ErpMutationDelta =>
      orchestrateCustomerPaymentErpEffects(params.snapshot, {
        txId: params.creditTx.id,
        customerId: params.customer.id,
        customerName: params.customer.name,
        locationId: params.locationId,
        date: params.creditTx.date,
        amount: params.creditTx.amount,
        paymentMode: params.paymentMode,
        referenceNumber: params.creditTx.receiptNumber,
      }),
  });
}
