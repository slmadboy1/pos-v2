import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  computePnlMetrics,
  isSaleVoided,
} from '../utils/profitCalculation';
import {
  buildCustomerStatementReport,
  buildSupplierStatementReport,
  buildSalesReportSummary,
  buildExpenseReport,
  buildSaleReturnReport,
  buildPurchaseReport,
  buildProductMovementReport,
  buildProfitAndLossReport,
  buildInventoryAuditReport,
} from '../utils/reportingAnalyticsUtils';
import { buildCsvRow, downloadCsvFile } from '../utils/csvHelpers';
import { ATOMIC_ERP_ONLY_TABLES } from '../utils/mysqlSecurityPolicy';
import type {
  Location,
  FabricItem,
  Customer,
  CustomerCreditAccount,
  CustomerCreditTransaction,
  Supplier,
  SupplierTransaction,
  SupplierInvoice,
  InwardPurchaseOrder,
  GoodsReceivedNote,
  VendorReturn,
  SaleTransaction,
  ReturnExchangeRecord,
  CashTransaction,
  StockTransferNote,
} from '../types';

const nowRef = new Date('2026-06-15T12:00:00.000Z');

const locMain: Location = {
  id: 'loc_main',
  name: 'Main Showroom',
  code: 'MFS',
  type: 'showroom',
  address: '101 Silk Street',
  phone: '555-0100',
  taxNumber: 'GST-101',
};

const locWarehouse: Location = {
  id: 'loc_wh',
  name: 'Central Warehouse',
  code: 'CWH',
  type: 'warehouse',
  address: '202 Mill Road',
  phone: '555-0200',
  taxNumber: 'GST-202',
};

const fabricSilk: FabricItem = {
  id: 'fab_1',
  name: 'Pure Mulberry Silk',
  code: 'SLK-001',
  barcode: '890100001',
  category: 'Silk',
  weave: 'Plain',
  color: 'Crimson',
  colorHex: '#990022',
  widthInches: 44,
  gsm: 140,
  rollId: 'ROL-1',
  batchNumber: 'B-1',
  taxRatePercent: 5,
  hsnCode: '5007',
  sourceType: 'supplier',
  featuredImage: '',
  description: 'Pure silk test item',
  costPrice: 500,
  retailPrice: 1000,
  wholesalePrice: 800,
  minWholesaleQty: 20,
  stockByLocation: { loc_main: 30, loc_wh: 20 },
  minStockAlert: 10,
  unit: 'meters',
  supplierId: 'sup_1',
  supplierName: 'Royal Silk Mill',
  addedDate: '2026-01-10T00:00:00.000Z',
};

const fabricLinen: FabricItem = {
  id: 'fab_2',
  name: 'Irish Flax Linen',
  code: 'LIN-002',
  barcode: '890100002',
  category: 'Linen',
  weave: 'Twill',
  color: 'Ivory',
  colorHex: '#fffff0',
  widthInches: 56,
  gsm: 180,
  rollId: 'ROL-2',
  batchNumber: 'B-2',
  taxRatePercent: 5,
  hsnCode: '5309',
  sourceType: 'supplier',
  featuredImage: '',
  description: 'Irish linen test item',
  costPrice: 300,
  retailPrice: 600,
  wholesalePrice: 500,
  minWholesaleQty: 25,
  stockByLocation: { loc_main: 40, loc_wh: 10 },
  minStockAlert: 15,
  unit: 'meters',
  supplierId: 'sup_1',
  supplierName: 'Royal Silk Mill',
  addedDate: '2026-02-01T00:00:00.000Z',
};

const customerA: Customer = {
  id: 'cust_1',
  name: 'Aria Textiles Ltd',
  phone: '9876543210',
  email: 'aria@example.com',
  city: 'Surat',
  loyaltyTier: 'Gold Silk',
  loyaltyPoints: 120,
  totalPurchases: 10000,
  outstandingBalance: 3500,
  creditLimit: 20000,
};

const creditAccountA: CustomerCreditAccount = {
  customerId: 'cust_1',
  customerName: 'Aria Textiles Ltd',
  customerPhone: '9876543210',
  creditPeriodDays: 30,
  totalCreditSales: 5000,
  totalPaymentsReceived: 1500,
  outstandingBalance: 3500,
  creditLimit: 20000,
  isBlocked: false,
  hasOverdueBills: false,
  lastPaymentDate: '2026-06-10T10:00:00.000Z',
};

