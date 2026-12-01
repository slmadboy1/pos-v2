import {
  BankAccount,
  CashTransaction,
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  CustomerCreditTransaction,
  PosShift,
  StoreSettings,
  Supplier,
  SupplierTransaction,
} from '../types';

export function buildSupplierPaymentArtifacts(params: {
  supplier: Supplier;
  amount: number;
  paymentMethod: 'cash' | 'bank_transfer' | 'cheque';
  referenceNumber?: string;
  notes?: string;
  bankAccountId?: string;
  chequeOptions?: {
    chequeDueDate?: string;
    bankName?: string;
    deductImmediately?: boolean;
  };
  bankAccounts: BankAccount[];
  operationalLocationId: string;
  actorName: string;
}): {
  payTx: SupplierTransaction;
  targetBank?: BankAccount;
  cashTxRecord?: CashTransaction;
  chequeRecord?: ChequeRecord;
  shouldDeductNow: boolean;
  refNum: string;
} {
  const {
    supplier,
    amount,
    paymentMethod,
    referenceNumber,
    notes,
    bankAccountId,
    chequeOptions,
    bankAccounts,
    operationalLocationId,
    actorName,
  } = params;

  const refNum = referenceNumber || `PAY-REC-${Date.now().toString().slice(-6)}`;
  const now = new Date().toISOString().slice(0, 10);
  const shouldDeductNow = paymentMethod !== 'cheque' || (chequeOptions?.deductImmediately ?? true);
  const txId = `stx_${Date.now()}`;

  const payTx: SupplierTransaction = {
    id: txId,
    supplierId: supplier.id,
    supplierName: supplier.name,
    date: now,
    type: 'payment_made',
    amount: shouldDeductNow ? amount : 0,
    paymentMethod,
    referenceNumber: refNum,
    notes:
      notes ||
      (paymentMethod === 'cheque' && !shouldDeductNow
        ? `Issued Cheque #${refNum} (${amount.toFixed(2)}) to ${supplier.name} — Pending Clearing`
        : `Payment disbursed to ${supplier.name} via ${paymentMethod}`),
    locationId: operationalLocationId,
  };

  const targetBank =
    paymentMethod === 'bank_transfer'
      ? bankAccounts.find((b) => b.id === bankAccountId) || bankAccounts[0]
      : undefined;

  const cashTxRecord: CashTransaction | undefined =
    paymentMethod === 'cash'
      ? {
          id: `csh_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          date: now,
          locationId: operationalLocationId,
          type: 'cash_out',
          category: 'supplier_payment',
          amount,
          description: `Disbursement to vendor ${supplier.name}. Ref: ${refNum}`,
          handledBy: actorName || 'Accounts Payables',
          referenceId: refNum,
          fromType: 'cash_drawer',
        }
      : undefined;

  const chosenChequeBank = bankAccounts.find((b) => b.id === bankAccountId) || bankAccounts[0];
  const chequeRecord: ChequeRecord | undefined =
    paymentMethod === 'cheque'
      ? {
          id: `chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          chequeNumber: refNum,
          bankName:
            chequeOptions?.bankName ||
            chosenChequeBank?.bankName ||
            supplier.bankDetails?.bankName ||
            'Company Bank',
          type: 'issued',
          partyId: supplier.id,
          partyName: supplier.name,
          partyType: 'supplier',
          bankAccountId: bankAccountId || chosenChequeBank?.id,
          amount,
          issueDate: now,
          dueDate:
            chequeOptions?.chequeDueDate ||
            new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
          status: 'pending',
          locationId: operationalLocationId,
          notes: `Issued to ${supplier.name}. Notes: ${notes || 'Supplier bill clearance'}`,
          accountingState: shouldDeductNow ? 'deducted_on_issue' : 'pending_account',
          partyAccountDeltaApplied: shouldDeductNow ? amount : 0,
          bankBalanceApplied: 0,
          linkedSupplierTxId: txId,
          statusHistory: [
            {
              timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
              status: 'pending',
              actor: actorName || 'Accounts',
              notes: 'Registered from vendor settlement',
            },
          ],
        }
      : undefined;

  return {
    payTx,
    targetBank,
    cashTxRecord,
    chequeRecord,
    shouldDeductNow,
    refNum,
  };
}

