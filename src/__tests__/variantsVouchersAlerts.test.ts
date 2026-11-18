import { describe, it, expect } from 'vitest';
import {
  getVariantBranchStock,
  recomputeFabricStockFromVariants,
  applyVariantStockDelta,
} from '../utils/productInventoryUtils';
import {
  getProductCsvColumnSpecs,
  filterCsvSpecsBySelectedColumns,
  generateProductsCsvTemplate,
  generateProductsCsvExport,
  parseCsvText,
} from '../utils/csvHelpers';
import {
  generateReturnVoucherNumber,
  parseReturnVoucherNumber,
} from '../utils/invoiceNumberUtils';
import { computeDashboardOperationalAlerts } from '../utils/dashboardAlertsUtils';
import {
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  FabricItem,
  Location,
  ReturnVoucher,
  SaleTransaction,
  Supplier,
  SupplierPaymentReminder,
} from '../types';

const makeLocations = (): Location[] => [
  { id: 'loc_mfs', name: 'Main Showroom', code: 'MFS-01', type: 'showroom', address: '', phone: '', taxNumber: '' },
  { id: 'loc_kky', name: 'Kattankudy Branch', code: 'KKY-02', type: 'showroom', address: '', phone: '', taxNumber: '' },
];

const makeMultiVariantFabric = (): FabricItem => ({
  id: 'fab_mv_1',
  code: 'SHER-01',
  barcode: 'BAR-SHER-01',
  name: 'Heritage Sherwani',
  category: 'Brocade',
  weave: 'Jacquard',
  color: 'Antique Gold',
  colorHex: '#dfd3c3',
  size: 'M',
  widthInches: 0,
  gsm: 240,
  rollId: 'ROL-SHER-01',
  batchNumber: 'B-2026-01',
  unit: 'pieces',
  costPrice: 85,
  retailPrice: 220,
  wholesalePrice: 150,
  minWholesaleQty: 10,
  taxRatePercent: 12,
  hsnCode: '6203',
  featuredImage: '',
  description: '',
  minStockAlert: 10,
  stockByLocation: { loc_mfs: 0, loc_kky: 0 },
  allowSingleBarcodeMultiVariant: true,
  variants: [
    {
      id: 'var_gold_m',
      color: 'Antique Gold',
      colorHex: '#dfd3c3',
      size: 'M',
      sku: 'SHER-GLD-M',
      retailPrice: 220,
      stockByLocation: { loc_mfs: 5, loc_kky: 3 },
    },
    {
      id: 'var_navy_l',
      color: 'Midnight Navy',
      colorHex: '#1e3a8a',
      size: 'L',
      sku: 'SHER-NVY-L',
      retailPrice: 240,
      stockByLocation: { loc_mfs: 4, loc_kky: 2 },
    },
  ],
});

describe('Single-Barcode Multi-Variant Inventory Math', () => {
  it('reads branch stock per variant and rolls up parent stockByLocation accurately', () => {
    const fab = makeMultiVariantFabric();
    expect(getVariantBranchStock(fab.variants![0], 'loc_mfs')).toBe(5);
    expect(getVariantBranchStock(fab.variants![1], 'loc_kky')).toBe(2);

    const recomputed = recomputeFabricStockFromVariants(fab);
    expect(recomputed.stockByLocation.loc_mfs).toBe(9);
    expect(recomputed.stockByLocation.loc_kky).toBe(5);
  });

  it('deducts and restocks a specific variant and updates parent total automatically', () => {
    const fab = recomputeFabricStockFromVariants(makeMultiVariantFabric());
    const afterSale = applyVariantStockDelta(fab, 'var_gold_m', 'loc_mfs', -2);
    expect(afterSale.variants![0].stockByLocation.loc_mfs).toBe(3);
    expect(afterSale.variants![1].stockByLocation.loc_mfs).toBe(4);
    expect(afterSale.stockByLocation.loc_mfs).toBe(7);

    const afterReturnRestock = applyVariantStockDelta(afterSale, 'var_gold_m', 'loc_kky', 1);
    expect(afterReturnRestock.variants![0].stockByLocation.loc_kky).toBe(4);
    expect(afterReturnRestock.stockByLocation.loc_kky).toBe(6);
  });
});