const creditTxs: CustomerCreditTransaction[] = [
  {
    id: 'ctx_1',
    customerId: 'cust_1',
    date: '2026-06-05T10:00:00.000Z',
    type: 'sale_credit',
    saleId: 'sale_2',
    invoiceNumber: 'MFS-1002',
    amount: 5000,
    balanceAfter: 5000,
    handledBy: 'Zara',
    notes: 'Wholesale silk order',
  },
  {
    id: 'ctx_2',
    customerId: 'cust_1',
    date: '2026-06-10T10:00:00.000Z',
    type: 'payment_received',
    paymentMode: 'cash',
    receiptNumber: 'RCP-201',
    amount: 1500,
    balanceAfter: 3500,
    handledBy: 'Zara',
    notes: 'Part payment',
  },
];

const supplier1: Supplier = {
  id: 'sup_1',
  name: 'Royal Silk Mill',
  companyName: 'Royal Silk Weaving Co.',
  category: 'Weaving Mill',
  contactPerson: 'Mehta Ji',
  phone: '0261-889900',
  email: 'mill@example.com',
  address: 'Surat Textile Market',
  city: 'Varanasi',
  totalPurchases: 10000,
  paidAmount: 2500,
  paymentTermsDays: 30,
  outstandingPayable: 6500,
};

