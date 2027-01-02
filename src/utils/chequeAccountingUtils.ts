import {
  BankAccount,
  ChequeAccountingState,
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  CustomerCreditTransaction,
  Supplier,
  SupplierTransaction,
} from '../types';

export function roundMoney(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

export function isChequeAvailableForThirdPartyEndorsement(chq: ChequeRecord): boolean {
  if (!chq) return false;
  return (
    chq.type === 'received' &&
    !chq.isThirdPartyEndorsed &&
    (chq.status === 'pending' || chq.status === 'deposited' || chq.status === 'on_hold') &&
    Number(chq.amount || 0) > 0
  );
}

export interface PartyPendingChequeSummary {
  customerPendingById: Record<string, { count: number; total: number; bouncedCount: number }>;
  supplierPendingById: Record<
    string,
    {
      ownCount: number;
      ownTotal: number;
      thirdPartyCount: number;
      thirdPartyTotal: number;
      totalPending: number;
      bouncedCount: number;
    }
  >;
}

export function computePartyPendingChequeTotals(cheques: ChequeRecord[]): PartyPendingChequeSummary {
  const customerPendingById: PartyPendingChequeSummary['customerPendingById'] = {};
  const supplierPendingById: PartyPendingChequeSummary['supplierPendingById'] = {};

  const ensureCust = (id: string) => {
    if (!customerPendingById[id]) {
      customerPendingById[id] = { count: 0, total: 0, bouncedCount: 0 };
    }
    return customerPendingById[id];
  };

  const ensureSup = (id: string) => {
    if (!supplierPendingById[id]) {
      supplierPendingById[id] = {
        ownCount: 0,
        ownTotal: 0,
        thirdPartyCount: 0,
        thirdPartyTotal: 0,
        totalPending: 0,
        bouncedCount: 0,
      };
    }
    return supplierPendingById[id];
  };

  for (const chq of cheques || []) {
    if (!chq) continue;
    const amt = roundMoney(chq.amount || 0);
    const isPending =
      chq.status === 'pending' ||
      chq.status === 'deposited' ||
      chq.status === 'presented' ||
      chq.status === 'on_hold' ||
      chq.status === 'endorsed';
    const isBounced = chq.status === 'bounced';

    if (chq.partyType === 'customer' && chq.partyId && chq.type === 'received') {
      const entry = ensureCust(chq.partyId);
      if (isPending) {
        entry.count += 1;
        entry.total = roundMoney(entry.total + amt);
      } else if (isBounced) {
        entry.bouncedCount += 1;
      }
    }

    if (chq.partyType === 'supplier' && chq.partyId && chq.type === 'issued') {
      const entry = ensureSup(chq.partyId);
      if (isPending) {
        entry.ownCount += 1;
        entry.ownTotal = roundMoney(entry.ownTotal + amt);
        entry.totalPending = roundMoney(entry.totalPending + amt);
      } else if (isBounced) {
        entry.bouncedCount += 1;
      }
    }

    if (chq.isThirdPartyEndorsed && chq.endorsedToSupplierId) {
      const entry = ensureSup(chq.endorsedToSupplierId);
      if (isPending) {
        entry.thirdPartyCount += 1;
        entry.thirdPartyTotal = roundMoney(entry.thirdPartyTotal + amt);
        entry.totalPending = roundMoney(entry.totalPending + amt);
      } else if (isBounced) {
        entry.bouncedCount += 1;
      }
    }
  }

  return { customerPendingById, supplierPendingById };
}

export interface ChequeAccountingMutationPlan {
  cheque: ChequeRecord;
  updatedCustomers: Customer[];
  updatedCreditAccounts: CustomerCreditAccount[];
  newCreditTxs: CustomerCreditTransaction[];
  updatedSuppliers: Supplier[];
  newSupplierTxs: SupplierTransaction[];
  bankBalanceChanges: Array<{ bankId: string; delta: number }>;
  activitySummary?: string;
  activityDetails?: string;
}

function makeTxDateStrings(nowDate: Date): { dateTime: string; dateOnly: string } {
  const iso = nowDate.toISOString();
  return {
    dateTime: iso.replace('T', ' ').slice(0, 19),
    dateOnly: iso.slice(0, 10),
  };
}

function resolveCustomerForCheque(
  chq: Pick<ChequeRecord, 'partyId' | 'partyName' | 'partyType'>,
  customers: Customer[]
): Customer | undefined {
  if (chq.partyType && chq.partyType !== 'customer') return undefined;
  if (chq.partyId) {
    const byId = customers.find((c) => c.id === chq.partyId);
    if (byId) return byId;
  }
  const cleanName = (chq.partyName || '').trim().toLowerCase();
  if (!cleanName || cleanName === 'walk-in retail customer' || cleanName === 'walk-in customer') {
    return undefined;
  }
  return customers.find((c) => c.name.trim().toLowerCase() === cleanName);
}

function resolveSupplierForCheque(
  partyId: string | undefined,
  partyName: string | undefined,
  partyType: ChequeRecord['partyType'] | undefined,
  suppliers: Supplier[],
  forceSupplierLookup = false
): Supplier | undefined {
  if (!forceSupplierLookup && partyType && partyType !== 'supplier' && partyType !== 'weaver') {
    return undefined;
  }
  if (partyId) {
    const byId = suppliers.find((s) => s.id === partyId);
    if (byId) return byId;
  }
  const cleanName = (partyName || '').trim().toLowerCase();
  if (!cleanName) return undefined;
  return suppliers.find((s) => s.name.trim().toLowerCase() === cleanName);
}

function ensureAndUpdateCustomerBalance(params: {
  customer: Customer;
  existingAcc?: CustomerCreditAccount;
  balanceDelta: number; // positive = customer owes MORE; negative = customer owes LESS (payment)
  paymentReceivedDelta?: number; // positive = totalPaymentsReceived increases; negative = decreases
  creditSalesDelta?: number; // positive = totalCreditSales increases (e.g. bounced POS cheque)
  dateOnly: string;
  paymentAmountForMeta?: number;
  defaultCreditLimit?: number;
  defaultCreditPeriodDays?: number;
}): { updatedCustomer: Customer; updatedCreditAccount: CustomerCreditAccount; newBalance: number } {
  const {
    customer,
    existingAcc,
    balanceDelta,
    paymentReceivedDelta = 0,
    creditSalesDelta = 0,
    dateOnly,
    paymentAmountForMeta,
    defaultCreditLimit = 15000,
    defaultCreditPeriodDays = 30,
  } = params;

  const baseBalance = Number(
    existingAcc?.outstandingBalance !== undefined
      ? existingAcc.outstandingBalance
      : customer.outstandingBalance || 0
  );
  const newBalance = Math.max(0, roundMoney(baseBalance + balanceDelta));
  const nextPaymentsRec = Math.max(
    0,
    roundMoney((existingAcc?.totalPaymentsReceived || 0) + paymentReceivedDelta)
  );
  const rawCreditSales = roundMoney((existingAcc?.totalCreditSales || 0) + creditSalesDelta);
  const nextTotalCreditSales = Math.max(rawCreditSales, roundMoney(newBalance + nextPaymentsRec));

  const updatedCreditAccount: CustomerCreditAccount = existingAcc
    ? {
        ...existingAcc,
        customerName: customer.name || existingAcc.customerName,
        customerPhone: customer.phone || existingAcc.customerPhone,
        outstandingBalance: newBalance,
        totalPaymentsReceived: nextPaymentsRec,
        totalCreditSales: nextTotalCreditSales,
        ...(paymentAmountForMeta !== undefined && paymentAmountForMeta > 0
          ? { lastPaymentDate: dateOnly, lastPaymentAmount: roundMoney(paymentAmountForMeta) }
          : {}),
      }
    : {
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone || '',
        creditLimit: customer.creditLimit || defaultCreditLimit,
        creditPeriodDays: defaultCreditPeriodDays,
        totalCreditSales: nextTotalCreditSales,
        totalPaymentsReceived: nextPaymentsRec,
        outstandingBalance: newBalance,
        isBlocked: false,
        ...(paymentAmountForMeta !== undefined && paymentAmountForMeta > 0
          ? { lastPaymentDate: dateOnly, lastPaymentAmount: roundMoney(paymentAmountForMeta) }
          : {}),
      };

  const updatedCustomer: Customer = {
    ...customer,
    outstandingBalance: newBalance,
  };

  return { updatedCustomer, updatedCreditAccount, newBalance };
}

export function computeChequeRegistrationPlan(params: {
  chequeInput: Omit<ChequeRecord, 'id'>;
  chequeId: string;
  customers: Customer[];
  customerCreditAccounts: CustomerCreditAccount[];
  suppliers: Supplier[];
  actorName: string;
  currencySymbol?: string;
  deductImmediately?: boolean;
  isPosDirect?: boolean;
  defaultCreditLimit?: number;
  defaultCreditPeriodDays?: number;
  nowDate?: Date;
}): ChequeAccountingMutationPlan {
  const {
    chequeInput,
    chequeId,
    customers,
    customerCreditAccounts,
    suppliers,
    actorName,
    currencySymbol = 'Rs',
    deductImmediately = false,
    isPosDirect = false,
    defaultCreditLimit = 15000,
    defaultCreditPeriodDays = 30,
    nowDate = new Date(),
  } = params;

  const { dateTime, dateOnly } = makeTxDateStrings(nowDate);
  const amount = roundMoney(chequeInput.amount || 0);
  const matchedCustomer = resolveCustomerForCheque(chequeInput, customers);
  const matchedSupplier = resolveSupplierForCheque(
    chequeInput.partyId,
    chequeInput.partyName,
    chequeInput.partyType,
    suppliers
  );

  const resolvedPartyType: ChequeRecord['partyType'] =
    chequeInput.partyType ||
    (matchedSupplier ? 'supplier' : matchedCustomer ? 'customer' : 'other');
  const resolvedPartyId =
    chequeInput.partyId ||
    (resolvedPartyType === 'customer'
      ? matchedCustomer?.id
      : resolvedPartyType === 'supplier' || resolvedPartyType === 'weaver'
      ? matchedSupplier?.id
      : undefined);

  const baseCheque: ChequeRecord = {
    ...chequeInput,
    id: chequeId,
    amount,
    partyType: resolvedPartyType,
    partyId: resolvedPartyId,
    partyAccountDeltaApplied: 0,
    bankBalanceApplied: 0,
    accountingState: 'none',
    statusHistory: [
      {
        timestamp: dateTime,
        status: chequeInput.status || 'pending',
        actor: actorName,
        notes: isPosDirect
          ? `Registered at POS${chequeInput.relatedInvoiceOrPo ? ` (#${chequeInput.relatedInvoiceOrPo})` : ''}`
          : `Cheque registered (${chequeInput.type})`,
      },
    ],
  };

  const updatedCustomers: Customer[] = [];
  const updatedCreditAccounts: CustomerCreditAccount[] = [];
  const newCreditTxs: CustomerCreditTransaction[] = [];
  const updatedSuppliers: Supplier[] = [];
  const newSupplierTxs: SupplierTransaction[] = [];

  if (chequeInput.type === 'received' && resolvedPartyType === 'customer' && matchedCustomer) {
    const existingAcc = customerCreditAccounts.find((a) => a.customerId === matchedCustomer.id);

    if (isPosDirect) {
      const currentBal = Number(
        existingAcc?.outstandingBalance !== undefined
          ? existingAcc.outstandingBalance
          : matchedCustomer.outstandingBalance || 0
      );
      baseCheque.accountingState = 'pos_paid_direct';
      baseCheque.partyAccountDeltaApplied = amount;

      const txId = `cctx_chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      baseCheque.linkedCustomerTxId = txId;
      newCreditTxs.push({
        id: txId,
        customerId: matchedCustomer.id,
        date: dateTime,
        type: 'adjustment',
        amount: 0,
        balanceAfter: currentBal,
        invoiceNumber: chequeInput.relatedInvoiceOrPo,
        receiptNumber: chequeInput.chequeNumber,
        paymentMode: 'cheque',
        notes: `POS Cheque #${chequeInput.chequeNumber} (${currencySymbol} ${amount.toFixed(2)}, ${chequeInput.bankName}) received against ${chequeInput.relatedInvoiceOrPo || 'sale'} — Pending Clearing`,
        handledBy: actorName,
        fromType: 'customer',
        fromDetails: `${matchedCustomer.name} (Cheque #${chequeInput.chequeNumber})`,
        toType: chequeInput.bankAccountId ? 'bank_account' : 'credit_ledger',
        toDetails: `Cheque Vault (Due ${chequeInput.dueDate})`,
        bankAccountId: chequeInput.bankAccountId,
      });
    } else if (deductImmediately) {
      const res = ensureAndUpdateCustomerBalance({
        customer: matchedCustomer,
        existingAcc,
        balanceDelta: -amount,
        paymentReceivedDelta: amount,
        dateOnly,
        paymentAmountForMeta: amount,
        defaultCreditLimit,
        defaultCreditPeriodDays,
      });
      updatedCustomers.push(res.updatedCustomer);
      updatedCreditAccounts.push(res.updatedCreditAccount);

      const txId = `cctx_chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      baseCheque.accountingState = 'deducted_on_issue';
      baseCheque.partyAccountDeltaApplied = amount;
      baseCheque.linkedCustomerTxId = txId;

      newCreditTxs.push({
        id: txId,
        customerId: matchedCustomer.id,
        date: dateTime,
        type: 'payment_received',
        amount,
        balanceAfter: res.newBalance,
        invoiceNumber: chequeInput.relatedInvoiceOrPo,
        receiptNumber: chequeInput.chequeNumber,
        paymentMode: 'cheque',
        notes: `Cheque #${chequeInput.chequeNumber} (${chequeInput.bankName}, Due ${chequeInput.dueDate}) received — Provisional settlement (recalculates if bounced)`,
        handledBy: actorName,
        fromType: 'customer',
        fromDetails: `${matchedCustomer.name} (Cheque #${chequeInput.chequeNumber})`,
        toType: chequeInput.bankAccountId ? 'bank_account' : 'credit_ledger',
        toDetails: `Cheque Vault (Pending Clearing)`,
        bankAccountId: chequeInput.bankAccountId,
      });
    } else {
      const res = ensureAndUpdateCustomerBalance({
        customer: matchedCustomer,
        existingAcc,
        balanceDelta: 0,
        dateOnly,
        defaultCreditLimit,
        defaultCreditPeriodDays,
      });
      if (!existingAcc) {
        updatedCreditAccounts.push(res.updatedCreditAccount);
      }

      const txId = `cctx_chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      baseCheque.accountingState = 'pending_account';
      baseCheque.partyAccountDeltaApplied = 0;
      baseCheque.linkedCustomerTxId = txId;

      newCreditTxs.push({
        id: txId,
        customerId: matchedCustomer.id,
        date: dateTime,
        type: 'adjustment',
        amount: 0,
        balanceAfter: res.newBalance,
        invoiceNumber: chequeInput.relatedInvoiceOrPo,
        receiptNumber: chequeInput.chequeNumber,
        paymentMode: 'cheque',
        notes: `Cheque #${chequeInput.chequeNumber} (${currencySymbol} ${amount.toFixed(2)}, ${chequeInput.bankName}, Due ${chequeInput.dueDate}) added to account — Deducts when Passed`,
        handledBy: actorName,
        fromType: 'customer',
        fromDetails: `${matchedCustomer.name} (Cheque #${chequeInput.chequeNumber})`,
        toType: 'credit_ledger',
        toDetails: `Pending Clearing (${currencySymbol} ${amount.toFixed(2)})`,
        bankAccountId: chequeInput.bankAccountId,
      });
    }
  } else if (chequeInput.type === 'issued' && (resolvedPartyType === 'supplier' || resolvedPartyType === 'weaver') && matchedSupplier) {
    if (deductImmediately) {
      const nextPaid = roundMoney((matchedSupplier.paidAmount || 0) + amount);
      const nextPayable = Math.max(0, roundMoney((matchedSupplier.outstandingPayable || 0) - amount));
      updatedSuppliers.push({
        ...matchedSupplier,
        paidAmount: nextPaid,
        outstandingPayable: nextPayable,
      });

      const stxId = `stx_chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      baseCheque.accountingState = 'deducted_on_issue';
      baseCheque.partyAccountDeltaApplied = amount;
      baseCheque.linkedSupplierTxId = stxId;

      newSupplierTxs.push({
        id: stxId,
        supplierId: matchedSupplier.id,
        supplierName: matchedSupplier.name,
        date: dateOnly,
        type: 'payment_made',
        amount,
        paymentMethod: 'cheque',
        referenceNumber: chequeInput.chequeNumber,
        notes: `Issued Cheque #${chequeInput.chequeNumber} (${chequeInput.bankName}, Due ${chequeInput.dueDate}) — Provisional settlement (recalculates if bounced)`,
        locationId: chequeInput.locationId,
      });
    } else {
      const stxId = `stx_chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      baseCheque.accountingState = 'pending_account';
      baseCheque.partyAccountDeltaApplied = 0;
      baseCheque.linkedSupplierTxId = stxId;

      newSupplierTxs.push({
        id: stxId,
        supplierId: matchedSupplier.id,
        supplierName: matchedSupplier.name,
        date: dateOnly,
        type: 'payment_made',
        amount: 0,
        paymentMethod: 'cheque',
        referenceNumber: chequeInput.chequeNumber,
        notes: `Issued Cheque #${chequeInput.chequeNumber} (${currencySymbol} ${amount.toFixed(2)}, Due ${chequeInput.dueDate}) added to supplier account — Deducts when Passed`,
        locationId: chequeInput.locationId,
      });
    }
  } else if (chequeInput.type === 'received' && (resolvedPartyType === 'supplier' || resolvedPartyType === 'weaver') && matchedSupplier) {
    const stxId = `stx_chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    baseCheque.accountingState = 'pending_account';
    baseCheque.partyAccountDeltaApplied = 0;
    baseCheque.linkedSupplierTxId = stxId;

    newSupplierTxs.push({
      id: stxId,
      supplierId: matchedSupplier.id,
      supplierName: matchedSupplier.name,
      date: dateOnly,
      type: 'debit_note',
      amount: 0,
      paymentMethod: 'cheque',
      referenceNumber: chequeInput.chequeNumber,
      notes: `Refund/Rebate Cheque #${chequeInput.chequeNumber} (${currencySymbol} ${amount.toFixed(2)}) received from ${matchedSupplier.name} — Pending Clearing`,
      locationId: chequeInput.locationId,
    });
  } else if (chequeInput.type === 'issued' && resolvedPartyType === 'customer' && matchedCustomer) {
    const existingAcc = customerCreditAccounts.find((a) => a.customerId === matchedCustomer.id);
    const currentBal = Number(
      existingAcc?.outstandingBalance !== undefined
        ? existingAcc.outstandingBalance
        : matchedCustomer.outstandingBalance || 0
    );
    const txId = `cctx_chq_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    baseCheque.accountingState = 'pending_account';
    baseCheque.partyAccountDeltaApplied = 0;
    baseCheque.linkedCustomerTxId = txId;

    newCreditTxs.push({
      id: txId,
      customerId: matchedCustomer.id,
      date: dateTime,
      type: 'adjustment',
      amount: 0,
      balanceAfter: currentBal,
      receiptNumber: chequeInput.chequeNumber,
      paymentMode: 'cheque',
      notes: `Issued Refund Cheque #${chequeInput.chequeNumber} (${currencySymbol} ${amount.toFixed(2)}, Due ${chequeInput.dueDate}) to ${matchedCustomer.name} — Pending Clearing`,
      handledBy: actorName,
      fromType: 'bank_account',
      fromDetails: chequeInput.bankName || 'Business Bank',
      toType: 'customer',
      toDetails: matchedCustomer.name,
      bankAccountId: chequeInput.bankAccountId,
    });
  }

  return {
    cheque: baseCheque,
    updatedCustomers,
    updatedCreditAccounts,
    newCreditTxs,
    updatedSuppliers,
    newSupplierTxs,
    bankBalanceChanges: [],
    activitySummary: `Cheque Registered #${baseCheque.chequeNumber} (${baseCheque.type.toUpperCase()})`,
    activityDetails: `Party: ${baseCheque.partyName} (${resolvedPartyType || 'other'}) • Amount: ${currencySymbol} ${amount.toFixed(2)} • Due: ${baseCheque.dueDate}`,
  };
}

