import { describe, it, expect } from 'vitest';
import { buildVendorDeletionImpact } from '../utils/vendorBackupUtils';
import {
  CashTransaction,
  FabricItem,
  GoodsReceivedNote,
  InwardPurchaseOrder,
  PurchaseOrder,
  Supplier,
  SupplierPaymentReminder,
  SupplierTransaction,
  VendorReturn,
} from '../types';

function calculatePhysicalDrawerBalance(
  locationId: string,
  cashTransactions: CashTransaction[]
): number {
  let balance = 0; // Starts at 0.00 (no hardcoded default float)
  cashTransactions
    .filter((t) => t.locationId === locationId)
    .forEach((t) => {
      if (t.type === 'cash_in') {
        if (t.toType !== 'bank') balance += Number(t.amount || 0);
      } else {
        if (t.fromType !== 'bank') balance -= Number(t.amount || 0);
      }
    });
  return Math.max(0, balance);
}

function calculateCashOnlyLoyaltyPoints(params: {
  paymentMethod: 'cash' | 'card' | 'credit' | 'cheque';
  grandTotal: number;
  refundDue: number;
  cashPaid: number;
  creditAmount: number;
  pointsPerUnit: number;
}): number {
  const { paymentMethod, grandTotal, refundDue, cashPaid, creditAmount, pointsPerUnit } = params;
  if (
    paymentMethod !== 'cash' ||
    refundDue > 0 ||
    grandTotal <= 0 ||
    cashPaid <= 0 ||
    creditAmount > 0
  ) {
    return 0;
  }
  return Math.floor(grandTotal / pointsPerUnit);
}

describe('Cash-Only Loyalty Points Rule', () => {
  it('awards 0 loyalty points for credit sales and non-cash payments', () => {
    expect(
      calculateCashOnlyLoyaltyPoints({
        paymentMethod: 'credit',
        grandTotal: 5000,
        refundDue: 0,
        cashPaid: 0,
        creditAmount: 5000,
        pointsPerUnit: 10,
      })
    ).toBe(0);

    expect(
      calculateCashOnlyLoyaltyPoints({
        paymentMethod: 'card',
        grandTotal: 5000,
        refundDue: 0,
        cashPaid: 0,
        creditAmount: 0,
        pointsPerUnit: 10,
      })
    ).toBe(0);

    expect(
      calculateCashOnlyLoyaltyPoints({
        paymentMethod: 'cheque',
        grandTotal: 5000,
        refundDue: 0,
        cashPaid: 0,
        creditAmount: 0,
        pointsPerUnit: 10,
      })
    ).toBe(0);
  });

  it('awards loyalty points only for positive cash sales', () => {
    expect(
      calculateCashOnlyLoyaltyPoints({
        paymentMethod: 'cash',
        grandTotal: 2500,
        refundDue: 0,
        cashPaid: 2500,
        creditAmount: 0,
        pointsPerUnit: 10,
      })
    ).toBe(250);
  });
});

describe('Physical Cash Drawer Float & Bank Isolation', () => {
  it('starts at 0.00 with zero transactions (no hardcoded default float)', () => {
    expect(calculatePhysicalDrawerBalance('loc_main', [])).toBe(0);
  });

  it('excludes customer-to-bank inflows and bank-to-supplier outflows from physical drawer float', () => {
    const txs: CashTransaction[] = [
      {
        id: 't1',
        locationId: 'loc_main',
        date: '2026-11-13',
        type: 'cash_in',
        category: 'sale',
        amount: 1500,
        description: 'Cash POS sale',
        handledBy: 'Cashier',
        fromType: 'customer',
        toType: 'cash_drawer',
      },
      {
        id: 't2',
        locationId: 'loc_main',
        date: '2026-11-13',
        type: 'cash_in',
        category: 'customer_payment',
        amount: 4000,
        description: 'Customer bank transfer settlement',
        handledBy: 'Accountant',
        fromType: 'customer',
        toType: 'bank',
      },
      {
        id: 't3',
        locationId: 'loc_main',
        date: '2026-11-13',
        type: 'cash_out',
        category: 'supplier_payment',
        amount: 900,
        description: 'Paid vendor via bank wire',
        handledBy: 'Accountant',
        fromType: 'bank',
        toType: 'supplier',
      },
      {
        id: 't4',
        locationId: 'loc_main',
        date: '2026-11-13',
        type: 'cash_out',
        category: 'petty_cash',
        amount: 200,
        description: 'Tea & cleaning',
        handledBy: 'Manager',
        fromType: 'cash_drawer',
        toType: 'petty_cash',
      },
    ];

    expect(calculatePhysicalDrawerBalance('loc_main', txs)).toBe(1300); // 1500 - 200
  });
});

