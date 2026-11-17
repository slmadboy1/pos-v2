import { describe, it, expect } from 'vitest';
import {
  buildPartyBalancesStatement,
  buildInventoryAuditReport,
  buildVendorSalesBreakdown,
  buildStaffSalesBreakdown,
  filterStorefrontSessions,
  buildPeakTimeAnalytics,
  buildOperationalPulseSummary,
} from '../utils/reportingAnalyticsUtils';
import { aggregateWebsiteAnalytics } from '../utils/websiteAnalyticsUtils';
import {
  generatePartyBalancesStatementHtml,
  generateInventoryAuditStatementHtml,
  generateVendorSalesStatementHtml,
  generateStaffSalesStatementHtml,
  generateSalesTaxStatementHtml,
  generatePeakTimeAnalyticsStatementHtml,
  generateWebVisitorsAnalyticsStatementHtml,
  generateOperationsPulseStatementHtml,
} from '../utils/printDocumentGenerators';
import { INITIAL_STORE_SETTINGS } from '../data/initialData';
import {
  BranchChatInquiry,
  ChequeRecord,
  Customer,
  CustomerCreditAccount,
  CustomerCreditTransaction,
  FabricItem,
  FabricRemnant,
  FloatDiscrepancyAlert,
  HandExchange,
  Location,
  PosShift,
  ReturnExchangeRecord,
  SaleTransaction,
  StaffUser,
  StockTransferNote,
  StorefrontVisitorSession,
  Supplier,
  SupplierTransaction,
  TailoringOrder,
  WholesaleOrder,
} from '../types';

const nowRef = new Date('2026-11-17T12:00:00Z');

const sampleLocations: Location[] = [
  {
    id: 'loc_1',
    name: 'Main Flagship',
    code: 'LOC-01',
    type: 'showroom',
    address: 'MG Road',
    phone: '900001',
    taxNumber: 'GST111',
  },
  {
    id: 'loc_2',
    name: 'Market Branch',
    code: 'LOC-02',
    type: 'boutique',
    address: 'Bazaar St',
    phone: '900002',
    taxNumber: 'GST222',
  },
];

const sampleSuppliers: Supplier[] = [
  {
    id: 'sup_1',
    name: 'Varanasi Looms <script>alert(1)</script>',
    companyName: 'Varanasi Silk House',
    contactPerson: 'Ramesh',
    phone: '9876500001',
    email: 'vns@example.com',
    city: 'Varanasi',
    address: 'Silk Market',
    category: 'Weaving Mill',
    paymentTermsDays: 30,
    totalPurchases: 50000,
    paidAmount: 32000,
    outstandingPayable: 18000,
  },
  {
    id: 'sup_2',
    name: 'Surat Cotton Corp',
    companyName: 'Surat Mills',
    contactPerson: 'Suresh',
    phone: '9876500002',
    email: 'surat@example.com',
    city: 'Surat',
    address: 'Textile Hub',
    category: 'Yarn Supplier',
    paymentTermsDays: 15,
    totalPurchases: 20000,
    paidAmount: 20000,
    outstandingPayable: 0,
  },
];

const sampleCustomers: Customer[] = [
  {
    id: 'cust_1',
    name: 'Asha Boutique',
    phone: '9911000001',
    email: 'asha@example.com',
    city: 'Bengaluru',
    loyaltyPoints: 120,
    loyaltyTier: 'Gold Silk',
    totalPurchases: 25000,
    outstandingBalance: 7500,
    creditLimit: 20000,
  },
  {
    id: 'cust_2',
    name: 'Meera Tailors',
    phone: '9911000002',
    email: 'meera@example.com',
    city: 'Chennai',
    loyaltyPoints: 40,
    loyaltyTier: 'Silver Loom',
    totalPurchases: 5000,
    outstandingBalance: 0,
    creditLimit: 5000,
  },
];