export function computeThirdPartyEndorsementPlan(params: {
  cheque: ChequeRecord;
  supplier: Supplier;
  actorName: string;
  currencySymbol?: string;
  endorsedDate?: string;
  notes?: string;
  deductSupplierImmediately?: boolean;
  nowDate?: Date;
}): { success: boolean; error?: string; plan?: ChequeAccountingMutationPlan } {
  const {
    cheque,
    supplier,
    actorName,
    currencySymbol = 'Rs',
    endorsedDate,
    notes,
    deductSupplierImmediately = false,
    nowDate = new Date(),
  } = params;

  if (!isChequeAvailableForThirdPartyEndorsement(cheque)) {
    return {
      success: false,
      error: 'Only un-cleared, non-endorsed received cheques (Pending or Deposited) can be distributed to a supplier.',
    };
  }
  if (!supplier) {
    return { success: false, error: 'Target supplier not found.' };
  }

  const { dateTime, dateOnly } = makeTxDateStrings(nowDate);
  const effEndorseDate = endorsedDate || dateOnly;
  const amount = roundMoney(cheque.amount || 0);
  const stxId = `stx_3p_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

  const updatedSuppliers: Supplier[] = [];
  const newSupplierTxs: SupplierTransaction[] = [];

  if (deductSupplierImmediately) {
    updatedSuppliers.push({
      ...supplier,
      paidAmount: roundMoney((supplier.paidAmount || 0) + amount),
      outstandingPayable: Math.max(0, roundMoney((supplier.outstandingPayable || 0) - amount)),
    });
    newSupplierTxs.push({
      id: stxId,
      supplierId: supplier.id,
      supplierName: supplier.name,
      date: effEndorseDate,
      type: 'payment_made',
      amount,
      paymentMethod: 'cheque',
      referenceNumber: cheque.chequeNumber,
      notes: `Paid via 3rd-Party Customer Cheque #${cheque.chequeNumber} (From: ${cheque.partyName}, Due: ${cheque.dueDate}) — Provisional settlement (recalculates if bounced)${notes ? ` • ${notes}` : ''}`,
      locationId: cheque.locationId,
    });
  } else {
    newSupplierTxs.push({
      id: stxId,
      supplierId: supplier.id,
      supplierName: supplier.name,
      date: effEndorseDate,
      type: 'payment_made',
      amount: 0,
      paymentMethod: 'cheque',
      referenceNumber: cheque.chequeNumber,
      notes: `3rd-Party Customer Cheque #${cheque.chequeNumber} (${currencySymbol} ${amount.toFixed(2)} from ${cheque.partyName}, Due: ${cheque.dueDate}) endorsed to ${supplier.name} — Deducts when Passed${notes ? ` • ${notes}` : ''}`,
      locationId: cheque.locationId,
    });
  }

  const updatedCheque: ChequeRecord = {
    ...cheque,
    isThirdPartyEndorsed: true,
    endorsedToSupplierId: supplier.id,
    endorsedToSupplierName: supplier.name,
    endorsedDate: effEndorseDate,
    endorsedBy: actorName,
    endorsedNotes: notes,
    endorsedAccountingState: deductSupplierImmediately ? 'deducted_on_issue' : 'pending_account',
    endorsedSupplierDeltaApplied: deductSupplierImmediately ? amount : 0,
    endorsedSupplierTxId: stxId,
    // 3rd-party cheque transfers directly from Customer to Supplier; it will not deposit into our bank account
    bankAccountId: undefined,
    notes: `${cheque.notes ? cheque.notes + ' | ' : ''}Endorsed to Supplier: ${supplier.name}${notes ? ` (${notes})` : ''}`,
    statusHistory: [
      ...(cheque.statusHistory || []),
      {
        timestamp: dateTime,
        status: cheque.status,
        actor: actorName,
        notes: `3rd-Party Cheque distributed/endorsed to Supplier ${supplier.name}`,
      },
    ],
  };

  return {
    success: true,
    plan: {
      cheque: updatedCheque,
      updatedCustomers: [],
      updatedCreditAccounts: [],
      newCreditTxs: [],
      updatedSuppliers,
      newSupplierTxs,
      bankBalanceChanges: [],
      activitySummary: `3rd-Party Cheque #${cheque.chequeNumber} Distributed to ${supplier.name}`,
      activityDetails: `Customer Drawer: ${cheque.partyName} ➔ Supplier: ${supplier.name} • Amount: ${currencySymbol} ${amount.toFixed(2)} • Clearing Mode: ${deductSupplierImmediately ? 'Immediate Provisional Deduction' : 'Deduct on Pass'}`,
    },
  };
}

