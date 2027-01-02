import { describe, it, expect } from 'vitest';
import {
  computeBarcodeArrivalAndReturnStats,
  validateManualReturnEligibility,
  detectBelowCostCartLines,
  detectBelowCostProductPricing,
  scanInventoryForFraudulentReturns,
  detectManualStockAdjustment,
} from '../utils/returnPriceUtils';
import { computeProductAuditMetrics } from '../utils/productInventoryUtils';
import { computeSecurityAnomalyAlerts } from '../utils/dashboardAlertsUtils';
import {
  resolveAutoSyncIntervalMinutes,
  formatSyncIntervalLabel,
} from '../utils/autoSyncUtils';
import {
  ALL_MODULE_FEATURE_KEYS,
  DEFAULT_ROLE_MODULE_FEATURES,
  MODULE_FEATURE_GROUPS,
  SETTINGS_TAB_CATALOG,
} from '../data/moduleFeatures';
import { FabricItem, Location, SaleTransaction, SupplierTransaction } from '../types';

const makeLocations = (): Location[] => [
  { id: 'loc_1', name: 'Main Showroom', code: 'MFS', type: 'showroom', address: 'Colombo', phone: '0110000001', taxNumber: 'TIN-001' },
  { id: 'loc_2', name: 'Kandy Outlet', code: 'KDY', type: 'boutique', address: 'Kandy', phone: '0810000002', taxNumber: 'TIN-002' },
];

const makeFabric = (overrides: Partial<FabricItem> = {}): FabricItem => ({
  id: 'fab_silk_1',
  name: 'Royal Kanjeevaram Silk',
  code: 'RKS-101',
  barcode: '8901234567890',
  category: 'Silk',
  weave: 'Zari',
  unit: 'meters',
  retailPrice: 1200,
  wholesalePrice: 950,
  costPrice: 700,
  minWholesaleQty: 10,
  taxRatePercent: 5,
  hsnCode: '5007',
  featuredImage: '',
  description: 'Silk weave',
  widthInches: 44,
  gsm: 120,
  rollId: 'ROLL-1',
  batchNumber: 'BATCH-1',
  color: 'Crimson',
  colorHex: '#991b1b',
  stockByLocation: { loc_1: 12, loc_2: 6 },
  ...overrides,
});