const sampleFabrics: FabricItem[] = [
  {
    id: 'fab_never',
    code: 'SLK-999',
    barcode: '890000000999',
    name: 'Royal Zari Brocade',
    category: 'Silk',
    weave: 'Brocade',
    color: 'Gold',
    colorHex: '#d4af37',
    widthInches: 44,
    gsm: 210,
    rollId: 'R-99',
    batchNumber: 'B-99',
    unit: 'meters',
    stockByLocation: { loc_1: 40, loc_2: 10 },
    costPrice: 500,
    retailPrice: 950,
    wholesalePrice: 780,
    minWholesaleQty: 10,
    minStockAlert: 10,
    taxRatePercent: 5,
    hsnCode: '5007',
    featuredImage: '',
    description: 'Zari silk',
    addedDate: '2026-07-01',
    supplierId: 'sup_1',
  },
  {
    id: 'fab_old_sale',
    code: 'CTN-102',
    barcode: '890000000102',
    name: 'Organic Combed Cotton',
    category: 'Cotton',
    weave: 'Plain',
    color: 'Ivory',
    colorHex: '#fffff0',
    widthInches: 58,
    gsm: 140,
    rollId: 'R-102',
    batchNumber: 'B-102',
    unit: 'meters',
    stockByLocation: { loc_1: 25, loc_2: 0 },
    costPrice: 120,
    retailPrice: 260,
    wholesalePrice: 200,
    minWholesaleQty: 20,
    minStockAlert: 15,
    taxRatePercent: 5,
    hsnCode: '5208',
    featuredImage: '',
    description: 'Combed cotton',
    addedDate: '2026-06-01',
    supplierId: 'sup_2',
  },
  {
    id: 'fab_active',
    code: 'LIN-303',
    barcode: '890000000303',
    name: 'Belgian Flax Linen',
    category: 'Linen',
    weave: 'Plain',
    color: 'Sky',
    colorHex: '#38bdf8',
    widthInches: 54,
    gsm: 165,
    rollId: 'R-303',
    batchNumber: 'B-303',
    unit: 'meters',
    stockByLocation: { loc_1: 4, loc_2: 20 },
    costPrice: 300,
    retailPrice: 600,
    wholesalePrice: 480,
    minWholesaleQty: 10,
    minStockAlert: 10,
    taxRatePercent: 12,
    hsnCode: '5309',
    featuredImage: '',
    description: 'Pure flax linen',
    addedDate: '2026-10-01',
    supplierId: 'sup_1',
  },
];

const sampleStaff: StaffUser[] = [
  {
    id: 'staff_a',
    name: 'Kiran Verma',
    username: 'kiran',
    role: 'cashier',
    pin: '1234',
    assignedLocationId: 'loc_1',
    active: true,
    createdAt: '2026-01-01',
  },
];

