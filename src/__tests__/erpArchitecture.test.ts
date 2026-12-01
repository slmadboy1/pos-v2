import { describe, it, expect } from 'vitest';
import {
  buildDefaultChartOfAccounts,
  buildDefaultFiscalPeriod,
  postBalancedJournalEntry,
  validateJournalBalance,
  buildPosSaleJournalInput,
  computeTrialBalance,
  computeIncomeStatementFromGl,
  computeBalanceSheetFromGl,
  buildPeriodClosingJournalInput,
  reconcileArApSubledgersWithGl,
} from '../erp/accountingEngine';
import {
  applyStockMovement,
  updateStockReservation,
  getBranchStockSummary,
  explainSkuStockBalance,
} from '../erp/stockLedgerEngine';
import {
  orchestrateSaleErpEffects,
  orchestrateGrnErpEffects,
  orchestrateTransferDispatchErpEffects,
  orchestrateTransferReceiptErpEffects,
  orchestrateTailoringConsumptionErpEffects,
  ErpLedgerContextSnapshot,
} from '../erp/erpOrchestrator';
import {
  buildGrnItemsFromPo,
  evaluateThreeWayMatch,
  allocatePaymentAcrossSupplierInvoices,
} from '../erp/purchasingEngine';
import {
  computeAuthoritativeLineTax,
  aggregateAuthoritativeTaxSchedule,
} from '../erp/taxEngine';
import {
  createOfflineQueueEnvelope,
  processTransactionalOfflineQueue,
} from '../erp/offlineSyncEngine';
import {
  buildDefaultWarehouseHierarchy,
  getDefaultWarehouseId,
} from '../erp/warehouseEngine';
import {
  evaluatePromotionalPricing,
  generateReplenishmentSuggestions,
  buildStorefrontOrder,
} from '../erp/pricingAndReplenishmentEngine';
import {
  buildNonDestructiveErpBackfill,
  generateCompleteErpSqlDump,
} from '../erp/migrationBackfillEngine';
import {
  hashSecretScrypt,
  verifySecretAgainstStoredHash,
  issueSessionTokenForUser,
  verifyErpToken,
  issueOverrideToken,
  consumeOverrideToken,
  rolePermitsAction,
  userHasBranchAccess,
} from '../server/erpAuth';
import { INITIAL_STORE_SETTINGS } from '../data/initialData';
import {
  FabricItem,
  GoodsReceivedNote,
  InwardPurchaseOrder,
  Location,
  SaleTransaction,
  StockTransferNote,
  StoreSettings,
  SupplierInvoice,
  TailoringOrder,
} from '../types';

const makeSampleFabric = (overrides: Partial<FabricItem> = {}): FabricItem => ({
  id: 'fab_silk_01',
  code: 'SILK-001',
  barcode: '890123450001',
  name: 'Pure Banarasi Silk',
  category: 'Silk',
  weave: 'Jacquard',
  color: 'Crimson',
  colorHex: '#991b1b',
  widthInches: 44,
  gsm: 180,
  rollId: 'ROLL-001',
  batchNumber: 'BATCH-001',
  unit: 'meters',
  sourceType: 'supplier',
  costPrice: 500,
  wholesalePrice: 750,
  retailPrice: 1000,
  minWholesaleQty: 5,
  taxRatePercent: 5,
  hsnCode: '5007',
  featuredImage: '',
  description: 'Banarasi silk textile bolt',
  stockByLocation: { loc_main: 0, loc_branch2: 0 },
  minStockAlert: 15,
  ...overrides,
});

const makeLocation = (id: string, name: string, code: string): Location => ({
  id,
  name,
  code,
  type: 'showroom',
  address: `${name} Street`,
  phone: '0770000000',
  taxNumber: 'TAX-001',
});

const makeStoreSettings = (): StoreSettings => ({
  ...INITIAL_STORE_SETTINGS,
  businessName: 'RAZT Textiles',
  currencySymbol: 'Rs',
  currencyCode: 'LKR',
  isTaxEnabled: true,
});

