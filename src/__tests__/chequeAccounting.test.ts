import { describe, it, expect } from 'vitest';
import {
  computeChequeRegistrationPlan,
  computeChequeStatusTransitionPlan,
  computeThirdPartyEndorsementPlan,
  computePartyPendingChequeTotals,
  isChequeAvailableForThirdPartyEndorsement,
} from '../utils/chequeAccountingUtils';
import { computeVendorLedgerStatement } from '../utils/vendorLedgerUtils';
import {
  BankAccount,
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  Supplier,
  SupplierTransaction,
} from '../types';

function makeCustomer(overrides: Partial<Customer> = {}): Customer {
  return {
    id: 'cust-1',
    name: 'Asha Textiles',
    phone: '0771234567',
    email: 'asha@example.com',
    city: 'Colombo',
    loyaltyPoints: 0,
    loyaltyTier: 'Silver Loom',
    totalPurchases: 50000,
    outstandingBalance: 10000,
    creditLimit: 50000,
    ...overrides,
  };
}

function makeCreditAccount(overrides: Partial<CustomerCreditAccount> = {}): CustomerCreditAccount {
  return {
    customerId: 'cust-1',
    customerName: 'Asha Textiles',
    customerPhone: '0771234567',
    creditLimit: 50000,
    creditPeriodDays: 30,
    totalCreditSales: 10000,
    totalPaymentsReceived: 0,
    outstandingBalance: 10000,
    isBlocked: false,
    ...overrides,
  };
}

function makeSupplier(overrides: Partial<Supplier> = {}): Supplier {
  return {
    id: 'sup-1',
    name: 'Lanka Looms Ltd',
    companyName: 'Lanka Looms Pvt Ltd',
    category: 'Weaving Mill',
    contactPerson: 'Suresh',
    phone: '0112223344',
    email: 'suresh@lankalooms.example.com',
    city: 'Kandy',
    address: '12 Mill Road',
    totalPurchases: 25000,
    paidAmount: 5000,
    outstandingPayable: 20000,
    ...overrides,
  };
}

function makeBank(overrides: Partial<BankAccount> = {}): BankAccount {
  return {
    id: 'bank-1',
    bankName: 'Commercial Bank',
    accountNumber: '100200300',
    accountType: 'Current Account',
    branch: 'Colombo Fort',
    currentBalance: 100000,
    currency: 'LKR',
    ...overrides,
  };
}