describe('Manual Return Anti-Fraud (Multi-Bill Arrival + Sales Caps)', () => {
  it('blocks manual return when product has zero recorded sales across branches', () => {
    const fabric = makeFabric({ stockByLocation: { loc_1: 20 } });
    const bills: SupplierTransaction[] = [
      {
        id: 'st_1',
        supplierId: 'sup_1',
        supplierName: 'Weave Mill',
        type: 'purchase_bill',
        date: '2026-10-01',
        amount: 14000,
        referenceNumber: 'PB-101',
        notes: 'Initial arrival',
        lineItems: [{ fabricId: fabric.id, fabricName: fabric.name, fabricCode: fabric.code, barcode: fabric.barcode, quantity: 20, unitCost: 700, totalCost: 14000 }],
      },
    ];

    const res = validateManualReturnEligibility({
      fabric,
      requestedQuantity: 2,
      fabrics: [fabric],
      sales: [],
      returns: [],
      returnVouchers: [],
      supplierTransactions: bills,
      locations: makeLocations(),
    });

    expect(res.valid).toBe(false);
    expect(res.anomalyReason).toBe('no_sales_history');
    expect(res.stats.fromPurchaseBillsQty).toBe(20);
  });

  it('aggregates multiple purchase deliveries by same barcode & caps manual returns by sold and arrived limits', () => {
    const fabric = makeFabric({ stockByLocation: { loc_1: 15, loc_2: 5 } }); // 20 current stock
    const bills: SupplierTransaction[] = [
      {
        id: 'st_1',
        supplierId: 'sup_1',
        supplierName: 'Mill A',
        type: 'purchase_bill',
        date: '2026-10-01',
        amount: 10500,
        referenceNumber: 'PB-01',
        notes: 'Batch 1',
        lineItems: [{ fabricId: fabric.id, fabricName: fabric.name, fabricCode: fabric.code, barcode: fabric.barcode, quantity: 15, unitCost: 700, totalCost: 10500 }],
      },
      {
        id: 'st_2',
        supplierId: 'sup_1',
        supplierName: 'Mill A',
        type: 'purchase_bill',
        date: '2026-10-15',
        amount: 7000,
        referenceNumber: 'PB-02',
        notes: 'Batch 2',
        // Matched purely by shared barcode
        lineItems: [{ fabricName: fabric.name, fabricCode: 'ALT-BATCH', barcode: fabric.barcode, quantity: 10, unitCost: 700, totalCost: 7000 }],
      },
    ];
    const sales: SaleTransaction[] = [
      {
        id: 'sale_1',
        invoiceNumber: 'MFS261020001',
        date: '2026-10-20',
        locationId: 'loc_1',
        customerName: 'Walk-in',
        customerPhone: '0770000000',
        cashierName: 'Cashier',
        loyaltyPointsUsed: 0,
        loyaltyDiscount: 0,
        loyaltyPointsEarned: 0,
        taxBreakdown: [],
        items: [{ fabric, quantity: 8, unitPrice: 1200, discountPercent: 0, taxRatePercent: 0 }],
        subtotal: 9600,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 9600,
        paymentStatus: 'paid',
        payments: { cash: 9600, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
      },
    ];

    const stats = computeBarcodeArrivalAndReturnStats({
      fabric,
      fabrics: [fabric],
      sales,
      returns: [{ id: 'ret_1', returnNumber: 'RET-1', originalInvoiceNumber: 'MFS261020001', customerName: 'Walk-in', differenceAmount: -2400, settlementMethod: 'cash', processedBy: 'Cashier', date: '2026-10-22', type: 'cash_refund', locationId: 'loc_1', totalRefundValue: 2400, returnedItems: [{ fabricId: fabric.id, fabricName: fabric.name, fabricCode: fabric.code, quantity: 2, unitPrice: 1200, refundAmount: 2400 }] }],
      returnVouchers: [],
      supplierTransactions: bills,
      locations: makeLocations(),
    });

    // Total arrived across 2 deliveries = 25; current stock = 20 -> max by arrivals = 5
    // Total sold = 8; already returned = 2 -> max by sales = 6
    // Min(6, 5) = 5 max allowed manual return
    expect(stats.fromPurchaseBillsQty).toBe(25);
    expect(stats.totalSoldQty).toBe(8);
    expect(stats.totalAlreadyReturnedQty).toBe(2);
    expect(stats.maxReturnableByArrivals).toBe(5);
    expect(stats.maxAllowedManualReturnQty).toBe(5);

    const ok = validateManualReturnEligibility({
      fabric,
      requestedQuantity: 5,
      fabrics: [fabric],
      sales,
      returns: [{ id: 'ret_1', returnNumber: 'RET-1', originalInvoiceNumber: 'MFS261020001', customerName: 'Walk-in', differenceAmount: -2400, settlementMethod: 'cash', processedBy: 'Cashier', date: '2026-10-22', type: 'cash_refund', locationId: 'loc_1', totalRefundValue: 2400, returnedItems: [{ fabricId: fabric.id, fabricName: fabric.name, fabricCode: fabric.code, quantity: 2, unitPrice: 1200, refundAmount: 2400 }] }],
      supplierTransactions: bills,
      locations: makeLocations(),
    });
    expect(ok.valid).toBe(true);

    const excess = validateManualReturnEligibility({
      fabric,
      requestedQuantity: 6,
      fabrics: [fabric],
      sales,
      returns: [{ id: 'ret_1', returnNumber: 'RET-1', originalInvoiceNumber: 'MFS261020001', customerName: 'Walk-in', differenceAmount: -2400, settlementMethod: 'cash', processedBy: 'Cashier', date: '2026-10-22', type: 'cash_refund', locationId: 'loc_1', totalRefundValue: 2400, returnedItems: [{ fabricId: fabric.id, fabricName: fabric.name, fabricCode: fabric.code, quantity: 2, unitPrice: 1200, refundAmount: 2400 }] }],
      supplierTransactions: bills,
      locations: makeLocations(),
    });
    expect(excess.valid).toBe(false);
    expect(excess.anomalyReason).toBe('exceeds_total_arrived');
  });
});

describe('Below-Cost Sale & Product Pricing Detection', () => {
  it('detects POS line items whose effective price after discounts drops below costPrice', () => {
    const fabric = makeFabric({ costPrice: 700, retailPrice: 1000 });
    const violations = detectBelowCostCartLines(
      [
        {
          fabric,
          quantity: 2,
          unitPrice: 800,
          discountPercent: 0,
          taxRatePercent: 0,
          discountType: 'fixed',
          discountAmount: 300, // 1600 - 300 = 1300 total -> 650/unit (< 700 cost)
        },
      ],
      [fabric],
      0
    );

    expect(violations).toHaveLength(1);
    expect(violations[0].attemptedPrice).toBe(650);
    expect(violations[0].lossPerUnit).toBe(50);
    expect(violations[0].priceType).toBe('pos_sale');
  });

  it('detects below-cost retail, wholesale, and variant rates in inventory edits', () => {
    const fabric = makeFabric({
      costPrice: 500,
      retailPrice: 480,
      wholesalePrice: 450,
      variants: [
        {
          id: 'var_1',
          color: 'Gold',
          size: 'L',
          costPrice: 520,
          retailPrice: 500,
          stockByLocation: { loc_1: 3 },
        },
      ],
    });
    const violations = detectBelowCostProductPricing(fabric);
    expect(violations.map((v) => v.priceType)).toEqual([
      'retail_price',
      'wholesale_price',
      'variant_retail',
    ]);
  });
});

describe('Product View Audit Attribution & Security Alerts', () => {
  it('tracks who returned products (staff + customer + branch + voucher) and purchase bill arrivals', () => {
    const fabric = makeFabric({ stockByLocation: { loc_1: 10 } });
    const audit = computeProductAuditMetrics({
      fabric,
      locations: makeLocations(),
      sales: [],
      returns: [
        {
          id: 'ret_attr_1',
          returnNumber: 'RET-ATTR-1',
          originalInvoiceNumber: 'MFS261101001',
          date: '2026-11-05',
          type: 'deferred_voucher',
          locationId: 'loc_1',
          customerName: 'Nadia Perera',
          processedBy: 'Kasun (Cashier)',
          returnVoucherNumber: 'MFSRV261105001',
          totalRefundValue: 2400,
          differenceAmount: -2400,
          settlementMethod: 'return_voucher',
          returnedItems: [
            { fabricId: fabric.id, fabricName: fabric.name, fabricCode: fabric.code, quantity: 2, unitPrice: 1200, refundAmount: 2400 },
          ],
        },
      ],
      returnVouchers: [],
      vendorReturns: [],
      inwardPurchaseOrders: [],
      supplierTransactions: [
        {
          id: 'pb_1',
          supplierId: 'sup_1',
          supplierName: 'Varanasi Looms',
          type: 'purchase_bill',
          date: '2026-10-01',
          amount: 8400,
          referenceNumber: 'INV-900',
          notes: 'Purchase shipment',
          lineItems: [{ fabricId: fabric.id, fabricName: fabric.name, fabricCode: fabric.code, barcode: fabric.barcode, quantity: 12, unitCost: 700, totalCost: 8400 }],
        },
      ],
    });

    expect(audit.fabricCustomerReturns).toHaveLength(1);
    expect(audit.fabricCustomerReturns[0].processedBy).toBe('Kasun (Cashier)');
    expect(audit.fabricCustomerReturns[0].customerName).toBe('Nadia Perera');
    expect(audit.fabricCustomerReturns[0].returnVoucherNumber).toBe('MFSRV261105001');
    expect(audit.purchaseBillArrivedQty).toBe(12);
    expect(audit.fabricInwardPOs[0].sourceType).toBe('Purchase Bill');
  });

  it('filters security anomaly alerts by branch & acknowledgements', () => {
    const alerts = computeSecurityAnomalyAlerts({
      activityLogs: [
        {
          id: 'log_1',
          timestamp: '2026-11-18T10:00:00Z',
          operatorName: 'Cashier A',
          locationId: 'loc_1',
          actionType: 'false_return_attempt',
          summary: 'Blocked return exceeding arrived stock',
          severity: 'critical',
        },
        {
          id: 'log_2',
          timestamp: '2026-11-18T11:00:00Z',
          operatorName: 'Manager B',
          locationId: 'loc_2',
          actionType: 'below_cost_pricing',
          summary: 'Retail price set below cost',
          severity: 'critical',
          metadata: { fabricId: 'fab_silk_1' },
        },
      ],
      acknowledgedIds: ['log_1'],
      isGlobalLocation: true,
    });

    expect(alerts).toHaveLength(1);
    expect(alerts[0].id).toBe('log_2');
    expect(alerts[0].navTab).toBe('inventory');
    expect(alerts[0].navId).toBe('fab_silk_1');
  });
});

describe('Auto-Sync Custom Interval & Rebuilt RBAC Catalog', () => {
  it('resolves custom interval minutes (-1) and formats interval labels accurately', () => {
    expect(resolveAutoSyncIntervalMinutes(-1, 22)).toBe(22);
    expect(resolveAutoSyncIntervalMinutes(-1, 99999)).toBe(10080);
    expect(resolveAutoSyncIntervalMinutes(0, 20)).toBe(0);
    expect(formatSyncIntervalLabel(22)).toBe('Every 22 min');
    expect(formatSyncIntervalLabel(0)).toBe('Disabled (Manual Only)');
  });

  it('includes Dashboard Controls, actionKind scopes, and all 24 Settings tabs in RBAC matrix', () => {
    const dashboardGroup = MODULE_FEATURE_GROUPS.find((g) => g.moduleId === 'dashboard');
    const settingsGroup = MODULE_FEATURE_GROUPS.find((g) => g.moduleId === 'settings');
    expect(dashboardGroup).toBeDefined();
    expect(dashboardGroup?.features.some((f) => f.key === 'dashboard:alerts_security')).toBe(true);
    expect(SETTINGS_TAB_CATALOG).toHaveLength(25);
    expect(SETTINGS_TAB_CATALOG.some((t) => t.key === 'dashboard_settings')).toBe(true);
    expect(SETTINGS_TAB_CATALOG.some((t) => t.key === 'inventory_fields')).toBe(true);
    for (const tab of SETTINGS_TAB_CATALOG) {
      expect(settingsGroup?.features.some((f) => f.key === `settings:tab_${tab.key}`)).toBe(true);
    }
    for (const key of ALL_MODULE_FEATURE_KEYS) {
      expect(DEFAULT_ROLE_MODULE_FEATURES.super_admin[key]).toBe(true);
    }
    expect(ALL_MODULE_FEATURE_KEYS).toContain('inventory:fraud_scan');
  });
});

describe('Full-Catalog Inventory Fraud & False Return Scanner', () => {
  it('returns zero findings for a reconciled clean catalog', () => {
    const cleanFab = makeFabric({ stockByLocation: { loc_1: 8, loc_2: 0 } });
    const report = scanInventoryForFraudulentReturns({
      fabrics: [cleanFab],
      locations: makeLocations(),
      supplierTransactions: [
        {
          id: 'st_clean',
          supplierId: 'sup_1',
          supplierName: 'Clean Mill',
          type: 'purchase_bill',
          date: '2026-10-01',
          amount: 7000,
          referenceNumber: 'PB-CLEAN',
          notes: 'Purchase',
          lineItems: [{ fabricId: cleanFab.id, fabricName: cleanFab.name, fabricCode: cleanFab.code, barcode: cleanFab.barcode, quantity: 10, unitCost: 700, totalCost: 7000 }],
        },
      ],
      sales: [
        {
          id: 's_clean',
          invoiceNumber: 'MFS261010001',
          date: '2026-10-10',
          locationId: 'loc_1',
          customerName: 'Customer A',
          customerPhone: '0770000001',
          cashierName: 'Cashier',
          loyaltyPointsUsed: 0,
          loyaltyDiscount: 0,
          loyaltyPointsEarned: 0,
          taxBreakdown: [],
          items: [{ fabric: cleanFab, quantity: 3, unitPrice: 1200, discountPercent: 0, taxRatePercent: 0 }],
          subtotal: 3600,
          discountTotal: 0,
          taxTotal: 0,
          grandTotal: 3600,
          paymentStatus: 'paid',
          payments: { cash: 3600, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
        },
      ],
      returns: [
        {
          id: 'r_clean',
          returnNumber: 'RET-C1',
          originalInvoiceNumber: 'MFS261010001',
          date: '2026-10-12',
          locationId: 'loc_1',
          customerName: 'Customer A',
          processedBy: 'Cashier',
          type: 'cash_refund',
          totalRefundValue: 1200,
          differenceAmount: -1200,
          settlementMethod: 'cash',
          returnedItems: [{ fabricId: cleanFab.id, fabricName: cleanFab.name, fabricCode: cleanFab.code, quantity: 1, unitPrice: 1200, refundAmount: 1200 }],
        },
      ],
    });

    expect(report.scannedProductsCount).toBe(1);
    expect(report.flaggedCount).toBe(0);
  });

  it('flags returned_without_sales and stock_exceeds_arrived across catalog products', () => {
    const rogueFab = makeFabric({
      id: 'fab_rogue',
      code: 'ROG-99',
      barcode: '8909999999999',
      stockByLocation: { loc_1: 14, loc_2: 0 },
    });

    const report = scanInventoryForFraudulentReturns({
      fabrics: [rogueFab],
      locations: makeLocations(),
      supplierTransactions: [
        {
          id: 'st_r1',
          supplierId: 'sup_1',
          supplierName: 'Silk Mill',
          type: 'purchase_bill',
          date: '2026-10-01',
          amount: 7000,
          referenceNumber: 'PB-ROG',
          notes: 'Only 10 arrived',
          lineItems: [{ fabricId: rogueFab.id, fabricName: rogueFab.name, fabricCode: rogueFab.code, barcode: rogueFab.barcode, quantity: 10, unitCost: 700, totalCost: 7000 }],
        },
      ],
      sales: [],
      returns: [
        {
          id: 'r_rog1',
          returnNumber: 'RET-ROG1',
          originalInvoiceNumber: 'MANUAL',
          date: '2026-11-10',
          locationId: 'loc_1',
          customerName: 'Suspect Buyer',
          processedBy: 'Staff X',
          type: 'cash_refund',
          isManualReturn: true,
          totalRefundValue: 4800,
          differenceAmount: -4800,
          settlementMethod: 'cash',
          returnedItems: [{ fabricId: rogueFab.id, fabricName: rogueFab.name, fabricCode: rogueFab.code, quantity: 4, unitPrice: 1200, refundAmount: 4800 }],
        },
      ],
    });

    expect(report.flaggedCount).toBe(1);
    expect(report.findings[0].reasons).toContain('returned_without_sales');
    expect(report.findings[0].reasons).toContain('stock_exceeds_arrived');
    expect(report.findings[0].lastReturnBy).toBe('Staff X');
  });

  it('flags duplicate_bill_return even when other invoices exist with enough total sales', () => {
    const dupFab = makeFabric({
      id: 'fab_dup',
      code: 'DUP-01',
      barcode: '8901111111111',
      stockByLocation: { loc_1: 10, loc_2: 0 },
    });

    const report = scanInventoryForFraudulentReturns({
      fabrics: [dupFab],
      locations: makeLocations(),
      sales: [
        {
          id: 's_1',
          invoiceNumber: 'MFS261101001',
          date: '2026-11-01',
          locationId: 'loc_1',
          customerName: 'Buyer 1',
          customerPhone: '0771111111',
          cashierName: 'Cashier',
          loyaltyPointsUsed: 0,
          loyaltyDiscount: 0,
          loyaltyPointsEarned: 0,
          taxBreakdown: [],
          items: [{ fabric: dupFab, quantity: 2, unitPrice: 1200, discountPercent: 0, taxRatePercent: 0 }],
          subtotal: 2400,
          discountTotal: 0,
          taxTotal: 0,
          grandTotal: 2400,
          paymentStatus: 'paid',
          payments: { cash: 2400, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
        },
        {
          id: 's_2',
          invoiceNumber: 'MFS261102001',
          date: '2026-11-02',
          locationId: 'loc_1',
          customerName: 'Buyer 2',
          customerPhone: '0772222222',
          cashierName: 'Cashier',
          loyaltyPointsUsed: 0,
          loyaltyDiscount: 0,
          loyaltyPointsEarned: 0,
          taxBreakdown: [],
          items: [{ fabric: dupFab, quantity: 5, unitPrice: 1200, discountPercent: 0, taxRatePercent: 0 }],
          subtotal: 6000,
          discountTotal: 0,
          taxTotal: 0,
          grandTotal: 6000,
          paymentStatus: 'paid',
          payments: { cash: 6000, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
        },
      ],
      returns: [
        {
          id: 'r_dup_1',
          returnNumber: 'RET-D1',
          originalInvoiceNumber: 'MFS261101001',
          date: '2026-11-03',
          locationId: 'loc_1',
          customerName: 'Buyer 1',
          processedBy: 'Cashier 1',
          type: 'cash_refund',
          totalRefundValue: 2400,
          differenceAmount: -2400,
          settlementMethod: 'cash',
          returnedItems: [{ fabricId: dupFab.id, fabricName: dupFab.name, fabricCode: dupFab.code, quantity: 2, unitPrice: 1200, refundAmount: 2400 }],
        },
        {
          id: 'r_dup_2',
          returnNumber: 'RET-D2',
          originalInvoiceNumber: 'MFS261101001',
          date: '2026-11-04',
          locationId: 'loc_2',
          customerName: 'Buyer 1',
          processedBy: 'Cashier 2',
          type: 'cash_refund',
          totalRefundValue: 2400,
          differenceAmount: -2400,
          settlementMethod: 'cash',
          returnedItems: [{ fabricId: dupFab.id, fabricName: dupFab.name, fabricCode: dupFab.code, quantity: 2, unitPrice: 1200, refundAmount: 2400 }],
        },
      ],
    });

    expect(report.flaggedCount).toBe(1);
    expect(report.findings[0].reasons).toContain('duplicate_bill_return');
    expect(report.findings[0].duplicateBills[0].invoiceNumber).toBe('MFS261101001');
    expect(report.findings[0].duplicateBills[0].returnedQty).toBe(4);
    expect(report.findings[0].duplicateBills[0].purchasedQty).toBe(2);
  });

  it('surfaces fraud_scan_detected alerts cleanly in Dashboard Security & Integrity feed', () => {
    const alerts = computeSecurityAnomalyAlerts({
      activityLogs: [
        {
          id: 'log_scan_1',
          timestamp: '2026-11-19T09:00:00Z',
          operatorName: 'Inventory Manager',
          locationId: 'all',
          actionType: 'fraud_scan_detected',
          summary: 'Fraud Scan: Silk Item — Returned 4 without any recorded sale',
          severity: 'critical',
          metadata: { fabricId: 'fab_rogue', barcode: '8909999999999' },
        },
      ],
      operationalLocationId: 'loc_2',
      isGlobalLocation: false,
    });

    expect(alerts).toHaveLength(1);
    expect(alerts[0].title).toBe('Inventory Fraud Scan: False Return Detected');
    expect(alerts[0].navTab).toBe('inventory');
    expect(alerts[0].navId).toBe('fab_rogue');
  });
});

describe('Automatic Manual Stock Quantity Adjustment Alerts', () => {
  it('detects manual branch stock increases and decreases with exact branch deltas', () => {
    const base = makeFabric({ stockByLocation: { loc_1: 12, loc_2: 6 } });

    const inc = detectManualStockAdjustment(
      base,
      { stockByLocation: { loc_1: 17, loc_2: 6 } },
      makeLocations()
    );
    expect(inc).not.toBeNull();
    expect(inc?.direction).toBe('increase');
    expect(inc?.netDelta).toBe(5);
    expect(inc?.branchChanges).toHaveLength(1);
    expect(inc?.branchChanges[0].locationName).toBe('Main Showroom');
    expect(inc?.summary).toContain('increased (+5m)');

    const dec = detectManualStockAdjustment(
      base,
      { stockByLocation: { loc_1: 12, loc_2: 2.5 } },
      makeLocations()
    );
    expect(dec).not.toBeNull();
    expect(dec?.direction).toBe('decrease');
    expect(dec?.netDelta).toBe(-3.5);
    expect(dec?.details).toContain('Kandy Outlet: 6m -> 2.5m (-3.5m)');
  });

  it('detects variant-level stock adjustments and ignores non-stock product edits', () => {
    const base = makeFabric({
      stockByLocation: {},
      variants: [
        { id: 'v1', color: 'Red', size: 'M', stockByLocation: { loc_1: 4 } },
        { id: 'v2', color: 'Blue', size: 'L', stockByLocation: { loc_2: 6 } },
      ],
    });

    const priceOnlyEdit = detectManualStockAdjustment(
      base,
      { retailPrice: 1350, name: 'Renamed Silk' },
      makeLocations()
    );
    expect(priceOnlyEdit).toBeNull();

    const variantStockEdit = detectManualStockAdjustment(
      base,
      {
        variants: [
          { id: 'v1', color: 'Red', size: 'M', stockByLocation: { loc_1: 9 } },
          { id: 'v2', color: 'Blue', size: 'L', stockByLocation: { loc_2: 6 } },
        ],
      },
      makeLocations()
    );
    expect(variantStockEdit).not.toBeNull();
    expect(variantStockEdit?.direction).toBe('increase');
    expect(variantStockEdit?.netDelta).toBe(5);
  });

  it('surfaces manual_stock_adjusted logs as immediate Dashboard Security Alerts', () => {
    const alerts = computeSecurityAnomalyAlerts({
      activityLogs: [
        {
          id: 'log_stock_1',
          timestamp: '2026-11-20T10:15:00Z',
          operatorName: 'Stock Clerk',
          locationId: 'loc_1',
          actionType: 'manual_stock_adjusted',
          summary: 'Manual stock decreased (-4m): Royal Kanjeevaram Silk (RKS-101)',
          details: 'Main Showroom: 12m -> 8m (-4m)',
          severity: 'warning',
          metadata: { fabricId: 'fab_silk_1', direction: 'decrease', netDelta: -4 },
        },
      ],
      operationalLocationId: 'loc_1',
      isGlobalLocation: false,
    });

    expect(alerts).toHaveLength(1);
    expect(alerts[0].actionType).toBe('manual_stock_adjusted');
    expect(alerts[0].title).toBe('Manual Stock Quantity Adjusted');
    expect(alerts[0].navTab).toBe('inventory');
    expect(alerts[0].navId).toBe('fab_silk_1');
  });
});

import { computeDashboardOperationalAlerts } from '../utils/dashboardAlertsUtils';

describe('Dashboard Operational Alert Resolving & Clearing', () => {
  it('excludes resolved and cleared alert IDs and reports hiddenCount accurately', () => {
    const lowStockFab = makeFabric({ id: 'fab_low_1', stockByLocation: { loc_1: 2, loc_2: 0 }, minStockAlert: 10 });
    const overdueCheque = {
      id: 'chq_1',
      chequeNumber: '998877',
      bankName: 'Commercial Bank',
      type: 'received' as const,
      partyName: 'Walk-in Buyer',
      amount: 15000,
      issueDate: '2026-10-01',
      dueDate: '2026-11-18',
      status: 'pending' as const,
      locationId: 'loc_1',
    };

    const baseline = computeDashboardOperationalAlerts({
      fabrics: [lowStockFab],
      sales: [],
      locations: makeLocations(),
      operationalLocationId: 'loc_1',
      isGlobalLocation: false,
      suppliers: [],
      supplierPaymentReminders: [],
      customers: [],
      customerCreditAccounts: [],
      cheques: [overdueCheque],
      currencySymbol: 'Rs',
      referenceDate: new Date('2026-11-20T00:00:00Z'),
    });

    expect(baseline.totalCount).toBe(2);
    expect(baseline.hiddenCount).toBe(0);

    const afterResolveAndClear = computeDashboardOperationalAlerts({
      fabrics: [lowStockFab],
      sales: [],
      locations: makeLocations(),
      operationalLocationId: 'loc_1',
      isGlobalLocation: false,
      suppliers: [],
      supplierPaymentReminders: [],
      customers: [],
      customerCreditAccounts: [],
      cheques: [overdueCheque],
      currencySymbol: 'Rs',
      referenceDate: new Date('2026-11-20T00:00:00Z'),
      resolvedIds: ['alert_fmls_fab_low_1'],
      clearedIds: ['alert_chq_chq_1'],
    });

    expect(afterResolveAndClear.totalCount).toBe(0);
    expect(afterResolveAndClear.hiddenCount).toBe(2);
  });
});

describe('Fraud / False Return Scan Exact Product Attribution', () => {
  it('flags ONLY the guilty product when two products share a barcode or placeholder code', () => {
    const cleanFirst = makeFabric({
      id: 'fab_clean_first',
      name: 'Pure Cotton Blue',
      code: 'PCB-101',
      barcode: '8905555555555',
      stockByLocation: { loc_1: 15, loc_2: 0 },
    });
    const rogueSecond = makeFabric({
      id: 'fab_rogue_second',
      name: 'Dyed Linen Sage',
      code: 'DLS-202',
      barcode: '8905555555555',
      stockByLocation: { loc_1: 10, loc_2: 0 },
    });

    const report = scanInventoryForFraudulentReturns({
      fabrics: [cleanFirst, rogueSecond],
      locations: makeLocations(),
      supplierTransactions: [
        {
          id: 'st_shared_1',
          supplierId: 'sup_1',
          supplierName: 'Textile Mill',
          type: 'purchase_bill',
          date: '2026-11-01',
          amount: 14000,
          referenceNumber: 'PB-100',
          notes: 'Arrivals for both items',
          lineItems: [
            { fabricId: cleanFirst.id, fabricName: cleanFirst.name, fabricCode: cleanFirst.code, barcode: cleanFirst.barcode, quantity: 20, unitCost: 700, totalCost: 14000 },
            { fabricId: rogueSecond.id, fabricName: rogueSecond.name, fabricCode: rogueSecond.code, barcode: rogueSecond.barcode, quantity: 10, unitCost: 700, totalCost: 7000 },
          ],
        },
      ],
      sales: [
        {
          id: 'sale_clean_1',
          invoiceNumber: 'MFS261105001',
          date: '2026-11-05',
          locationId: 'loc_1',
          customerName: 'Buyer A',
          customerPhone: '0770000010',
          cashierName: 'Cashier',
          loyaltyPointsUsed: 0,
          loyaltyDiscount: 0,
          loyaltyPointsEarned: 0,
          taxBreakdown: [],
          items: [{ fabric: cleanFirst, quantity: 5, unitPrice: 1200, discountPercent: 0, taxRatePercent: 0 }],
          subtotal: 6000,
          discountTotal: 0,
          taxTotal: 0,
          grandTotal: 6000,
          paymentStatus: 'paid',
          payments: { cash: 6000, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
        },
      ],
      returns: [
        {
          id: 'ret_rogue_2',
          returnNumber: 'RET-ROG-2',
          originalInvoiceNumber: 'MANUAL',
          date: '2026-11-10',
          locationId: 'loc_1',
          customerName: 'Suspect Returner',
          processedBy: 'Clerk B',
          isManualReturn: true,
          type: 'cash_refund',
          totalRefundValue: 3600,
          differenceAmount: -3600,
          settlementMethod: 'cash',
          returnedItems: [
            {
              fabricId: rogueSecond.id,
              fabricName: rogueSecond.name,
              fabricCode: rogueSecond.code,
              quantity: 3,
              unitPrice: 1200,
              refundAmount: 3600,
            },
          ],
        },
      ],
    });

    expect(report.scannedProductsCount).toBe(2);
    expect(report.flaggedCount).toBe(1);
    expect(report.findings[0].fabricId).toBe(rogueSecond.id);
    expect(report.findings[0].fabricName).toBe('Dyed Linen Sage');
    expect(report.findings[0].fabricCode).toBe('DLS-202');
    expect(report.findings[0].reasons).toContain('returned_without_sales');
    expect(report.findings[0].lastReturnBy).toBe('Clerk B');
  });

  it('isolates products with placeholder tokens (-) and enforces strict fabricId precedence', () => {
    const cleanPlaceholder = makeFabric({
      id: 'fab_ph_1',
      name: 'Banarasi Brocade',
      code: '-',
      barcode: '-',
      stockByLocation: { loc_1: 10 },
    });
    const roguePlaceholder = makeFabric({
      id: 'fab_ph_2',
      name: 'Georgette Plain',
      code: '-',
      barcode: '000',
      stockByLocation: { loc_1: 4 },
    });

    const report = scanInventoryForFraudulentReturns({
      fabrics: [cleanPlaceholder, roguePlaceholder],
      locations: makeLocations(),
      returns: [
        {
          id: 'ret_ph_2',
          returnNumber: 'RET-PH2',
          originalInvoiceNumber: 'MANUAL',
          date: '2026-11-15',
          locationId: 'loc_1',
          customerName: 'Customer Z',
          processedBy: 'Staff Z',
          isManualReturn: true,
          type: 'cash_refund',
          totalRefundValue: 1200,
          differenceAmount: -1200,
          settlementMethod: 'cash',
          returnedItems: [
            { fabricId: roguePlaceholder.id, fabricName: roguePlaceholder.name, fabricCode: '-', quantity: 2, unitPrice: 600, refundAmount: 1200 },
          ],
        },
      ],
    });

    expect(report.flaggedCount).toBe(1);
    expect(report.findings[0].fabricId).toBe(roguePlaceholder.id);
    expect(report.findings[0].fabricName).toBe('Georgette Plain');
  });

  it('recognizes GRN arrivals stored via fabricIdTarget + acceptedMeters without false stock anomalies', () => {
    const grnFabric = makeFabric({
      id: 'fab_grn_1',
      name: 'Chanderi Silk',
      code: 'CHN-301',
      barcode: '8903333333333',
      stockByLocation: { loc_1: 25, loc_2: 0 },
    });

    const grnDoc = {
      id: 'grn_1',
      grnNumber: 'GRN-2026-001',
      supplierId: 'sup_1',
      supplierName: 'Chanderi Guild',
      locationId: 'loc_1',
      date: '2026-11-01',
      inspectedBy: 'Storekeeper',
      status: 'verified_stocked' as const,
      totalAcceptedAmount: 17500,
      totalShortageMeters: 0,
      items: [
        {
          id: 'gi_1',
          fabricIdTarget: grnFabric.id,
          fabricName: grnFabric.name,
          fabricCode: grnFabric.code,
          barcode: grnFabric.barcode,
          billedMeters: 25,
          actualMetersReceived: 25,
          shortageMeters: 0,
          rejectedMeters: 0,
          acceptedMeters: 25,
          unitCostRate: 700,
          lineAcceptedAmount: 17500,
        },
      ],
    };

    const report = scanInventoryForFraudulentReturns({
      fabrics: [grnFabric],
      locations: makeLocations(),
      goodsReceivedNotes: [grnDoc],
    });

    const audit = computeProductAuditMetrics({
      fabric: grnFabric,
      locations: makeLocations(),
      sales: [],
      returns: [],
      vendorReturns: [],
      inwardPurchaseOrders: [],
      goodsReceivedNotes: [grnDoc],
    });

    expect(report.flaggedCount).toBe(0);
    expect(audit.purchaseBillArrivedQty).toBe(25);
    expect(audit.fabricInwardPOs[0].sourceType).toBe('GRN');
  });
});