describe('Selectable CSV Columns, Size & Multi-Variant CSV Import/Export', () => {
  it('filters template and export headers by user-selected columns while always retaining Name', () => {
    const locations = makeLocations();
    const suppliers: Supplier[] = [
      {
        id: 'sup_1',
        name: 'Highland Silk Mills',
        companyName: 'Highland Silk Mills Ltd',
        contactPerson: 'A. Khan',
        phone: '0771112222',
        email: 'sales@highland.test',
        city: 'Colombo',
        address: 'Colombo',
        category: 'Weaving Mill',
        totalPurchases: 0,
        paidAmount: 0,
        paymentTermsDays: 30,
        outstandingPayable: 0,
      },
    ];

    const specs = getProductCsvColumnSpecs(locations);
    expect(specs.some((s) => s.key === 'Size')).toBe(true);
    expect(specs.some((s) => s.key === 'MultiVariantEnabled')).toBe(true);
    expect(specs.some((s) => s.key === 'ColorSizeVariants')).toBe(true);

    const filteredSpecs = filterCsvSpecsBySelectedColumns(specs, ['Barcode', 'Size', 'MultiVariantEnabled', 'ColorSizeVariants']);
    expect(filteredSpecs.map((s) => s.key)).toEqual([
      'Name',
      'Barcode',
      'Size',
      'MultiVariantEnabled',
      'ColorSizeVariants',
    ]);

    const tpl = generateProductsCsvTemplate(locations, suppliers, ['Barcode', 'Size', 'MultiVariantEnabled', 'ColorSizeVariants']);
    const parsedTpl = parseCsvText(tpl);
    expect(parsedTpl.headers).toEqual(['Name', 'Barcode', 'Size', 'MultiVariantEnabled', 'ColorSizeVariants']);
    expect(parsedTpl.rows.length).toBe(3);
    expect(parsedTpl.rows[1].MultiVariantEnabled).toBe('TRUE');
    expect(parsedTpl.rows[1].ColorSizeVariants).toContain('Antique Gold|#DFD3C3|M');

    const fab = recomputeFabricStockFromVariants(makeMultiVariantFabric());
    const exported = generateProductsCsvExport([fab], locations, suppliers, ['Code', 'Size', 'MultiVariantEnabled', 'ColorSizeVariants']);
    const parsedExp = parseCsvText(exported);
    expect(parsedExp.headers).toEqual(['Name', 'Code', 'Size', 'MultiVariantEnabled', 'ColorSizeVariants']);
    expect(parsedExp.rows[0].Code).toBe('SHER-01');
    expect(parsedExp.rows[0].Size).toBe('M');
    expect(parsedExp.rows[0].MultiVariantEnabled).toBe('TRUE');
    expect(parsedExp.rows[0].ColorSizeVariants).toContain('SHER-NVY-L');
  });
});

describe('Deferred Return Credit Voucher Numbering & Cross-Branch Parsing', () => {
  it('generates branchcodeRVyymmddxxx and parses same-branch or cross-branch voucher barcodes', () => {
    const locations = makeLocations();
    const fixedDate = new Date(2026, 10, 17); // 2026-11-17

    const first = generateReturnVoucherNumber(locations[0], [], undefined, fixedDate);
    expect(first).toBe('MFSRV261117001');

    const existing: ReturnVoucher[] = [
      {
        id: 'rv_1',
        voucherNumber: 'MFSRV261117001',
        barcode: 'MFSRV261117001',
        originLocationId: 'loc_mfs',
        originLocationName: 'Main Showroom',
        originBranchCode: 'MFS',
        originalSaleId: 'sale_1',
        originalInvoiceNumber: 'MFS261116001',
        customerName: 'Nadia Silva',
        returnedItems: [],
        totalCreditAmount: 1500,
        remainingBalance: 1500,
        status: 'active',
        issuedAt: fixedDate.toISOString(),
        issuedDate: '2026-11-17',
        issuedBy: 'Cashier 1',
        redemptions: [],
      },
    ];

    const second = generateReturnVoucherNumber(locations[0], existing, undefined, fixedDate);
    expect(second).toBe('MFSRV261117002');

    const parsedCrossBranch = parseReturnVoucherNumber('#mfsrv261117001', locations);
    expect(parsedCrossBranch.valid).toBe(true);
    expect(parsedCrossBranch.normalized).toBe('MFSRV261117001');
    expect(parsedCrossBranch.branchCode).toBe('MFS');
    expect(parsedCrossBranch.yymmdd).toBe('261117');
    expect(parsedCrossBranch.serial).toBe('001');
    expect(parsedCrossBranch.matchedLocation?.id).toBe('loc_mfs');
  });
});