describe('P0: Double-Entry Accounting Engine, GL, Financial Statements & Period Close', () => {
  it('enforces balanced DR === CR and rejects unbalanced or closed-period entries', () => {
    const coa = buildDefaultChartOfAccounts();
    const openPeriod = buildDefaultFiscalPeriod('2026-05-15');
    const closedPeriod = { ...buildDefaultFiscalPeriod('2026-04-15'), status: 'closed' as const };

    expect(() =>
      validateJournalBalance([
        { debit: 100, credit: 0 },
        { debit: 0, credit: 90 },
      ])
    ).toThrow(/Double-entry balance error/);

    const ok = postBalancedJournalEntry({
      coa,
      fiscalPeriods: [openPeriod, closedPeriod],
      existingEntries: [],
      input: {
        postingDate: '2026-05-15',
        locationId: 'loc_main',
        sourceModule: 'manual_journal',
        sourceDocumentId: 'doc_1',
        description: 'Capital Cash Deposit',
        idempotencyKey: 'idem_cap_1',
        createdBy: 'Accountant',
        lines: [
          { controlType: 'cash', debit: 10000 },
          { controlType: 'opening_balance_equity', credit: 10000 },
        ],
      },
    });
    expect(ok.entry.totalDebit).toBe(10000);
    expect(ok.entry.totalCredit).toBe(10000);
    expect(ok.lines.length).toBe(2);

    // Idempotent replay returns duplicate without error
    const replay = postBalancedJournalEntry({
      coa,
      fiscalPeriods: [openPeriod, closedPeriod],
      existingEntries: [ok.entry],
      input: {
        postingDate: '2026-05-15',
        locationId: 'loc_main',
        sourceModule: 'manual_journal',
        sourceDocumentId: 'doc_1',
        description: 'Capital Cash Deposit',
        idempotencyKey: 'idem_cap_1',
        createdBy: 'Accountant',
        lines: [
          { controlType: 'cash', debit: 10000 },
          { controlType: 'opening_balance_equity', credit: 10000 },
        ],
      },
    });
    expect(replay.isDuplicate).toBe(true);

    // Closed fiscal period blocks posting
    expect(() =>
      postBalancedJournalEntry({
        coa,
        fiscalPeriods: [openPeriod, closedPeriod],
        existingEntries: [],
        input: {
          postingDate: '2026-04-20',
          locationId: 'loc_main',
          sourceModule: 'manual_journal',
          sourceDocumentId: 'doc_closed',
          description: 'Backdated entry',
          idempotencyKey: 'idem_closed_1',
          createdBy: 'Accountant',
          lines: [
            { controlType: 'cash', debit: 500 },
            { controlType: 'opening_balance_equity', credit: 500 },
          ],
        },
      })
    ).toThrow(/closed/);
  });

  it('derives Trial Balance, P&L, Balance Sheet (A = L + E), and closes Net Profit to Retained Earnings', () => {
    const coa = buildDefaultChartOfAccounts();
    const period = buildDefaultFiscalPeriod('2026-05-10');
    const fabric = makeSampleFabric({ costPrice: 400, retailPrice: 1000 });

    const openingBundle = postBalancedJournalEntry({
      coa,
      fiscalPeriods: [period],
      existingEntries: [],
      input: {
        postingDate: '2026-05-01',
        locationId: 'loc_main',
        sourceModule: 'opening_balance',
        sourceDocumentId: 'open_1',
        description: 'Opening Inventory & Cash',
        idempotencyKey: 'je_open_test',
        createdBy: 'Admin',
        lines: [
          { controlType: 'cash', debit: 5000 },
          { controlType: 'inventory', debit: 4000 },
          { controlType: 'opening_balance_equity', credit: 9000 },
        ],
      },
    });

    const sale: SaleTransaction = {
      id: 'sale_1',
      invoiceNumber: 'INV-1001',
      locationId: 'loc_main',
      customerName: 'Walk-in Customer',
      customerPhone: '0771112222',
      date: '2026-05-10T10:00:00Z',
      items: [{ fabric, quantity: 3, unitPrice: 1000, discountPercent: 0, discountAmount: 0, taxRatePercent: 5 }],
      subtotal: 3000,
      discountTotal: 0,
      taxTotal: 150,
      taxBreakdown: [{ taxRate: 5, taxableAmount: 3000, taxAmount: 150 }],
      loyaltyPointsUsed: 0,
      loyaltyDiscount: 0,
      loyaltyPointsEarned: 0,
      grandTotal: 3150,
      payments: { cash: 3150, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
      paymentStatus: 'paid',
      cashierName: 'Cashier',
    };

    const saleInput = buildPosSaleJournalInput(sale, 1200, 'Cashier');
    const saleBundle = postBalancedJournalEntry({
      coa,
      fiscalPeriods: [period],
      existingEntries: [openingBundle.entry],
      input: saleInput,
    });

    const entries = [openingBundle.entry, saleBundle.entry];
    const lines = [...openingBundle.lines, ...saleBundle.lines];

    const tb = computeTrialBalance(coa, entries, lines);
    const totalDr = tb.reduce((s, r) => s + r.totalDebit, 0);
    const totalCr = tb.reduce((s, r) => s + r.totalCredit, 0);
    expect(totalDr).toBeCloseTo(totalCr, 2);

    const pl = computeIncomeStatementFromGl(coa, entries, lines);
    expect(pl.netRevenue).toBeCloseTo(3000, 2);
    expect(pl.cogs).toBeCloseTo(1200, 2);
    expect(pl.netProfit).toBeCloseTo(1800, 2);

    const bs = computeBalanceSheetFromGl(coa, entries, lines);
    expect(bs.isBalanced).toBe(true);
    expect(bs.totalAssets).toBeCloseTo(bs.totalLiabilities + bs.totalEquity, 2);

    const closePrep = buildPeriodClosingJournalInput({
      coa,
      entries,
      lines,
      fiscalPeriod: period,
      locationId: 'loc_main',
      closedBy: 'Accountant',
    });
    expect(closePrep.netProfitClosed).toBeCloseTo(1800, 2);
    expect(closePrep.journalInput).not.toBeNull();

    const closeBundle = postBalancedJournalEntry({
      coa,
      fiscalPeriods: [period],
      existingEntries: entries,
      input: closePrep.journalInput!,
    });
    const tbAfterClose = computeTrialBalance(coa, [...entries, closeBundle.entry], [...lines, ...closeBundle.lines]);
    const retainedEarningsRow = tbAfterClose.find((r) => r.accountCode === '3100');
    expect(retainedEarningsRow?.netBalance).toBeCloseTo(1800, 2);
  });

  it('reconciles AR and AP subledgers strictly against GL Control accounts 1100 and 2010', () => {
    const coa = buildDefaultChartOfAccounts();
    const period = buildDefaultFiscalPeriod('2026-05-10');
    const bundle = postBalancedJournalEntry({
      coa,
      fiscalPeriods: [period],
      existingEntries: [],
      input: {
        postingDate: '2026-05-10',
        locationId: 'loc_main',
        sourceModule: 'manual_journal',
        sourceDocumentId: 'rec_1',
        description: 'AR and AP Control Test',
        idempotencyKey: 'je_arap_test',
        createdBy: 'Accountant',
        lines: [
          { controlType: 'ar', debit: 2500 },
          { controlType: 'sales_revenue', credit: 2500 },
          { controlType: 'inventory', debit: 1400 },
          { controlType: 'ap', credit: 1400 },
        ],
      },
    });

    const report = reconcileArApSubledgersWithGl({
      coa,
      entries: [bundle.entry],
      lines: bundle.lines,
      creditAccounts: [
        {
          customerId: 'cust_1',
          customerName: 'Buyer A',
          customerPhone: '0770001111',
          creditLimit: 10000,
          creditPeriodDays: 30,
          outstandingBalance: 2500,
          totalCreditSales: 2500,
          totalPaymentsReceived: 0,
          isBlocked: false,
        },
      ],
      suppliers: [
        {
          id: 'sup_1',
          name: 'Mill Partner',
          companyName: 'Mill Partner Pvt Ltd',
          contactPerson: 'Suresh',
          phone: '0770002222',
          email: 'mill@example.com',
          city: 'Colombo',
          address: 'Mill Rd',
          category: 'Weaving Mill',
          totalPurchases: 1400,
          paidAmount: 0,
          outstandingPayable: 1400,
        },
      ],
    });

    expect(report.arReconciled).toBe(true);
    expect(report.apReconciled).toBe(true);
    expect(report.arDifference).toBe(0);
    expect(report.apDifference).toBe(0);
  });
});

describe('P0 & P1 & P2: Immutable Stock Ledger, Branch AVCO Costing, Transfers, and Tailoring Consumption', () => {
  it('computes Branch AVCO across receipts, locks costAtSale on POS sale, and traces SKU balance accurately', () => {
    const fab = makeSampleFabric({ costPrice: 100 });
    const wh = getDefaultWarehouseId('loc_main', 'showroom');

    // Receipt 1: 10m @ 100
    const r1 = applyStockMovement([], [], {
      fabricId: fab.id,
      branchId: 'loc_main',
      warehouseLocationId: wh,
      deltaQty: 10,
      unitCost: 100,
      movementType: 'purchase_receipt',
      referenceDocType: 'grn',
      referenceDocId: 'grn_1',
      actorId: 'u1',
      actorName: 'Admin',
      idempotencyKey: 'grn_1_m1',
      timestamp: '2026-05-01T08:00:00Z',
    });

    // Receipt 2: 10m @ 200 -> AVCO should become (1000 + 2000) / 20 = 150
    const r2 = applyStockMovement([r1.updatedBalance], [r1.movement], {
      fabricId: fab.id,
      branchId: 'loc_main',
      warehouseLocationId: wh,
      deltaQty: 10,
      unitCost: 200,
      movementType: 'purchase_receipt',
      referenceDocType: 'grn',
      referenceDocId: 'grn_2',
      actorId: 'u1',
      actorName: 'Admin',
      idempotencyKey: 'grn_2_m2',
      timestamp: '2026-05-02T08:00:00Z',
    });
    expect(r2.updatedBalance.avgUnitCost).toBeCloseTo(150, 2);

    // Reserve 4m -> Available becomes 16m while OnHand stays 20m
    const reserved = updateStockReservation([r2.updatedBalance], {
      fabricId: fab.id,
      branchId: 'loc_main',
      warehouseLocationId: wh,
      reserveDeltaQty: 4,
    });
    expect(reserved.onHandQty).toBe(20);
    expect(reserved.reservedQty).toBe(4);
    expect(reserved.availableQty).toBe(16);

    // Outbound sale 6m uses locked AVCO 150 (= 900 COGS)
    const s1 = applyStockMovement([reserved], [r1.movement, r2.movement], {
      fabricId: fab.id,
      branchId: 'loc_main',
      warehouseLocationId: wh,
      deltaQty: -6,
      movementType: 'sale',
      referenceDocType: 'sale',
      referenceDocId: 'sale_avco',
      actorId: 'u1',
      actorName: 'Cashier',
      idempotencyKey: 'sale_avco_m3',
      timestamp: '2026-05-03T10:00:00Z',
    });
    expect(s1.movement.unitCostAtEvent).toBeCloseTo(150, 2);
    expect(Math.abs(s1.movement.totalCostImpact)).toBeCloseTo(900, 2);

    const traceability = explainSkuStockBalance(
      fab,
      'loc_main',
      [s1.updatedBalance],
      [r1.movement, r2.movement, s1.movement]
    );
    expect(traceability.onHandQty).toBe(14);
    expect(traceability.availableQty).toBe(10);
    expect(traceability.reconstructedQtyFromMovements).toBe(14);
    expect(traceability.isReconciled).toBe(true);
  });

  it('tracks Stock Transfer In-Transit state on dispatch and clears into destination inventory on confirmation', () => {
    const coa = buildDefaultChartOfAccounts();
    const period = buildDefaultFiscalPeriod('2026-05-10');
    const fab = makeSampleFabric({ costPrice: 250, stockByLocation: { loc_main: 50, loc_branch2: 0 } });

    const snapshot: ErpLedgerContextSnapshot = {
      coa,
      fiscalPeriods: [period],
      journalEntries: [],
      stockBalances: [
        {
          id: `${fab.id}__base__${getDefaultWarehouseId('loc_main', 'showroom')}`,
          fabricId: fab.id,
          variantId: 'base',
          branchId: 'loc_main',
          warehouseLocationId: getDefaultWarehouseId('loc_main', 'showroom'),
          onHandQty: 50,
          reservedQty: 0,
          inTransitQty: 0,
          availableQty: 50,
          avgUnitCost: 250,
          totalValuation: 12500,
          updatedAt: '2026-05-10T08:00:00Z',
        },
      ],
      stockMovements: [],
      fabrics: [fab],
      actorId: 'u1',
      actorName: 'Inventory Mgr',
      actorRole: 'inventory_manager',
    };

    const stn: StockTransferNote = {
      id: 'stn_1',
      stnNumber: 'STN-001',
      fromLocationId: 'loc_main',
      fromLocationName: 'Main Showroom',
      toLocationId: 'loc_branch2',
      toLocationName: 'Branch 2',
      dispatchDate: '2026-05-10T09:00:00Z',
      date: '2026-05-10',
      dispatchedBy: 'Inventory Mgr',
      status: 'on_the_way',
      totalMeters: 12,
      items: [
        {
          fabricId: fab.id,
          fabricName: fab.name,
          fabricCode: fab.code,
          metersToTransfer: 12,
        },
      ],
    };

    const dispatchDelta = orchestrateTransferDispatchErpEffects(snapshot, stn);
    const originSummaryAfterDispatch = getBranchStockSummary(dispatchDelta.newBalances, fab.id, 'loc_main');
    expect(originSummaryAfterDispatch.onHandQty).toBe(38);
    expect(originSummaryAfterDispatch.inTransitQty).toBe(12);
    expect(dispatchDelta.newJournalLines.some((l) => l.accountCode === '1210' && l.debit === 3000)).toBe(true);

    const nextSnapshot: ErpLedgerContextSnapshot = {
      ...snapshot,
      stockBalances: dispatchDelta.newBalances,
      stockMovements: dispatchDelta.newMovements,
      journalEntries: dispatchDelta.newJournalEntries,
    };

    const receiptDelta = orchestrateTransferReceiptErpEffects(nextSnapshot, stn, [
      { fabricId: fab.id, metersReceived: 12 },
    ]);
    const originSummaryAfterReceipt = getBranchStockSummary(receiptDelta.newBalances, fab.id, 'loc_main');
    const destSummaryAfterReceipt = getBranchStockSummary(receiptDelta.newBalances, fab.id, 'loc_branch2');
    expect(originSummaryAfterReceipt.inTransitQty).toBe(0);
    expect(destSummaryAfterReceipt.onHandQty).toBe(12);
  });

  it('deducts fabric inventory and books Tailoring WIP GL entry on tailoring consumption', () => {
    const coa = buildDefaultChartOfAccounts();
    const period = buildDefaultFiscalPeriod('2026-05-10');
    const fab = makeSampleFabric({ costPrice: 400, stockByLocation: { loc_main: 20 } });

    const order: TailoringOrder = {
      id: 'tlr_1',
      orderNumber: 'TLR-001',
      locationId: 'loc_main',
      customerId: 'cust_amina',
      customerName: 'Amina',
      customerPhone: '0775551234',
      garmentType: 'Dress',
      bookingDate: '2026-05-10',
      deliveryDate: '2026-05-15',
      measurements: {},
      fabricProvidedByCustomer: false,
      linkedFabricId: fab.id,
      fabricMetersConsumed: 2.5,
      fabricCharge: 2500,
      stitchingCharge: 1200,
      materialCharge: 2500,
      totalAmount: 3700,
      advancePaid: 1000,
      balanceDue: 2700,
      status: 'pattern_cutting',
      takenBy: 'Master Tailor',
    };

    const delta = orchestrateTailoringConsumptionErpEffects(
      {
        coa,
        fiscalPeriods: [period],
        journalEntries: [],
        stockBalances: [
          {
            id: `${fab.id}__base__${getDefaultWarehouseId('loc_main', 'showroom')}`,
            fabricId: fab.id,
            variantId: 'base',
            branchId: 'loc_main',
            warehouseLocationId: getDefaultWarehouseId('loc_main', 'showroom'),
            onHandQty: 20,
            reservedQty: 0,
            inTransitQty: 0,
            availableQty: 20,
            avgUnitCost: 400,
            totalValuation: 8000,
            updatedAt: '2026-05-10T08:00:00Z',
          },
        ],
        stockMovements: [],
        fabrics: [fab],
        actorId: 'u_tailor',
        actorName: 'Master Tailor',
        actorRole: 'tailor_master',
      },
      order
    );

    expect(delta.updatedOrder.actualMaterialCost).toBeCloseTo(1000, 2); // 2.5m * 400 AVCO
    expect(delta.newMovements[0].deltaQty).toBe(-2.5);
    expect(delta.newMovements[0].movementType).toBe('tailoring_consumption');
    expect(delta.newJournalLines.some((l) => l.accountCode === '1220' && l.debit === 1000)).toBe(true);
    expect(delta.newJournalLines.some((l) => l.accountCode === '1200' && l.credit === 1000)).toBe(true);
  });
});

describe('P1: Purchasing Lifecycle (PO -> GRN -> 3-Way Match -> Payment Allocation) & Authoritative Tax', () => {
  it('populates GRN lines for remaining PO quantities, performs 3-way match, and allocates vendor payments', () => {
    const po: InwardPurchaseOrder = {
      id: 'po_1',
      poNumber: 'PO-26-0001',
      supplierId: 'sup_1',
      supplierName: 'Kanchipuram Looms',
      locationId: 'loc_main',
      date: '2026-05-01',
      items: [
        {
          id: 'poi_1',
          fabricId: 'fab_silk_01',
          fabricName: 'Pure Banarasi Silk',
          fabricCode: 'SILK-001',
          category: 'Silk',
          orderedMeters: 50,
          receivedMeters: 20,
          unitCostRate: 300,
          taxPercent: 5,
          lineTotal: 15000,
        },
      ],
      subtotal: 15000,
      taxTotal: 750,
      grandTotal: 15750,
      status: 'partially_received',
      createdBy: 'Buyer',
    };

    const grnItems = buildGrnItemsFromPo(po);
    expect(grnItems).toHaveLength(1);
    expect(grnItems[0].billedMeters).toBe(30); // Remaining 50 - 20

    const grn: GoodsReceivedNote = {
      id: 'grn_1',
      grnNumber: 'GRN-001',
      purchaseOrderId: po.id,
      poNumber: po.poNumber,
      supplierId: po.supplierId,
      supplierName: po.supplierName,
      locationId: 'loc_main',
      date: '2026-05-05',
      items: grnItems,
      totalAcceptedAmount: 9000,
      totalShortageMeters: 0,
      status: 'verified_stocked',
      inspectedBy: 'Storekeeper',
    };

    const matched = evaluateThreeWayMatch({
      po,
      grn,
      invoiceLines: [
        {
          id: 'sil_1',
          poItemId: 'poi_1',
          grnItemId: grnItems[0].id,
          fabricId: 'fab_silk_01',
          fabricName: 'Pure Banarasi Silk',
          fabricCode: 'SILK-001',
          billedQty: 30,
          billedUnitCost: 300,
          taxPercent: 5,
          taxAmount: 450,
          lineTotal: 9450,
        },
      ],
    });
    expect(matched.status).toBe('matched');

    const overbilled = evaluateThreeWayMatch({
      po,
      grn,
      invoiceLines: [
        {
          id: 'sil_2',
          poItemId: 'poi_1',
          grnItemId: grnItems[0].id,
          fabricId: 'fab_silk_01',
          fabricName: 'Pure Banarasi Silk',
          fabricCode: 'SILK-001',
          billedQty: 35,
          billedUnitCost: 320,
          taxPercent: 5,
          taxAmount: 560,
          lineTotal: 11760,
        },
      ],
    });
    expect(overbilled.status).toBe('variance_hold');
    expect(overbilled.varianceAmount).toBeGreaterThan(0);

    const inv1: SupplierInvoice = {
      id: 'sinv_1',
      invoiceNumber: 'SINV-001',
      supplierBillNumber: 'BILL-88',
      supplierId: 'sup_1',
      supplierName: 'Kanchipuram Looms',
      locationId: 'loc_main',
      invoiceDate: '2026-05-06',
      dueDate: '2026-05-20',
      lines: [],
      subtotal: 9000,
      taxTotal: 450,
      grandTotal: 9450,
      paidAmount: 0,
      balanceDue: 9450,
      threeWayMatchStatus: 'matched',
      matchVarianceAmount: 0,
      status: 'posted',
      createdAt: '2026-05-06T00:00:00Z',
      createdBy: 'Accountant',
    };

    const alloc = allocatePaymentAcrossSupplierInvoices({
      paymentTransactionId: 'stx_1',
      supplierId: 'sup_1',
      paymentAmount: 5000,
      invoices: [inv1],
      allocatedDate: '2026-05-10',
      createdBy: 'Accountant',
    });
    expect(alloc.updatedInvoices[0].status).toBe('partially_paid');
    expect(alloc.updatedInvoices[0].balanceDue).toBe(4450);
    expect(alloc.allocations[0].allocatedAmount).toBe(5000);
    expect(alloc.unappliedCreditAmount).toBe(0);
  });

  it('aggregates authoritative line tax schedules without hardcoded 45%/55% revenue assumptions', () => {
    const line1 = computeAuthoritativeLineTax({
      quantity: 4,
      unitPrice: 500,
      taxRatePercent: 5,
      taxInclusivePricing: false,
      isTaxEnabled: true,
    });
    expect(line1.netTaxableAmount).toBe(2000);
    expect(line1.taxAmount).toBe(100);

    const fab = makeSampleFabric({ taxRatePercent: 12 });
    const sale: SaleTransaction = {
      id: 'sale_tax_1',
      invoiceNumber: 'INV-TAX-1',
      locationId: 'loc_main',
      customerName: 'Retail',
      customerPhone: '0770000000',
      date: '2026-05-10',
      items: [{ fabric: fab, quantity: 2, unitPrice: 1000, discountPercent: 0, discountAmount: 0, taxRatePercent: 12 }],
      subtotal: 2000,
      discountTotal: 0,
      taxTotal: 240,
      taxBreakdown: [{ taxRate: 12, taxableAmount: 2000, taxAmount: 240 }],
      loyaltyPointsUsed: 0,
      loyaltyDiscount: 0,
      loyaltyPointsEarned: 0,
      grandTotal: 2240,
      payments: { cash: 2240, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
      paymentStatus: 'paid',
      cashierName: 'Cashier',
    };

    const sched = aggregateAuthoritativeTaxSchedule([sale], [], 'loc_main');
    expect(sched.totalTaxableAmount).toBe(2000);
    expect(sched.totalOutputTax).toBe(240);
    expect(sched.slabs[0].cgstAmount).toBe(120);
    expect(sched.slabs[0].sgstAmount).toBe(120);
  });
});

describe('P0/P1/P2: Server Auth/RBAC, Idempotent Offline Sync, Warehouses, Pricing & SQL Export', () => {
  it('hashes credentials with scrypt, signs session tokens, and enforces single-use manager override tokens', () => {
    const { hash } = hashSecretScrypt('StrongPass!2026');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(verifySecretAgainstStoredHash('StrongPass!2026', hash)).toBe(true);
    expect(verifySecretAgainstStoredHash('WrongPass', hash)).toBe(false);

    const secret = 'test-signing-secret-for-vitest';
    const sessionToken = issueSessionTokenForUser(
      { id: 'staff_mgr', username: 'manager1', name: 'Branch Mgr', role: 'store_manager', assignedLocationId: 'loc_main' },
      secret
    );
    const decoded = verifyErpToken<{ role: string; assignedLocationId: string }>(sessionToken, secret);
    expect(decoded?.role).toBe('store_manager');
    expect(rolePermitsAction('cashier', 'sale_void')).toBe(false);
    expect(rolePermitsAction('store_manager', 'sale_void')).toBe(true);
    expect(userHasBranchAccess({ staffId: 's1', username: 'u1', role: 'cashier', assignedLocationId: 'loc_main', iat: 1, exp: Date.now() + 10000 }, 'loc_branch2')).toBe(false);

    const ovr = issueOverrideToken(
      { id: 'staff_mgr', name: 'Branch Mgr', role: 'store_manager' },
      'discount_override',
      'loc_main',
      secret
    );
    const firstUse = consumeOverrideToken(ovr, 'discount_override', 'loc_main', secret);
    expect(firstUse.valid).toBe(true);

    // Replay of single-use override token must fail
    const secondUse = consumeOverrideToken(ovr, 'discount_override', 'loc_main', secret);
    expect(secondUse.valid).toBe(false);
  });

  it('prevents duplicate posting in offline sync queue via idempotency keys across multiple operation types', async () => {
    const q1 = createOfflineQueueEnvelope({
      actionType: 'stock_adjustment',
      referenceId: 'adj_1',
      payload: { id: 'adj_1', deltaQty: -2 },
      idempotencyKey: 'idem_adj_1',
    });
    const q2 = createOfflineQueueEnvelope({
      actionType: 'customer_credit_payment',
      referenceId: 'pay_1',
      payload: { id: 'pay_1', amount: 500 },
      idempotencyKey: 'idem_pay_already_done',
    });

    let stockHandlerCalls = 0;
    let payHandlerCalls = 0;
    const res = await processTransactionalOfflineQueue({
      queue: [q1, q2],
      existingIdempotencyRecords: [
        {
          idempotencyKey: 'idem_pay_already_done',
          operationType: 'customer_credit_payment',
          status: 'applied',
          processedAt: '2026-05-10T00:00:00Z',
        },
      ],
      handlers: {
        stock_adjustment: async () => {
          stockHandlerCalls += 1;
          return { success: true, status: 'applied', resultDocId: 'mov_1' };
        },
        customer_credit_payment: async () => {
          payHandlerCalls += 1;
          return { success: true, status: 'applied', resultDocId: 'ctx_1' };
        },
      },
    });

    expect(stockHandlerCalls).toBe(1);
    expect(payHandlerCalls).toBe(0);
    expect(res.appliedCount).toBe(1);
    expect(res.duplicateCount).toBe(1);
    expect(res.updatedQueue).toHaveLength(0);
  });

  it('builds 5-level warehouse hierarchy, evaluates promo pricing, generates replenishment & storefront orders, and exports un-truncated sanitized SQL', () => {
    const loc = makeLocation('loc_main', 'Kattankudy Flagship', 'KTK');
    const warehouses = buildDefaultWarehouseHierarchy('RAZT Textiles', [loc]);
    expect(warehouses.some((w) => w.nodeType === 'company')).toBe(true);
    expect(warehouses.some((w) => w.nodeType === 'zone_bin')).toBe(true);
    expect(warehouses.some((w) => w.purposeType === 'in_transit')).toBe(true);

    const fab = makeSampleFabric({ stockByLocation: { loc_main: 5 }, minStockAlert: 20 });
    const promo = evaluatePromotionalPricing({
      fabric: fab,
      quantity: 10,
      baseUnitPrice: 1000,
      branchId: 'loc_main',
      rules: [
        {
          id: 'pr_1',
          name: 'Bulk 10m 15% Off',
          ruleType: 'percentage',
          discountValue: 15,
          minQty: 10,
          branchId: 'loc_main',
          active: true,
        },
      ],
    });
    expect(promo.effectiveUnitPrice).toBe(850);
    expect(promo.appliedRuleName).toBe('Bulk 10m 15% Off');

    const suggestions = generateReplenishmentSuggestions({
      fabrics: [fab],
      stockBalances: [],
      suppliers: [],
      branchId: 'loc_main',
    });
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].suggestedOrderQty).toBeGreaterThan(0);

    const webOrder = buildStorefrontOrder({
      customerName: 'Zainab',
      customerPhone: '0779998888',
      branchId: 'loc_main',
      paymentMethod: 'cash_on_delivery',
      items: [{ fabric: fab, quantity: 3 }],
    });
    expect(webOrder.orderNumber.startsWith('WEB-')).toBe(true);
    expect(webOrder.grandTotal).toBe(3000);

    const settings = makeStoreSettings();
    const backfill = buildNonDestructiveErpBackfill({
      storeSettings: settings,
      locations: [loc],
      fabrics: [fab],
      bankAccounts: [],
      cashTransactions: [],
      creditAccounts: [],
      suppliers: [],
    });
    expect(backfill.stockMovements[0].movementType).toBe('opening_stock');
    expect(backfill.journalEntries[0].sourceModule).toBe('opening_balance');

    const dump = generateCompleteErpSqlDump({
      storeSettings: settings,
      locations: [loc],
      warehouseLocations: backfill.warehouseLocations,
      fabrics: [fab],
      customers: [],
      suppliers: [],
      staffUsers: [
        {
          id: 'u_admin',
          name: 'Super Admin',
          username: 'admin',
          role: 'super_admin',
          password: 'PlaintextSecretShouldNeverBeExported',
          pin: '9999',
          passwordHash: 'scrypt$salt$hash',
          pinHash: 'scrypt$salt$pinhash',
          active: true,
          createdAt: '2026-05-01',
        },
      ],
      sales: [],
      returns: [],
      returnVouchers: [],
      shifts: [],
      cashTransactions: [],
      tailoringOrders: [],
      wholesaleOrders: [],
      dayClosingReports: [],
      stockTransferNotes: [],
      inwardPurchaseOrders: [],
      goodsReceivedNotes: [],
      supplierInvoices: [],
      supplierTransactions: [],
      paymentAllocations: [],
      customerCreditAccounts: [],
      customerCreditTxs: [],
      bankAccounts: [],
      chartOfAccounts: backfill.chartOfAccounts,
      fiscalPeriods: backfill.fiscalPeriods,
      journalEntries: backfill.journalEntries,
      journalLines: backfill.journalLines,
      stockBalances: backfill.stockBalances,
      stockMovements: backfill.stockMovements,
      auditEvents: [],
      syncIdempotencyKeys: [],
      systemAlerts: [],
      activityLogs: [],
    });

    expect(dump.tableCount).toBeGreaterThanOrEqual(18);
    expect(dump.sql).not.toContain('PlaintextSecretShouldNeverBeExported');
    expect(dump.json).not.toContain('PlaintextSecretShouldNeverBeExported');
  });
});
