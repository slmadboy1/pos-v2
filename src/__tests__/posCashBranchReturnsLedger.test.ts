import { describe, it, expect } from 'vitest';
import {
  computeCashRegisterBalance,
  validateCashDrawerOutflow,
  GLOBAL_LOCATION_ID,
} from '../utils/cashDrawerUtils';
import {
  computeSaleItemNetReturnPricing,
  parseBranchInvoiceNumber,
} from '../utils/returnPriceUtils';
import {
  applyCartLineTotalOverride,
  recalculateCartItemForQuantityChange,
} from '../utils/posCartLineUtils';
import {
  computeVendorLedgerStatement,
  buildCustomerVendorPayloadIfMissing,
} from '../utils/vendorLedgerUtils';
import { generateVendorLedgerHtml } from '../utils/printReceipt';
import { INITIAL_LOCATIONS, INITIAL_STORE_SETTINGS } from '../data/initialData';
import { sanitizeFabricItem } from '../utils/dbSchemaMigrator';
import {
  CartItem,
  CashTransaction,
  Customer,
  PosShift,
  SaleTransaction,
  Supplier,
  SupplierTransaction,
} from '../types';

describe('Cash Drawer Availability Guard', () => {
  const sampleCashTxs: CashTransaction[] = [
    {
      id: 'ctx_1',
      date: '2026-11-15T09:00:00Z',
      locationId: 'loc_main',
      type: 'cash_in',
      category: 'sale',
      amount: 1500,
      description: 'Opening sales cash',
      handledBy: 'Cashier',
    },
    {
      id: 'ctx_2',
      date: '2026-11-15T10:00:00Z',
      locationId: 'loc_main',
      type: 'cash_in',
      category: 'customer_payment',
      amount: 500,
      description: 'Direct bank deposit should not count in cash drawer',
      handledBy: 'Manager',
      toType: 'bank',
    },
    {
      id: 'ctx_3',
      date: '2026-11-15T11:00:00Z',
      locationId: 'loc_main',
      type: 'cash_out',
      category: 'expense',
      amount: 300,
      description: 'Petty expense',
      handledBy: 'Manager',
    },
    {
      id: 'ctx_4',
      date: '2026-11-15T11:30:00Z',
      locationId: 'loc_branch_2',
      type: 'cash_in',
      category: 'sale',
      amount: 5000,
      description: 'Branch 2 cash sale',
      handledBy: 'Branch Cashier',
    },
  ];

  it('computes branch-isolated cash balance excluding bank-destined transfers', () => {
    expect(computeCashRegisterBalance(sampleCashTxs, 'loc_main')).toBe(1200);
    expect(computeCashRegisterBalance(sampleCashTxs, 'loc_branch_2')).toBe(5000);
    expect(computeCashRegisterBalance(sampleCashTxs, GLOBAL_LOCATION_ID)).toBe(6200);
  });

  it('blocks cash drawer payouts exceeding available branch cash while allowing bank transfers', () => {
    const blocked = validateCashDrawerOutflow({
      amount: 1250,
      locationId: 'loc_main',
      cashTransactions: sampleCashTxs,
      paymentMethod: 'cash',
      locationName: 'Main Flagship',
      currencySymbol: 'Rs',
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.available).toBe(1200);
    expect(blocked.shortfall).toBe(50);
    expect(blocked.message).toContain('Insufficient cash in drawer');

    const allowedCash = validateCashDrawerOutflow({
      amount: 1200,
      locationId: 'loc_main',
      cashTransactions: sampleCashTxs,
      paymentMethod: 'cash',
    });
    expect(allowedCash.allowed).toBe(true);

    const allowedBank = validateCashDrawerOutflow({
      amount: 99999,
      locationId: 'loc_main',
      cashTransactions: sampleCashTxs,
      paymentMethod: 'bank_transfer',
    });
    expect(allowedBank.allowed).toBe(true);
  });

  it('includes unlogged active open-shift float alongside Cash Flow entries without double counting recorded shift floats', () => {
    const activeShiftUnlogged: PosShift = {
      id: 'shift_legacy_open',
      shiftNumber: 'SH-001',
      operatorId: 'u1',
      operatorName: 'Cashier',
      counterId: 'ctr_1',
      counterName: 'Counter 1',
      locationId: 'loc_main',
      startTime: '2026-11-16 09:00',
      status: 'open',
      openingFloat: 5000,
      cashSales: 0,
      cardSales: 0,
      creditSales: 0,
      chequeSales: 0,
      totalSalesAmount: 0,
      cashRefunds: 0,
      cashExpenses: 0,
      expectedCashAtClose: 5000,
      totalBillsProcessed: 0,
      floatSource: 'new_float',
    };

    // Drawer has 1200 Cash Flow + 5000 unlogged open shift float = 6200 available for refunds/expenses
    expect(computeCashRegisterBalance(sampleCashTxs, 'loc_main', [activeShiftUnlogged])).toBe(6200);
    const refundCheck = validateCashDrawerOutflow({
      amount: 4500,
      locationId: 'loc_main',
      cashTransactions: sampleCashTxs,
      shifts: [activeShiftUnlogged],
      paymentMethod: 'cash',
    });
    expect(refundCheck.allowed).toBe(true);
    expect(refundCheck.available).toBe(6200);

    // When shift float IS already logged in cashTransactions via referenceId === shift.id, do NOT double count
    const txsWithFloat: CashTransaction[] = [
      ...sampleCashTxs,
      {
        id: 'csh_flt_1',
        locationId: 'loc_main',
        date: '2026-11-16',
        type: 'cash_in',
        category: 'hand_exchange',
        amount: 5000,
        description: 'Shift Opening Float',
        handledBy: 'Cashier',
        referenceId: activeShiftUnlogged.id,
        toType: 'cash_drawer',
      },
    ];
    expect(computeCashRegisterBalance(txsWithFloat, 'loc_main', [activeShiftUnlogged])).toBe(6200);
  });
});

describe('Discount-Aware Customer Return Pricing & Branch Bill Validation', () => {
  const sampleFabric = sanitizeFabricItem(
    {
      id: 'fab_silk',
      code: 'SLK-01',
      name: 'Kanchipuram Silk',
      retailPrice: 1000,
      costPrice: 600,
    },
    INITIAL_LOCATIONS
  );

  it('calculates exact post-discount unit return rate across line, additional bill, and loyalty discounts', () => {
    // Item 1: 2 qty @ 1000 = 2000 gross, 10% line disc (-200) -> 1800
    // Item 2: 1 qty @ 1000 = 1000 gross, fixed 100 disc (-100) -> 900
    // Combined post-line total = 2700
    // Additional bill discount = 270 (10%) -> Item 1 allocated 180 -> 1620; Item 2 allocated 90 -> 810
    // Loyalty discount = 243 (10% of remaining 2430) -> Item 1 allocated 162 -> 1458 net line (729/unit!)
    const item1: CartItem = {
      fabric: sampleFabric,
      quantity: 2,
      unitPrice: 1000,
      discountPercent: 10,
      discountType: 'percent',
      taxRatePercent: 0,
    };
    const item2: CartItem = {
      fabric: sampleFabric,
      quantity: 1,
      unitPrice: 1000,
      discountPercent: 0,
      discountType: 'fixed',
      discountAmount: 100,
      taxRatePercent: 0,
    };
    const sale: SaleTransaction = {
      id: 'sale_1',
      invoiceNumber: 'MFS261115001',
      locationId: INITIAL_LOCATIONS[0].id,
      customerName: 'Asha',
      customerPhone: '0771234567',
      date: '2026-11-15',
      items: [item1, item2],
      subtotal: 2700,
      discountTotal: 483,
      taxTotal: 0,
      taxBreakdown: [],
      grandTotal: 2187,
      additionalDiscount: {
        type: 'fixed',
        value: 270,
        amount: 270,
        distributionMethod: 'proportional',
      },
      loyaltyDiscount: 243,
      loyaltyPointsUsed: 243,
      loyaltyPointsEarned: 21,
      payments: { cash: 2187, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
      paymentStatus: 'paid',
      cashierName: 'Admin',
    };

    const p1 = computeSaleItemNetReturnPricing(sale, item1);
    expect(p1.originalUnitPrice).toBe(1000);
    expect(p1.itemDiscount).toBe(200);
    expect(p1.allocatedBillDiscount).toBe(180);
    expect(p1.allocatedLoyaltyDiscount).toBe(162);
    expect(p1.netLinePaid).toBe(1458);
    expect(p1.netUnitPrice).toBe(729);
  });

  it('validates multi-branch invoice numbers in branchcodeyymmddxxx format', () => {
    const firstLoc = INITIAL_LOCATIONS[0];
    const cleanCode = (firstLoc.code || 'BR').replace(/[^A-Za-z]/g, '').toUpperCase() || 'BR';
    const validSample = `${cleanCode}261115001`;

    const validResult = parseBranchInvoiceNumber(validSample, INITIAL_LOCATIONS);
    expect(validResult.valid).toBe(true);
    expect(validResult.branchCode).toBe(cleanCode);
    expect(validResult.datePart).toBe('261115');
    expect(validResult.serial).toBe('001');
    expect(validResult.matchedLocation?.id).toBe(firstLoc.id);

    expect(parseBranchInvoiceNumber('', INITIAL_LOCATIONS).valid).toBe(false);
    expect(parseBranchInvoiceNumber('INV-123', INITIAL_LOCATIONS).valid).toBe(false);
    expect(parseBranchInvoiceNumber('MFS261332001', INITIAL_LOCATIONS).valid).toBe(false); // invalid month/day
  });
});

describe('POS Per-Product Line Total Editing & Qty Reduction Preservation', () => {
  const sampleFabric = sanitizeFabricItem(
    {
      id: 'fab_cotton',
      code: 'CTN-10',
      name: 'Organic Cotton',
      retailPrice: 600,
      costPrice: 350,
    },
    INITIAL_LOCATIONS
  );

  it('stores remaining amount as fixed discount and preserves derived unit rate when qty decreases (4 for 2000 -> 3 for 1500)', () => {
    const initialItem: CartItem = {
      fabric: sampleFabric,
      quantity: 4,
      unitPrice: 600,
      discountPercent: 0,
      taxRatePercent: 0,
    };

    // Edit line total for 4 goods from 2400 -> 2000 (so remaining 400 becomes fixed discount, 500/unit)
    const editedItem = applyCartLineTotalOverride(initialItem, 2000);
    expect(editedItem.unitPrice).toBe(600);
    expect(editedItem.discountType).toBe('fixed');
    expect(editedItem.discountAmount).toBe(400);
    expect(editedItem.lockedUnitPriceAfterDiscount).toBe(500);
    expect(editedItem.customLineTotal).toBe(2000);

    // Reduce qty from 4 to 3 -> rate remains 500/unit => 1500 total (gross 1800, fixed discount 300)
    const reducedItem = recalculateCartItemForQuantityChange(editedItem, 3);
    expect(reducedItem.quantity).toBe(3);
    expect(reducedItem.unitPrice).toBe(600);
    expect(reducedItem.discountType).toBe('fixed');
    expect(reducedItem.discountAmount).toBe(300);
    expect(reducedItem.customLineTotal).toBe(1500);
    expect(reducedItem.lockedUnitPriceAfterDiscount).toBe(500);
  });
});

describe('Quick Loyalty Customer -> Vendor Sync & Date-Range Summary Ledger Statement', () => {
  it('registers loyalty customer into Customer vendor category once and deduplicates by phone', () => {
    const existingVendors: Supplier[] = [
      {
        id: 'sup_existing',
        name: 'Loom House',
        companyName: 'Loom House',
        category: 'Weaving Mill',
        contactPerson: 'Suren',
        phone: '0771112222',
        email: '',
        city: 'Colombo',
        address: '',
        totalPurchases: 0,
        paidAmount: 0,
        outstandingPayable: 0,
      },
    ];

    const loyaltyCustomer: Customer = {
      id: 'cust_quick_1',
      name: 'Walk-in (+94 77 555 8899)',
      phone: '+94 77 555 8899',
      email: '',
      city: 'Kandy',
      loyaltyPoints: 0,
      loyaltyTier: 'Bronze Weaver',
      creditLimit: 0,
      outstandingBalance: 0,
      totalPurchases: 0,
    };

    const payload = buildCustomerVendorPayloadIfMissing(loyaltyCustomer, existingVendors, 'Kandy Branch');
    expect(payload).not.toBeNull();
    expect(payload!.category).toBe('Customer');
    expect(payload!.phone).toBe('+94 77 555 8899');
    expect(payload!.notes).toContain('Linked POS Customer ID: cust_quick_1');

    const withCustomerVendor: Supplier[] = [
      ...existingVendors,
      {
        ...payload!,
        id: 'sup_cust_1',
        totalPurchases: 0,
        paidAmount: 0,
        outstandingPayable: 0,
      },
    ];

    // Re-running with matching digits (e.g. 0775558899) should NOT duplicate
    const dupCheck = buildCustomerVendorPayloadIfMissing(
      { ...loyaltyCustomer, id: 'cust_other', phone: '0775558899' },
      withCustomerVendor
    );
    expect(dupCheck).toBeNull();
  });

  it('computes accurate Opening Balance on fromDate through Closing & Current Balance without product details in print HTML', () => {
    const supplier: Supplier = {
      id: 'sup_1',
      name: 'Royal Yarns',
      companyName: 'Royal Yarns Pvt Ltd',
      category: 'Yarn Supplier',
      contactPerson: 'Karthik',
      phone: '0112233445',
      email: '',
      city: 'Colombo',
      address: '',
      totalPurchases: 5000,
      paidAmount: 1500,
      outstandingPayable: 3500,
    };

    const txs: SupplierTransaction[] = [
      {
        id: 't1',
        supplierId: 'sup_1',
        supplierName: 'Royal Yarns',
        date: '2026-10-05',
        type: 'purchase_bill',
        amount: 2000,
        referenceNumber: 'PB-101',
        notes: 'October Silk Lot',
        itemsSummary: '10m Secret Silk SKU (SS-99) @ Rs200/m',
      },
      {
        id: 't2',
        supplierId: 'sup_1',
        supplierName: 'Royal Yarns',
        date: '2026-10-20',
        type: 'payment_made',
        amount: 500,
        paymentMethod: 'cash',
        referenceNumber: 'PAY-101',
        notes: 'Partial cash settlement',
      },
      {
        id: 't3',
        supplierId: 'sup_1',
        supplierName: 'Royal Yarns',
        date: '2026-11-05',
        type: 'purchase_bill',
        amount: 3000,
        referenceNumber: 'PB-102',
        notes: 'November Cotton Shipment',
        itemsSummary: '30m Secret Cotton Product @ Rs100/m',
      },
      {
        id: 't4',
        supplierId: 'sup_1',
        supplierName: 'Royal Yarns',
        date: '2026-11-10',
        type: 'payment_made',
        amount: 1000,
        paymentMethod: 'bank_transfer',
        referenceNumber: 'PAY-102',
        notes: 'Bank transfer settlement',
      },
    ];

    const statement = computeVendorLedgerStatement(supplier, txs, '2026-11-01', '2026-11-15');
    // Before 2026-11-01: +2000 - 500 = 1500 Opening Balance
    expect(statement.openingBalance).toBe(1500);
    expect(statement.periodPurchases).toBe(3000);
    expect(statement.periodPayments).toBe(1000);
    expect(statement.closingBalance).toBe(3500);
    expect(statement.currentBalance).toBe(3500);
    expect(statement.rows).toHaveLength(2);

    const html = generateVendorLedgerHtml(statement, INITIAL_STORE_SETTINGS, INITIAL_LOCATIONS[0]);
    expect(html).toContain('Opening Balance as on 2026-11-01');
    expect(html).toContain('1500.00');
    expect(html).toContain('3500.00');
    // Must NOT leak product line-item details into printed summary statement
    expect(html).not.toContain('Secret Cotton Product');
    expect(html).not.toContain('Secret Silk SKU');
  });
});