describe('Vendor Deletion Impact Audit', () => {
  const vendor: Supplier = {
    id: 'sup_weaver_1',
    name: 'Kanchipuram Looms',
    companyName: 'Kanchipuram Silk Mills Pvt Ltd',
    category: 'Weaving Mill',
    contactPerson: 'Suresh',
    phone: '+91-9876543210',
    email: 'suresh@kanchilooms.in',
    city: 'Kanchipuram',
    address: '12 Weaver St',
    totalPurchases: 25000,
    paidAmount: 10000,
    outstandingPayable: 15000,
  };

  it('collects every vendor-linked transaction, PO, GRN, RTV, reminder, and catalog fabric', () => {
    const datasets = {
      supplierTransactions: [
        { id: 'st1', supplierId: 'sup_weaver_1', supplierName: 'Kanchipuram Looms', date: '2026-11-01', type: 'purchase_bill', amount: 25000 },
        { id: 'st2', supplierId: 'sup_other', supplierName: 'Other', date: '2026-11-01', type: 'purchase_bill', amount: 500 },
      ] as SupplierTransaction[],
      inwardPurchaseOrders: [
        { id: 'ipo1', poNumber: 'IPO-1', date: '2026-11-01', supplierId: 'sup_weaver_1', supplierName: 'Kanchipuram Looms', locationId: 'loc_main', items: [], subtotal: 1000, taxTotal: 0, grandTotal: 1000, status: 'draft', createdBy: 'Admin' },
      ] as InwardPurchaseOrder[],
      purchaseOrders: [
        { id: 'po1', poNumber: 'PO-1', supplierName: 'Kanchipuram Looms', millLocation: 'Kanchipuram', contactPerson: 'Suresh', orderDate: '2026-11-01', expectedDate: '2026-11-05', status: 'ordered', locationId: 'loc_main', items: [], totalAmount: 2000, paidAmount: 0 },
      ] as PurchaseOrder[],
      goodsReceivedNotes: [
        { id: 'grn1', grnNumber: 'GRN-1', date: '2026-11-02', supplierId: 'sup_weaver_1', supplierName: 'Kanchipuram Looms', locationId: 'loc_main', items: [], totalAcceptedAmount: 1000, totalShortageMeters: 0, inspectedBy: 'Admin' },
      ] as GoodsReceivedNote[],
      vendorReturns: [
        { id: 'rtv1', returnNumber: 'RTV-1', debitNoteNumber: 'DN-1', date: '2026-11-03', supplierId: 'sup_weaver_1', supplierName: 'Kanchipuram Looms', locationId: 'loc_main', locationName: 'Main Store', items: [], subtotal: 300, taxAdjustment: 0, totalDebitAmount: 300, settlementType: 'debit_note_payable_deduction', status: 'settled', createdBy: 'Admin' },
      ] as VendorReturn[],
      supplierPaymentReminders: [
        { id: 'rem1', supplierId: 'sup_weaver_1', supplierName: 'Kanchipuram Looms', amount: 15000, reminderType: 'one_time', dueDate: '2026-11-20', status: 'active', createdAt: '2026-11-13' },
      ] as SupplierPaymentReminder[],
      fabrics: [
        { id: 'fab1', supplierId: 'sup_weaver_1', supplierName: 'Kanchipuram Looms', code: 'F1', barcode: 'B1', name: 'Silk Roll', category: 'Silk', weave: 'Plain', color: 'Red', colorHex: '#f00', widthInches: 44, gsm: 100, rollId: 'R1', batchNumber: 'B1', unit: 'meters', costPrice: 100, retailPrice: 200, wholesalePrice: 160, minWholesaleQty: 5, taxRatePercent: 5, hsnCode: '5007', featuredImage: '', description: '', stockByLocation: { loc_main: 20 } },
      ] as FabricItem[],
    };

    const impact = buildVendorDeletionImpact(vendor, datasets);
    expect(impact.supplierId).toBe('sup_weaver_1');
    expect(impact.outstandingPayable).toBe(15000);
    expect(impact.transactions).toHaveLength(1);
    expect(impact.inwardPOs).toHaveLength(1);
    expect(impact.purchaseOrders).toHaveLength(1);
    expect(impact.grns).toHaveLength(1);
    expect(impact.vendorReturns).toHaveLength(1);
    expect(impact.reminders).toHaveLength(1);
    expect(impact.linkedFabrics).toHaveLength(1);
    expect(impact.totalLinkedRecords).toBe(6);
  });
});
