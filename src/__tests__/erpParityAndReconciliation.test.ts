import { describe, expect, it } from 'vitest';
import {
  buildDefaultChartOfAccounts,
  buildDefaultFiscalPeriod,
  computeBalanceSheetFromGl,
  reconcileArApSubledgersWithGl,
} from '../erp/accountingEngine';
import {
  ErpLedgerContextSnapshot,
  ErpMutationDelta,
  orchestrateCashExpenseErpEffects,
  orchestrateCustomerPaymentErpEffects,
  orchestrateGrnErpEffects,
  orchestrateManualStockAdjustmentErpEffects,
  orchestrateReturnErpEffects,
  orchestrateSaleErpEffects,
  orchestrateSupplierInvoiceErpEffects,
  orchestrateSupplierPaymentErpEffects,
  orchestrateTailoringConsumptionErpEffects,
  orchestrateTransferDispatchErpEffects,
  orchestrateTransferReceiptErpEffects,
} from '../erp/erpOrchestrator';
import { runErpIntegrityCheck } from '../erp/integrityChecker';
import {
  CashTransaction,
  CustomerCreditAccount,
  FabricItem,
  GoodsReceivedNote,
  InwardPurchaseOrder,
  JournalEntry,
  JournalLine,
  ReturnExchangeRecord,
  SaleTransaction,
  StockBalance,
  StockMovement,
  StockTransferNote,
  Supplier,
  SupplierInvoice,
  TailoringOrder,
} from '../types';

function applyDeltaToState(
  state: {
    balances: StockBalance[];
    movements: StockMovement[];
    entries: JournalEntry[];
    lines: JournalLine[];
  },
  delta: ErpMutationDelta
) {
  for (const nb of delta.newBalances) {
    const idx = state.balances.findIndex((b) => b.id === nb.id);
    if (idx >= 0) state.balances[idx] = nb;
    else state.balances.push(nb);
  }
  state.movements.push(...delta.newMovements);
  state.entries.push(...delta.newJournalEntries);
  state.lines.push(...delta.newJournalLines);
}