const sampleSales: SaleTransaction[] = [
  {
    id: 'sale_old',
    invoiceNumber: 'INV-2026-001',
    date: '2026-08-15T11:00:00Z',
    locationId: 'loc_1',
    customerId: 'cust_1',
    customerName: 'Asha Boutique',
    customerPhone: '9911000001',
    items: [
      {
        fabric: sampleFabrics[1],
        quantity: 10,
        unitPrice: 260,
        discountPercent: 0,
        taxRatePercent: 5,
      },
    ],
    subtotal: 2600,
    discountTotal: 0,
    taxTotal: 130,
    taxBreakdown: [{ taxRate: 5, taxableAmount: 2600, taxAmount: 130 }],
    loyaltyPointsUsed: 0,
    loyaltyDiscount: 0,
    loyaltyPointsEarned: 26,
    grandTotal: 2730,
    payments: { cash: 0, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 2730 },
    paymentStatus: 'credit',
    cashierId: 'staff_a',
    cashierName: 'Kiran Verma',
  },
  {
    id: 'sale_recent',
    invoiceNumber: 'INV-2026-099',
    date: '2026-11-12T15:30:00Z',
    locationId: 'loc_1',
    customerId: 'cust_2',
    customerName: 'Meera Tailors',
    customerPhone: '9911000002',
    items: [
      {
        fabric: sampleFabrics[2],
        quantity: 5,
        unitPrice: 600,
        discountPercent: 10,
        taxRatePercent: 12,
      },
    ],
    subtotal: 3000,
    discountTotal: 300,
    taxTotal: 324,
    taxBreakdown: [{ taxRate: 12, taxableAmount: 2700, taxAmount: 324 }],
    loyaltyPointsUsed: 0,
    loyaltyDiscount: 0,
    loyaltyPointsEarned: 30,
    grandTotal: 3024,
    payments: { cash: 1024, card: 2000, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
    paymentStatus: 'paid',
    cashierId: 'staff_a',
    cashierName: 'Kiran Verma',
  },
];

const sampleSupplierTxs: SupplierTransaction[] = [
  {
    id: 'stx_1',
    supplierId: 'sup_1',
    supplierName: 'Varanasi Looms',
    locationId: 'loc_1',
    date: '2026-07-01T09:00:00Z',
    type: 'purchase_bill',
    amount: 50000,
    referenceNumber: 'PO-100',
    notes: 'Silk bulk lot',
  },
];

const sampleCreditAccounts: CustomerCreditAccount[] = [
  {
    customerId: 'cust_1',
    customerName: 'Asha Boutique',
    customerPhone: '9911000001',
    totalCreditSales: 25000,
    totalPaymentsReceived: 17500,
    outstandingBalance: 7500,
    creditLimit: 20000,
    creditPeriodDays: 30,
    isBlocked: false,
    lastPaymentDate: '2026-10-01',
  },
];

const sampleCreditTxs: CustomerCreditTransaction[] = [
  {
    id: 'ctx_1',
    customerId: 'cust_1',
    date: '2026-08-15T11:00:00Z',
    type: 'sale_credit',
    amount: 7500,
    balanceAfter: 7500,
    invoiceNumber: 'INV-2026-001',
    handledBy: 'Kiran Verma',
  },
];

describe('Reporting & Analytics Engine', () => {
  it('computes Party Balances Statement with collect vs pay directions and filters', () => {
    const allRes = buildPartyBalancesStatement({
      suppliers: sampleSuppliers,
      supplierTransactions: sampleSupplierTxs,
      vendorReturns: [],
      customers: sampleCustomers,
      customerCreditAccounts: sampleCreditAccounts,
      customerCreditTxs: sampleCreditTxs,
      sales: sampleSales,
      nowRef,
    });

    expect(allRes.totalToCollect).toBe(7500);
    expect(allRes.totalToPay).toBe(18000);
    expect(allRes.netBalance).toBe(-10500);
    expect(allRes.receivableCount).toBe(1);
    expect(allRes.payableCount).toBe(1);

    const onlyPayRes = buildPartyBalancesStatement({
      suppliers: sampleSuppliers,
      supplierTransactions: sampleSupplierTxs,
      vendorReturns: [],
      customers: sampleCustomers,
      customerCreditAccounts: sampleCreditAccounts,
      customerCreditTxs: sampleCreditTxs,
      sales: sampleSales,
      direction: 'to_pay',
      nowRef,
    });
    expect(onlyPayRes.rows).toHaveLength(1);
    expect(onlyPayRes.rows[0].amountToPay).toBe(18000);

    const cityFiltered = buildPartyBalancesStatement({
      suppliers: sampleSuppliers,
      supplierTransactions: sampleSupplierTxs,
      vendorReturns: [],
      customers: sampleCustomers,
      customerCreditAccounts: sampleCreditAccounts,
      customerCreditTxs: sampleCreditTxs,
      sales: sampleSales,
      cityFilter: 'Bengaluru',
      nowRef,
    });
    expect(cityFiltered.rows).toHaveLength(1);
    expect(cityFiltered.rows[0].name).toBe('Asha Boutique');
  });

  it('distinguishes never-sold-from-arrival items from unsold-in-range items and handles returns', () => {
    const neverSold = buildInventoryAuditReport({
      fabrics: sampleFabrics,
      sales: sampleSales,
      returns: [],
      suppliers: sampleSuppliers,
      supplierTransactions: sampleSupplierTxs,
      stockMode: 'never_sold_from_arrival',
      datePreset: '7days',
      nowRef,
    });
    expect(neverSold.rows.map((r) => r.fabric.id)).toEqual(['fab_never']);
    expect(neverSold.rows[0].daysSinceArrival).toBeGreaterThan(100);

    const unsold30d = buildInventoryAuditReport({
      fabrics: sampleFabrics,
      sales: sampleSales,
      returns: [],
      suppliers: sampleSuppliers,
      supplierTransactions: sampleSupplierTxs,
      stockMode: 'unsold_in_range',
      datePreset: '30days',
      nowRef,
    });
    expect(unsold30d.rows.map((r) => r.fabric.id).sort()).toEqual(['fab_never', 'fab_old_sale']);

    const loc1Low = buildInventoryAuditReport({
      fabrics: sampleFabrics,
      sales: sampleSales,
      returns: [],
      suppliers: sampleSuppliers,
      supplierTransactions: sampleSupplierTxs,
      locationId: 'loc_1',
      stockMode: 'low_stock',
      nowRef,
    });
    expect(loc1Low.rows.map((r) => r.fabric.id)).toEqual(['fab_active']);

    const fullReturn: ReturnExchangeRecord[] = [
      {
        id: 'ret_1',
        returnNumber: 'RET-001',
        date: '2026-11-13T10:00:00Z',
        locationId: 'loc_1',
        type: 'cash_refund',
        originalSaleId: 'sale_recent',
        originalInvoiceNumber: 'INV-2026-099',
        customerName: 'Meera Tailors',
        customerPhone: '9911000002',
        returnedItems: [
          {
            fabricId: 'fab_active',
            fabricCode: 'LIN-303',
            fabricName: 'Belgian Flax Linen',
            quantity: 5,
            unitPrice: 540,
            refundAmount: 2700,
          },
        ],
        exchangeItems: [],
        totalRefundValue: 2700,
        differenceAmount: -2700,
        settlementMethod: 'cash',
        processedBy: 'Kiran Verma',
      },
    ];
    const afterFullReturn = buildInventoryAuditReport({
      fabrics: sampleFabrics,
      sales: sampleSales,
      returns: fullReturn,
      suppliers: sampleSuppliers,
      supplierTransactions: sampleSupplierTxs,
      stockMode: 'never_sold_from_arrival',
      nowRef,
    });
    expect(afterFullReturn.rows.map((r) => r.fabric.id).sort()).toEqual(['fab_active', 'fab_never']);
  });

  it('computes Vendor Sales & Staff Sales breakdowns accurately', () => {
    const vendors = buildVendorSalesBreakdown({
      suppliers: sampleSuppliers,
      fabrics: sampleFabrics,
      filteredSales: sampleSales,
      filteredReturns: [],
      filteredPurchases: sampleSupplierTxs,
    });

    const sup1 = vendors.find((v) => v.vendorId === 'sup_1');
    const sup2 = vendors.find((v) => v.vendorId === 'sup_2');
    expect(sup1?.netRevenue).toBe(2700);
    expect(sup1?.cogs).toBe(1500);
    expect(sup1?.grossProfit).toBe(1200);
    expect(sup1?.outstandingPayable).toBe(18000);
    expect(sup2?.netRevenue).toBe(2600);

    const staff = buildStaffSalesBreakdown({
      staffUsers: sampleStaff,
      locations: sampleLocations,
      fabrics: sampleFabrics,
      filteredSales: sampleSales,
      filteredReturns: [],
    });
    expect(staff).toHaveLength(1);
    expect(staff[0].billsCount).toBe(2);
    expect(staff[0].discountsGranted).toBe(300);
    expect(staff[0].cashCollected).toBe(1024);
    expect(staff[0].digitalAndCardCollected).toBe(2000);
    expect(staff[0].creditIssued).toBe(2730);
    expect(staff[0].netRevenue).toBe(5754);
  });

  it('generates XSS-safe printable HTML statements for all 5 document types', () => {
    const partyRes = buildPartyBalancesStatement({
      suppliers: sampleSuppliers,
      supplierTransactions: sampleSupplierTxs,
      vendorReturns: [],
      customers: sampleCustomers,
      customerCreditAccounts: sampleCreditAccounts,
      customerCreditTxs: sampleCreditTxs,
      sales: sampleSales,
      nowRef,
    });

    const partyHtml = generatePartyBalancesStatementHtml({
      rows: partyRes.rows,
      totalToCollect: partyRes.totalToCollect,
      totalToPay: partyRes.totalToPay,
      netBalance: partyRes.netBalance,
      settings: INITIAL_STORE_SETTINGS,
      filterSummary: 'All Parties',
    });
    expect(partyHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(partyHtml).not.toContain('<script>alert(1)</script>');
    expect(partyHtml).toContain('7500.00');
    expect(partyHtml).toContain('18000.00');

    const invRes = buildInventoryAuditReport({
      fabrics: sampleFabrics,
      sales: sampleSales,
      returns: [],
      suppliers: sampleSuppliers,
      supplierTransactions: sampleSupplierTxs,
      stockMode: 'never_sold_from_arrival',
      nowRef,
    });
    const invHtml = generateInventoryAuditStatementHtml({
      rows: invRes.rows,
      totalUnitsInStock: invRes.totalUnitsInStock,
      totalCostValue: invRes.totalCostValue,
      totalRetailValue: invRes.totalRetailValue,
      neverSoldCount: invRes.neverSoldCount,
      deadStockCostValue: invRes.deadStockCostValue,
      settings: INITIAL_STORE_SETTINGS,
      filterSummary: 'Zero Sales From Arrival',
      statementTitle: 'Dead Stock Statement',
      statementSubtitle: 'Audit',
    });
    expect(invHtml).toContain('Royal Zari Brocade');
    expect(invHtml).toContain('Zero Sales Since Arrival');

    const vendorHtml = generateVendorSalesStatementHtml({
      rows: buildVendorSalesBreakdown({
        suppliers: sampleSuppliers,
        fabrics: sampleFabrics,
        filteredSales: sampleSales,
        filteredReturns: [],
        filteredPurchases: sampleSupplierTxs,
      }),
      settings: INITIAL_STORE_SETTINGS,
      filterSummary: 'All Vendors',
    });
    expect(vendorHtml).toContain('Vendor &amp; Mill Sales Performance Statement');

    const staffHtml = generateStaffSalesStatementHtml({
      rows: buildStaffSalesBreakdown({
        staffUsers: sampleStaff,
        locations: sampleLocations,
        fabrics: sampleFabrics,
        filteredSales: sampleSales,
        filteredReturns: [],
      }),
      settings: INITIAL_STORE_SETTINGS,
      filterSummary: 'All Staff',
    });
    expect(staffHtml).toContain('Kiran Verma');

    const salesTaxHtml = generateSalesTaxStatementHtml({
      sales: sampleSales,
      totalRevenue: 5754,
      totalTax: 454,
      totalDiscounts: 300,
      totalMetersSold: 15,
      paymentTotals: { cash: 1024, card: 2000, credit: 2730 },
      taxSlabTotals: [{ rate: 5, taxable: 2600, tax: 130 }],
      settings: INITIAL_STORE_SETTINGS,
      filterSummary: 'All Time',
    });
    expect(salesTaxHtml).toContain('INV-2026-099');
    expect(salesTaxHtml).toContain('5% Tax Slab');
  });

  it('computes Peak Hours, Peak Days, Weekend vs Weekday split, and Web Visitor Timing', () => {
    const localSales: SaleTransaction[] = [
      {
        ...sampleSales[0],
        id: 'pk_1',
        date: '2026-11-12T10:15:00', // Thursday 10 AM (Morning)
        grandTotal: 1050,
        taxTotal: 50,
      },
      {
        ...sampleSales[1],
        id: 'pk_2',
        date: '2026-11-15T18:30:00', // Sunday 6 PM (Evening, Weekend)
        grandTotal: 3360,
        taxTotal: 360,
      },
      {
        ...sampleSales[1],
        id: 'pk_3',
        invoiceNumber: 'INV-2026-100',
        date: '2026-11-15T18:45:00', // Sunday 6 PM (Evening, Weekend)
        grandTotal: 2240,
        taxTotal: 240,
      },
    ];

    const webSessions: StorefrontVisitorSession[] = [
      {
        id: 'ws_1',
        visitorId: 'vis_1',
        isReturningVisitor: false,
        startedAt: '2026-11-15T20:15:00', // Sunday 8 PM
        lastActiveAt: '2026-11-15T20:20:00',
        durationSeconds: 300,
        deviceType: 'mobile',
        entryMode: 'landing_page',
        isStaffPreview: false,
        totalProductViews: 5,
        totalInquiries: 1,
        productViews: {
          fab_active: {
            fabricId: 'fab_active',
            fabricCode: 'LIN-303',
            fabricName: 'Belgian Flax Linen',
            category: 'Linen',
            views: 5,
            durationSeconds: 180,
            inquiries: 1,
            lastViewedAt: '2026-11-15T20:20:00',
          },
        },
        categoriesBrowsed: ['Linen'],
        searchQueries: ['kashmiri pashmina'],
        offersFilterUsed: true,
      },
      {
        id: 'ws_2',
        visitorId: 'vis_2',
        isReturningVisitor: true,
        startedAt: '2026-11-15T20:40:00', // Sunday 8 PM
        lastActiveAt: '2026-11-15T20:45:00',
        durationSeconds: 180,
        deviceType: 'mobile',
        entryMode: 'landing_page',
        isStaffPreview: false,
        totalProductViews: 3,
        totalInquiries: 0,
        productViews: {},
        categoriesBrowsed: ['Silk'],
        searchQueries: ['silk'],
        offersFilterUsed: false,
      },
      {
        id: 'ws_staff',
        visitorId: 'vis_staff',
        isReturningVisitor: false,
        startedAt: '2026-11-15T20:50:00',
        lastActiveAt: '2026-11-15T20:55:00',
        durationSeconds: 120,
        deviceType: 'desktop',
        entryMode: 'embedded_tab',
        isStaffPreview: true,
        totalProductViews: 10,
        totalInquiries: 0,
        productViews: {},
        categoriesBrowsed: [],
        searchQueries: [],
        offersFilterUsed: false,
      },
    ];

    const scope = filterStorefrontSessions({
      sessions: webSessions,
      datePreset: 'all',
      deviceType: 'mobile',
      includeStaffPreviews: false,
    });
    expect(scope.filteredSessions).toHaveLength(2);
    expect(scope.staffPreviewExcludedCount).toBe(1);

    const peak = buildPeakTimeAnalytics({
      filteredSales: localSales,
      filteredReturns: [],
      filteredWebSessions: scope.filteredSessions,
      fabrics: sampleFabrics,
    });

    expect(peak.peakSalesHour?.hour).toBe(18);
    expect(peak.peakSalesHour?.bills).toBe(2);
    expect(peak.peakSalesHour?.netRevenue).toBe(5000);
    expect(peak.quietestActiveSalesHour?.hour).toBe(10);
    expect(peak.peakSalesDay?.dayName).toBe('Sunday');
    expect(peak.slowestActiveSalesDay?.dayName).toBe('Thursday');
    expect(peak.weekendVsWeekday.weekendRevenue).toBe(5000);
    expect(peak.weekendVsWeekday.weekdayRevenue).toBe(1000);
    expect(peak.peakWebHour?.hour).toBe(20);
    expect(peak.peakWebDay?.dayName).toBe('Sunday');

    const webReport = aggregateWebsiteAnalytics({
      sessions: scope.filteredSessions,
      fabrics: sampleFabrics,
      range: 'all',
      includeStaffPreviews: true,
    });
    expect(webReport.unmatchedSearchTermsCount).toBe(1);

    const peakHtml = generatePeakTimeAnalyticsStatementHtml({
      peakReport: peak,
      settings: INITIAL_STORE_SETTINGS,
      filterSummary: 'All Time',
    });
    expect(peakHtml).toContain('6 PM');
    expect(peakHtml).toContain('Sunday');

    const webHtml = generateWebVisitorsAnalyticsStatementHtml({
      report: webReport,
      peakWebHourLabel: peak.peakWebHour?.label || 'N/A',
      peakWebDayLabel: peak.peakWebDay?.dayName || 'N/A',
      settings: INITIAL_STORE_SETTINGS,
      filterSummary: 'Mobile Only',
    });
    expect(webHtml).toContain('kashmiri pashmina');
    expect(webHtml).toContain('Zero-Match Gap');
  });

  it('aggregates Operations Pulse across Wholesale, Tailoring, Cheques, Shifts, Remnants, Chats & Returns', () => {
    const wholesale: WholesaleOrder[] = [
      {
        id: 'wo_1',
        orderNumber: 'WO-001',
        buyerName: 'Raj',
        companyName: 'Raj Silks',
        phone: '9000011111',
        email: 'raj@example.com',
        destinationCity: 'Jaipur',
        orderDate: '2026-11-10',
        deliveryDueDate: '2026-11-20',
        status: 'cutting_packing',
        items: [{ fabricId: 'fab_1', fabricName: 'Silk', fabricCode: 'S1', metersOrRolls: 50, unitPrice: 400, total: 20000 }],
        subtotal: 20000,
        taxAmount: 1000,
        shippingCharges: 0,
        totalAmount: 21000,
        paidAmount: 10000,
        paymentStatus: 'partially_paid',
      },
    ];
    const tailoring: TailoringOrder[] = [
      {
        id: 'tl_1',
        orderNumber: 'TLR-101',
        customerId: 'cust_1',
        customerName: 'Asha Boutique',
        customerPhone: '9911000001',
        garmentType: 'Blouse',
        fabricProvidedByCustomer: false,
        bookingDate: '2026-11-05',
        deliveryDate: '2026-11-12', // overdue vs 2026-11-17
        measurements: {},
        stitchingCharge: 800,
        materialCharge: 400,
        totalAmount: 1200,
        advancePaid: 500,
        balanceDue: 700,
        status: 'stitching',
        locationId: 'loc_1',
        takenBy: 'Kiran Verma',
      },
    ];
    const cheques: ChequeRecord[] = [
      {
        id: 'chq_1',
        chequeNumber: 'CHQ-991',
        bankName: 'HDFC',
        type: 'received',
        partyName: 'Asha Boutique',
        amount: 5000,
        issueDate: '2026-11-08',
        dueDate: '2026-11-16',
        status: 'bounced',
        locationId: 'loc_1',
      },
    ];
    const handExchanges: HandExchange[] = [
      {
        id: 'he_1',
        date: '2026-11-11',
        locationId: 'loc_1',
        partyName: 'Master Weaver',
        partyPhone: '9000012345',
        direction: 'given',
        amount: 3000,
        settledAmount: 1000,
        status: 'partially_settled',
        purpose: 'Yarn advance',
        expectedReturnDate: '2026-11-25',
      },
    ];
    const shifts: PosShift[] = [
      {
        id: 'sh_1',
        shiftNumber: 'SH-01',
        operatorId: 'staff_a',
        operatorName: 'Kiran Verma',
        locationId: 'loc_1',
        startTime: '2026-11-15T09:00:00Z',
        endTime: '2026-11-15T20:00:00Z',
        status: 'closed',
        openingFloat: 1000,
        cashSales: 4000,
        cashRefunds: 0,
        cashExpenses: 0,
        expectedCashAtClose: 5000,
        actualCashAtClose: 4900,
        cashDiscrepancy: -100,
        totalBillsProcessed: 5,
      },
    ];
    const alerts: FloatDiscrepancyAlert[] = [];
    const stns: StockTransferNote[] = [
      {
        id: 'stn_1',
        stnNumber: 'STN-01',
        fromLocationId: 'loc_1',
        toLocationId: 'loc_2',
        dispatchDate: '2026-11-12',
        items: [],
        totalMeters: 35,
        status: 'on_the_way',
      },
    ];
    const remnants: FabricRemnant[] = [
      {
        id: 'rem_1',
        originalFabricId: 'fab_active',
        fabricName: 'Belgian Flax Linen',
        fabricCode: 'LIN-303',
        lengthMeters: 1.5,
        originalRetailPricePerMeter: 600,
        discountPercent: 30,
        totalDiscountedPrice: 630,
        barcode: 'REM-1',
        status: 'sold',
        locationId: 'loc_1',
        createdAt: '2026-11-14',
      },
    ];
    const chats: BranchChatInquiry[] = [
      {
        id: 'ch_1',
        sessionToken: 'tok_1',
        customerName: 'Guest',
        locationId: 'loc_1',
        locationName: 'Main Flagship',
        status: 'cashier_replied',
        hasCashierReplied: true,
        createdAt: '2026-11-15T10:00:00Z',
        expiresAt: '2026-11-16T10:00:00Z',
        lastActivityAt: '2026-11-15T10:05:00Z',
        messages: [],
        unreadByCashierCount: 0,
        unreadByCustomerCount: 1,
      },
    ];
    const returnsList: ReturnExchangeRecord[] = [
      {
        id: 'ret_ex',
        returnNumber: 'RET-EX-1',
        originalInvoiceNumber: 'INV-2026-099',
        date: '2026-11-14T11:00:00Z',
        locationId: 'loc_1',
        customerName: 'Meera Tailors',
        type: 'exchange',
        returnedItems: [],
        totalRefundValue: 600,
        exchangeItems: [],
        exchangeItemsTotal: 800,
        differenceAmount: 200,
        settlementMethod: 'upi',
        notes: 'Shade swap',
        processedBy: 'Kiran Verma',
      },
    ];

    const pulse = buildOperationalPulseSummary({
      wholesaleOrders: wholesale,
      tailoringOrders: tailoring,
      cheques,
      handExchanges,
      shifts,
      floatDiscrepancyAlerts: alerts,
      stockTransfers: [],
      stockTransferNotes: stns,
      fabricRemnants: remnants,
      branchChats: chats,
      filteredReturns: returnsList,
      datePreset: 'all',
      locationId: 'loc_1',
      nowRef,
    });

    expect(pulse.wholesale.outstandingBalance).toBe(11000);
    expect(pulse.tailoring.overdueCount).toBe(1);
    expect(pulse.tailoring.balanceDue).toBe(700);
    expect(pulse.cheques.bouncedCount).toBe(1);
    expect(pulse.handExchanges.givenPendingBalance).toBe(2000);
    expect(pulse.shifts.totalCashDiscrepancy).toBe(-100);
    expect(pulse.transfers.inTransitCount).toBe(1);
    expect(pulse.remnants.soldRecoveredValue).toBe(630);
    expect(pulse.chats.responseRatePercent).toBe(100);
    expect(pulse.returnsSummary.exchangeConversionPercent).toBe(100);

    const opsHtml = generateOperationsPulseStatementHtml({
      pulse,
      settings: INITIAL_STORE_SETTINGS,
      filterSummary: 'Main Flagship',
    });
    expect(opsHtml).toContain('Wholesale B2B Orders');
    expect(opsHtml).toContain('Custom Tailoring');
  });
});