export function computeChequeStatusTransitionPlan(params: {
  cheque: ChequeRecord;
  targetStatus: ChequeRecord['status'];
  notes?: string;
  bankAccountIdOverride?: string;
  customers: Customer[];
  customerCreditAccounts: CustomerCreditAccount[];
  suppliers: Supplier[];
  bankAccounts: BankAccount[];
  actorName: string;
  currencySymbol?: string;
  defaultCreditLimit?: number;
  defaultCreditPeriodDays?: number;
  nowDate?: Date;
}): ChequeAccountingMutationPlan {
  const {
    cheque,
    targetStatus,
    notes,
    bankAccountIdOverride,
    customers,
    customerCreditAccounts,
    suppliers,
    bankAccounts,
    actorName,
    currencySymbol = 'Rs',
    defaultCreditLimit = 15000,
    defaultCreditPeriodDays = 30,
    nowDate = new Date(),
  } = params;

  const { dateTime, dateOnly } = makeTxDateStrings(nowDate);
  const amount = roundMoney(cheque.amount || 0);
  const resolvedBankId =
    cheque.isThirdPartyEndorsed
      ? undefined
      : bankAccountIdOverride || cheque.bankAccountId;
  const resolvedBankObj = resolvedBankId ? bankAccounts.find((b) => b.id === resolvedBankId) : undefined;

  const matchedCustomer = resolveCustomerForCheque(cheque, customers);
  const matchedSupplier = resolveSupplierForCheque(
    cheque.partyId,
    cheque.partyName,
    cheque.partyType,
    suppliers
  );
  const endorsedSupplier =
    cheque.isThirdPartyEndorsed && cheque.endorsedToSupplierId
      ? resolveSupplierForCheque(
          cheque.endorsedToSupplierId,
          cheque.endorsedToSupplierName,
          'supplier',
          suppliers,
          true
        )
      : undefined;

  const currentPartyApplied = roundMoney(cheque.partyAccountDeltaApplied || 0);
  const currentEndorsedApplied = roundMoney(cheque.endorsedSupplierDeltaApplied || 0);
  const currentBankApplied = roundMoney(cheque.bankBalanceApplied || 0);

  const isClearing = targetStatus === 'cleared';
  const isBouncing = targetStatus === 'bounced';
  const isReverting =
    targetStatus === 'bounced' ||
    targetStatus === 'cancelled' ||
    targetStatus === 'pending' ||
    targetStatus === 'returned' ||
    targetStatus === 'replaced';

  const updatedCustomers: Customer[] = [];
  const updatedCreditAccounts: CustomerCreditAccount[] = [];
  const newCreditTxs: CustomerCreditTransaction[] = [];
  const updatedSuppliers: Supplier[] = [];
  const newSupplierTxs: SupplierTransaction[] = [];
  const bankBalanceChanges: Array<{ bankId: string; delta: number }> = [];

  let nextPartyApplied = currentPartyApplied;
  let nextEndorsedApplied = currentEndorsedApplied;
  let nextBankApplied = currentBankApplied;
  let nextAccountingState: ChequeAccountingState = cheque.accountingState || 'none';
  let nextEndorsedAccountingState = cheque.endorsedAccountingState;

  // ------------------------------------------------------------------
  // 1. PRIMARY PARTY ACCOUNTING TRANSITION
  // ------------------------------------------------------------------
  if (cheque.type === 'received' && (cheque.partyType === 'customer' || (!cheque.partyType && matchedCustomer)) && matchedCustomer) {
    const existingAcc = customerCreditAccounts.find((a) => a.customerId === matchedCustomer.id);

    if (isClearing) {
      const targetDelta = amount;
      const neededReduction = roundMoney(targetDelta - currentPartyApplied);

      if (neededReduction > 0) {
        const isPosReClear = cheque.accountingState === 'recalculated_on_bounce';
        const res = ensureAndUpdateCustomerBalance({
          customer: matchedCustomer,
          existingAcc,
          balanceDelta: -neededReduction,
          paymentReceivedDelta: neededReduction,
          dateOnly,
          paymentAmountForMeta: neededReduction,
          defaultCreditLimit,
          defaultCreditPeriodDays,
        });
        updatedCustomers.push(res.updatedCustomer);
        updatedCreditAccounts.push(res.updatedCreditAccount);

        newCreditTxs.push({
          id: `cctx_clr_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          customerId: matchedCustomer.id,
          date: dateTime,
          type: 'payment_received',
          amount: neededReduction,
          balanceAfter: res.newBalance,
          invoiceNumber: cheque.relatedInvoiceOrPo,
          receiptNumber: cheque.chequeNumber,
          paymentMode: 'cheque',
          notes: `${isPosReClear ? 'Re-presented ' : ''}Cheque #${cheque.chequeNumber} PASSED / CLEARED — Deducted ${currencySymbol} ${neededReduction.toFixed(2)} from customer balance${notes ? ` (${notes})` : ''}`,
          handledBy: actorName,
          fromType: 'customer',
          fromDetails: `${matchedCustomer.name} (Cheque #${cheque.chequeNumber})`,
          toType: cheque.isThirdPartyEndorsed ? 'supplier' : resolvedBankId ? 'bank_account' : 'credit_ledger',
          toDetails: cheque.isThirdPartyEndorsed
            ? `3rd-Party Endorsed ➔ ${cheque.endorsedToSupplierName || 'Supplier'}`
            : resolvedBankObj
            ? `${resolvedBankObj.bankName} (...${resolvedBankObj.accountNumber.slice(-4)})`
            : 'Cleared Cheque Settlement',
          bankAccountId: resolvedBankId,
        });
      }

      nextPartyApplied = targetDelta;
      nextAccountingState =
        cheque.accountingState === 'pos_paid_direct'
          ? 'pos_paid_direct'
          : cheque.accountingState === 'deducted_on_issue'
          ? 'deducted_on_issue'
          : 'deducted_on_clear';
    } else if (isReverting) {
      const revertAmount = currentPartyApplied;
      const existingBal = Number(
        existingAcc?.outstandingBalance !== undefined
          ? existingAcc.outstandingBalance
          : matchedCustomer.outstandingBalance || 0
      );

      if (revertAmount > 0) {
        const wasPosDirect = cheque.accountingState === 'pos_paid_direct';
        const res = ensureAndUpdateCustomerBalance({
          customer: matchedCustomer,
          existingAcc,
          balanceDelta: +revertAmount,
          paymentReceivedDelta: wasPosDirect ? 0 : -revertAmount,
          creditSalesDelta: wasPosDirect ? revertAmount : 0,
          dateOnly,
          defaultCreditLimit,
          defaultCreditPeriodDays,
        });
        updatedCustomers.push(res.updatedCustomer);
        updatedCreditAccounts.push(res.updatedCreditAccount);

        newCreditTxs.push({
          id: `cctx_bnc_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          customerId: matchedCustomer.id,
          date: dateTime,
          type: 'adjustment',
          amount: revertAmount,
          balanceAfter: res.newBalance,
          invoiceNumber: cheque.relatedInvoiceOrPo,
          receiptNumber: cheque.chequeNumber,
          paymentMode: 'cheque',
          notes: `Cheque #${cheque.chequeNumber} ${targetStatus.toUpperCase()}${notes ? ` (${notes})` : ''} — Recalculated & added +${currencySymbol} ${revertAmount.toFixed(2)} back to customer receivable`,
          handledBy: actorName,
          fromType: 'bank_account',
          fromDetails: `Dishonored Cheque #${cheque.chequeNumber}`,
          toType: 'customer',
          toDetails: `${matchedCustomer.name} Receivable Restored`,
          bankAccountId: cheque.bankAccountId,
        });
      } else if (isBouncing) {
        newCreditTxs.push({
          id: `cctx_bnc_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          customerId: matchedCustomer.id,
          date: dateTime,
          type: 'adjustment',
          amount: 0,
          balanceAfter: existingBal,
          invoiceNumber: cheque.relatedInvoiceOrPo,
          receiptNumber: cheque.chequeNumber,
          paymentMode: 'cheque',
          notes: `Cheque #${cheque.chequeNumber} BOUNCED (${notes || 'Insufficient balance / dishonored'}) — Pending credit voided; balance remains ${currencySymbol} ${existingBal.toFixed(2)}`,
          handledBy: actorName,
          fromType: 'bank_account',
          fromDetails: `Dishonored Cheque #${cheque.chequeNumber}`,
          toType: 'customer',
          toDetails: matchedCustomer.name,
        });
      }

      nextPartyApplied = 0;
      if (isBouncing) {
        nextAccountingState = 'recalculated_on_bounce';
      } else if (targetStatus === 'pending') {
        nextAccountingState = 'pending_account';
      }
    }
  } else if (cheque.type === 'issued' && (cheque.partyType === 'supplier' || cheque.partyType === 'weaver' || (!cheque.partyType && matchedSupplier)) && matchedSupplier) {
    if (isClearing) {
      const targetDelta = amount;
      const neededReduction = roundMoney(targetDelta - currentPartyApplied);

      if (neededReduction > 0) {
        const nextPaid = roundMoney((matchedSupplier.paidAmount || 0) + neededReduction);
        const nextPayable = Math.max(0, roundMoney((matchedSupplier.outstandingPayable || 0) - neededReduction));
        updatedSuppliers.push({
          ...matchedSupplier,
          paidAmount: nextPaid,
          outstandingPayable: nextPayable,
        });

        newSupplierTxs.push({
          id: `stx_clr_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          supplierId: matchedSupplier.id,
          supplierName: matchedSupplier.name,
          date: dateOnly,
          type: 'payment_made',
          amount: neededReduction,
          paymentMethod: 'cheque',
          referenceNumber: cheque.chequeNumber,
          notes: `Issued Cheque #${cheque.chequeNumber} PASSED / CLEARED — Deducted ${currencySymbol} ${neededReduction.toFixed(2)} from supplier payable${notes ? ` (${notes})` : ''}`,
          locationId: cheque.locationId,
        });
      }

      nextPartyApplied = targetDelta;
      nextAccountingState =
        cheque.accountingState === 'deducted_on_issue' ? 'deducted_on_issue' : 'deducted_on_clear';
    } else if (isReverting) {
      const revertAmount = currentPartyApplied;
      if (revertAmount > 0) {
        const nextPaid = Math.max(0, roundMoney((matchedSupplier.paidAmount || 0) - revertAmount));
        const nextPayable = roundMoney((matchedSupplier.outstandingPayable || 0) + revertAmount);
        updatedSuppliers.push({
          ...matchedSupplier,
          paidAmount: nextPaid,
          outstandingPayable: nextPayable,
        });

        newSupplierTxs.push({
          id: `stx_bnc_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          supplierId: matchedSupplier.id,
          supplierName: matchedSupplier.name,
          date: dateOnly,
          type: 'cheque_bounce_reversal',
          amount: revertAmount,
          paymentMethod: 'cheque',
          referenceNumber: cheque.chequeNumber,
          notes: `Issued Cheque #${cheque.chequeNumber} ${targetStatus.toUpperCase()}${notes ? ` (${notes})` : ''} — Recalculated payable +${currencySymbol} ${revertAmount.toFixed(2)}`,
          locationId: cheque.locationId,
        });
      } else if (isBouncing) {
        newSupplierTxs.push({
          id: `stx_bnc_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          supplierId: matchedSupplier.id,
          supplierName: matchedSupplier.name,
          date: dateOnly,
          type: 'cheque_bounce_reversal',
          amount: 0,
          paymentMethod: 'cheque',
          referenceNumber: cheque.chequeNumber,
          notes: `Issued Cheque #${cheque.chequeNumber} BOUNCED (${notes || 'Dishonored'}) — Pending settlement cancelled`,
          locationId: cheque.locationId,
        });
      }

      nextPartyApplied = 0;
      if (isBouncing) {
        nextAccountingState = 'recalculated_on_bounce';
      } else if (targetStatus === 'pending') {
        nextAccountingState = 'pending_account';
      }
    }
  } else if (cheque.type === 'received' && (cheque.partyType === 'supplier' || cheque.partyType === 'weaver') && matchedSupplier) {
    if (isClearing && cheque.status !== 'cleared') {
      newSupplierTxs.push({
        id: `stx_supclr_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        supplierId: matchedSupplier.id,
        supplierName: matchedSupplier.name,
        date: dateOnly,
        type: 'debit_note',
        amount: 0,
        paymentMethod: 'cheque',
        referenceNumber: cheque.chequeNumber,
        notes: `Supplier Refund Cheque #${cheque.chequeNumber} (${currencySymbol} ${amount.toFixed(2)}) PASSED / CLEARED into Bank`,
        locationId: cheque.locationId,
      });
      nextAccountingState = 'deducted_on_clear';
    } else if (isBouncing && cheque.status !== 'bounced') {
      newSupplierTxs.push({
        id: `stx_supbnc_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        supplierId: matchedSupplier.id,
        supplierName: matchedSupplier.name,
        date: dateOnly,
        type: 'cheque_bounce_reversal',
        amount: 0,
        paymentMethod: 'cheque',
        referenceNumber: cheque.chequeNumber,
        notes: `Supplier Refund Cheque #${cheque.chequeNumber} (${currencySymbol} ${amount.toFixed(2)}) BOUNCED${notes ? ` (${notes})` : ''}`,
        locationId: cheque.locationId,
      });
      nextAccountingState = 'recalculated_on_bounce';
    }
  } else if (cheque.type === 'issued' && cheque.partyType === 'customer' && matchedCustomer) {
    const existingAcc = customerCreditAccounts.find((a) => a.customerId === matchedCustomer.id);
    const existingBal = Number(
      existingAcc?.outstandingBalance !== undefined
        ? existingAcc.outstandingBalance
        : matchedCustomer.outstandingBalance || 0
    );
    if (isClearing && cheque.status !== 'cleared') {
      newCreditTxs.push({
        id: `cctx_isclr_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        customerId: matchedCustomer.id,
        date: dateTime,
        type: 'adjustment',
        amount: 0,
        balanceAfter: existingBal,
        receiptNumber: cheque.chequeNumber,
        paymentMode: 'cheque',
        notes: `Issued Refund Cheque #${cheque.chequeNumber} (${currencySymbol} ${amount.toFixed(2)}) PASSED / CLEARED from Bank`,
        handledBy: actorName,
        fromType: 'bank_account',
        fromDetails: resolvedBankObj?.bankName || cheque.bankName || 'Business Bank',
        toType: 'customer',
        toDetails: matchedCustomer.name,
        bankAccountId: resolvedBankId,
      });
      nextAccountingState = 'deducted_on_clear';
    } else if (isBouncing && cheque.status !== 'bounced') {
      newCreditTxs.push({
        id: `cctx_isbnc_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        customerId: matchedCustomer.id,
        date: dateTime,
        type: 'adjustment',
        amount: 0,
        balanceAfter: existingBal,
        receiptNumber: cheque.chequeNumber,
        paymentMode: 'cheque',
        notes: `Issued Refund Cheque #${cheque.chequeNumber} BOUNCED${notes ? ` (${notes})` : ''}`,
        handledBy: actorName,
        fromType: 'bank_account',
        fromDetails: cheque.bankName || 'Business Bank',
        toType: 'customer',
        toDetails: matchedCustomer.name,
      });
      nextAccountingState = 'recalculated_on_bounce';
    }
  }

  // ------------------------------------------------------------------
  // 2. THIRD-PARTY ENDORSED SUPPLIER ACCOUNTING TRANSITION
  // ------------------------------------------------------------------
  if (cheque.isThirdPartyEndorsed && endorsedSupplier) {
    const existingSupDeltaFromStep1 = updatedSuppliers.find((s) => s.id === endorsedSupplier.id);
    const workingSup = existingSupDeltaFromStep1 || endorsedSupplier;

    if (isClearing) {
      const targetEndorsedDelta = amount;
      const neededEndorsedReduction = roundMoney(targetEndorsedDelta - currentEndorsedApplied);

      if (neededEndorsedReduction > 0) {
        const nextPaid = roundMoney((workingSup.paidAmount || 0) + neededEndorsedReduction);
        const nextPayable = Math.max(
          0,
          roundMoney((workingSup.outstandingPayable || 0) - neededEndorsedReduction)
        );
        const updatedEndSup: Supplier = {
          ...workingSup,
          paidAmount: nextPaid,
          outstandingPayable: nextPayable,
        };
        const idx = updatedSuppliers.findIndex((s) => s.id === endorsedSupplier.id);
        if (idx >= 0) updatedSuppliers[idx] = updatedEndSup;
        else updatedSuppliers.push(updatedEndSup);

        newSupplierTxs.push({
          id: `stx_3pclr_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          supplierId: endorsedSupplier.id,
          supplierName: endorsedSupplier.name,
          date: dateOnly,
          type: 'payment_made',
          amount: neededEndorsedReduction,
          paymentMethod: 'cheque',
          referenceNumber: cheque.chequeNumber,
          notes: `3rd-Party Customer Cheque #${cheque.chequeNumber} (From: ${cheque.partyName}) PASSED — Settled ${currencySymbol} ${neededEndorsedReduction.toFixed(2)} payable`,
          locationId: cheque.locationId,
        });
      }

      nextEndorsedApplied = targetEndorsedDelta;
      nextEndorsedAccountingState =
        cheque.endorsedAccountingState === 'deducted_on_issue'
          ? 'deducted_on_issue'
          : 'deducted_on_clear';
    } else if (isReverting) {
      const revertEndorsedAmount = currentEndorsedApplied;
      if (revertEndorsedAmount > 0) {
        const nextPaid = Math.max(0, roundMoney((workingSup.paidAmount || 0) - revertEndorsedAmount));
        const nextPayable = roundMoney((workingSup.outstandingPayable || 0) + revertEndorsedAmount);
        const updatedEndSup: Supplier = {
          ...workingSup,
          paidAmount: nextPaid,
          outstandingPayable: nextPayable,
        };
        const idx = updatedSuppliers.findIndex((s) => s.id === endorsedSupplier.id);
        if (idx >= 0) updatedSuppliers[idx] = updatedEndSup;
        else updatedSuppliers.push(updatedEndSup);

        newSupplierTxs.push({
          id: `stx_3pbnc_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          supplierId: endorsedSupplier.id,
          supplierName: endorsedSupplier.name,
          date: dateOnly,
          type: 'cheque_bounce_reversal',
          amount: revertEndorsedAmount,
          paymentMethod: 'cheque',
          referenceNumber: cheque.chequeNumber,
          notes: `3rd-Party Customer Cheque #${cheque.chequeNumber} (From: ${cheque.partyName}) ${targetStatus.toUpperCase()}${notes ? ` (${notes})` : ''} — Recalculated payable +${currencySymbol} ${revertEndorsedAmount.toFixed(2)}`,
          locationId: cheque.locationId,
        });
      } else if (isBouncing) {
        newSupplierTxs.push({
          id: `stx_3pbnc_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          supplierId: endorsedSupplier.id,
          supplierName: endorsedSupplier.name,
          date: dateOnly,
          type: 'cheque_bounce_reversal',
          amount: 0,
          paymentMethod: 'cheque',
          referenceNumber: cheque.chequeNumber,
          notes: `3rd-Party Customer Cheque #${cheque.chequeNumber} (From: ${cheque.partyName}) BOUNCED (${notes || 'Dishonored'}) — Endorsed credit voided`,
          locationId: cheque.locationId,
        });
      }

      nextEndorsedApplied = 0;
      if (isBouncing) {
        nextEndorsedAccountingState = 'recalculated_on_bounce';
      } else if (targetStatus === 'pending') {
        nextEndorsedAccountingState = 'pending_account';
      }
    }
  }

  // ------------------------------------------------------------------
  // 3. BUSINESS BANK ACCOUNT BALANCE RECONCILIATION
  // ------------------------------------------------------------------
  if (cheque.isThirdPartyEndorsed) {
    // 3rd-party cheque transfers straight from customer's bank to supplier's bank.
    // Reverse any stale prior bank impact if one ever existed.
    if (currentBankApplied !== 0 && cheque.bankAccountId) {
      bankBalanceChanges.push({
        bankId: cheque.bankAccountId,
        delta: roundMoney(-currentBankApplied),
      });
    }
    nextBankApplied = 0;
  } else if (isClearing) {
    const targetBankDelta = cheque.type === 'received' ? amount : -amount;
    if (resolvedBankId) {
      if (cheque.bankAccountId && cheque.bankAccountId !== resolvedBankId && currentBankApplied !== 0) {
        bankBalanceChanges.push({
          bankId: cheque.bankAccountId,
          delta: roundMoney(-currentBankApplied),
        });
        bankBalanceChanges.push({
          bankId: resolvedBankId,
          delta: targetBankDelta,
        });
      } else {
        const neededBankDelta = roundMoney(targetBankDelta - currentBankApplied);
        if (neededBankDelta !== 0) {
          bankBalanceChanges.push({
            bankId: resolvedBankId,
            delta: neededBankDelta,
          });
        }
      }
      nextBankApplied = targetBankDelta;
    }
  } else if (isReverting) {
    if (currentBankApplied !== 0 && (cheque.bankAccountId || resolvedBankId)) {
      bankBalanceChanges.push({
        bankId: (cheque.bankAccountId || resolvedBankId)!,
        delta: roundMoney(-currentBankApplied),
      });
    }
    nextBankApplied = 0;
  }

  const updatedCheque: ChequeRecord = {
    ...cheque,
    status: targetStatus,
    bankAccountId: cheque.isThirdPartyEndorsed ? undefined : resolvedBankId || cheque.bankAccountId,
    accountingState: nextAccountingState,
    partyAccountDeltaApplied: nextPartyApplied,
    endorsedAccountingState: nextEndorsedAccountingState,
    endorsedSupplierDeltaApplied: nextEndorsedApplied,
    bankBalanceApplied: nextBankApplied,
    clearedDate: isClearing ? dateOnly : isReverting ? undefined : cheque.clearedDate,
    bouncedDate: isBouncing ? dateOnly : isClearing ? undefined : cheque.bouncedDate,
    bounceReason: isBouncing ? (notes || cheque.bounceReason || 'Dishonored / Returned') : isClearing ? undefined : cheque.bounceReason,
    notes: notes ? `${cheque.notes ? cheque.notes + ' | ' : ''}[${targetStatus.toUpperCase()}] ${notes}` : cheque.notes,
    statusHistory: [
      ...(cheque.statusHistory || []),
      {
        timestamp: dateTime,
        status: targetStatus,
        actor: actorName,
        notes: notes || `Marked ${targetStatus}`,
      },
    ],
  };

  return {
    cheque: updatedCheque,
    updatedCustomers,
    updatedCreditAccounts,
    newCreditTxs,
    updatedSuppliers,
    newSupplierTxs,
    bankBalanceChanges,
    activitySummary: `Cheque #${cheque.chequeNumber} Marked ${targetStatus.toUpperCase()}`,
    activityDetails: `${cheque.partyName}${cheque.isThirdPartyEndorsed && cheque.endorsedToSupplierName ? ` ➔ ${cheque.endorsedToSupplierName} (3rd-Party)` : ''} • ${currencySymbol} ${amount.toFixed(2)}${notes ? ` • ${notes}` : ''}`,
  };
}