describe('Cheque Accounting & Reconciliation Engine', () => {
  it('links customer received cheque on pending mode, deducts on pass idempotently, and recalculates on bounce', () => {
    let customer = makeCustomer({ outstandingBalance: 10000 });
    let creditAcc = makeCreditAccount({ outstandingBalance: 10000, totalPaymentsReceived: 0 });
    const supplier = makeSupplier();
    let bank = makeBank({ currentBalance: 100000 });

    // 1. Register cheque (deduct on pass)
    const regPlan = computeChequeRegistrationPlan({
      chequeId: 'chq-1',
      chequeInput: {
        chequeNumber: 'CHQ-1001',
        type: 'received',
        partyType: 'customer',
        partyId: customer.id,
        partyName: customer.name,
        bankName: 'Hatton National Bank',
        bankAccountId: bank.id,
        amount: 4000,
        issueDate: '2026-11-01',
        dueDate: '2026-11-15',
        status: 'pending',
        locationId: 'loc-main',
      },
      customers: [customer],
      customerCreditAccounts: [creditAcc],
      suppliers: [supplier],
      actorName: 'Admin',
    });

    expect(regPlan.cheque.partyId).toBe('cust-1');
    expect(regPlan.cheque.accountingState).toBe('pending_account');
    expect(regPlan.cheque.partyAccountDeltaApplied).toBe(0);
    expect(regPlan.newCreditTxs).toHaveLength(1);
    expect(regPlan.newCreditTxs[0].type).toBe('adjustment');
    expect(regPlan.newCreditTxs[0].amount).toBe(0);

    // 2. Pass / Clear cheque -> deducts customer balance and credits bank
    const clearPlan = computeChequeStatusTransitionPlan({
      cheque: regPlan.cheque,
      targetStatus: 'cleared',
      customers: [customer],
      customerCreditAccounts: [creditAcc],
      suppliers: [supplier],
      bankAccounts: [bank],
      actorName: 'Accountant',
    });

    expect(clearPlan.updatedCustomers[0].outstandingBalance).toBe(6000);
    expect(clearPlan.updatedCreditAccounts[0].totalPaymentsReceived).toBe(4000);
    expect(clearPlan.bankBalanceChanges).toEqual([{ bankId: 'bank-1', delta: 4000 }]);
    expect(clearPlan.cheque.partyAccountDeltaApplied).toBe(4000);
    expect(clearPlan.cheque.bankBalanceApplied).toBe(4000);
    expect(clearPlan.newCreditTxs[0].type).toBe('payment_received');

    customer = clearPlan.updatedCustomers[0];
    creditAcc = clearPlan.updatedCreditAccounts[0];
    bank = { ...bank, currentBalance: bank.currentBalance + 4000 };

    // 2b. Re-triggering cleared is completely idempotent (no double deduction or double bank credit)
    const repeatClearPlan = computeChequeStatusTransitionPlan({
      cheque: clearPlan.cheque,
      targetStatus: 'cleared',
      customers: [customer],
      customerCreditAccounts: [creditAcc],
      suppliers: [supplier],
      bankAccounts: [bank],
      actorName: 'Accountant',
    });
    expect(repeatClearPlan.updatedCustomers).toHaveLength(0);
    expect(repeatClearPlan.bankBalanceChanges).toHaveLength(0);

    // 3. Bounce cheque -> restores customer balance to 10000 and reverses bank deposit back to 100000
    const bouncePlan = computeChequeStatusTransitionPlan({
      cheque: clearPlan.cheque,
      targetStatus: 'bounced',
      notes: 'Insufficient funds',
      customers: [customer],
      customerCreditAccounts: [creditAcc],
      suppliers: [supplier],
      bankAccounts: [bank],
      actorName: 'Accountant',
    });

    expect(bouncePlan.updatedCustomers[0].outstandingBalance).toBe(10000);
    expect(bouncePlan.updatedCreditAccounts[0].totalPaymentsReceived).toBe(0);
    expect(bouncePlan.bankBalanceChanges).toEqual([{ bankId: 'bank-1', delta: -4000 }]);
    expect(bouncePlan.cheque.accountingState).toBe('recalculated_on_bounce');
    expect(bouncePlan.cheque.partyAccountDeltaApplied).toBe(0);
    expect(bouncePlan.cheque.bankBalanceApplied).toBe(0);
    expect(bouncePlan.newCreditTxs[0].type).toBe('adjustment');
    expect(bouncePlan.newCreditTxs[0].amount).toBe(4000);

    customer = bouncePlan.updatedCustomers[0];
    creditAcc = bouncePlan.updatedCreditAccounts[0];
    bank = { ...bank, currentBalance: bank.currentBalance - 4000 };

    // 4. Re-present & Pass again -> deducts 4000 again cleanly
    const reClearPlan = computeChequeStatusTransitionPlan({
      cheque: bouncePlan.cheque,
      targetStatus: 'cleared',
      customers: [customer],
      customerCreditAccounts: [creditAcc],
      suppliers: [supplier],
      bankAccounts: [bank],
      actorName: 'Accountant',
    });

    expect(reClearPlan.updatedCustomers[0].outstandingBalance).toBe(6000);
    expect(reClearPlan.bankBalanceChanges).toEqual([{ bankId: 'bank-1', delta: 4000 }]);
  });

  it('handles POS direct cheque sale: no double deduction on pass, adds debt to customer on bounce', () => {
    const customer = makeCustomer({ outstandingBalance: 1000 });
    const creditAcc = makeCreditAccount({ outstandingBalance: 1000, totalCreditSales: 1000 });
    let bank = makeBank({ currentBalance: 50000 });

    const posPlan = computeChequeRegistrationPlan({
      chequeId: 'chq-pos-1',
      chequeInput: {
        chequeNumber: 'CHQ-POS-88',
        type: 'received',
        partyType: 'customer',
        partyId: customer.id,
        partyName: customer.name,
        bankName: 'Sampath Bank',
        bankAccountId: bank.id,
        amount: 3500,
        issueDate: '2026-11-10',
        dueDate: '2026-11-10',
        status: 'pending',
        relatedInvoiceOrPo: 'INV-5001',
        locationId: 'loc-main',
      },
      customers: [customer],
      customerCreditAccounts: [creditAcc],
      suppliers: [],
      actorName: 'Cashier',
      isPosDirect: true,
    });

    expect(posPlan.cheque.accountingState).toBe('pos_paid_direct');
    expect(posPlan.cheque.partyAccountDeltaApplied).toBe(3500);

    // Passing POS cheque credits bank without reducing existing 1000 debt
    const clearPos = computeChequeStatusTransitionPlan({
      cheque: posPlan.cheque,
      targetStatus: 'cleared',
      customers: [customer],
      customerCreditAccounts: [creditAcc],
      suppliers: [],
      bankAccounts: [bank],
      actorName: 'Accountant',
    });
    expect(clearPos.updatedCustomers).toHaveLength(0);
    expect(clearPos.bankBalanceChanges).toEqual([{ bankId: 'bank-1', delta: 3500 }]);

    bank = { ...bank, currentBalance: bank.currentBalance + 3500 };

    // Bouncing POS cheque adds 3500 unpaid invoice amount to customer receivable + reverses bank
    const bouncePos = computeChequeStatusTransitionPlan({
      cheque: clearPos.cheque,
      targetStatus: 'bounced',
      notes: 'Signature differs',
      customers: [customer],
      customerCreditAccounts: [creditAcc],
      suppliers: [],
      bankAccounts: [bank],
      actorName: 'Accountant',
    });
    expect(bouncePos.updatedCustomers[0].outstandingBalance).toBe(4500);
    expect(bouncePos.updatedCreditAccounts[0].totalCreditSales).toBe(4500);
    expect(bouncePos.bankBalanceChanges).toEqual([{ bankId: 'bank-1', delta: -3500 }]);
  });

  it('handles own issued supplier cheques for both pending and provisional modes', () => {
    const supplier = makeSupplier({ paidAmount: 5000, outstandingPayable: 20000 });
    const bank = makeBank({ currentBalance: 80000 });

    // Mode A: Deduct immediately (provisional)
    const regProvisional = computeChequeRegistrationPlan({
      chequeId: 'chq-sup-1',
      chequeInput: {
        chequeNumber: 'CHQ-OUT-10',
        type: 'issued',
        partyType: 'supplier',
        partyId: supplier.id,
        partyName: supplier.name,
        bankName: bank.bankName,
        bankAccountId: bank.id,
        amount: 7500,
        issueDate: '2026-11-10',
        dueDate: '2026-11-25',
        status: 'pending',
        locationId: 'loc-main',
      },
      customers: [],
      customerCreditAccounts: [],
      suppliers: [supplier],
      actorName: 'Manager',
      deductImmediately: true,
    });

    expect(regProvisional.cheque.accountingState).toBe('deducted_on_issue');
    expect(regProvisional.updatedSuppliers[0].outstandingPayable).toBe(12500);
    expect(regProvisional.updatedSuppliers[0].paidAmount).toBe(12500);

    // Passing deducts bank only (supplier already deducted)
    const clearSup = computeChequeStatusTransitionPlan({
      cheque: regProvisional.cheque,
      targetStatus: 'cleared',
      customers: [],
      customerCreditAccounts: [],
      suppliers: [regProvisional.updatedSuppliers[0]],
      bankAccounts: [bank],
      actorName: 'Accountant',
    });
    expect(clearSup.updatedSuppliers).toHaveLength(0);
    expect(clearSup.bankBalanceChanges).toEqual([{ bankId: 'bank-1', delta: -7500 }]);

    // Bouncing restores supplier payable and reverses bank withdrawal
    const bounceSup = computeChequeStatusTransitionPlan({
      cheque: clearSup.cheque,
      targetStatus: 'bounced',
      notes: 'Stopped by drawer',
      customers: [],
      customerCreditAccounts: [],
      suppliers: [regProvisional.updatedSuppliers[0]],
      bankAccounts: [{ ...bank, currentBalance: bank.currentBalance - 7500 }],
      actorName: 'Accountant',
    });
    expect(bounceSup.updatedSuppliers[0].outstandingPayable).toBe(20000);
    expect(bounceSup.updatedSuppliers[0].paidAmount).toBe(5000);
    expect(bounceSup.newSupplierTxs[0].type).toBe('cheque_bounce_reversal');
    expect(bounceSup.bankBalanceChanges).toEqual([{ bankId: 'bank-1', delta: 7500 }]);
  });

  it('handles 3rd-party customer cheques endorsed to suppliers: zero bank impact and dual-party bounce recalculation', () => {
    let customer = makeCustomer({ outstandingBalance: 12000 });
    let creditAcc = makeCreditAccount({ outstandingBalance: 12000 });
    let supplier = makeSupplier({ paidAmount: 5000, outstandingPayable: 20000 });
    const bank = makeBank({ currentBalance: 90000 });

    const regCust = computeChequeRegistrationPlan({
      chequeId: 'chq-3p-1',
      chequeInput: {
        chequeNumber: 'CHQ-3P-777',
        type: 'received',
        partyType: 'customer',
        partyId: customer.id,
        partyName: customer.name,
        bankName: 'People Bank',
        bankAccountId: bank.id,
        amount: 6000,
        issueDate: '2026-11-12',
        dueDate: '2026-11-28',
        status: 'pending',
        locationId: 'loc-main',
      },
      customers: [customer],
      customerCreditAccounts: [creditAcc],
      suppliers: [supplier],
      actorName: 'Owner',
    });

    expect(isChequeAvailableForThirdPartyEndorsement(regCust.cheque)).toBe(true);

    const endorseRes = computeThirdPartyEndorsementPlan({
      cheque: regCust.cheque,
      supplier,
      actorName: 'Owner',
      deductSupplierImmediately: true,
    });
    expect(endorseRes.success).toBe(true);
    const endorsedCheque = endorseRes.plan!.cheque;
    expect(endorsedCheque.isThirdPartyEndorsed).toBe(true);
    expect(endorsedCheque.bankAccountId).toBeUndefined();
    expect(endorseRes.plan!.updatedSuppliers[0].outstandingPayable).toBe(14000);
    supplier = endorseRes.plan!.updatedSuppliers[0];

    // Cannot endorse same cheque twice
    expect(isChequeAvailableForThirdPartyEndorsement(endorsedCheque)).toBe(false);
    const duplicateEndorse = computeThirdPartyEndorsementPlan({
      cheque: endorsedCheque,
      supplier,
      actorName: 'Owner',
    });
    expect(duplicateEndorse.success).toBe(false);

    // Passing 3rd-party cheque deducts customer receivable, keeps supplier settled, zero bank impact
    const clear3p = computeChequeStatusTransitionPlan({
      cheque: endorsedCheque,
      targetStatus: 'cleared',
      customers: [customer],
      customerCreditAccounts: [creditAcc],
      suppliers: [supplier],
      bankAccounts: [bank],
      actorName: 'Accountant',
    });
    expect(clear3p.updatedCustomers[0].outstandingBalance).toBe(6000);
    expect(clear3p.updatedSuppliers).toHaveLength(0);
    expect(clear3p.bankBalanceChanges).toHaveLength(0);

    customer = clear3p.updatedCustomers[0];
    creditAcc = clear3p.updatedCreditAccounts[0];

    // Bouncing 3rd-party cheque recalculates BOTH customer receivable AND supplier payable back up, zero bank impact
    const bounce3p = computeChequeStatusTransitionPlan({
      cheque: clear3p.cheque,
      targetStatus: 'bounced',
      notes: 'Refer to drawer',
      customers: [customer],
      customerCreditAccounts: [creditAcc],
      suppliers: [supplier],
      bankAccounts: [bank],
      actorName: 'Accountant',
    });
    expect(bounce3p.updatedCustomers[0].outstandingBalance).toBe(12000);
    expect(bounce3p.updatedSuppliers[0].outstandingPayable).toBe(20000);
    expect(bounce3p.updatedSuppliers[0].paidAmount).toBe(5000);
    expect(bounce3p.newCreditTxs[0].type).toBe('adjustment');
    expect(bounce3p.newSupplierTxs[0].type).toBe('cheque_bounce_reversal');
    expect(bounce3p.bankBalanceChanges).toHaveLength(0);
  });

  it('computes pending & bounced totals by party and reconciles vendor statement running balance on cheque_bounce_reversal', () => {
    const cheques: ChequeRecord[] = [
      {
        id: 'c1',
        chequeNumber: '101',
        type: 'received',
        partyType: 'customer',
        partyId: 'cust-1',
        partyName: 'Asha Textiles',
        bankName: 'HNB',
        amount: 2500,
        issueDate: '2026-11-01',
        dueDate: '2026-11-20',
        status: 'pending',
        locationId: 'loc-main',
        isThirdPartyEndorsed: true,
        endorsedToSupplierId: 'sup-1',
        endorsedToSupplierName: 'Lanka Looms Ltd',
      },
      {
        id: 'c2',
        chequeNumber: '102',
        type: 'issued',
        partyType: 'supplier',
        partyId: 'sup-1',
        partyName: 'Lanka Looms Ltd',
        bankName: 'Commercial Bank',
        amount: 3000,
        issueDate: '2026-11-02',
        dueDate: '2026-11-25',
        status: 'bounced',
        locationId: 'loc-main',
      },
    ];

    const summary = computePartyPendingChequeTotals(cheques);
    expect(summary.customerPendingById['cust-1']).toEqual({ count: 1, total: 2500, bouncedCount: 0 });
    expect(summary.supplierPendingById['sup-1']).toEqual({
      ownCount: 0,
      ownTotal: 0,
      thirdPartyCount: 1,
      thirdPartyTotal: 2500,
      totalPending: 2500,
      bouncedCount: 1,
    });

    const sup = makeSupplier({ outstandingPayable: 10000, paidAmount: 0 });
    const txs: SupplierTransaction[] = [
      {
        id: 't1',
        supplierId: 'sup-1',
        supplierName: 'Lanka Looms Ltd',
        date: '2026-11-01',
        type: 'purchase_bill',
        amount: 10000,
        referenceNumber: 'BILL-01',
        notes: 'Purchase bill 01',
      },
      {
        id: 't2',
        supplierId: 'sup-1',
        supplierName: 'Lanka Looms Ltd',
        date: '2026-11-02',
        type: 'payment_made',
        amount: 3000,
        paymentMethod: 'cheque',
        referenceNumber: 'CHQ-102',
        notes: 'Paid via cheque 102',
      },
      {
        id: 't3',
        supplierId: 'sup-1',
        supplierName: 'Lanka Looms Ltd',
        date: '2026-11-05',
        type: 'cheque_bounce_reversal',
        amount: 3000,
        paymentMethod: 'cheque',
        referenceNumber: 'CHQ-102',
        notes: 'Cheque 102 bounced',
      },
    ];

    const stmt = computeVendorLedgerStatement(sup, txs, '2026-11-01', '2026-11-30');
    expect(stmt.openingBalance).toBe(0);
    expect(stmt.periodPurchases).toBe(10000);
    expect(stmt.periodPayments).toBe(0);
    expect(stmt.closingBalance).toBe(10000);
    expect(stmt.rows[2].typeLabel).toBe('Cheque Bounced (+Payable)');
    expect(stmt.rows[2].runningBalance).toBe(10000);
  });
});