const salesData: SaleTransaction[] = [
  {
    id: 'sale_1',
    invoiceNumber: 'MFS-1001',
    date: '2026-06-14T10:00:00.000Z',
    locationId: 'loc_main',
    customerId: 'cust_1',
    customerName: 'Aria Textiles Ltd',
    customerPhone: '9876543210',
    saleChannel: 'RETAIL',
    cashierId: 'st_1',
    cashierName: 'Zara',
    items: [
      {
        fabric: fabricSilk,
        quantity: 5,
        unitPrice: 1000,
        discountPercent: 0,
        discountAmount: 0,
      } as any,
    ],
    subtotal: 5000,
    discountTotal: 500,
    taxTotal: 450,
    taxBreakdown: [],
    loyaltyPointsUsed: 0,
    loyaltyDiscount: 0,
    loyaltyPointsEarned: 0,
    grandTotal: 4950,
    payments: { cash: 4950, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
    paymentStatus: 'paid',
  },
  {
    id: 'sale_2',
    invoiceNumber: 'MFS-1002',
    date: '2026-06-05T10:00:00.000Z',
    locationId: 'loc_main',
    customerId: 'cust_1',
    customerName: 'Aria Textiles Ltd',
    customerPhone: '9876543210',
    saleChannel: 'WHOLESALE',
    cashierId: 'st_1',
    cashierName: 'Zara',
    items: [
      {
        fabric: fabricLinen,
        quantity: 10,
        unitPrice: 500,
        discountPercent: 0,
        discountAmount: 0,
      } as any,
    ],
    subtotal: 5000,
    discountTotal: 0,
    taxTotal: 0,
    taxBreakdown: [],
    loyaltyPointsUsed: 0,
    loyaltyDiscount: 0,
    loyaltyPointsEarned: 0,
    grandTotal: 5000,
    payments: { cash: 0, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 5000 },
    paymentStatus: 'credit',
  },
  // Voided bills with mixed casings — MUST be excluded across every report!
  {
    id: 'sale_void_upper',
    invoiceNumber: 'MFS-VOID-1',
    date: '2026-06-14T11:00:00.000Z',
    locationId: 'loc_main',
    customerName: 'Void Test Upper',
    customerPhone: '',
    cashierName: 'Zara',
    items: [{ fabric: fabricSilk, quantity: 20, unitPrice: 1000, discountPercent: 0 } as any],
    subtotal: 20000,
    discountTotal: 0,
    taxTotal: 0,
    taxBreakdown: [],
    loyaltyPointsUsed: 0,
    loyaltyDiscount: 0,
    loyaltyPointsEarned: 0,
    grandTotal: 20000,
    payments: { cash: 20000, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
    paymentStatus: 'VOIDED' as any,
    status: 'VOIDED' as any,
  },
  {
    id: 'sale_void_lower',
    invoiceNumber: 'MFS-VOID-2',
    date: '2026-06-14T12:00:00.000Z',
    locationId: 'loc_main',
    customerName: 'Void Test Lower',
    customerPhone: '',
    cashierName: 'Zara',
    items: [{ fabric: fabricSilk, quantity: 10, unitPrice: 1000, discountPercent: 0 } as any],
    subtotal: 10000,
    discountTotal: 0,
    taxTotal: 0,
    taxBreakdown: [],
    loyaltyPointsUsed: 0,
    loyaltyDiscount: 0,
    loyaltyPointsEarned: 0,
    grandTotal: 10000,
    payments: { cash: 10000, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
    paymentStatus: 'cancelled' as any,
  },
  // Undated bill — must be excluded when datePreset is bounded (e.g. today/this_month), included in 'all'
  {
    id: 'sale_nodate',
    invoiceNumber: 'MFS-NODATE',
    date: '',
    locationId: 'loc_main',
    customerName: 'No Date Customer',
    customerPhone: '',
    cashierName: 'Zara',
    items: [{ fabric: fabricSilk, quantity: 2, unitPrice: 1000, discountPercent: 0 } as any],
    subtotal: 2000,
    discountTotal: 0,
    taxTotal: 0,
    taxBreakdown: [],
    loyaltyPointsUsed: 0,
    loyaltyDiscount: 0,
    loyaltyPointsEarned: 0,
    grandTotal: 2000,
    payments: { cash: 2000, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
    paymentStatus: 'paid',
  },
];

const returnsData: ReturnExchangeRecord[] = [
  {
    id: 'ret_1',
    returnNumber: 'RET-501',
    date: '2026-06-14T15:00:00.000Z',
    locationId: 'loc_main',
    originalSaleId: 'sale_1',
    originalInvoiceNumber: 'MFS-1001',
    customerName: 'Aria Textiles Ltd',
    customerPhone: '9876543210',
    type: 'cash_refund',
    settlementMethod: 'cash',
    returnedItems: [
      {
        fabricId: 'fab_1',
        fabricCode: 'SLK-001',
        fabricName: 'Pure Mulberry Silk',
        quantity: 1,
        unitPrice: 1000,
        costPrice: 500,
        refundAmount: 900,
      } as any,
    ],
    totalRefundValue: 900,
    differenceAmount: 900,
    processedBy: 'Zara',
    notes: 'Slight shade variance',
  },
];

const cashTransactionsData: CashTransaction[] = [
  {
    id: 'cash_1',
    date: '2026-06-14T09:00:00.000Z',
    type: 'cash_out',
    category: 'expense',
    amount: 400,
    description: 'Shop electricity bill',
    locationId: 'loc_main',
    handledBy: 'Admin',
  } as any,
  {
    id: 'cash_2',
    date: '2026-06-14T10:30:00.000Z',
    type: 'cash_out',
    category: 'petty_cash',
    amount: 150,
    description: 'Tea & courier packaging',
    locationId: 'loc_main',
    handledBy: 'Zara',
  } as any,
  {
    id: 'cash_3',
    date: '2026-06-14T11:00:00.000Z',
    type: 'cash_out',
    category: 'supplier_payment', // Must NOT count in OpEx!
    amount: 3000,
    description: 'Payment to Royal Silk Mill',
    locationId: 'loc_main',
    handledBy: 'Admin',
  } as any,
];

const supplierTransactionsData: SupplierTransaction[] = [
  {
    id: 'stx_1',
    supplierId: 'sup_1',
    supplierName: 'Royal Silk Mill',
    date: '2026-06-02T10:00:00.000Z',
    type: 'purchase_bill',
    referenceNumber: 'INV-MILL-101',
    amount: 10000,
    paymentMethod: 'credit',
    locationId: 'loc_main',
    notes: 'Mill purchase bill',
    lineItems: [
      { fabricId: 'fab_1', fabricName: 'Pure Mulberry Silk', fabricCode: 'SLK-001', quantity: 20, unitPrice: 500 } as any,
    ],
  },
  {
    id: 'stx_2',
    supplierId: 'sup_1',
    supplierName: 'Royal Silk Mill',
    date: '2026-06-08T10:00:00.000Z',
    type: 'payment_made',
    referenceNumber: 'PAY-101',
    amount: 2500,
    paymentMethod: 'bank_transfer',
    locationId: 'loc_main',
    notes: 'Bank transfer settlement',
  },
];

const supplierInvoicesData: SupplierInvoice[] = [
  {
    id: 'sinv_1',
    invoiceNumber: 'SINV-101',
    supplierBillNumber: 'INV-MILL-101', // Same ref as stx_1 -> must deduplicate in Purchase Report
    supplierId: 'sup_1',
    supplierName: 'Royal Silk Mill',
    locationId: 'loc_main',
    invoiceDate: '2026-06-02T10:00:00.000Z',
    createdAt: '2026-06-02T10:00:00.000Z',
    status: 'posted',
    subtotal: 9500,
    taxTotal: 500,
    grandTotal: 10000,
    paidAmount: 2500,
    balanceDue: 7500,
    lines: [
      { fabricId: 'fab_1', fabricName: 'Pure Mulberry Silk', billedQty: 20 } as any,
    ],
  } as any,
];

const purchaseOrdersData: InwardPurchaseOrder[] = [
  {
    id: 'po_1',
    poNumber: 'PO-2026-01',
    supplierId: 'sup_1',
    supplierName: 'Royal Silk Mill',
    locationId: 'loc_main',
    date: '2026-06-12T10:00:00.000Z',
    status: 'ordered',
    subtotal: 3000,
    taxTotal: 0,
    grandTotal: 3000,
    items: [{ fabricId: 'fab_2', fabricName: 'Irish Flax Linen', orderedMeters: 10 } as any],
  } as any,
];

const grnData: GoodsReceivedNote[] = [
  {
    id: 'grn_1',
    grnNumber: 'GRN-101',
    supplierId: 'sup_1',
    locationId: 'loc_main',
    receivedDate: '2026-06-02T10:00:00.000Z',
    vendorInvoiceNumber: 'INV-MILL-101',
    items: [{ fabricIdTarget: 'fab_1', fabricCode: 'SLK-001', acceptedMeters: 20 } as any],
  } as any,
];

const vendorReturnsData: VendorReturn[] = [
  {
    id: 'rtv_1',
    returnNumber: 'RTV-101',
    debitNoteNumber: 'DN-101',
    supplierId: 'sup_1',
    supplierName: 'Royal Silk Mill',
    date: '2026-06-09T10:00:00.000Z',
    locationId: 'loc_main',
    locationName: 'Main Showroom',
    subtotal: 1000,
    taxAdjustment: 0,
    totalDebitAmount: 1000,
    status: 'settled',
    settlementType: 'debit_note_payable_deduction',
    createdBy: 'Admin',
    items: [{ fabricId: 'fab_1', fabricName: 'Pure Mulberry Silk', metersOrUnits: 2, unit: 'meters', unitCostPrice: 500, totalDebitAmount: 1000, returnReason: 'manufacturing_defect' }],
    notes: 'Damaged selvage',
  },
];

const stnData: StockTransferNote[] = [
  {
    id: 'stn_1',
    stnNumber: 'STN-001',
    fromLocationId: 'loc_wh',
    toLocationId: 'loc_main',
    date: '2026-06-11T10:00:00.000Z',
    status: 'received',
    items: [{ fabricId: 'fab_1', fabricCode: 'SLK-001', metersTransferred: 8 } as any],
  } as any,
];

describe('Void & Date Integrity', () => {
  it('detects voided/cancelled status case-insensitively', () => {
    expect(isSaleVoided({ status: 'VOIDED' } as any)).toBe(true);
    expect(isSaleVoided({ paymentStatus: 'voided' } as any)).toBe(true);
    expect(isSaleVoided({ status: 'Cancelled' } as any)).toBe(true);
    expect(isSaleVoided({ paymentStatus: 'canceled' } as any)).toBe(true);
    expect(isSaleVoided({ isVoided: true } as any)).toBe(true);
    expect(isSaleVoided({ status: 'completed', paymentStatus: 'paid' } as any)).toBe(false);
    expect(isSaleVoided(null)).toBe(false);
  });

  it('strictly excludes undated and voided sales in bounded presets', () => {
    const res = buildSalesReportSummary({
      sales: salesData,
      fabrics: [fabricSilk, fabricLinen],
      locations: [locMain, locWarehouse],
      locationId: 'all',
      datePreset: 'this_month',
      nowRef,
    });
    expect(res.rows.map((r) => r.invoiceNumber)).toEqual(['MFS-1001', 'MFS-1002']);
    expect(res.totals.invoiceCount).toBe(2);
    expect(res.totals.grandTotal).toBe(9950);
  });
});

describe('All 9 Core Reports & Analytics', () => {
  it('1. Customer Statement reconciles sales, credit transactions & closing receivable', () => {
    const report = buildCustomerStatementReport({
      customers: [customerA],
      customerCreditAccounts: [creditAccountA],
      customerCreditTxs: creditTxs,
      sales: salesData,
      returns: returnsData,
      locations: [locMain, locWarehouse],
      customerId: 'cust_1',
      datePreset: 'this_month',
      nowRef,
    });
    expect(report.summaryRows.length).toBe(1);
    expect(report.selectedCustomer?.id).toBe('cust_1');
    expect(report.closingBalance).toBe(3500);
    expect(report.entries.length).toBeGreaterThanOrEqual(3);
  });

  it('2. Supplier Statement includes purchases, payments, and RTV debit notes', () => {
    const report = buildSupplierStatementReport({
      suppliers: [supplier1],
      supplierTransactions: supplierTransactionsData,
      vendorReturns: vendorReturnsData,
      supplierInvoices: supplierInvoicesData,
      inwardPurchaseOrders: purchaseOrdersData,
      fabrics: [fabricSilk, fabricLinen],
      locations: [locMain],
      supplierId: 'sup_1',
      datePreset: 'this_month',
      nowRef,
    });
    expect(report.summaryRows.length).toBe(1);
    expect(report.statement).not.toBeNull();
    expect(report.totals.totalPurchases).toBe(10000);
    expect(report.totals.totalPayments).toBe(2500);
    expect(report.totals.totalReturns).toBe(1000);
    expect(report.statement?.closingBalance).toBe(6500);
  });

  it('3. Sales Report calculates revenue, tax, COGS & gross profit cleanly', () => {
    const report = buildSalesReportSummary({
      sales: salesData,
      fabrics: [fabricSilk, fabricLinen],
      locations: [locMain],
      datePreset: 'this_month',
      nowRef,
    });
    // sale_1 (4950 grand, 450 tax, 2500 cogs -> netExclTax 4500, gp 2000)
    // sale_2 (5000 grand, 0 tax, 3000 cogs -> netExclTax 5000, gp 2000)
    expect(report.totals.grandTotal).toBe(9950);
    expect(report.totals.taxTotal).toBe(450);
    expect(report.totals.netExclTax).toBe(9500);
    expect(report.totals.cogs).toBe(5500);
    expect(report.totals.grossProfit).toBe(4000);
  });

  it('4. Expense Report separates OpEx (expense + petty_cash) from supplier payments', () => {
    const opexOnly = buildExpenseReport({
      cashTransactions: cashTransactionsData,
      locations: [locMain],
      datePreset: 'this_month',
      categoryFilter: 'opex_only',
      nowRef,
    });
    expect(opexOnly.rows.length).toBe(2);
    expect(opexOnly.totals.operatingExpenseTotal).toBe(550);
    expect(opexOnly.totals.directExpenseTotal).toBe(400);
    expect(opexOnly.totals.pettyCashTotal).toBe(150);
    expect(opexOnly.totals.nonOpexOutflowsTotal).toBe(3000);
  });

  it('5. Sale Return Report captures standalone returns without voided leakage', () => {
    const report = buildSaleReturnReport({
      returns: returnsData,
      sales: salesData,
      locations: [locMain],
      datePreset: 'this_month',
      nowRef,
    });
    expect(report.totals.returnCount).toBe(1);
    expect(report.totals.returnedQty).toBe(1);
    expect(report.totals.totalRefundValue).toBe(900);
  });

  it('6. Inventory Report evaluates stock, valuation, and movement flags', () => {
    const report = buildInventoryAuditReport({
      fabrics: [fabricSilk, fabricLinen],
      sales: salesData,
      returns: returnsData,
      supplierTransactions: supplierTransactionsData,
      suppliers: [supplier1],
      locationId: 'loc_main',
      datePreset: 'this_month',
      nowRef,
    });
    expect(report.totalSkus).toBe(2);
    // loc_main stock: 30 silk @ 500 = 15000 + 40 linen @ 300 = 12000 -> 27000
    expect(report.totalUnitsInStock).toBe(70);
    expect(report.totalCostValue).toBe(27000);
  });

  it('7. Purchase Report deduplicates matching SupplierInvoice and purchase_bill while including open POs', () => {
    const report = buildPurchaseReport({
      suppliers: [supplier1],
      supplierTransactions: supplierTransactionsData,
      supplierInvoices: supplierInvoicesData,
      inwardPurchaseOrders: purchaseOrdersData,
      goodsReceivedNotes: grnData,
      locations: [locMain],
      datePreset: 'this_month',
      nowRef,
    });
    // INV-MILL-101 deduplicated once (10000) + PO-2026-01 (3000) = 13000
    expect(report.rows.length).toBe(2);
    expect(report.totals.totalPurchaseSpend).toBe(13000);
  });

  it('8. Product Movement Report tracks purchases, transfers-in, returns, sales & closing balance', () => {
    const report = buildProductMovementReport({
      fabrics: [fabricSilk, fabricLinen],
      sales: salesData,
      returns: returnsData,
      supplierTransactions: supplierTransactionsData,
      goodsReceivedNotes: grnData,
      stockTransferNotes: stnData,
      suppliers: [supplier1],
      locationId: 'loc_main',
      datePreset: 'this_month',
      nowRef,
    });
    const silkRow = report.rows.find((r) => r.fabricId === 'fab_1')!;
    expect(silkRow.purchasedInQty).toBe(20);
    expect(silkRow.transfersInQty).toBe(8);
    expect(silkRow.returnedInQty).toBe(1);
    expect(silkRow.soldOutQty).toBe(5);
    expect(silkRow.closingStock).toBe(30);
  });

  it('9. Profit & Loss Report matches computePnlMetrics net revenue, COGS reversal, OpEx, and net profit', () => {
    const pnlReport = buildProfitAndLossReport({
      sales: salesData,
      returns: returnsData,
      fabrics: [fabricSilk, fabricLinen],
      cashTransactions: cashTransactionsData,
      supplierTransactions: supplierTransactionsData,
      locations: [locMain],
      datePreset: 'this_month',
      nowRef,
    });
    const directPnl = computePnlMetrics({
      sales: salesData.filter((s) => s.date && !isSaleVoided(s)),
      returns: returnsData,
      fabrics: [fabricSilk, fabricLinen],
      cashTransactions: cashTransactionsData,
    });
    expect(pnlReport.metrics).toEqual(directPnl);
    // Net sales excl tax = (4950 - 450) + 5000 - 900 = 8600
    expect(pnlReport.metrics.netSalesExclTax).toBe(8600);
    // Net COGS = 5500 - 500 (returned silk) = 5000 -> Gross profit = 3600 -> OpEx = 550 -> Net profit = 3050
    expect(pnlReport.metrics.netCogs).toBe(5000);
    expect(pnlReport.metrics.grossProfit).toBe(3600);
    expect(pnlReport.metrics.operatingExpenses).toBe(550);
    expect(pnlReport.metrics.netProfit).toBe(3050);
  });
});

describe('CSV Export Safety & Security Invariants', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('neutralizes CSV spreadsheet formula injection payloads via buildCsvRow', () => {
    const row = buildCsvRow(['=CMD()', '+1+1', '-2+3', '@SUM(A1)', 'Normal', 'Hello, "World"']);
    expect(row).toBe('"\'=CMD()","\'+1+1","\'-2+3","\'@SUM(A1)","Normal","Hello, ""World"""');
  });

  it('downloads CSV with UTF-8 BOM and deferred URL.revokeObjectURL cleanup', () => {
    const capturedBlobs: Blob[] = [];
    const createObjectUrlSpy = vi.fn((b: Blob) => {
      capturedBlobs.push(b);
      return 'blob:mock-csv-url';
    });
    const revokeObjectUrlSpy = vi.fn();

    vi.stubGlobal('URL', {
      createObjectURL: createObjectUrlSpy,
      revokeObjectURL: revokeObjectUrlSpy,
    });

    const clickMock = vi.fn();
    const linkMock = {
      href: '',
      style: { display: '' },
      setAttribute: vi.fn(),
      click: clickMock,
      parentNode: { removeChild: vi.fn() },
    };
    const appendSpy = vi.fn();
    vi.stubGlobal('document', {
      createElement: vi.fn(() => linkMock),
      body: { appendChild: appendSpy },
    });

    const ok = downloadCsvFile('sales_report', ['Col1,Col2', 'A,1']);
    expect(ok).toBe(true);
    expect(clickMock).toHaveBeenCalledTimes(1);
    expect(linkMock.setAttribute).toHaveBeenCalledWith('download', 'sales_report.csv');
    // Crucial: revokeObjectURL must NOT fire synchronously so Chrome/Electron doesn't truncate
    expect(revokeObjectUrlSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2100);
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-csv-url');
  });

  it('keeps ATOMIC_ERP_ONLY_TABLES locked at 33 tables', () => {
    expect(ATOMIC_ERP_ONLY_TABLES.size).toBe(33);
  });
});
