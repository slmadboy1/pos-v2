import http from 'http';
import express from 'express';
import { afterAll, describe, expect, it } from 'vitest';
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
import { hashSecretScrypt } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import {
  AuditEvent,
  CashTransaction,
  ChartOfAccount,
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

const SIGNING_SECRET = 'parity_test_erp_signing_secret_32_bytes_ok';

function round2(n: number): number {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

function summarizeGlByAccountCode(lines: JournalLine[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const l of lines) {
    map[l.accountCode] = round2((map[l.accountCode] || 0) + Number(l.debit || 0) - Number(l.credit || 0));
  }
  return map;
}

function normalizeStockMap(balances: StockBalance[]): Record<string, { onHand: number; inTransit: number; available: number; avgCost: number; val: number }> {
  const out: Record<string, { onHand: number; inTransit: number; available: number; avgCost: number; val: number }> = {};
  for (const b of balances) {
    out[b.id] = {
      onHand: round2(b.onHandQty),
      inTransit: round2(b.inTransitQty || 0),
      available: round2(b.availableQty),
      avgCost: round2(b.avgUnitCost),
      val: round2(b.totalValuation),
    };
  }
  return out;
}

function applyDelta(
  state: {
    balances: StockBalance[];
    movements: StockMovement[];
    entries: JournalEntry[];
    lines: JournalLine[];
    audits: AuditEvent[];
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
  state.audits.push(...delta.newAuditEvents);
}

describe('Full 11-Operation Firestore/Orchestrator vs MySQL HTTP ACID Parity Suite', () => {
  const closers: Array<() => Promise<void>> = [];

  afterAll(async () => {
    while (closers.length > 0) {
      await closers.pop()!();
    }
  });

  it('produces identical stock quantities, AVCO valuation, COGS, GL account balances, AR/AP subledgers, tax, and 12/12 integrity across all 11 operations', async () => {
    const coa: ChartOfAccount[] = buildDefaultChartOfAccounts();
    const fp = buildDefaultFiscalPeriod('2026-11-15');
    const fabric: FabricItem = {
      id: 'fab_suiting_1',
      code: 'SUT-101',
      barcode: '8901122334455',
      name: 'Italian Tropical Wool',
      category: 'Wool',
      weave: 'Plain',
      color: 'Charcoal',
      colorHex: '#334155',
      widthInches: 58,
      gsm: 240,
      rollId: 'R-11',
      batchNumber: 'B-11',
      unit: 'meters',
      stockByLocation: { loc_main: 0, loc_branch_2: 0 },
      costPrice: 1000,
      retailPrice: 2000,
      wholesalePrice: 1600,
      minWholesaleQty: 10,
      taxRatePercent: 5,
      hsnCode: '5111',
      featuredImage: '',
      description: 'Fine suiting',
    };

    const po: InwardPurchaseOrder = {
      id: 'po_par_1',
      poNumber: 'PO-PAR-001',
      supplierId: 'sup_par_1',
      supplierName: 'Vardhman Textiles',
      locationId: 'loc_main',
      date: '2026-11-10',
      items: [
        {
          id: 'poi_par_1',
          fabricId: fabric.id,
          fabricName: fabric.name,
          fabricCode: fabric.code,
          category: 'Wool',
          orderedMeters: 100,
          receivedMeters: 0,
          unitCostRate: 1000,
          taxPercent: 0,
          lineTotal: 100000,
        },
      ],
      subtotal: 100000,
      taxTotal: 0,
      grandTotal: 100000,
      status: 'issued',
      createdBy: 'Admin',
    };

    // --- PATH A: Firestore / Domain Orchestrator Engine ---
    const fsSupplier: Supplier = {
      id: 'sup_par_1',
      name: 'Vardhman Textiles',
      companyName: 'Vardhman Textiles',
      category: 'Weaving Mill',
      contactPerson: 'Suresh',
      phone: '011223344',
      email: 'mill@example.com',
      city: 'Delhi',
      address: 'Mill Rd',
      totalPurchases: 0,
      paidAmount: 0,
      outstandingPayable: 0,
    };
    const fsCreditAcc: CustomerCreditAccount = {
      customerId: 'cust_par_1',
      customerName: 'Kavya Perera',
      customerPhone: '0775556677',
      creditLimit: 100000,
      creditPeriodDays: 30,
      totalCreditSales: 0,
      totalPaymentsReceived: 0,
      outstandingBalance: 0,
      isBlocked: false,
    };
    const fsState = {
      balances: [] as StockBalance[],
      movements: [] as StockMovement[],
      entries: [] as JournalEntry[],
      lines: [] as JournalLine[],
      audits: [] as AuditEvent[],
    };
    const makeFsSnap = (): ErpLedgerContextSnapshot => ({
      coa,
      fiscalPeriods: [fp],
      journalEntries: fsState.entries,
      stockBalances: fsState.balances,
      stockMovements: fsState.movements,
      fabrics: [fabric],
      actorId: 'usr_admin',
      actorName: 'Super Admin',
      actorRole: 'super_admin',
    });

    // --- PATH B: Real HTTP Express + ACID SQL Database ---
    const cluster = new AcidSqlCluster();
    const adminCred = hashSecretScrypt('admin_pass_123');
    cluster.seedTable('staff_users', [
      {
        id: 'usr_admin',
        name: 'Super Admin',
        username: 'admin',
        role: 'super_admin',
        assignedLocationId: 'all',
        active: 1,
      },
    ]);
    cluster.seedTable('staff_credentials_private', [
      {
        staffId: 'usr_admin',
        username: 'admin',
        passwordHash: adminCred.hash,
        pinHash: '',
        credentialSalt: adminCred.salt,
      },
    ]);
    cluster.seedTable('store_settings', [
      { id: 'store_main', featureModules: JSON.stringify({ negativeStockAllowed: false }) },
    ]);
    cluster.seedTable('fiscal_periods', [fp]);
    cluster.seedTable('fabrics', [fabric]);
    cluster.seedTable('suppliers', [
      {
        id: 'sup_par_1',
        name: 'Vardhman Textiles',
        totalPurchases: 0,
        paidAmount: 0,
        outstandingPayable: 0,
      },
    ]);
    cluster.seedTable('customers', [
      {
        id: 'cust_par_1',
        name: 'Kavya Perera',
        creditLimit: 100000,
        outstandingBalance: 0,
        totalPurchases: 0,
        loyaltyPoints: 0,
      },
    ]);
    cluster.seedTable('customer_credit_accounts', [
      {
        customerId: 'cust_par_1',
        customerName: 'Kavya Perera',
        customerPhone: '0775556677',
        creditLimit: 100000,
        creditPeriodDays: 30,
        totalCreditSales: 0,
        totalPaymentsReceived: 0,
        outstandingBalance: 0,
        isBlocked: 0,
      },
    ]);
    cluster.seedTable('inward_purchase_orders', [po]);

    const app = express();
    app.use(express.json({ limit: '5mb' }));
    registerErpServerRoutes({
      app,
      signingSecret: SIGNING_SECRET,
      apiRateLimiter: (_req, _res, next) => next(),
      getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'mysql' }),
      isPrivateOrRestrictedHost: () => null,
      formatMySqlError: (err) => err?.message || 'SQL Error',
      createConnection: cluster.createConnection,
    });
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    closers.push(() => new Promise<void>((r) => server.close(() => r())));
    const port = (server.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const postSql = async (path: string, body: any, headers: Record<string, string> = {}) => {
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    };
    const login = await postSql('/api/auth/login', { username: 'admin', password: 'admin_pass_123' });
    expect(login.status).toBe(200);
    const authHdr = { Authorization: `Bearer ${login.data.token}` };

    const assertParity = (stepName: string) => {
      const sqlBalances = cluster.getRows('stock_balances') as StockBalance[];
      const sqlLines = cluster.getRows('journal_lines') as JournalLine[];
      const fsStock = normalizeStockMap(fsState.balances);
      const sqlStock = normalizeStockMap(sqlBalances);
      expect(sqlStock, `Stock balance mismatch at [${stepName}]`).toEqual(fsStock);

      const fsGl = summarizeGlByAccountCode(fsState.lines);
      const sqlGl = summarizeGlByAccountCode(sqlLines);
      expect(sqlGl, `GL net balance mismatch at [${stepName}]`).toEqual(fsGl);

      const sqlAcc = cluster.getRows('customer_credit_accounts')[0];
      expect(round2(sqlAcc.outstandingBalance), `AR mismatch at [${stepName}]`).toBe(
        round2(fsCreditAcc.outstandingBalance)
      );

      const sqlSup = cluster.getRows('suppliers')[0];
      expect(round2(sqlSup.outstandingPayable), `AP mismatch at [${stepName}]`).toBe(
        round2(fsSupplier.outstandingPayable)
      );

      const sqlAudits = cluster.getRows('audit_events');
      expect(sqlAudits.length, `Audit count mismatch at [${stepName}]`).toBe(fsState.audits.length);
    };

    // OP 1: GRN (50m @ 1000 -> back_store)
    const grn: GoodsReceivedNote = {
      id: 'grn_par_1',
      grnNumber: 'GRN-PAR-001',
      purchaseOrderId: po.id,
      poNumber: po.poNumber,
      supplierId: fsSupplier.id,
      supplierName: fsSupplier.name,
      locationId: 'loc_main',
      date: '2026-11-11',
      items: [
        {
          id: 'grni_par_1',
          poItemId: 'poi_par_1',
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
      inspectedBy: 'Super Admin',
      status: 'verified_stocked',
    };
    applyDelta(fsState, orchestrateGrnErpEffects(makeFsSnap(), grn));
    const sqlGrn = await postSql('/api/erp/purchasing/grn', { idempotencyKey: 'par_grn_1', grn }, authHdr);
    expect(sqlGrn.status).toBe(200);
    assertParity('1. GRN');

    // OP 2: Stock Adjustments (stage 40m from back_store -> showroom + 1m showroom shrinkage test)
    applyDelta(
      fsState,
      orchestrateManualStockAdjustmentErpEffects(makeFsSnap(), {
        fabricId: fabric.id,
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_back_store',
        deltaQty: -40,
        movementType: 'stock_adjustment',
        reason: 'Issue 40m to showroom',
        idempotencyKey: 'par_adj_out',
      })
    );
    expect(
      (
        await postSql(
          '/api/erp/stock/adjust',
          {
            fabricId: fabric.id,
            fabricName: fabric.name,
            branchId: 'loc_main',
            warehouseLocationId: 'wh_loc_main_back_store',
            deltaQty: -40,
            movementType: 'stock_adjustment',
            reason: 'Issue 40m to showroom',
            idempotencyKey: 'par_adj_out',
          },
          authHdr
        )
      ).status
    ).toBe(200);

    applyDelta(
      fsState,
      orchestrateManualStockAdjustmentErpEffects(makeFsSnap(), {
        fabricId: fabric.id,
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        deltaQty: 40,
        unitCost: 1000,
        movementType: 'stock_adjustment',
        reason: 'Stage 40m in showroom',
        idempotencyKey: 'par_adj_in',
      })
    );
    expect(
      (
        await postSql(
          '/api/erp/stock/adjust',
          {
            fabricId: fabric.id,
            fabricName: fabric.name,
            branchId: 'loc_main',
            warehouseLocationId: 'wh_loc_main_showroom',
            deltaQty: 40,
            unitCost: 1000,
            movementType: 'stock_adjustment',
            reason: 'Stage 40m in showroom',
            idempotencyKey: 'par_adj_in',
          },
          authHdr
        )
      ).status
    ).toBe(200);

    // Also negative shrinkage adjustment (-2m @ 1000 -> DR 5200 Shrinkage 2000 / CR 1200 Inventory 2000)
    applyDelta(
      fsState,
      orchestrateManualStockAdjustmentErpEffects(makeFsSnap(), {
        fabricId: fabric.id,
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        deltaQty: -2,
        movementType: 'damage',
        reason: 'Water damage cut end',
        idempotencyKey: 'par_adj_shrink',
      })
    );
    expect(
      (
        await postSql(
          '/api/erp/stock/adjust',
          {
            fabricId: fabric.id,
            fabricName: fabric.name,
            branchId: 'loc_main',
            warehouseLocationId: 'wh_loc_main_showroom',
            deltaQty: -2,
            movementType: 'damage',
            reason: 'Water damage cut end',
            idempotencyKey: 'par_adj_shrink',
          },
          authHdr
        )
      ).status
    ).toBe(200);
    assertParity('2. Stock Adjustment');

    // OP 3: Supplier Invoice (matching 50m @ 1000)
    const invInput = {
      id: 'sinv_par_1',
      invoiceNumber: 'SINV-26-0001',
      supplierBillNumber: 'VT-881',
      supplierId: fsSupplier.id,
      supplierName: fsSupplier.name,
      purchaseOrderId: po.id,
      poNumber: po.poNumber,
      grnId: grn.id,
      grnNumber: grn.grnNumber,
      locationId: 'loc_main',
      invoiceDate: '2026-11-12',
      dueDate: '2026-12-12',
      lines: [
        {
          id: 'sil_par_1',
          poItemId: 'poi_par_1',
          grnItemId: 'grni_par_1',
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
      status: 'posted' as const,
    };
    const fsInvRes = orchestrateSupplierInvoiceErpEffects(makeFsSnap(), {
      invoiceInput: invInput,
      existingCount: 0,
      po,
      grn,
      existingInvoices: [],
    });
    fsSupplier.outstandingPayable += 50000;
    applyDelta(fsState, fsInvRes);

    const sqlInvRes = await postSql(
      '/api/erp/purchasing/invoice',
      { idempotencyKey: 'par_sinv_1', invoice: invInput, existingCount: 0 },
      authHdr
    );
    expect(sqlInvRes.status).toBe(200);
    expect(sqlInvRes.data.invoice.threeWayMatchStatus).toBe(fsInvRes.invoice.threeWayMatchStatus);
    assertParity('3. Supplier Invoice');

    // OP 4: Supplier Payment (20,000 bank transfer)
    const fsSupPay = orchestrateSupplierPaymentErpEffects(makeFsSnap(), {
      txId: 'spay_par_1',
      supplier: fsSupplier,
      locationId: 'loc_main',
      date: '2026-11-13',
      amount: 20000,
      paymentMethod: 'bank_transfer',
      referenceNumber: 'NEFT-PAR-1',
      existingInvoices: [fsInvRes.invoice],
    });
    fsSupplier.outstandingPayable -= 20000;
    applyDelta(fsState, fsSupPay);

    const sqlSupPay = await postSql(
      '/api/erp/purchasing/payment',
      {
        idempotencyKey: 'par_spay_1',
        paymentId: 'spay_par_1',
        supplierId: fsSupplier.id,
        supplierName: fsSupplier.name,
        locationId: 'loc_main',
        date: '2026-11-13',
        amount: 20000,
        paymentMethod: 'bank_transfer',
        referenceNumber: 'NEFT-PAR-1',
      },
      authHdr
    );
    expect(sqlSupPay.status).toBe(200);
    expect(sqlSupPay.data.updatedInvoices[0].balanceDue).toBe(fsSupPay.updatedInvoices[0].balanceDue);
    assertParity('4. Supplier Payment');

    // OP 5: POS Sale (10m @ 2000, 5% tax = 1000, grandTotal = 21000 -> 11000 cash + 10000 AR credit)
    const saleObj: SaleTransaction = {
      id: 'sale_par_1',
      invoiceNumber: 'INV-PAR-1001',
      locationId: 'loc_main',
      customerId: 'cust_par_1',
      customerName: 'Kavya Perera',
      customerPhone: '0775556677',
      date: '2026-11-14',
      items: [{ fabric, quantity: 10, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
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
      cashierName: 'Super Admin',
      idempotencyKey: 'par_sale_1',
    };
    const fsSaleRes = orchestrateSaleErpEffects(makeFsSnap(), saleObj);
    fsCreditAcc.outstandingBalance += 10000;
    applyDelta(fsState, fsSaleRes);

    const sqlSaleRes = await postSql(
      '/api/erp/sales/post',
      { idempotencyKey: 'par_sale_1', sale: saleObj },
      authHdr
    );
    expect(sqlSaleRes.status).toBe(200);
    expect(sqlSaleRes.data.costOfGoodsSold).toBe(fsSaleRes.updatedSale.costOfGoodsSold);
    assertParity('5. POS Sale');

    // OP 6: Customer AR Payment (4,000 cash)
    applyDelta(
      fsState,
      orchestrateCustomerPaymentErpEffects(makeFsSnap(), {
        txId: 'cctx_par_1',
        customerId: 'cust_par_1',
        customerName: 'Kavya Perera',
        locationId: 'loc_main',
        date: '2026-11-14',
        amount: 4000,
        paymentMode: 'cash',
        referenceNumber: 'RCPT-PAR-1',
      })
    );
    fsCreditAcc.outstandingBalance -= 4000;

    const sqlCustPay = await postSql(
      '/api/erp/credit/payment',
      {
        idempotencyKey: 'par_cpay_1',
        txId: 'cctx_par_1',
        customerId: 'cust_par_1',
        customerName: 'Kavya Perera',
        locationId: 'loc_main',
        amount: 4000,
        paymentMode: 'cash',
        referenceNumber: 'RCPT-PAR-1',
      },
      authHdr
    );
    expect(sqlCustPay.status).toBe(200);
    assertParity('6. Customer Payment');

    // OP 7: Sales Return (2m returned @ 4200 refund, tax reversed 200, COGS reversed 2000)
    const retRecord: ReturnExchangeRecord = {
      id: 'ret_par_1',
      returnNumber: 'RET-PAR-001',
      originalSaleId: saleObj.id,
      originalInvoiceNumber: saleObj.invoiceNumber,
      locationId: 'loc_main',
      customerId: 'cust_par_1',
      customerName: 'Kavya Perera',
      date: '2026-11-15',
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
      processedBy: 'Super Admin',
    };
    applyDelta(fsState, orchestrateReturnErpEffects(makeFsSnap(), retRecord, fsSaleRes.updatedSale));
    const sqlRetRes = await postSql(
      '/api/erp/returns/post',
      {
        idempotencyKey: 'par_ret_1',
        returnRecord: { ...retRecord, taxReversedTotal: 200 },
      },
      authHdr
    );
    expect(sqlRetRes.status).toBe(200);
    assertParity('7. Sales Return');

    // OP 8 & OP 9: Inter-Branch Transfer Dispatch (6m) + Receipt (5m received, 1m transit shortage loss)
    const stnDraft: StockTransferNote = {
      id: 'stn_par_1',
      stnNumber: 'STN-PAR-001',
      fromLocationId: 'loc_main',
      fromLocationName: 'Main',
      toLocationId: 'loc_branch_2',
      toLocationName: 'Branch 2',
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
      dispatchedBy: 'Super Admin',
      dispatchDate: '2026-11-15',
      timeline: [],
    };
    cluster.seedTable('stock_transfer_notes', [
      {
        id: stnDraft.id,
        stnNumber: stnDraft.stnNumber,
        sourceLocationId: 'loc_main',
        destinationLocationId: 'loc_branch_2',
        status: 'pending',
        inTransitDispatched: 0,
        items: stnDraft.items,
      },
    ]);

    const fsDisp = orchestrateTransferDispatchErpEffects(makeFsSnap(), stnDraft);
    applyDelta(fsState, fsDisp);
    const sqlDisp = await postSql(
      '/api/erp/transfers/dispatch',
      {
        idempotencyKey: 'par_tr_disp_1',
        transferId: stnDraft.id,
        stnNumber: stnDraft.stnNumber,
        fromBranchId: 'loc_main',
        toBranchId: 'loc_branch_2',
        items: stnDraft.items,
      },
      authHdr
    );
    expect(sqlDisp.status).toBe(200);
    assertParity('8. Transfer Dispatch');

    const fsRecv = orchestrateTransferReceiptErpEffects(makeFsSnap(), fsDisp.updatedStn, [
      { fabricId: fabric.id, metersReceived: 5 },
    ]);
    applyDelta(fsState, fsRecv);
    const sqlRecv = await postSql(
      '/api/erp/transfers/receive',
      {
        idempotencyKey: 'par_tr_rcv_1',
        transferId: stnDraft.id,
        stnNumber: stnDraft.stnNumber,
        fromBranchId: 'loc_main',
        toBranchId: 'loc_branch_2',
        items: stnDraft.items,
        verifiedItems: [{ fabricId: fabric.id, metersReceived: 5 }],
      },
      authHdr
    );
    expect(sqlRecv.status).toBe(200);
    assertParity('9. Transfer Receipt');

    // OP 10: Tailoring Consumption (3m -> DR 1220 Tailoring WIP / CR 1200 Inventory)
    const tlrOrder: TailoringOrder = {
      id: 'tlr_par_1',
      orderNumber: 'TLR-PAR-001',
      customerId: 'cust_par_1',
      customerName: 'Kavya Perera',
      customerPhone: '0775556677',
      garmentType: 'Two-Piece Suit',
      fabricProvidedByCustomer: false,
      linkedFabricId: fabric.id,
      fabricMetersConsumed: 3,
      bookingDate: '2026-11-15',
      deliveryDate: '2026-11-22',
      measurements: {},
      stitchingCharge: 9000,
      materialCharge: 6000,
      totalAmount: 15000,
      advancePaid: 0,
      balanceDue: 15000,
      status: 'fabric_cut',
      locationId: 'loc_main',
      takenBy: 'Super Admin',
    };
    cluster.seedTable('tailoring_orders', [tlrOrder]);
    const fsTlr = orchestrateTailoringConsumptionErpEffects(makeFsSnap(), tlrOrder);
    applyDelta(fsState, fsTlr);
    const sqlTlr = await postSql(
      '/api/erp/tailoring/consume',
      { idempotencyKey: 'par_tlr_1', order: tlrOrder },
      authHdr
    );
    expect(sqlTlr.status).toBe(200);
    expect(sqlTlr.data.actualMaterialCost).toBe(fsTlr.updatedOrder.actualMaterialCost);
    assertParity('10. Tailoring Consumption');

    // OP 11: Cash Petty Expense (500 cash out)
    const cashExp: CashTransaction = {
      id: 'cash_par_1',
      date: '2026-11-15',
      locationId: 'loc_main',
      type: 'cash_out',
      category: 'petty_cash',
      amount: 500,
      description: 'Garment steamer filter',
      handledBy: 'Super Admin',
      fromType: 'cash_drawer',
    };
    applyDelta(fsState, orchestrateCashExpenseErpEffects(makeFsSnap(), cashExp));
    const sqlExp = await postSql(
      '/api/erp/cash/expense',
      { idempotencyKey: 'par_exp_1', cashTx: cashExp },
      authHdr
    );
    expect(sqlExp.status).toBe(200);
    assertParity('11. Cash Expense');

    // Final Balance Sheet, AR/AP Control Reconciliation, and 12/12 Integrity Check on BOTH engines
    const fsBs = computeBalanceSheetFromGl(coa, fsState.entries, fsState.lines);
    const sqlBs = computeBalanceSheetFromGl(
      coa,
      cluster.getRows('journal_entries') as JournalEntry[],
      cluster.getRows('journal_lines') as JournalLine[]
    );
    expect(fsBs.isBalanced).toBe(true);
    expect(sqlBs.isBalanced).toBe(true);
    expect(sqlBs.totalAssets).toBe(fsBs.totalAssets);
    expect(sqlBs.totalLiabilities).toBe(fsBs.totalLiabilities);
    expect(sqlBs.totalEquity).toBe(fsBs.totalEquity);

    const fsArAp = reconcileArApSubledgersWithGl({
      coa,
      entries: fsState.entries,
      lines: fsState.lines,
      creditAccounts: [fsCreditAcc],
      suppliers: [fsSupplier],
    });
    expect(fsArAp.arReconciled).toBe(true);
    expect(fsArAp.apReconciled).toBe(true);

    const fsReport = runErpIntegrityCheck({
      chartOfAccounts: coa,
      fiscalPeriods: [fp],
      journalEntries: fsState.entries,
      journalLines: fsState.lines,
      stockBalances: fsState.balances,
      stockMovements: fsState.movements,
      fabrics: [fabric],
      creditAccounts: [fsCreditAcc],
      suppliers: [fsSupplier],
      supplierInvoices: fsSupPay.updatedInvoices,
      sales: [fsSaleRes.updatedSale],
      stockTransferNotes: [fsRecv.updatedStn],
      goodsReceivedNotes: [grn],
      storeAllowsNegativeStock: false,
    });
    expect(fsReport.overallStatus).toBe('PASS');
    expect(fsReport.passedCount).toBe(12);

    const sqlReportRes = await postSql('/api/erp/integrity-check', {}, authHdr);
    expect(sqlReportRes.status).toBe(200);
    expect(sqlReportRes.data.report.overallStatus).toBe('PASS');
    expect(sqlReportRes.data.report.passedCount).toBe(12);
    expect(sqlReportRes.data.report.criticalCount).toBe(0);
    expect(sqlReportRes.data.report.warningCount).toBe(0);
  });
});
