import http from 'http';
import express from 'express';
import { afterAll, describe, expect, it } from 'vitest';
import { buildDefaultChartOfAccounts, buildDefaultFiscalPeriod, computeTrialBalance } from '../erp/accountingEngine';
import { hashSecretScrypt } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { FabricItem } from '../types';

const SIGNING_SECRET = 'final_business_integrity_signing_secret_32_bytes_min';

function makeFabric(overrides: Partial<FabricItem> = {}): FabricItem {
  return {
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
    ...overrides,
  };
}

function roundMoney(v: number): number {
  return Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
}

describe('Final Business Integrity Verification (55+ Mixed ERP Transactions Across All 11 Modules)', () => {
  const openClosers: Array<() => Promise<void>> = [];

  afterAll(async () => {
    while (openClosers.length > 0) {
      await openClosers.pop()!();
    }
  });

  it('executes 55+ mixed transactions across all 11 operations and passes 12/12 integrity + full GL/Subledger/Cash/Tax/COGS parity', async () => {
    const cluster = new AcidSqlCluster();
    const adminCred = hashSecretScrypt('admin_pass_123');
    cluster.seedTable('staff_users', [
      { id: 'usr_admin', name: 'Super Admin', username: 'admin', role: 'super_admin', assignedLocationId: 'all', active: 1 },
    ]);
    cluster.seedTable('staff_credentials_private', [
      { staffId: 'usr_admin', username: 'admin', passwordHash: adminCred.hash, credentialSalt: adminCred.salt },
    ]);
    cluster.seedTable('store_settings', [
      { id: 'store_main', featureModules: JSON.stringify({ negativeStockAllowed: false }) },
    ]);
    cluster.seedTable('fiscal_periods', [buildDefaultFiscalPeriod('2026-11-15')]);

    const fabWool = makeFabric({ id: 'fab_wool', code: 'WL-01', name: 'Merino Wool', costPrice: 1000, taxRatePercent: 5 });
    const fabSilk = makeFabric({ id: 'fab_silk', code: 'SL-02', name: 'Mulberry Silk', costPrice: 1500, taxRatePercent: 5 });

    cluster.seedTable('fabrics', [fabWool, fabSilk]);
    cluster.seedTable('suppliers', [
      { id: 'sup_1', name: 'Heritage Mills', totalPurchases: 0, paidAmount: 0, outstandingPayable: 0 },
    ]);
    cluster.seedTable('customers', [
      { id: 'cust_1', name: 'Rohan De Silva', creditLimit: 500000, outstandingBalance: 0, totalPurchases: 0, loyaltyPoints: 0 },
    ]);
    cluster.seedTable('customer_credit_accounts', [
      {
        customerId: 'cust_1',
        customerName: 'Rohan De Silva',
        creditLimit: 500000,
        creditPeriodDays: 30,
        totalCreditSales: 0,
        totalPaymentsReceived: 0,
        outstandingBalance: 0,
        isBlocked: 0,
      },
    ]);
    cluster.seedTable('inward_purchase_orders', [
      {
        id: 'po_int_1',
        poNumber: 'PO-26-900',
        supplierId: 'sup_1',
        supplierName: 'Heritage Mills',
        locationId: 'loc_main',
        status: 'approved',
        items: [
          { id: 'poi_w', fabricId: 'fab_wool', orderedMeters: 500, receivedMeters: 0, unitCostRate: 1000 },
          { id: 'poi_s', fabricId: 'fab_silk', orderedMeters: 500, receivedMeters: 0, unitCostRate: 1500 },
        ],
      },
    ]);

    const app = express();
    app.use(express.json({ limit: '5mb' }));
    registerErpServerRoutes({
      app,
      signingSecret: SIGNING_SECRET,
      apiRateLimiter: (_req, _res, next) => next(),
      getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'mysql' }),
      isPrivateOrRestrictedHost: () => null,
      formatMySqlError: (err) => err?.message || 'MySQL Error',
      createConnection: cluster.createConnection,
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    openClosers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind port');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    async function postJson(path: string, body: any, headers: Record<string, string> = {}) {
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    }

    const loginRes = await postJson('/api/auth/login', { username: 'admin', password: 'admin_pass_123' });
    expect(loginRes.status).toBe(200);
    const authHeader = { Authorization: `Bearer ${loginRes.data.token}` };
    let txCount = 0;

    // 1. 2 GRNs + 4 Stock Adjustments (staging back_store -> showroom + shrinkage damage)
    for (let g = 1; g <= 2; g++) {
      const fab = g === 1 ? fabWool : fabSilk;
      const cost = g === 1 ? 1000 : 1500;
      const grnRes = await postJson(
        '/api/erp/purchasing/grn',
        {
          idempotencyKey: `int_grn_${g}`,
          grn: {
            id: `grn_int_${g}`,
            grnNumber: `GRN-INT-0${g}`,
            purchaseOrderId: 'po_int_1',
            poNumber: 'PO-26-900',
            supplierId: 'sup_1',
            supplierName: 'Heritage Mills',
            locationId: 'loc_main',
            date: '2026-11-15',
            items: [
              {
                id: `grni_${g}`,
                poItemId: g === 1 ? 'poi_w' : 'poi_s',
                fabricId: fab.id,
                fabricIdTarget: fab.id,
                fabricName: fab.name,
                acceptedMeters: 200,
                unitCostRate: cost,
              },
            ],
            totalAcceptedAmount: 200 * cost,
          },
        },
        authHeader
      );
      expect(grnRes.status).toBe(200);
      txCount++;

      // Stage 160m from back_store -> showroom
      const outRes = await postJson(
        '/api/erp/stock/adjust',
        {
          fabricId: fab.id,
          fabricName: fab.name,
          branchId: 'loc_main',
          warehouseLocationId: 'wh_loc_main_back_store',
          deltaQty: -160,
          movementType: 'stock_adjustment',
          reason: 'Stage to showroom',
          idempotencyKey: `int_stage_out_${g}`,
        },
        authHeader
      );
      expect(outRes.status).toBe(200);
      txCount++;

      const inRes = await postJson(
        '/api/erp/stock/adjust',
        {
          fabricId: fab.id,
          fabricName: fab.name,
          branchId: 'loc_main',
          warehouseLocationId: 'wh_loc_main_showroom',
          deltaQty: 160,
          unitCost: cost,
          movementType: 'stock_adjustment',
          reason: 'Receive in showroom',
          idempotencyKey: `int_stage_in_${g}`,
        },
        authHeader
      );
      expect(inRes.status).toBe(200);
      txCount++;
    }

    // Add a standalone negative damage adjustment (tests Shrinkage GL 5100 vs Inventory 1200)
    const dmgRes = await postJson(
      '/api/erp/stock/adjust',
      {
        fabricId: fabWool.id,
        fabricName: fabWool.name,
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        deltaQty: -3,
        movementType: 'damage',
        reason: 'Water damage cut',
        idempotencyKey: 'int_dmg_1',
      },
      authHeader
    );
    expect(dmgRes.status).toBe(200);
    txCount++;

    // 2. 2 Supplier Invoices (matching GRN-1 and GRN-2) & 3 Supplier Payments (cash + bank)
    for (let invIdx = 1; invIdx <= 2; invIdx++) {
      const fab = invIdx === 1 ? fabWool : fabSilk;
      const cost = invIdx === 1 ? 1000 : 1500;
      const sinvRes = await postJson(
        '/api/erp/purchasing/invoice',
        {
          idempotencyKey: `int_sinv_${invIdx}`,
          invoice: {
            id: `sinv_int_${invIdx}`,
            invoiceNumber: `SINV-INT-${invIdx}`,
            supplierBillNumber: `HM-INT-${invIdx}`,
            supplierId: 'sup_1',
            supplierName: 'Heritage Mills',
            purchaseOrderId: 'po_int_1',
            grnId: `grn_int_${invIdx}`,
            locationId: 'loc_main',
            invoiceDate: '2026-11-15',
            dueDate: '2026-12-15',
            subtotal: 200 * cost,
            taxTotal: 0,
            grandTotal: 200 * cost,
            lines: [
              {
                id: `sil_int_${invIdx}`,
                poItemId: invIdx === 1 ? 'poi_w' : 'poi_s',
                grnItemId: `grni_${invIdx}`,
                fabricId: fab.id,
                billedQty: 200,
                billedUnitCost: cost,
                taxPercent: 0,
                taxAmount: 0,
                lineTotal: 200 * cost,
              },
            ],
          },
        },
        authHeader
      );
      expect(sinvRes.status).toBe(200);
      txCount++;
    }

    for (let sp = 1; sp <= 3; sp++) {
      const useCash = sp === 3;
      const amt = useCash ? 5000 : 40000;
      const spRes = await postJson(
        '/api/erp/purchasing/payment',
        {
          idempotencyKey: `int_spay_${sp}`,
          paymentId: `spay_int_${sp}`,
          supplierId: 'sup_1',
          supplierName: 'Heritage Mills',
          locationId: 'loc_main',
          date: '2026-11-15',
          amount: amt,
          paymentMethod: useCash ? 'cash' : 'bank_transfer',
          referenceNumber: `SPAY-INT-${sp}`,
          ...(useCash
            ? {
                cashTx: {
                  id: `ctx_spay_${sp}`,
                  locationId: 'loc_main',
                  date: '2026-11-15',
                  type: 'cash_out',
                  category: 'supplier_payment',
                  amount: amt,
                  description: `Supplier Cash Payment SPAY-INT-${sp}`,
                  handledBy: 'Super Admin',
                },
              }
            : {}),
        },
        authHeader
      );
      expect(spRes.status).toBe(200);
      txCount++;
    }

    // 3. 20 Sales (10 Cash/Card sales + 10 Customer Credit/Split sales, passing cashTx whenever cash > 0)
    const postedSales: any[] = [];
    for (let s = 1; s <= 20; s++) {
      const isCredit = s % 2 === 0;
      const fab = s % 3 === 0 ? fabSilk : fabWool;
      const cashAmt = isCredit ? 1200 : 4200;
      const sRes = await postJson(
        '/api/erp/sales/post',
        {
          idempotencyKey: `int_sale_${s}`,
          sale: {
            id: `sale_int_${s}`,
            invoiceNumber: `INV-INT-${s}`,
            locationId: 'loc_main',
            customerId: isCredit ? 'cust_1' : undefined,
            customerName: isCredit ? 'Rohan De Silva' : 'Walk-in',
            customerPhone: '',
            date: '2026-11-15',
            items: [{ fabric: fab, quantity: 2, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
            subtotal: 4000,
            discountTotal: 0,
            taxTotal: 200,
            grandTotal: 4200,
            payments: isCredit
              ? { cash: cashAmt, card: 0, cheque: 0, creditHandExchange: 3000, upiOnline: 0 }
              : { cash: cashAmt, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
            paymentStatus: isCredit ? 'partial' : 'paid',
            cashierName: 'Super Admin',
          },
          cashTx: {
            id: `ctx_sale_int_${s}`,
            locationId: 'loc_main',
            date: '2026-11-15',
            type: 'cash_in',
            category: 'sale',
            amount: cashAmt,
            description: `POS Sale INV-INT-${s}`,
            handledBy: 'Super Admin',
          },
        },
        authHeader
      );
      expect(sRes.status).toBe(200);
      postedSales.push(sRes.data.sale);
      txCount++;
    }

    // 4. 8 Customer AR Payments (with cashTx so Cash 1010 matches cash_transactions)
    for (let cp = 1; cp <= 8; cp++) {
      const cpRes = await postJson(
        '/api/erp/credit/payment',
        {
          idempotencyKey: `int_cpay_${cp}`,
          txId: `cctx_int_${cp}`,
          customerId: 'cust_1',
          customerName: 'Rohan De Silva',
          locationId: 'loc_main',
          amount: 1500,
          paymentMode: 'cash',
          referenceNumber: `RCPT-INT-${cp}`,
          cashTx: {
            id: `ctx_cpay_int_${cp}`,
            locationId: 'loc_main',
            date: '2026-11-15',
            type: 'cash_in',
            category: 'credit_collection',
            amount: 1500,
            description: `Customer AR Collection RCPT-INT-${cp}`,
            handledBy: 'Super Admin',
          },
        },
        authHeader
      );
      expect(cpRes.status).toBe(200);
      txCount++;
    }

    // 5. 5 Sales Returns (with cashTx refund so Cash 1010 & Tax 2200 & COGS 5010 all reconcile)
    for (let rIdx = 1; rIdx <= 5; rIdx++) {
      const orig = postedSales[rIdx - 1];
      const origLine = orig.items[0];
      const retRes = await postJson(
        '/api/erp/returns/post',
        {
          idempotencyKey: `int_ret_${rIdx}`,
          returnRecord: {
            id: `ret_int_${rIdx}`,
            returnNumber: `RET-INT-${rIdx}`,
            originalSaleId: orig.id,
            originalInvoiceNumber: orig.invoiceNumber,
            locationId: 'loc_main',
            date: '2026-11-15',
            type: 'cash_refund',
            returnedItems: [
              {
                fabricId: origLine.fabric.id,
                fabricName: origLine.fabric.name,
                fabricCode: origLine.fabric.code,
                quantity: 1,
                unitPrice: 2000,
                taxAmount: 100,
                refundAmount: 2100,
              },
            ],
            taxReversedTotal: 100,
            totalRefundValue: 2100,
            differenceAmount: -2100,
            settlementMethod: 'cash',
          },
          cashTx: {
            id: `ctx_ret_int_${rIdx}`,
            locationId: 'loc_main',
            date: '2026-11-15',
            type: 'cash_out',
            category: 'refund',
            amount: 2100,
            description: `Cash Refund RET-INT-${rIdx}`,
            handledBy: 'Super Admin',
          },
        },
        authHeader
      );
      expect(retRes.status).toBe(200);
      txCount++;
    }

    // 6. 4 Inter-branch Stock Transfers (dispatch + receive = 8 transactions)
    for (let t = 1; t <= 4; t++) {
      const trId = `stn_int_${t}`;
      cluster.seedTable('stock_transfer_notes', [
        {
          id: trId,
          stnNumber: `STN-INT-${t}`,
          sourceLocationId: 'loc_main',
          destinationLocationId: 'loc_branch_2',
          status: 'pending',
          inTransitDispatched: 0,
          items: [{ fabricId: 'fab_wool', fabricName: fabWool.name, metersToTransfer: 3 }],
        },
      ]);
      const d = await postJson(
        '/api/erp/transfers/dispatch',
        {
          idempotencyKey: `int_disp_${t}`,
          transferId: trId,
          stnNumber: `STN-INT-${t}`,
          fromBranchId: 'loc_main',
          toBranchId: 'loc_branch_2',
          items: [{ fabricId: 'fab_wool', fabricName: fabWool.name, metersToTransfer: 3 }],
        },
        authHeader
      );
      expect(d.status).toBe(200);
      txCount++;

      const r = await postJson(
        '/api/erp/transfers/receive',
        {
          idempotencyKey: `int_rcv_${t}`,
          transferId: trId,
          stnNumber: `STN-INT-${t}`,
          fromBranchId: 'loc_main',
          toBranchId: 'loc_branch_2',
          items: [{ fabricId: 'fab_wool', fabricName: fabWool.name, metersToTransfer: 3 }],
        },
        authHeader
      );
      expect(r.status).toBe(200);
      txCount++;
    }

    // 7. 5 Tailoring Consumptions
    for (let tl = 1; tl <= 5; tl++) {
      cluster.seedTable('tailoring_orders', [
        {
          id: `tlr_int_${tl}`,
          orderNumber: `TLR-INT-${tl}`,
          locationId: 'loc_main',
          linkedFabricId: 'fab_wool',
          fabricMetersConsumed: 2,
          bookingDate: '2026-11-15',
          status: 'fabric_cut',
        },
      ]);
      const tRes = await postJson(
        '/api/erp/tailoring/consume',
        {
          idempotencyKey: `int_tlr_${tl}`,
          orderId: `tlr_int_${tl}`,
          orderNumber: `TLR-INT-${tl}`,
          fabricId: 'fab_wool',
          branchId: 'loc_main',
          metersConsumed: 2,
          bookingDate: '2026-11-15',
        },
        authHeader
      );
      expect(tRes.status).toBe(200);
      txCount++;
    }

    // 8. 5 Cash Expenses
    for (let ex = 1; ex <= 5; ex++) {
      const eRes = await postJson(
        '/api/erp/cash/expense',
        {
          idempotencyKey: `int_exp_${ex}`,
          cashTx: {
            id: `cexp_int_${ex}`,
            locationId: 'loc_main',
            date: '2026-11-15',
            type: 'cash_out',
            category: 'petty_cash',
            amount: 250,
            description: `Store Expense #${ex}`,
            handledBy: 'Super Admin',
          },
        },
        authHeader
      );
      expect(eRes.status).toBe(200);
      txCount++;
    }

    expect(txCount).toBeGreaterThanOrEqual(55);

    // Run Server-Authoritative Integrity Checker
    const checkRes = await postJson('/api/erp/integrity-check', {}, authHeader);
    expect(checkRes.status).toBe(200);
    const report = checkRes.data.report;
    expect(report.overallStatus).toBe('PASS');
    expect(report.passedCount).toBe(12);
    expect(report.warningCount).toBe(0);
    expect(report.criticalCount).toBe(0);

    // Explicit Deep Verification of All 9 Business Integrity Assertions
    const coa = buildDefaultChartOfAccounts();
    const entries = cluster.getRows('journal_entries');
    const lines = cluster.getRows('journal_lines');
    const tb = computeTrialBalance(coa, entries as any, lines as any);
    const getGlBal = (code: string) => roundMoney(tb.find((r) => r.accountCode === code)?.netBalance || 0);

    // A) Debits = Credits (Global Trial Balance & Every Journal Entry)
    const totalDr = roundMoney(tb.reduce((s, r) => s + r.totalDebit, 0));
    const totalCr = roundMoney(tb.reduce((s, r) => s + r.totalCredit, 0));
    expect(totalDr).toBe(totalCr);

    // B) Inventory = Inventory GL (1200)
    const stockBalances = cluster.getRows('stock_balances');
    const subledgerInv = roundMoney(
      stockBalances.reduce((s, b) => s + roundMoney(Number(b.onHandQty) * Number(b.avgUnitCost)), 0)
    );
    expect(getGlBal('1200')).toBe(subledgerInv);

    // C) COGS (5010) = Net Stock Cost Reduction from Sales & Returns
    const movements = cluster.getRows('stock_movements');
    const netSaleReturnCostReduction = roundMoney(
      movements
        .filter((m) => m.movementType === 'sale' || m.movementType === 'return')
        .reduce((s, m) => s - Number(m.totalCostImpact || 0), 0)
    );
    expect(getGlBal('5010')).toBe(netSaleReturnCostReduction);

    // Also verify Tailoring WIP (1220) = Tailoring Stock Cost Reduction & Shrinkage (5100) = Damage Stock Cost Reduction
    const tailoringReduction = roundMoney(
      movements
        .filter((m) => m.movementType === 'tailoring_consumption')
        .reduce((s, m) => s - Number(m.totalCostImpact || 0), 0)
    );
    expect(getGlBal('1220')).toBe(tailoringReduction);

    const shrinkageAndDamageReduction = roundMoney(
      movements
        .filter(
          (m) =>
            m.movementType === 'damage' ||
            (m.movementType === 'stock_adjustment' && Number(m.deltaQty || 0) < 0)
        )
        .reduce((s, m) => s - Number(m.totalCostImpact || 0), 0)
    );
    expect(getGlBal('5100')).toBe(shrinkageAndDamageReduction);

    // D) AR (1100) = Customer Credit Balances
    const arAccTotal = roundMoney(
      cluster.getRows('customer_credit_accounts').reduce((s, a) => s + Number(a.outstandingBalance || 0), 0)
    );
    const arCustTotal = roundMoney(
      cluster.getRows('customers').reduce((s, c) => s + Number(c.outstandingBalance || 0), 0)
    );
    expect(getGlBal('1100')).toBe(arAccTotal);
    expect(arCustTotal).toBe(arAccTotal);

    // E) AP (2010) = Supplier Balances
    const apSupTotal = roundMoney(
      cluster.getRows('suppliers').reduce((s, sup) => s + Number(sup.outstandingPayable || 0), 0)
    );
    expect(getGlBal('2010')).toBe(apSupTotal);

    // F) Cash (1010) = Cash Transactions Net Flow (cash_in - cash_out)
    const cashTxRows = cluster.getRows('cash_transactions');
    const netCashTx = roundMoney(
      cashTxRows.reduce(
        (s, tx) => s + (tx.type === 'cash_in' ? Number(tx.amount || 0) : -Number(tx.amount || 0)),
        0
      )
    );
    expect(getGlBal('1010')).toBe(netCashTx);

    // G) Tax (2200) = Net Tax Postings (sales tax - return tax reversals)
    const salesTax = roundMoney(
      cluster.getRows('sales').reduce((s, sale) => s + Number(sale.taxTotal || 0), 0)
    );
    const returnTaxRev = roundMoney(
      cluster.getRows('returns').reduce((s, ret) => {
        if (ret.taxReversedTotal !== undefined && ret.taxReversedTotal !== null) {
          return s + Number(ret.taxReversedTotal);
        }
        const items = typeof ret.returnedItems === 'string' ? JSON.parse(ret.returnedItems) : ret.returnedItems || [];
        return s + items.reduce((acc: number, it: any) => acc + Number(it.taxAmount || 0), 0);
      }, 0)
    );
    expect(getGlBal('2200')).toBe(roundMoney(salesTax - returnTaxRev));

    // H) No duplicate idempotency effects
    const jeIdems = entries.map((e) => e.idempotencyKey);
    expect(new Set(jeIdems).size).toBe(jeIdems.length);
    const movIdems = movements.map((m) => m.idempotencyKey);
    expect(new Set(movIdems).size).toBe(movIdems.length);
    const idemRows = cluster.getRows('sync_idempotency_keys');
    expect(idemRows.every((r) => r.status === 'applied')).toBe(true);

    // I) No orphan ledger records
    const jeIdSet = new Set(entries.map((e) => e.id));
    expect(lines.every((l) => jeIdSet.has(l.journalEntryId))).toBe(true);
    const balPairs = new Set(stockBalances.map((b) => `${b.fabricId}::${b.branchId}`));
    expect(movements.every((m) => balPairs.has(`${m.fabricId}::${m.branchId}`))).toBe(true);
  });
});
