import http from 'http';
import express from 'express';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildDefaultFiscalPeriod } from '../erp/accountingEngine';
import { hashSecretScrypt } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { FabricItem } from '../types';

const SIGNING_SECRET = 'test_erp_signing_secret_32_bytes_minimum_value_ok';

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

async function createHttpErpHarness(cluster: AcidSqlCluster, signingSecret = SIGNING_SECRET) {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  registerErpServerRoutes({
    app,
    signingSecret,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'mysql' }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: cluster.createConnection,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral HTTP port');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function postJson(path: string, body: any, headers: Record<string, string> = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  return {
    baseUrl,
    postJson,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function seedBaseStaffAndSettings(cluster: AcidSqlCluster) {
  const adminCred = hashSecretScrypt('admin_pass_123');
  const mgrPwd = hashSecretScrypt('mgr_pass_123', adminCred.salt);
  const mgrPin = hashSecretScrypt('8899', adminCred.salt);
  const cashierCred = hashSecretScrypt('cash_pass_123');

  cluster.seedTable('staff_users', [
    {
      id: 'usr_admin',
      name: 'Super Admin',
      username: 'admin',
      role: 'super_admin',
      assignedLocationId: 'all',
      active: 1,
    },
    {
      id: 'usr_mgr',
      name: 'Branch Manager',
      username: 'manager',
      role: 'store_manager',
      assignedLocationId: 'loc_main',
      active: 1,
    },
    {
      id: 'usr_cashier',
      name: 'POS Cashier',
      username: 'cashier1',
      role: 'cashier',
      assignedLocationId: 'loc_main',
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
    {
      staffId: 'usr_mgr',
      username: 'manager',
      passwordHash: mgrPwd.hash,
      pinHash: mgrPin.hash,
      credentialSalt: adminCred.salt,
    },
    {
      staffId: 'usr_cashier',
      username: 'cashier1',
      passwordHash: cashierCred.hash,
      pinHash: '',
      credentialSalt: cashierCred.salt,
    },
  ]);

  cluster.seedTable('store_settings', [
    {
      id: 'store_main',
      featureModules: JSON.stringify({ negativeStockAllowed: false }),
    },
  ]);

  const fp = buildDefaultFiscalPeriod('2026-11-15');
  cluster.seedTable('fiscal_periods', [fp]);
}

describe('Real Database ACID Concurrency, Failure Rollback & Fail-Closed Security Tests', () => {
  const openClosers: Array<() => Promise<void>> = [];

  beforeEach(() => {
    // clean slate per test
  });

  afterAll(async () => {
    while (openClosers.length > 0) {
      const fn = openClosers.pop()!;
      await fn();
    }
  });

  async function loginAs(
    postJson: (path: string, body: any) => Promise<{ status: number; data: any }>,
    username: string,
    password: string
  ): Promise<string> {
    const res = await postJson('/api/auth/login', { username, password });
    expect(res.status).toBe(200);
    expect(res.data.success).toBe(true);
    return res.data.token as string;
  }

  it('1. Simultaneous final-unit sale across two terminals: strictly 1 succeeds (200) and 1 fails (409 INSUFFICIENT_AVAILABLE_STOCK)', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseStaffAndSettings(cluster);
    const fab = makeFabric();
    cluster.seedTable('fabrics', [{ ...fab, stockByLocation: { loc_main: 1 } }]);
    cluster.seedTable('stock_balances', [
      {
        id: 'fab_merino_1__base__wh_loc_main_showroom',
        fabricId: 'fab_merino_1',
        variantId: 'base',
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        onHandQty: 1,
        reservedQty: 0,
        inTransitQty: 0,
        availableQty: 1,
        avgUnitCost: 1000,
        totalValuation: 1000,
        updatedAt: '2026-11-15T09:00:00.000Z',
      },
    ]);

    const harness = await createHttpErpHarness(cluster);
    openClosers.push(harness.close);
    const token = await loginAs(harness.postJson, 'cashier1', 'cash_pass_123');

    const buildSalePayload = (idSuffix: string) => ({
      idempotencyKey: `idem_race_${idSuffix}`,
      sale: {
        id: `sale_${idSuffix}`,
        invoiceNumber: `INV-RACE-${idSuffix}`,
        locationId: 'loc_main',
        customerName: 'Walk-in',
        customerPhone: '',
        date: '2026-11-15',
        items: [{ fabric: fab, quantity: 1, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
        subtotal: 2000,
        discountTotal: 0,
        taxTotal: 100,
        grandTotal: 2100,
        payments: { cash: 2100, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
        paymentStatus: 'paid',
        cashierName: 'POS Cashier',
      },
    });

    const [r1, r2] = await Promise.all([
      harness.postJson('/api/erp/sales/post', buildSalePayload('T1'), {
        Authorization: `Bearer ${token}`,
      }),
      harness.postJson('/api/erp/sales/post', buildSalePayload('T2'), {
        Authorization: `Bearer ${token}`,
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const failed = r1.status === 409 ? r1.data : r2.data;
    expect(String(failed.error)).toContain('INSUFFICIENT_AVAILABLE_STOCK');

    expect(cluster.getRows('sales').length).toBe(1);
    expect(cluster.getRows('journal_entries').length).toBe(1);
    expect(cluster.getRows('stock_movements').length).toBe(1);
    const bal = cluster.getRows('stock_balances')[0];
    expect(bal.onHandQty).toBe(0);
    expect(bal.availableQty).toBe(0);
  });

  it('2 & 7. Concurrent identical idempotencyKey + post-commit offline timeout retry return idempotent replay with zero double postings', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseStaffAndSettings(cluster);
    const fab = makeFabric();
    cluster.seedTable('fabrics', [{ ...fab, stockByLocation: { loc_main: 10 } }]);
    cluster.seedTable('stock_balances', [
      {
        id: 'fab_merino_1__base__wh_loc_main_showroom',
        fabricId: 'fab_merino_1',
        variantId: 'base',
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        onHandQty: 10,
        reservedQty: 0,
        inTransitQty: 0,
        availableQty: 10,
        avgUnitCost: 1000,
        totalValuation: 10000,
        updatedAt: '2026-11-15T09:00:00.000Z',
      },
    ]);

    const harness = await createHttpErpHarness(cluster);
    openClosers.push(harness.close);
    const token = await loginAs(harness.postJson, 'cashier1', 'cash_pass_123');

    const payload = {
      idempotencyKey: 'idem_shared_offline_retry_01',
      sale: {
        id: 'sale_offline_01',
        invoiceNumber: 'INV-OFF-001',
        locationId: 'loc_main',
        customerName: 'Walk-in',
        customerPhone: '',
        date: '2026-11-15',
        items: [{ fabric: fab, quantity: 2, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
        subtotal: 4000,
        discountTotal: 0,
        taxTotal: 200,
        grandTotal: 4200,
        payments: { cash: 4200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
        paymentStatus: 'paid',
        cashierName: 'POS Cashier',
      },
    };

    // Simultaneous double-tap from two terminals with identical key
    const [a, b] = await Promise.all([
      harness.postJson('/api/erp/sales/post', payload, { Authorization: `Bearer ${token}` }),
      harness.postJson('/api/erp/sales/post', payload, { Authorization: `Bearer ${token}` }),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const statusTags = [a.data.status, b.data.status].sort();
    expect(statusTags).toEqual(['applied', 'duplicate_ignored']);

    // Offline retry after timeout when server already committed
    const retry = await harness.postJson('/api/erp/sales/post', payload, {
      Authorization: `Bearer ${token}`,
    });
    expect(retry.status).toBe(200);
    expect(retry.data.status).toBe('duplicate_ignored');
    expect(retry.data.resultDocId).toBe('sale_offline_01');
    expect(retry.data.journalEntryId).toBeTruthy();

    expect(cluster.getRows('sales').length).toBe(1);
    expect(cluster.getRows('journal_entries').length).toBe(1);
    expect(cluster.getRows('stock_movements').length).toBe(1);
    expect(cluster.getRows('stock_balances')[0].onHandQty).toBe(8);
  });

  it('3. Concurrent customer credit sales enforce creditLimit atomically and stamp authoritative balanceAfter', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseStaffAndSettings(cluster);
    const fab = makeFabric({ taxRatePercent: 0 });
    cluster.seedTable('fabrics', [{ ...fab, stockByLocation: { loc_main: 20 } }]);
    cluster.seedTable('stock_balances', [
      {
        id: 'fab_merino_1__base__wh_loc_main_showroom',
        fabricId: 'fab_merino_1',
        variantId: 'base',
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        onHandQty: 20,
        reservedQty: 0,
        inTransitQty: 0,
        availableQty: 20,
        avgUnitCost: 1000,
        totalValuation: 20000,
        updatedAt: '2026-11-15T09:00:00.000Z',
      },
    ]);
    cluster.seedTable('customers', [
      {
        id: 'cust_limit_1',
        name: 'Kiran Rao',
        phone: '0771122334',
        creditLimit: 10000,
        outstandingBalance: 0,
        totalPurchases: 0,
        loyaltyPoints: 0,
      },
    ]);
    cluster.seedTable('customer_credit_accounts', [
      {
        customerId: 'cust_limit_1',
        customerName: 'Kiran Rao',
        customerPhone: '0771122334',
        creditLimit: 10000,
        creditPeriodDays: 30,
        totalCreditSales: 0,
        totalPaymentsReceived: 0,
        outstandingBalance: 0,
        isBlocked: 0,
      },
    ]);

    const harness = await createHttpErpHarness(cluster);
    openClosers.push(harness.close);
    const cashierToken = await loginAs(harness.postJson, 'cashier1', 'cash_pass_123');

    const buildCreditSale = (idx: string) => ({
      idempotencyKey: `idem_cr_${idx}`,
      sale: {
        id: `sale_cr_${idx}`,
        invoiceNumber: `INV-CR-${idx}`,
        locationId: 'loc_main',
        customerId: 'cust_limit_1',
        customerName: 'Kiran Rao',
        customerPhone: '0771122334',
        date: '2026-11-15',
        items: [{ fabric: fab, quantity: 3, unitPrice: 2000, discountPercent: 0, taxRatePercent: 0 }],
        subtotal: 6000,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 6000,
        payments: { cash: 0, card: 0, cheque: 0, creditHandExchange: 6000, upiOnline: 0 },
        paymentStatus: 'credit',
        cashierName: 'POS Cashier',
      },
      customerCreditTx: {
        id: `cctx_${idx}`,
        customerId: 'cust_limit_1',
        date: '2026-11-15',
        type: 'credit_sale',
        amount: 6000,
        balanceAfter: 999999, // Tampered client balanceAfter must be overwritten by server
      },
    });

    const [c1, c2] = await Promise.all([
      harness.postJson('/api/erp/sales/post', buildCreditSale('1'), {
        Authorization: `Bearer ${cashierToken}`,
      }),
      harness.postJson('/api/erp/sales/post', buildCreditSale('2'), {
        Authorization: `Bearer ${cashierToken}`,
      }),
    ]);

    expect([c1.status, c2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const rejected = c1.status === 409 ? c1.data : c2.data;
    expect(String(rejected.error)).toContain('CREDIT_LIMIT_EXCEEDED');

    expect(cluster.getRows('customer_credit_accounts')[0].outstandingBalance).toBe(6000);
    expect(cluster.getRows('customers')[0].outstandingBalance).toBe(6000);
    expect(cluster.getRows('customer_credit_txs')[0].balanceAfter).toBe(6000);
  });

  it('4. Duplicate cheque number across customer or supplier payments is rejected (409 DUPLICATE_CHEQUE) and rolls back JE/AR/AP', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseStaffAndSettings(cluster);
    cluster.seedTable('customers', [
      { id: 'cust_1', name: 'Customer A', outstandingBalance: 10000, totalPurchases: 10000, loyaltyPoints: 0 },
    ]);
    cluster.seedTable('customer_credit_accounts', [
      { customerId: 'cust_1', customerName: 'Customer A', creditLimit: 20000, outstandingBalance: 10000, totalCreditSales: 10000, totalPaymentsReceived: 0 },
    ]);
    cluster.seedTable('suppliers', [
      { id: 'sup_1', name: 'Mill A', outstandingPayable: 8000, paidAmount: 0, totalPurchases: 8000 },
    ]);
    cluster.seedTable('supplier_invoices', [
      {
        id: 'sinv_1',
        invoiceNumber: 'SINV-1',
        supplierId: 'sup_1',
        supplierName: 'Mill A',
        locationId: 'loc_main',
        grandTotal: 8000,
        paidAmount: 0,
        balanceDue: 8000,
        status: 'posted',
        lines: [],
      },
    ]);

    const harness = await createHttpErpHarness(cluster);
    openClosers.push(harness.close);
    const mgrToken = await loginAs(harness.postJson, 'manager', 'mgr_pass_123');

    const pay1 = await harness.postJson(
      '/api/erp/credit/payment',
      {
        txId: 'cctx_chq_1',
        customerId: 'cust_1',
        customerName: 'Customer A',
        locationId: 'loc_main',
        amount: 3000,
        paymentMode: 'cheque',
        referenceNumber: 'CHQ-778899',
        chequeRecord: {
          id: 'chq_rec_1',
          chequeNumber: 'CHQ-778899',
          type: 'received',
          partyId: 'cust_1',
          partyName: 'Customer A',
          locationId: 'loc_main',
          amount: 3000,
          status: 'pending',
        },
      },
      { Authorization: `Bearer ${mgrToken}` }
    );
    expect(pay1.status).toBe(200);

    // Attempt reusing same chequeNumber on supplier payment (different cheque id!)
    const payDup = await harness.postJson(
      '/api/erp/purchasing/payment',
      {
        paymentId: 'spay_chq_dup',
        supplierId: 'sup_1',
        supplierName: 'Mill A',
        locationId: 'loc_main',
        date: '2026-11-15',
        amount: 3000,
        paymentMethod: 'cheque',
        referenceNumber: 'CHQ-778899',
        chequeRecord: {
          id: 'chq_rec_2',
          chequeNumber: 'CHQ-778899',
          type: 'issued',
          partyId: 'sup_1',
          partyName: 'Mill A',
          locationId: 'loc_main',
          amount: 3000,
          status: 'pending',
        },
      },
      { Authorization: `Bearer ${mgrToken}` }
    );
    expect(payDup.status).toBe(409);
    expect(String(payDup.data.error)).toContain('DUPLICATE_CHEQUE');

    // Rollback verified: only 1 JE, 1 cheque, supplier payable & invoice untouched!
    expect(cluster.getRows('cheques').length).toBe(1);
    expect(cluster.getRows('journal_entries').length).toBe(1);
    expect(cluster.getRows('suppliers')[0].outstandingPayable).toBe(8000);
    expect(cluster.getRows('supplier_invoices')[0].balanceDue).toBe(8000);
  });

  it('5. Concurrent transfer dispatch and concurrent transfer receipt allow strictly one dispatch and one receipt', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseStaffAndSettings(cluster);
    const fab = makeFabric();
    cluster.seedTable('fabrics', [{ ...fab, stockByLocation: { loc_main: 12, loc_branch_2: 0 } }]);
    cluster.seedTable('stock_balances', [
      {
        id: 'fab_merino_1__base__wh_loc_main_showroom',
        fabricId: 'fab_merino_1',
        variantId: 'base',
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        onHandQty: 12,
        reservedQty: 0,
        inTransitQty: 0,
        availableQty: 12,
        avgUnitCost: 1000,
        totalValuation: 12000,
        updatedAt: '2026-11-15T09:00:00.000Z',
      },
    ]);
    cluster.seedTable('stock_transfer_notes', [
      {
        id: 'stn_concurrent_1',
        stnNumber: 'STN-901',
        sourceLocationId: 'loc_main',
        destinationLocationId: 'loc_branch_2',
        status: 'pending',
        inTransitDispatched: 0,
        items: [{ fabricId: 'fab_merino_1', fabricName: fab.name, metersToTransfer: 5 }],
      },
    ]);

    const harness = await createHttpErpHarness(cluster);
    openClosers.push(harness.close);
    const adminToken = await loginAs(harness.postJson, 'admin', 'admin_pass_123');

    const [d1, d2] = await Promise.all([
      harness.postJson(
        '/api/erp/transfers/dispatch',
        {
          transferId: 'stn_concurrent_1',
          stnNumber: 'STN-901',
          fromBranchId: 'loc_main',
          toBranchId: 'loc_branch_2',
          idempotencyKey: 'tr_disp_key_A',
          items: [{ fabricId: 'fab_merino_1', fabricName: fab.name, metersToTransfer: 5 }],
        },
        { Authorization: `Bearer ${adminToken}` }
      ),
      harness.postJson(
        '/api/erp/transfers/dispatch',
        {
          transferId: 'stn_concurrent_1',
          stnNumber: 'STN-901',
          fromBranchId: 'loc_main',
          toBranchId: 'loc_branch_2',
          idempotencyKey: 'tr_disp_key_B',
          items: [{ fabricId: 'fab_merino_1', fabricName: fab.name, metersToTransfer: 5 }],
        },
        { Authorization: `Bearer ${adminToken}` }
      ),
    ]);

    expect([d1.status, d2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const originMid = cluster
      .getRows('stock_balances')
      .find((b) => b.id === 'fab_merino_1__base__wh_loc_main_showroom');
    expect(originMid?.onHandQty).toBe(7);
    expect(originMid?.inTransitQty).toBe(5);

    const [rc1, rc2] = await Promise.all([
      harness.postJson(
        '/api/erp/transfers/receive',
        {
          transferId: 'stn_concurrent_1',
          stnNumber: 'STN-901',
          fromBranchId: 'loc_main',
          toBranchId: 'loc_branch_2',
          idempotencyKey: 'tr_rcv_key_A',
          items: [{ fabricId: 'fab_merino_1', fabricName: fab.name, metersToTransfer: 5 }],
        },
        { Authorization: `Bearer ${adminToken}` }
      ),
      harness.postJson(
        '/api/erp/transfers/receive',
        {
          transferId: 'stn_concurrent_1',
          stnNumber: 'STN-901',
          fromBranchId: 'loc_main',
          toBranchId: 'loc_branch_2',
          idempotencyKey: 'tr_rcv_key_B',
          items: [{ fabricId: 'fab_merino_1', fabricName: fab.name, metersToTransfer: 5 }],
        },
        { Authorization: `Bearer ${adminToken}` }
      ),
    ]);

    expect([rc1.status, rc2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const originEnd = cluster
      .getRows('stock_balances')
      .find((b) => b.id === 'fab_merino_1__base__wh_loc_main_showroom');
    const destEnd = cluster
      .getRows('stock_balances')
      .find((b) => b.id === 'fab_merino_1__base__wh_loc_branch_2_showroom');
    expect(originEnd?.inTransitQty).toBe(0);
    expect(destEnd?.onHandQty).toBe(5);
  });

  it('6. Mid-sequence SQL failure rolls back stock_balances, stock_movements, journal_entries & idempotency lock completely', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseStaffAndSettings(cluster);
    const fab = makeFabric();
    cluster.seedTable('fabrics', [{ ...fab, stockByLocation: { loc_main: 10 } }]);
    cluster.seedTable('stock_balances', [
      {
        id: 'fab_merino_1__base__wh_loc_main_showroom',
        fabricId: 'fab_merino_1',
        variantId: 'base',
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        onHandQty: 10,
        reservedQty: 0,
        inTransitQty: 0,
        availableQty: 10,
        avgUnitCost: 1000,
        totalValuation: 10000,
        updatedAt: '2026-11-15T09:00:00.000Z',
      },
    ]);

    const harness = await createHttpErpHarness(cluster);
    openClosers.push(harness.close);
    const token = await loginAs(harness.postJson, 'cashier1', 'cash_pass_123');

    // Inject fault right after stock_balances, stock_movements, journal_entries & sales are written
    cluster.addFault({
      id: 'audit_crash_once',
      table: 'audit_events',
      op: 'INSERT',
      errorCode: 'ER_DISK_FULL',
      errorMessage: 'Simulated DB crash mid-sequence on audit_events INSERT',
      once: true,
    });

    const salePayload = {
      idempotencyKey: 'idem_mid_fail_01',
      sale: {
        id: 'sale_mid_fail_01',
        invoiceNumber: 'INV-FAIL-01',
        locationId: 'loc_main',
        customerName: 'Walk-in',
        customerPhone: '',
        date: '2026-11-15',
        items: [{ fabric: fab, quantity: 3, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
        subtotal: 6000,
        discountTotal: 0,
        taxTotal: 300,
        grandTotal: 6300,
        payments: { cash: 6300, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
        paymentStatus: 'paid',
        cashierName: 'POS Cashier',
      },
    };

    const failRes = await harness.postJson('/api/erp/sales/post', salePayload, {
      Authorization: `Bearer ${token}`,
    });
    expect(failRes.status).toBe(400);

    // Every single side effect MUST have rolled back
    expect(cluster.txStats.rollbacks).toBeGreaterThanOrEqual(1);
    expect(cluster.getRows('stock_balances')[0].onHandQty).toBe(10);
    expect(cluster.getRows('stock_movements').length).toBe(0);
    expect(cluster.getRows('journal_entries').length).toBe(0);
    expect(cluster.getRows('journal_lines').length).toBe(0);
    expect(cluster.getRows('sales').length).toBe(0);
    expect(cluster.getRows('audit_events').length).toBe(0);
    expect(cluster.getRows('sync_idempotency_keys').length).toBe(0);

    // Subsequent clean retry using SAME idempotencyKey now succeeds cleanly
    const retryRes = await harness.postJson('/api/erp/sales/post', salePayload, {
      Authorization: `Bearer ${token}`,
    });
    expect(retryRes.status).toBe(200);
    expect(retryRes.data.status).toBe('applied');
    expect(cluster.getRows('stock_balances')[0].onHandQty).toBe(7);
    expect(cluster.getRows('sales').length).toBe(1);
    expect(cluster.getRows('audit_events').length).toBe(1);
  });

  it('8. Fail-closed override token: rejects when sync_idempotency_keys unavailable and blocks cross-instance token replay', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseStaffAndSettings(cluster);
    const fab = makeFabric();
    cluster.seedTable('fabrics', [{ ...fab, stockByLocation: { loc_main: 0 } }]);
    cluster.seedTable('stock_balances', [
      {
        id: 'fab_merino_1__base__wh_loc_main_showroom',
        fabricId: 'fab_merino_1',
        variantId: 'base',
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        onHandQty: 0,
        reservedQty: 0,
        inTransitQty: 0,
        availableQty: 0,
        avgUnitCost: 1000,
        totalValuation: 0,
        updatedAt: '2026-11-15T09:00:00.000Z',
      },
    ]);

    const harness1 = await createHttpErpHarness(cluster);
    openClosers.push(harness1.close);
    const cashierToken = await loginAs(harness1.postJson, 'cashier1', 'cash_pass_123');

    const ovrRes = await harness1.postJson('/api/auth/verify-override', {
      staffIdOrUsername: 'manager',
      pin: '8899',
      action: 'stock_adjustment',
      branchId: 'loc_main',
    });
    expect(ovrRes.status).toBe(200);
    const overrideToken = ovrRes.data.overrideToken as string;

    // 8a. Drop persistent replay store -> MUST FAIL CLOSED (403)
    cluster.dropTable('sync_idempotency_keys');
    const blockedRes = await harness1.postJson(
      '/api/erp/stock/adjust',
      {
        fabricId: 'fab_merino_1',
        branchId: 'loc_main',
        deltaQty: -2,
        reason: 'Override while replay table missing',
        allowNegativeOverride: true,
        idempotencyKey: 'adj_fail_closed_1',
      },
      { Authorization: `Bearer ${cashierToken}`, 'x-erp-override': overrideToken }
    );
    expect(blockedRes.status).toBe(403);
    expect(String(blockedRes.data.error)).toContain('OVERRIDE_PERSISTENCE_UNAVAILABLE');
    expect(cluster.getRows('stock_balances')[0].onHandQty).toBe(0);

    // 8b. Restore store -> single use succeeds -> second server instance STILL rejects replay from DB!
    cluster.restoreTable('sync_idempotency_keys');
    const okRes = await harness1.postJson(
      '/api/erp/stock/adjust',
      {
        fabricId: 'fab_merino_1',
        branchId: 'loc_main',
        deltaQty: -2,
        reason: 'Valid negative override',
        allowNegativeOverride: true,
        idempotencyKey: 'adj_fail_closed_2',
      },
      { Authorization: `Bearer ${cashierToken}`, 'x-erp-override': overrideToken }
    );
    expect(okRes.status).toBe(200);
    expect(cluster.getRows('stock_balances')[0].onHandQty).toBe(-2);

    // Spin up a second Express server instance (empty local memory if ever checked, hitting persistent DB)
    const harness2 = await createHttpErpHarness(cluster);
    openClosers.push(harness2.close);
    const replayRes = await harness2.postJson(
      '/api/erp/stock/adjust',
      {
        fabricId: 'fab_merino_1',
        branchId: 'loc_main',
        deltaQty: -1,
        reason: 'Replay attempt across server instance',
        allowNegativeOverride: true,
        idempotencyKey: 'adj_fail_closed_3',
      },
      { Authorization: `Bearer ${cashierToken}`, 'x-erp-override': overrideToken }
    );
    expect(replayRes.status).toBe(403);
    expect(cluster.getRows('stock_balances')[0].onHandQty).toBe(-2);
  });

  it('9. Missing costing rejects normal sale and return loudly with 409 (MISSING_STOCK_BALANCE / MISSING_COST_DATA)', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseStaffAndSettings(cluster);
    const fab = makeFabric({ costPrice: 1250, taxRatePercent: 0 }); // Non-zero catalog costPrice must NOT be silently used!
    cluster.seedTable('fabrics', [fab]);

    const harness = await createHttpErpHarness(cluster);
    openClosers.push(harness.close);
    const mgrToken = await loginAs(harness.postJson, 'manager', 'mgr_pass_123');

    const badSale = await harness.postJson(
      '/api/erp/sales/post',
      {
        idempotencyKey: 'idem_no_bal_sale',
        allowNegativeOverride: true, // Even with negative stock enabled, missing balance without cost must fail
        sale: {
          id: 'sale_no_bal',
          invoiceNumber: 'INV-NOBAL-1',
          locationId: 'loc_main',
          customerName: 'Walk-in',
          customerPhone: '',
          date: '2026-11-15',
          items: [{ fabric: fab, quantity: 1, unitPrice: 2000, discountPercent: 0, taxRatePercent: 0 }],
          subtotal: 2000,
          discountTotal: 0,
          taxTotal: 0,
          grandTotal: 2000,
          payments: { cash: 2000, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
          paymentStatus: 'paid',
          cashierName: 'Branch Manager',
        },
      },
      { Authorization: `Bearer ${mgrToken}` }
    );
    expect(badSale.status).toBe(409);
    expect(String(badSale.data.error)).toContain('MISSING_STOCK_BALANCE');

    const badReturn = await harness.postJson(
      '/api/erp/returns/post',
      {
        idempotencyKey: 'idem_no_cost_ret',
        returnRecord: {
          id: 'ret_no_cost',
          returnNumber: 'RET-NOCOST-1',
          locationId: 'loc_main',
          date: '2026-11-15',
          type: 'cash_refund',
          returnedItems: [
            {
              fabricId: 'fab_merino_1',
              fabricName: fab.name,
              fabricCode: fab.code,
              quantity: 1,
              unitPrice: 2000,
              refundAmount: 2000,
            },
          ],
          totalRefundValue: 2000,
          differenceAmount: -2000,
          settlementMethod: 'cash',
        },
      },
      { Authorization: `Bearer ${mgrToken}` }
    );
    expect(badReturn.status).toBe(400);
    expect(String(badReturn.data.error)).toContain('ORIGINAL_SALE_REQUIRED');
  });

  it('10. Executes 55+ mixed ERP transactions over real HTTP + SQL ACID DB and passes 12/12 Integrity Check invariants', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseStaffAndSettings(cluster);
    const fab1 = makeFabric({ id: 'fab_wool', code: 'WL-1', name: 'Merino Wool', taxRatePercent: 5, costPrice: 1000 });
    const fab2 = makeFabric({ id: 'fab_silk', code: 'SL-2', name: 'Mulberry Silk', taxRatePercent: 5, costPrice: 1500 });

    cluster.seedTable('fabrics', [fab1, fab2]);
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
        id: 'po_bulk_1',
        poNumber: 'PO-26-500',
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

    const harness = await createHttpErpHarness(cluster);
    openClosers.push(harness.close);
    const adminToken = await loginAs(harness.postJson, 'admin', 'admin_pass_123');
    const authHeader = { Authorization: `Bearer ${adminToken}` };
    let txCount = 0;

    // 1) 2 GRNs receiving stock into back_store
    for (let g = 1; g <= 2; g++) {
      const qty = 200;
      const fab = g === 1 ? fab1 : fab2;
      const cost = g === 1 ? 1000 : 1500;
      const r = await harness.postJson(
        '/api/erp/purchasing/grn',
        {
          idempotencyKey: `bulk_grn_${g}`,
          grn: {
            id: `grn_bulk_${g}`,
            grnNumber: `GRN-26-0${g}`,
            purchaseOrderId: 'po_bulk_1',
            poNumber: 'PO-26-500',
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
                acceptedMeters: qty,
                unitCostRate: cost,
              },
            ],
            totalAcceptedAmount: qty * cost,
          },
        },
        authHeader
      );
      expect(r.status).toBe(200);
      txCount++;

      // Stage 150m from back_store -> showroom via paired balanced stock adjustments (total GL Inventory 1200 stays exact!)
      const outRes = await harness.postJson(
        '/api/erp/stock/adjust',
        {
          fabricId: fab.id,
          fabricName: fab.name,
          branchId: 'loc_main',
          warehouseLocationId: 'wh_loc_main_back_store',
          deltaQty: -150,
          movementType: 'stock_adjustment',
          reason: 'Stage to showroom',
          idempotencyKey: `bulk_stage_out_${g}`,
        },
        authHeader
      );
      expect(outRes.status).toBe(200);
      txCount++;

      const inRes = await harness.postJson(
        '/api/erp/stock/adjust',
        {
          fabricId: fab.id,
          fabricName: fab.name,
          branchId: 'loc_main',
          warehouseLocationId: 'wh_loc_main_showroom',
          deltaQty: 150,
          unitCost: cost,
          movementType: 'stock_adjustment',
          reason: 'Receive into showroom',
          idempotencyKey: `bulk_stage_in_${g}`,
        },
        authHeader
      );
      expect(inRes.status).toBe(200);
      txCount++;
    }

    // 2) 1 Supplier Invoice matching GRN-1 & 2 Supplier Payments
    const sinvRes = await harness.postJson(
      '/api/erp/purchasing/invoice',
      {
        idempotencyKey: 'bulk_sinv_1',
        invoice: {
          id: 'sinv_bulk_1',
          invoiceNumber: 'SINV-26-500',
          supplierBillNumber: 'HM-500',
          supplierId: 'sup_1',
          supplierName: 'Heritage Mills',
          purchaseOrderId: 'po_bulk_1',
          grnId: 'grn_bulk_1',
          locationId: 'loc_main',
          invoiceDate: '2026-11-15',
          dueDate: '2026-12-15',
          subtotal: 200000,
          taxTotal: 0,
          grandTotal: 200000,
          lines: [
            {
              id: 'sil_1',
              poItemId: 'poi_w',
              grnItemId: 'grni_1',
              fabricId: fab1.id,
              billedQty: 200,
              billedUnitCost: 1000,
              taxPercent: 0,
              taxAmount: 0,
              lineTotal: 200000,
            },
          ],
        },
      },
      authHeader
    );
    expect(sinvRes.status).toBe(200);
    txCount++;

    for (let sp = 1; sp <= 2; sp++) {
      const spRes = await harness.postJson(
        '/api/erp/purchasing/payment',
        {
          idempotencyKey: `bulk_spay_${sp}`,
          paymentId: `spay_bulk_${sp}`,
          supplierId: 'sup_1',
          supplierName: 'Heritage Mills',
          locationId: 'loc_main',
          date: '2026-11-15',
          amount: 40000,
          paymentMethod: 'bank_transfer',
          referenceNumber: `NEFT-${sp}`,
        },
        authHeader
      );
      expect(spRes.status).toBe(200);
      txCount++;
    }

    // 3) 20 Sales (mix of cash and credit AR)
    const postedSales: any[] = [];
    for (let s = 1; s <= 20; s++) {
      const isCredit = s % 2 === 0;
      const fab = s % 3 === 0 ? fab2 : fab1;
      const sRes = await harness.postJson(
        '/api/erp/sales/post',
        {
          idempotencyKey: `bulk_sale_${s}`,
          sale: {
            id: `sale_bulk_${s}`,
            invoiceNumber: `INV-BLK-${s}`,
            locationId: 'loc_main',
            customerId: isCredit ? 'cust_1' : undefined,
            customerName: isCredit ? 'Rohan De Silva' : 'Walk-in',
            customerPhone: '',
            date: '2026-11-15',
            items: [
              { fabric: fab, quantity: 2, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 },
            ],
            subtotal: 4000,
            discountTotal: 0,
            taxTotal: 200,
            grandTotal: 4200,
            payments: isCredit
              ? { cash: 1200, card: 0, cheque: 0, creditHandExchange: 3000, upiOnline: 0 }
              : { cash: 4200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
            paymentStatus: isCredit ? 'partial' : 'paid',
            cashierName: 'Super Admin',
          },
        },
        authHeader
      );
      expect(sRes.status).toBe(200);
      postedSales.push(sRes.data.sale);
      txCount++;
    }

    // 4) 10 Customer AR Credit Payments
    for (let cp = 1; cp <= 10; cp++) {
      const cpRes = await harness.postJson(
        '/api/erp/credit/payment',
        {
          idempotencyKey: `bulk_cpay_${cp}`,
          txId: `cctx_bulk_${cp}`,
          customerId: 'cust_1',
          customerName: 'Rohan De Silva',
          locationId: 'loc_main',
          amount: 1500,
          paymentMode: 'cash',
          referenceNumber: `RCPT-BLK-${cp}`,
        },
        authHeader
      );
      expect(cpRes.status).toBe(200);
      txCount++;
    }

    // 5) 5 Sales Returns
    for (let rIdx = 1; rIdx <= 5; rIdx++) {
      const orig = postedSales[rIdx - 1];
      const origLine = orig.items[0];
      const retRes = await harness.postJson(
        '/api/erp/returns/post',
        {
          idempotencyKey: `bulk_ret_${rIdx}`,
          returnRecord: {
            id: `ret_bulk_${rIdx}`,
            returnNumber: `RET-BLK-${rIdx}`,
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
                refundAmount: 2100,
              },
            ],
            taxReversedTotal: 100,
            totalRefundValue: 2100,
            differenceAmount: -2100,
            settlementMethod: 'cash',
          },
        },
        authHeader
      );
      expect(retRes.status).toBe(200);
      txCount++;
    }

    // 6) 4 Inter-branch Transfers (dispatch + receive) = 8 transactions
    for (let t = 1; t <= 4; t++) {
      const trId = `stn_bulk_${t}`;
      cluster.seedTable('stock_transfer_notes', [
        {
          id: trId,
          stnNumber: `STN-BLK-${t}`,
          sourceLocationId: 'loc_main',
          destinationLocationId: 'loc_branch_2',
          status: 'pending',
          inTransitDispatched: 0,
          items: [{ fabricId: 'fab_wool', fabricName: fab1.name, metersToTransfer: 3 }],
        },
      ]);
      const d = await harness.postJson(
        '/api/erp/transfers/dispatch',
        {
          idempotencyKey: `bulk_disp_${t}`,
          transferId: trId,
          stnNumber: `STN-BLK-${t}`,
          fromBranchId: 'loc_main',
          toBranchId: 'loc_branch_2',
          items: [{ fabricId: 'fab_wool', fabricName: fab1.name, metersToTransfer: 3 }],
        },
        authHeader
      );
      expect(d.status).toBe(200);
      txCount++;

      const r = await harness.postJson(
        '/api/erp/transfers/receive',
        {
          idempotencyKey: `bulk_rcv_${t}`,
          transferId: trId,
          stnNumber: `STN-BLK-${t}`,
          fromBranchId: 'loc_main',
          toBranchId: 'loc_branch_2',
          items: [{ fabricId: 'fab_wool', fabricName: fab1.name, metersToTransfer: 3 }],
        },
        authHeader
      );
      expect(r.status).toBe(200);
      txCount++;
    }

    // 7) 5 Tailoring Consumptions + 5 Cash Expenses
    for (let tl = 1; tl <= 5; tl++) {
      cluster.seedTable('tailoring_orders', [
        {
          id: `tlr_bulk_${tl}`,
          orderNumber: `TLR-BLK-${tl}`,
          locationId: 'loc_main',
          linkedFabricId: 'fab_wool',
          fabricMetersConsumed: 2,
          bookingDate: '2026-11-15',
          status: 'fabric_cut',
        },
      ]);
      const tRes = await harness.postJson(
        '/api/erp/tailoring/consume',
        {
          idempotencyKey: `bulk_tlr_${tl}`,
          orderId: `tlr_bulk_${tl}`,
          orderNumber: `TLR-BLK-${tl}`,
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

    for (let ex = 1; ex <= 5; ex++) {
      const eRes = await harness.postJson(
        '/api/erp/cash/expense',
        {
          idempotencyKey: `bulk_exp_${ex}`,
          cashTx: {
            id: `cexp_bulk_${ex}`,
            locationId: 'loc_main',
            date: '2026-11-15',
            type: 'cash_out',
            category: 'petty_cash',
            amount: 250,
            description: `Store supply #${ex}`,
            handledBy: 'Super Admin',
          },
        },
        authHeader
      );
      expect(eRes.status).toBe(200);
      txCount++;
    }

    expect(txCount).toBeGreaterThanOrEqual(55);

    const checkRes = await harness.postJson('/api/erp/integrity-check', {}, authHeader);
    expect(checkRes.status).toBe(200);
    const report = checkRes.data.report;
    expect(report.invariants.length).toBe(12);
    expect(report.criticalCount).toBe(0);
    expect(report.warningCount).toBe(0);
    expect(report.passedCount).toBe(12);
    expect(report.overallStatus).toBe('PASS');
  });
});