export function buildCustomerCreditPaymentArtifacts(params: {
  customer: Customer;
  existingAcc?: CustomerCreditAccount;
  amount: number;
  paymentMode: 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque';
  receiptNumber?: string;
  notes?: string;
  destinationType?: 'cash_drawer' | 'bank_account';
  bankAccountId?: string;
  bankAccounts: BankAccount[];
  fromDetails?: string;
  toDetails?: string;
  skipCashTransaction?: boolean;
  shifts: PosShift[];
  currentShiftId: string;
  currentUserId: string;
  actorName: string;
  operationalLocationId: string;
  storeSettings: StoreSettings;
}): {
  savedAcc: CustomerCreditAccount;
  newTx: CustomerCreditTransaction;
  remainingBalance: number;
  resolvedDest: 'cash_drawer' | 'bank_account';
  targetBank?: BankAccount;
  cashTxRecord?: CashTransaction;
  activeShiftForTx?: PosShift;
} {
  const {
    customer,
    existingAcc,
    amount,
    paymentMode,
    receiptNumber,
    notes,
    destinationType,
    bankAccountId,
    bankAccounts,
    fromDetails,
    toDetails,
    skipCashTransaction,
    shifts,
    currentShiftId,
    currentUserId,
    actorName,
    operationalLocationId,
    storeSettings,
  } = params;

  const dateStr = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const recNo = receiptNumber || `CR-REC-${Math.floor(1000 + Math.random() * 9000)}`;
  const currentBal = Number(
    existingAcc?.outstandingBalance !== undefined
      ? existingAcc.outstandingBalance
      : customer.outstandingBalance || 0
  );
  const remainingBalance = parseFloat(Math.max(0, currentBal - amount).toFixed(2));
  const prevRec = Number(existingAcc?.totalPaymentsReceived || 0);
  const newTotalRec = parseFloat((prevRec + amount).toFixed(2));
  const prevSales = Number(existingAcc?.totalCreditSales ?? currentBal);
  const totalSales = Math.max(prevSales, remainingBalance + newTotalRec);

  const savedAcc: CustomerCreditAccount = existingAcc
    ? {
        ...existingAcc,
        customerName: customer.name,
        customerPhone: customer.phone,
        outstandingBalance: remainingBalance,
        totalCreditSales: totalSales,
        totalPaymentsReceived: newTotalRec,
        lastPaymentDate: dateStr.slice(0, 10),
        lastPaymentAmount: amount,
      }
    : {
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone || '',
        creditLimit:
          customer.creditLimit || storeSettings.featureModules?.defaultCustomerCreditLimit || 15000,
        creditPeriodDays: storeSettings.featureModules?.defaultCreditPeriodDays || 30,
        totalCreditSales: totalSales,
        totalPaymentsReceived: newTotalRec,
        outstandingBalance: remainingBalance,
        isBlocked: false,
        lastPaymentDate: dateStr.slice(0, 10),
        lastPaymentAmount: amount,
      };

  const resolvedDest: 'cash_drawer' | 'bank_account' =
    destinationType || (paymentMode === 'cash' ? 'cash_drawer' : 'bank_account');
  const targetBank = bankAccountId
    ? bankAccounts.find((b) => b.id === bankAccountId)
    : resolvedDest === 'bank_account'
    ? bankAccounts[0]
    : undefined;
  const resolvedFromDetails =
    fromDetails || `${customer.name} (${customer.phone || 'Credit Account'})`;
  const resolvedToDetails =
    toDetails ||
    (resolvedDest === 'bank_account' && targetBank
      ? `Bank: ${targetBank.bankName} (...${targetBank.accountNumber.slice(-4)})`
      : 'Store Cash Drawer');

  const txId = `cctx_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const newTx: CustomerCreditTransaction = {
    id: txId,
    customerId: customer.id,
    date: dateStr,
    type: 'payment_received',
    amount,
    balanceAfter: remainingBalance,
    receiptNumber: recNo,
    paymentMode,
    notes: notes || `Credit payment received via ${paymentMode.toUpperCase()}`,
    handledBy: actorName,
    fromType: 'customer',
    fromDetails: resolvedFromDetails,
    toType: resolvedDest,
    toDetails: resolvedToDetails,
    bankAccountId: targetBank?.id || bankAccountId,
  };

  const activeShiftForTx =
    shifts.find((s) => s.id === currentShiftId && s.status === 'open') ||
    shifts.find(
      (s) =>
        s.operatorId === currentUserId &&
        s.locationId === operationalLocationId &&
        s.status === 'open'
    );

  const cashTxRecord: CashTransaction | undefined =
    !skipCashTransaction && resolvedDest === 'cash_drawer'
      ? {
          id: `csh_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          date: dateStr.slice(0, 10),
          locationId: operationalLocationId,
          type: 'cash_in',
          category: 'customer_payment',
          amount,
          description: `Customer credit collection from ${customer.name} (Ref: ${recNo})`,
          handledBy: actorName,
          shiftId: activeShiftForTx?.id,
          referenceId: recNo,
          fromType: 'customer',
          fromName: resolvedFromDetails,
          toType: 'cash_drawer',
          toName: resolvedToDetails,
        }
      : undefined;

  return {
    savedAcc,
    newTx,
    remainingBalance,
    resolvedDest,
    targetBank,
    cashTxRecord,
    activeShiftForTx,
  };
}