describe('ERP End-to-End Parity, AR/AP Reconciliation & 12-Invariant Integrity Suite', () => {
  it('maintains DR=CR, AVCO stock valuation parity, AR/AP control parity, and passes all 12 invariants across every lifecycle event', () => {
    const coa = buildDefaultChartOfAccounts();
    const fiscalPeriods = [buildDefaultFiscalPeriod('2026-11-15')];
    const fabric: FabricItem = {
      id: 'fab_merino_1',
      code: 'MRN-01',
      barcode: '8900001112223',
      name: 'Super 120s Merino Suiting',
      category: 'Wool',
      weave: 'Twill',
      color: 'Navy',
      colorHex: '#1e3a8a',
      widthInches: 58,
      gsm: 260,
      rollId: 'R-90',
      batchNumber: 'B-90',
      unit: 'meters',
      stockByLocation: { loc_main: 0, loc_branch_2: 0 },
      costPrice: 1000,
      retailPrice: 2000,
      wholesalePrice: 1600,
      minWholesaleQty: 20,
      taxRatePercent: 5,
      hsnCode: '5111',
      featuredImage: '',
      description: 'Fine suiting',
    };

    const supplier: Supplier = {
      id: 'sup_1',
      name: 'Raymond Mills Ltd',
      companyName: 'Raymond Mills Ltd',
      category: 'Weaving Mill',
      contactPerson: 'Vikram',
      phone: '0112233445',
      email: 'sales@mills.example',
      city: 'Mumbai',
      address: 'Mill Road',
      totalPurchases: 0,
      paidAmount: 0,
      outstandingPayable: 0,
    };

    const creditAccount: CustomerCreditAccount = {
      customerId: 'cust_1',
      customerName: 'Aarav Fernando',
      customerPhone: '0770001122',
      creditLimit: 50000,
      creditPeriodDays: 30,
      totalCreditSales: 0,
      totalPaymentsReceived: 0,
      outstandingBalance: 0,
      isBlocked: false,
    };

    const ledgerState = {
      balances: [] as StockBalance[],
      movements: [] as StockMovement[],
      entries: [] as JournalEntry[],
      lines: [] as JournalLine[],
    };

    const makeSnap = (): ErpLedgerContextSnapshot => ({
      coa,
      fiscalPeriods,
      journalEntries: ledgerState.entries,
      stockBalances: ledgerState.balances,
      stockMovements: ledgerState.movements,
      fabrics: [fabric],
      actorId: 'usr_superadmin',
      actorName: 'Admin',
      actorRole: 'super_admin',
    });

    // 1. GRN Receipt: 50m @ 1000 -> moves into back_store, recalculates AVCO = 1000, DR Inventory 50000 / CR GRNI 50000
    const po: InwardPurchaseOrder = {
      id: 'po_1',
      poNumber: 'PO-26-001',
      supplierId: 'sup_1',
      supplierName: supplier.name,
      locationId: 'loc_main',
      date: '2026-11-10',
      items: [
        {
          id: 'poi_1',
          fabricId: fabric.id,
          fabricName: fabric.name,
          fabricCode: fabric.code,
          category: 'Wool',
          orderedMeters: 50,
          receivedMeters: 50,
          unitCostRate: 1000,
          taxPercent: 0,
          lineTotal: 50000,
        },
      ],
      subtotal: 50000,
      taxTotal: 0,
      grandTotal: 50000,
      status: 'fully_received',
      createdBy: 'Admin',
    };
    const grn: GoodsReceivedNote = {
      id: 'grn_1',
      grnNumber: 'GRN-26-001',
      purchaseOrderId: po.id,
      poNumber: po.poNumber,
      supplierId: 'sup_1',
      supplierName: supplier.name,
      locationId: 'loc_main',
      date: '2026-11-11',
      items: [
        {
          id: 'grni_1',
          poItemId: 'poi_1',
          fabricId: fabric.id,
          fabricIdTarget: fabric.id,
          fabricName: fabric.name,
          fabricCode: fabric.code,
          billedMeters: 50,
          actualMetersReceived: 50,
          shortageMeters: 0,
          rejectedMeters: 0,
          acceptedMeters: 50,
          unitCostRate: 1000,
          lineAcceptedAmount: 50000,
        },
      ],
      totalAcceptedAmount: 50000,
      totalShortageMeters: 0,
      inspectedBy: 'Admin',
      status: 'verified_stocked',
    };
    const grnDelta = orchestrateGrnErpEffects(makeSnap(), grn);
    applyDeltaToState(ledgerState, grnDelta);

    // Move 40m into showroom for retail/transfer/tailoring (simulate branch back_store -> showroom receipt via manual adjustment + offset, or adjust showroom opening)
    // Better: adjust showroom by +40m @ 1000 & back_store by -40m @ 1000 so Inventory 1200 stays net 50,000!
    const toShowroom = orchestrateManualStockAdjustmentErpEffects(makeSnap(), {
      fabricId: fabric.id,
      branchId: 'loc_main',
      warehouseLocationId: 'wh_loc_main_showroom',
      deltaQty: 40,
      unitCost: 1000,
      movementType: 'stock_adjustment',
      reason: 'Stage 40m to showroom',
    });
    applyDeltaToState(ledgerState, toShowroom);
    const fromBackstore = orchestrateManualStockAdjustmentErpEffects(makeSnap(), {
      fabricId: fabric.id,
      branchId: 'loc_main',
      warehouseLocationId: 'wh_loc_main_back_store',
      deltaQty: -40,
      movementType: 'stock_adjustment',
      reason: 'Issue 40m from back store to showroom',
    });
    applyDeltaToState(ledgerState, fromBackstore);

    // 2. Supplier Invoice matching PO + GRN -> clears GRNI 2020 and credits AP 2010
    const supInvRes = orchestrateSupplierInvoiceErpEffects(makeSnap(), {
      invoiceInput: {
        supplierBillNumber: 'MILL-BILL-88',
        supplierId: supplier.id,
        supplierName: supplier.name,
        purchaseOrderId: po.id,
        poNumber: po.poNumber,
        grnId: grn.id,
        grnNumber: grn.grnNumber,
        locationId: 'loc_main',
        invoiceDate: '2026-11-12',
        dueDate: '2026-12-12',
        lines: [
          {
            id: 'sil_1',
            poItemId: 'poi_1',
            grnItemId: 'grni_1',
            fabricId: fabric.id,
            fabricName: fabric.name,
            fabricCode: fabric.code,
            billedQty: 50,
            billedUnitCost: 1000,
            taxPercent: 0,
            taxAmount: 0,
            lineTotal: 50000,
          },
        ],
        subtotal: 50000,
        taxTotal: 0,
        grandTotal: 50000,
        paidAmount: 0,
        balanceDue: 50000,
        status: 'posted',
      },
      existingCount: 0,
      po,
      grn,
      existingInvoices: [],
    });
    expect(supInvRes.invoice.threeWayMatchStatus).toBe('matched');
    supplier.outstandingPayable = 50000;
    applyDeltaToState(ledgerState, supInvRes);

    // 3. Supplier Payment (20,000 partial payment) -> allocates across invoice and reduces AP 2010 to 30,000
    const supPayRes = orchestrateSupplierPaymentErpEffects(makeSnap(), {
      txId: 'stx_1',
      supplier,
      locationId: 'loc_main',
      date: '2026-11-13',
      amount: 20000,
      paymentMethod: 'bank_transfer',
      referenceNumber: 'NEFT-8801',
      existingInvoices: [supInvRes.invoice],
    });
    expect(supPayRes.newAllocations.length).toBe(1);
    expect(supPayRes.updatedInvoices[0].balanceDue).toBe(30000);
    expect(supPayRes.updatedInvoices[0].status).toBe('partially_paid');
    supplier.outstandingPayable = 30000;
    applyDeltaToState(ledgerState, supPayRes);

    // 4. POS Sale: 10m sold @ 2000 (5% tax = 1000, total 21,000; 11,000 cash + 10,000 credit AR)
    const sale: SaleTransaction = {
      id: 'sale_2001',
      invoiceNumber: 'INV-2026-2001',
      locationId: 'loc_main',
      customerId: 'cust_1',
      customerName: 'Aarav Fernando',
      customerPhone: '0770001122',
      date: '2026-11-14',
      items: [
        {
          fabric,
          quantity: 10,
          unitPrice: 2000,
          discountPercent: 0,
          taxRatePercent: 5,
        },
      ],
      subtotal: 20000,
      discountTotal: 0,
      taxTotal: 1000,
      taxBreakdown: [{ taxRate: 5, taxableAmount: 20000, taxAmount: 1000 }],
      loyaltyPointsUsed: 0,
      loyaltyDiscount: 0,
      loyaltyPointsEarned: 200,
      grandTotal: 21000,
      payments: { cash: 11000, card: 0, cheque: 0, creditHandExchange: 10000, upiOnline: 0 },
      paymentStatus: 'partial',
      cashierName: 'Admin',
      idempotencyKey: 'idem_sale_2001',
    };
    const saleDelta = orchestrateSaleErpEffects(makeSnap(), sale, { allowNegativeStock: false });
    expect(saleDelta.updatedSale.costOfGoodsSold).toBe(10000);
    creditAccount.outstandingBalance += 10000;
    applyDeltaToState(ledgerState, saleDelta);

    // 5. Customer Credit Payment (4,000 cash -> AR drops from 10,000 to 6,000)
    const custPayDelta = orchestrateCustomerPaymentErpEffects(makeSnap(), {
      txId: 'cctx_1',
      customerId: 'cust_1',
      customerName: 'Aarav Fernando',
      locationId: 'loc_main',
      date: '2026-11-14',
      amount: 4000,
      paymentMode: 'cash',
      referenceNumber: 'RCPT-01',
    });
    creditAccount.outstandingBalance -= 4000;
    applyDeltaToState(ledgerState, custPayDelta);

    // 6. Sales Return: 2m returned (4,200 cash refund, tax reversed 200, COGS reversed 2,000)
    const retRecord: ReturnExchangeRecord = {
      id: 'ret_1',
      returnNumber: 'RET-2001',
      originalInvoiceNumber: sale.invoiceNumber,
      originalSaleId: sale.id,
      date: '2026-11-15',
      locationId: 'loc_main',
      customerId: 'cust_1',
      customerName: 'Aarav Fernando',
      type: 'cash_refund',
      returnedItems: [
        {
          fabricId: fabric.id,
          fabricName: fabric.name,
          fabricCode: fabric.code,
          quantity: 2,
          unitPrice: 2000,
          refundAmount: 4200,
        },
      ],
      totalRefundValue: 4200,
      differenceAmount: -4200,
      settlementMethod: 'cash',
      processedBy: 'Admin',
    };
    const retDelta = orchestrateReturnErpEffects(makeSnap(), retRecord, saleDelta.updatedSale);
    applyDeltaToState(ledgerState, retDelta);

    // 7. Transfer Dispatch (6m) + Receipt (5m received, 1m transit shortage loss)
    const stnDraft: StockTransferNote = {
      id: 'stn_201',
      stnNumber: 'STN-26-201',
      fromLocationId: 'loc_main',
      fromLocationName: 'Main Showroom',
      toLocationId: 'loc_branch_2',
      toLocationName: 'Kandy Boutique',
      status: 'on_the_way',
      items: [
        {
          fabricId: fabric.id,
          fabricName: fabric.name,
          fabricCode: fabric.code,
          metersToTransfer: 6,
        },
      ],
      totalMeters: 6,
      dispatchedBy: 'Admin',
      dispatchDate: '2026-11-15',
      timeline: [],
    };
    const stnOut = orchestrateTransferDispatchErpEffects(makeSnap(), stnDraft);
    applyDeltaToState(ledgerState, stnOut);
    const originBalMid = ledgerState.balances.find(
      (b) => b.id === `${fabric.id}__base__wh_loc_main_showroom`
    );
    expect(originBalMid?.inTransitQty).toBe(6);

    const stnIn = orchestrateTransferReceiptErpEffects(makeSnap(), stnOut.updatedStn, [
      { fabricId: fabric.id, metersReceived: 5 },
    ]);
    applyDeltaToState(ledgerState, stnIn);
    const originBalAfter = ledgerState.balances.find(
      (b) => b.id === `${fabric.id}__base__wh_loc_main_showroom`
    );
    expect(originBalAfter?.inTransitQty).toBe(0);

    // 8. Tailoring Cloth Consumption: 3m issued to Tailoring WIP 1220
    const tlrOrder: TailoringOrder = {
      id: 'tlr_1',
      orderNumber: 'TLR-1001',
      customerId: 'cust_1',
      customerName: 'Aarav Fernando',
      customerPhone: '0770001122',
      garmentType: 'Men Suit',
      fabricProvidedByCustomer: false,
      linkedFabricId: fabric.id,
      fabricMetersConsumed: 3,
      bookingDate: '2026-11-15',
      deliveryDate: '2026-11-20',
      measurements: {},
      stitchingCharge: 8000,
      materialCharge: 6000,
      totalAmount: 14000,
      advancePaid: 0,
      balanceDue: 14000,
      status: 'fabric_cut',
      locationId: 'loc_main',
      takenBy: 'Admin',
    };
    const tlrDelta = orchestrateTailoringConsumptionErpEffects(makeSnap(), tlrOrder);
    applyDeltaToState(ledgerState, tlrDelta);

    // 9. Cash Petty Expense: 500 cash out
    const cashExp: CashTransaction = {
      id: 'cash_exp_1',
      date: '2026-11-15',
      locationId: 'loc_main',
      type: 'cash_out',
      category: 'petty_cash',
      amount: 500,
      description: 'Steam iron maintenance',
      handledBy: 'Admin',
      fromType: 'cash_drawer',
    };
    const expDelta = orchestrateCashExpenseErpEffects(makeSnap(), cashExp);
    applyDeltaToState(ledgerState, expDelta);

    // Verify AR/AP reconciliation & Balance Sheet
    const arAp = reconcileArApSubledgersWithGl({
      coa,
      entries: ledgerState.entries,
      lines: ledgerState.lines,
      creditAccounts: [creditAccount],
      suppliers: [supplier],
    });
    expect(arAp.arSubledgerTotal).toBe(6000);
    expect(arAp.arGlControlBalance).toBe(6000);
    expect(arAp.arReconciled).toBe(true);
    expect(arAp.apSubledgerTotal).toBe(30000);
    expect(arAp.apGlControlBalance).toBe(30000);
    expect(arAp.apReconciled).toBe(true);

    const bs = computeBalanceSheetFromGl(coa, ledgerState.entries, ledgerState.lines);
    expect(bs.isBalanced).toBe(true);

    // Run full 12-Invariant ERP Integrity Audit -> MUST PASS 12/12
    const report = runErpIntegrityCheck({
      chartOfAccounts: coa,
      fiscalPeriods,
      journalEntries: ledgerState.entries,
      journalLines: ledgerState.lines,
      stockBalances: ledgerState.balances,
      stockMovements: ledgerState.movements,
      fabrics: [fabric],
      creditAccounts: [creditAccount],
      suppliers: [supplier],
      supplierInvoices: supPayRes.updatedInvoices,
      sales: [saleDelta.updatedSale],
      stockTransferNotes: [stnIn.updatedStn],
      goodsReceivedNotes: [grn],
      storeAllowsNegativeStock: false,
    });

    expect(report.invariants.length).toBe(12);
    expect(report.criticalCount).toBe(0);
    expect(report.warningCount).toBe(0);
    expect(report.passedCount).toBe(12);
    expect(report.overallStatus).toBe('PASS');
  });

  it('detects ledger drift, negative stock, AR/AP subledger mismatch, duplicate GRN billing, and unaudited voids in integrityChecker', () => {
    const coa = buildDefaultChartOfAccounts();
    const report = runErpIntegrityCheck({
      chartOfAccounts: coa,
      journalEntries: [
        {
          id: 'je_bad',
          entryNumber: 'JE-0001',
          postingDate: '2026-11-15',
          fiscalPeriodId: 'fp_2026-11',
          locationId: 'loc_main',
          sourceModule: 'manual_journal',
          sourceDocumentId: 'doc_1',
          description: 'Corrupt unbalanced entry',
          status: 'posted',
          idempotencyKey: 'dup_key',
          createdBy: 'Test',
          createdAt: '2026-11-15T10:00:00.000Z',
          totalDebit: 500,
          totalCredit: 400,
          linesCount: 2,
        },
        {
          id: 'je_dup',
          entryNumber: 'JE-0002',
          postingDate: '2026-11-15',
          fiscalPeriodId: 'fp_2026-11',
          locationId: 'loc_main',
          sourceModule: 'manual_journal',
          sourceDocumentId: 'doc_2',
          description: 'Duplicate idempotency key entry',
          status: 'posted',
          idempotencyKey: 'dup_key',
          createdBy: 'Test',
          createdAt: '2026-11-15T10:01:00.000Z',
          totalDebit: 100,
          totalCredit: 100,
          linesCount: 0,
        },
      ],
      journalLines: [
        {
          id: 'jl_orphan',
          journalEntryId: 'missing_je',
          lineNumber: 1,
          accountId: 'coa_1010',
          accountCode: '1010',
          accountName: 'Cash',
          debit: 100,
          credit: 0,
          locationId: 'loc_main',
        },
      ],
      stockBalances: [
        {
          id: 'fab_1__base__wh_loc_main_showroom',
          fabricId: 'fab_1',
          variantId: 'base',
          branchId: 'loc_main',
          warehouseLocationId: 'wh_loc_main_showroom',
          onHandQty: -5,
          reservedQty: 0,
          inTransitQty: 0,
          availableQty: 99, // Invalid available math too
          avgUnitCost: 100,
          totalValuation: 0,
          updatedAt: '2026-11-15T10:00:00.000Z',
        },
      ],
      stockMovements: [],
      creditAccounts: [
        {
          customerId: 'c1',
          customerName: 'Drift Customer',
          customerPhone: '123',
          creditLimit: 1000,
          creditPeriodDays: 30,
          totalCreditSales: 500,
          totalPaymentsReceived: 0,
          outstandingBalance: 500,
          isBlocked: false,
        },
      ],
      suppliers: [
        {
          id: 's1',
          name: 'Drift Mill',
          companyName: 'Drift Mill',
          category: 'Weaving Mill',
          contactPerson: 'A',
          phone: '1',
          email: 'a@b.c',
          city: 'X',
          address: 'Y',
          totalPurchases: 800,
          paidAmount: 0,
          outstandingPayable: 800,
        },
      ],
      supplierInvoices: [
        {
          id: 'sinv_a',
          invoiceNumber: 'SINV-1',
          supplierBillNumber: 'B1',
          supplierId: 's1',
          supplierName: 'Drift Mill',
          grnId: 'grn_shared',
          locationId: 'loc_main',
          invoiceDate: '2026-11-15',
          dueDate: '2026-11-30',
          lines: [],
          subtotal: 400,
          taxTotal: 0,
          grandTotal: 400,
          paidAmount: 0,
          balanceDue: 400,
          threeWayMatchStatus: 'matched',
          matchVarianceAmount: 0,
          status: 'posted',
          createdBy: 'Admin',
          createdAt: '2026-11-15',
        },
        {
          id: 'sinv_b',
          invoiceNumber: 'SINV-2',
          supplierBillNumber: 'B2',
          supplierId: 's1',
          supplierName: 'Drift Mill',
          grnId: 'grn_shared',
          locationId: 'loc_main',
          invoiceDate: '2026-11-15',
          dueDate: '2026-11-30',
          lines: [],
          subtotal: 400,
          taxTotal: 0,
          grandTotal: 400,
          paidAmount: 0,
          balanceDue: 400,
          threeWayMatchStatus: 'matched',
          matchVarianceAmount: 0,
          status: 'posted',
          createdBy: 'Admin',
          createdAt: '2026-11-15',
        },
      ],
      sales: [
        {
          id: 'sale_void_no_reason',
          invoiceNumber: 'INV-VOID-1',
          locationId: 'loc_main',
          customerName: 'Walk-in',
          customerPhone: '',
          date: '2026-11-15',
          items: [],
          subtotal: 100,
          discountTotal: 0,
          taxTotal: 0,
          taxBreakdown: [],
          loyaltyPointsUsed: 0,
          loyaltyDiscount: 0,
          loyaltyPointsEarned: 0,
          grandTotal: 100,
          payments: { cash: 100, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
          paymentStatus: 'paid',
          status: 'VOIDED',
          cashierName: 'Cashier',
        },
      ],
      storeAllowsNegativeStock: false,
    });

    expect(report.overallStatus).toBe('CRITICAL');
    expect(report.criticalCount).toBeGreaterThanOrEqual(8);
    const byCode = new Map(report.invariants.map((i) => [i.code, i]));
    expect(byCode.get('GL_DOUBLE_ENTRY_BALANCE')?.status).toBe('CRITICAL');
    expect(byCode.get('GL_LINES_REFERENTIAL_INTEGRITY')?.status).toBe('CRITICAL');
    expect(byCode.get('SKU_MOVEMENT_RECONCILIATION')?.status).toBe('CRITICAL');
    expect(byCode.get('STOCK_BALANCE_MATH_CONSISTENCY')?.status).toBe('CRITICAL');
    expect(byCode.get('NEGATIVE_STOCK_POLICY')?.status).toBe('CRITICAL');
    expect(byCode.get('AR_SUBLEDGER_1100_PARITY')?.status).toBe('CRITICAL');
    expect(byCode.get('AP_SUBLEDGER_2010_PARITY')?.status).toBe('CRITICAL');
    expect(byCode.get('GRNI_AND_THREE_WAY_MATCH')?.status).toBe('CRITICAL');
    expect(byCode.get('IDEMPOTENCY_AND_DUPLICATE_GUARDS')?.status).toBe('CRITICAL');
  });
});