describe('Operational Dashboard Alerts & Deep-Link Origins', () => {
  it('computes all 5 operational alert categories with deep-link targets', () => {
    const locations = makeLocations();
    const refDate = new Date(2026, 10, 17);

    const lowFab: FabricItem = {
      ...makeMultiVariantFabric(),
      id: 'fab_fast_low',
      code: 'FAST-01',
      name: 'Fast Selling Linen',
      minStockAlert: 20,
      allowSingleBarcodeMultiVariant: false,
      variants: undefined,
      stockByLocation: { loc_mfs: 4, loc_kky: 2 },
    };

    const sales: SaleTransaction[] = [
      {
        id: 'sale_fast_1',
        invoiceNumber: 'MFS261115001',
        date: '2026-11-15T10:00:00.000Z',
        locationId: 'loc_mfs',
        customerName: 'Walk-in',
        customerPhone: '',
        cashierId: 'u1',
        cashierName: 'Cashier',
        items: [
          {
            fabric: lowFab,
            quantity: 12,
            unitPrice: 220,
            discountPercent: 0,
            taxRatePercent: 0,
          },
        ],
        subtotal: 2640,
        taxTotal: 0,
        taxBreakdown: [],
        loyaltyPointsUsed: 0,
        loyaltyDiscount: 0,
        loyaltyPointsEarned: 0,
        discountTotal: 0,
        grandTotal: 2640,
        payments: { cash: 2640, card: 0, cheque: 0, upiOnline: 0, creditHandExchange: 0 },
        paymentStatus: 'paid',
      },
      {
        id: 'sale_overdue_cust',
        invoiceNumber: 'MFS261001001',
        date: '2026-10-01T10:00:00.000Z',
        locationId: 'loc_mfs',
        customerId: 'cust_od_1',
        customerName: 'Overdue Apparel Co',
        customerPhone: '0772223334',
        cashierId: 'u1',
        cashierName: 'Cashier',
        items: [],
        subtotal: 5000,
        taxTotal: 0,
        taxBreakdown: [],
        loyaltyPointsUsed: 0,
        loyaltyDiscount: 0,
        loyaltyPointsEarned: 0,
        discountTotal: 0,
        grandTotal: 5000,
        payments: { cash: 0, card: 0, cheque: 0, upiOnline: 0, creditHandExchange: 5000 },
        paymentStatus: 'credit',
        creditDueDate: '2026-10-20',
      },
    ];

    const suppliers: Supplier[] = [
      {
        id: 'sup_due',
        name: 'Kandy Weavers',
        companyName: 'Kandy Weavers Pvt Ltd',
        contactPerson: 'S. Perera',
        phone: '0770000001',
        email: 'kandy@test.lk',
        city: 'Kandy',
        address: 'Kandy',
        category: 'Weaving Mill',
        totalPurchases: 18500,
        paidAmount: 0,
        paymentTermsDays: 30,
        outstandingPayable: 18500,
      },
    ];

    const supplierPaymentReminders: SupplierPaymentReminder[] = [
      {
        id: 'rem_1',
        supplierId: 'sup_rem_only',
        supplierName: 'Recurrent Yarn Mills',
        amount: 4500,
        reminderType: 'recurring',
        recurringFrequency: 'monthly',
        nextDueDate: '2026-11-19',
        status: 'active',
        createdAt: '2026-11-01',
      },
    ];

    const customers: Customer[] = [];
    const customerCreditAccounts: CustomerCreditAccount[] = [
      {
        customerId: 'cust_od_1',
        customerName: 'Overdue Apparel Co',
        customerPhone: '0772223334',
        creditLimit: 10000,
        creditPeriodDays: 30,
        totalCreditSales: 5000,
        totalPaymentsReceived: 0,
        outstandingBalance: 5000,
        isBlocked: false,
        hasOverdueBills: true,
      },
    ];

    const cheques: ChequeRecord[] = [
      {
        id: 'chq_in_1',
        chequeNumber: '884411',
        type: 'received',
        partyName: 'Lotus Boutique',
        partyType: 'customer',
        bankName: 'Commercial Bank',
        amount: 3200,
        issueDate: '2026-11-05',
        dueDate: '2026-11-19',
        status: 'pending',
        locationId: 'loc_mfs',
      },
      {
        id: 'chq_out_1',
        chequeNumber: '995522',
        type: 'issued',
        partyName: 'Colombo Textiles',
        partyType: 'supplier',
        bankName: 'HNB',
        amount: 7400,
        issueDate: '2026-11-01',
        dueDate: '2026-11-16',
        status: 'pending',
        locationId: 'loc_mfs',
      },
    ];

    const summary = computeDashboardOperationalAlerts({
      fabrics: [lowFab],
      sales,
      locations,
      operationalLocationId: 'loc_mfs',
      isGlobalLocation: false,
      suppliers,
      supplierPaymentReminders,
      customers,
      customerCreditAccounts,
      cheques,
      currencySymbol: 'Rs.',
      referenceDate: refDate,
    });

    expect(summary.fastMovingLowStock).toHaveLength(1);
    expect(summary.fastMovingLowStock[0].navTab).toBe('inventory');
    expect(summary.fastMovingLowStock[0].navFilter).toBe('FAST-01');

    expect(summary.vendorPaymentsDue).toHaveLength(2);
    expect(summary.vendorPaymentsDue[0].navTab).toBe('vendors');
    expect(summary.vendorPaymentsDue[0].navSubTab).toBe('reminders');

    expect(summary.overdueCustomers).toHaveLength(1);
    expect(summary.overdueCustomers[0].navTab).toBe('credit_ledger');
    expect(summary.overdueCustomers[0].navSubTab).toBe('overdue');

    expect(summary.upcomingChequesReceived).toHaveLength(1);
    expect(summary.upcomingChequesReceived[0].navTab).toBe('accounting');
    expect(summary.upcomingChequesReceived[0].navSubTab).toBe('cheques');
    expect(summary.upcomingChequesReceived[0].navFilter).toBe('884411');

    expect(summary.upcomingChequesIssued).toHaveLength(1);
    expect(summary.upcomingChequesIssued[0].severity).toBe('critical'); // 2026-11-16 vs ref 2026-11-17
    expect(summary.upcomingChequesIssued[0].navFilter).toBe('995522');

    expect(summary.totalCount).toBe(6);
    expect(summary.criticalCount).toBeGreaterThanOrEqual(2);
  });
});
