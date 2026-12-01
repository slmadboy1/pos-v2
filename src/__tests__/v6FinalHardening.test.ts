import http from 'http';
import express from 'express';
import { afterAll, describe, expect, it } from 'vitest';
import { buildDefaultFiscalPeriod } from '../erp/accountingEngine';
import { hashSecretScrypt, issueOverrideToken, consumeOverrideTokenPersistent, clearOverrideMemoryCacheForTest } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { setProductionModeOverrideForTest, setActiveDatabaseProvider } from '../lib/databaseRouter';
import { runAuthoritativeSaleTx } from '../services/erpTransactionExecutor';
import { applyStockMovement } from '../erp/stockLedgerEngine';
import { FabricItem, SaleTransaction } from '../types';

const SIGNING_SECRET = 'test_v6_hardening_signing_secret_32_bytes_min';

function seedStaffAndSettings(cluster: AcidSqlCluster) {
  const adminCred = hashSecretScrypt('admin_pass_123');
  const mgrPwd = hashSecretScrypt('mgr_pass_123', adminCred.salt);
  const cashierCred = hashSecretScrypt('cash_pass_123');

  cluster.seedTable('staff_users', [
    { id: 'usr_admin', name: 'Super Admin', username: 'admin', role: 'super_admin', assignedLocationId: 'all', active: 1 },
    { id: 'usr_mgr', name: 'Manager Kavi', username: 'manager', role: 'store_manager', assignedLocationId: 'loc_main', active: 1 },
    { id: 'usr_cashier', name: 'Cashier Amara', username: 'cashier1', role: 'cashier', assignedLocationId: 'loc_main', active: 1 },
  ]);

  cluster.seedTable('staff_credentials_private', [
    { staffId: 'usr_admin', username: 'admin', passwordHash: adminCred.hash, credentialSalt: adminCred.salt },
    { staffId: 'usr_mgr', username: 'manager', passwordHash: mgrPwd.hash, credentialSalt: adminCred.salt },
    { staffId: 'usr_cashier', username: 'cashier1', passwordHash: cashierCred.hash, credentialSalt: cashierCred.salt },
  ]);

  cluster.seedTable('store_settings', [
    { id: 'store_main', featureModules: JSON.stringify({ negativeStockAllowed: false }) },
  ]);

  cluster.seedTable('fiscal_periods', [buildDefaultFiscalPeriod('2026-11-15')]);
}

async function createTestHarness(cluster: AcidSqlCluster) {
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
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind ephemeral HTTP port');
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

describe('V6 Final ERP Hardening Suite', () => {
  const openClosers: Array<() => Promise<void>> = [];

  afterAll(async () => {
    setProductionModeOverrideForTest(null);
    while (openClosers.length > 0) {
      await openClosers.pop()!();
    }
  });

  it('A. Override Tokens: Persistent DB is authoritative, memory cache never grants auth', async () => {
    const cluster = new AcidSqlCluster();
    seedStaffAndSettings(cluster);
    const harness = await createTestHarness(cluster);
    openClosers.push(harness.close);

    const ovr = issueOverrideToken(
      { id: 'usr_mgr', name: 'Manager Kavi', role: 'store_manager' },
      'stock_adjustment',
      'loc_main',
      SIGNING_SECRET
    );

    const conn = await cluster.createConnection();
    await conn.beginTransaction();

    const firstCheck = await consumeOverrideTokenPersistent(conn, ovr, 'stock_adjustment', 'loc_main', SIGNING_SECRET);
    expect(firstCheck.valid).toBe(true);

    const secondCheck = await consumeOverrideTokenPersistent(conn, ovr, 'stock_adjustment', 'loc_main', SIGNING_SECRET);
    expect(secondCheck.valid).toBe(false);
    expect(secondCheck.reason).toContain('already used');

    await conn.commit();
    await conn.end();

    clearOverrideMemoryCacheForTest();
    const conn2 = await cluster.createConnection();
    await conn2.beginTransaction();
    const replayCheck = await consumeOverrideTokenPersistent(conn2, ovr, 'stock_adjustment', 'loc_main', SIGNING_SECRET);
    expect(replayCheck.valid).toBe(false);
    await conn2.rollback();
    await conn2.end();
  });

  it('B. Costing: restricts fallbackCostPrice and fails normal movements when cost is missing', () => {
    const fab: FabricItem = {
      id: 'fab_nocost',
      code: 'NC-01',
      barcode: '890000000001',
      name: 'Uncosted Fabric',
      category: 'Wool',
      weave: 'Twill',
      color: 'Black',
      colorHex: '#000000',
      widthInches: 58,
      gsm: 250,
      rollId: 'R-1',
      batchNumber: 'B-1',
      unit: 'meters',
      costPrice: 0,
      retailPrice: 1500,
      wholesalePrice: 1200,
      minWholesaleQty: 10,
      taxRatePercent: 5,
      hsnCode: '5111',
      featuredImage: '',
      description: 'Uncosted',
      stockByLocation: { loc_main: 10 },
    };

    expect(() =>
      applyStockMovement(
        [{ id: 'fab_nocost__base__wh_loc_main_showroom', fabricId: 'fab_nocost', variantId: 'base', branchId: 'loc_main', warehouseLocationId: 'wh_loc_main_showroom', onHandQty: 10, reservedQty: 0, inTransitQty: 0, availableQty: 10, avgUnitCost: 0, totalValuation: 0, updatedAt: '2026-11-15' }],
        [],
        {
          fabricId: 'fab_nocost',
          variantId: 'base',
          branchId: 'loc_main',
          deltaQty: -2,
          movementType: 'sale',
          referenceDocType: 'sale',
          referenceDocId: 'sale_nc',
          actorId: 'usr_cashier',
          actorName: 'Cashier',
          idempotencyKey: 'idem_nc_sale',
        }
      )
    ).toThrowError(/MISSING_COST_DATA/);
  });

  it('C. Production Mode: fails closed when neither MySQL nor Firestore is available', async () => {
    setProductionModeOverrideForTest(true);
    setActiveDatabaseProvider('sqlite');
    const snapshot: any = {
      coa: [],
      fiscalPeriods: [],
      journalEntries: [],
      stockBalances: [],
      stockMovements: [],
      fabrics: [],
      actorId: 'usr_cashier',
      actorName: 'Cashier',
      actorRole: 'cashier',
    };
    const sale: SaleTransaction = {
      id: 'sale_prod_fail',
      invoiceNumber: 'INV-PROD-1',
      locationId: 'loc_main',
      customerName: 'Walk-in',
      customerPhone: '',
      date: '2026-11-15',
      items: [],
      subtotal: 1000,
      discountTotal: 0,
      taxTotal: 0,
      taxBreakdown: [],
      loyaltyPointsUsed: 0,
      loyaltyDiscount: 0,
      loyaltyPointsEarned: 0,
      grandTotal: 1000,
      costOfGoodsSold: 0,
      paymentStatus: 'paid',
      cashierName: 'Cashier',
      payments: { cash: 1000, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
    };

    const res = await runAuthoritativeSaleTx({
      isOnline: true,
      snapshot,
      sale,
      policy: {},
      localFallback: () => ({ updatedSale: sale, delta: { newBalances: [], newMovements: [], newCostSnapshots: [], newJournalEntries: [], newJournalLines: [], newAuditEvents: [] } }),
    });

    expect(res.success).toBe(false);
    expect(res.error).toContain('AUTHORITATIVE_BACKEND_REQUIRED');
    setProductionModeOverrideForTest(null);
    setActiveDatabaseProvider('firestore');
  });

  it('D. Final Failure-Injection Test: sale rollback and idempotent replay proof', async () => {
    const cluster = new AcidSqlCluster();
    seedStaffAndSettings(cluster);
    const fab: FabricItem = {
      id: 'fab_wool',
      code: 'W-01',
      barcode: '890000000002',
      name: 'Merino Wool',
      category: 'Wool',
      weave: 'Twill',
      color: 'Navy',
      colorHex: '#1e3a8a',
      widthInches: 58,
      gsm: 280,
      rollId: 'R-2',
      batchNumber: 'B-2',
      unit: 'meters',
      costPrice: 1000,
      retailPrice: 2000,
      wholesalePrice: 1600,
      minWholesaleQty: 10,
      taxRatePercent: 5,
      hsnCode: '5111',
      featuredImage: '',
      description: 'Merino Wool',
      stockByLocation: { loc_main: 10 },
    };
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('stock_balances', [
      {
        id: 'fab_wool__base__wh_loc_main_showroom',
        fabricId: 'fab_wool',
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

    const harness = await createTestHarness(cluster);
    openClosers.push(harness.close);

    const loginRes = await harness.postJson('/api/auth/login', { username: 'admin', password: 'admin_pass_123' });
    expect(loginRes.status).toBe(200);
    const authHeader = { Authorization: `Bearer ${loginRes.data.token}` };

    const salePayload = {
      id: 'sale_fail_inject',
      invoiceNumber: 'INV-FI-1',
      locationId: 'loc_main',
      date: '2026-11-15',
      items: [{ fabric: fab, quantity: 2, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
      subtotal: 4000,
      discountTotal: 0,
      taxTotal: 200,
      grandTotal: 4200,
      payments: { cash: 4200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
    };

    cluster.addFault({ id: 'fault_sale_replace', table: 'sales', op: 'REPLACE', errorCode: 'ER_SIMULATED_CRASH', errorMessage: 'Simulated pre-commit crash', once: true });

    const failedRes = await harness.postJson('/api/erp/sales/post', {
      idempotencyKey: 'idem_fi_1',
      sale: salePayload,
    }, authHeader);
    expect(failedRes.status).toBeGreaterThanOrEqual(400);

    const balances = cluster.getRows('stock_balances');
    expect(balances[0].onHandQty).toBe(10);
    expect(cluster.getRows('sales').length).toBe(0);
    expect(cluster.getRows('journal_entries').length).toBe(0);

    const successRes = await harness.postJson('/api/erp/sales/post', {
      idempotencyKey: 'idem_fi_1',
      sale: salePayload,
    }, authHeader);
    expect(successRes.status).toBe(200);
    expect(successRes.data.status).toBe('applied');

    const retryRes = await harness.postJson('/api/erp/sales/post', {
      idempotencyKey: 'idem_fi_1',
      sale: salePayload,
    }, authHeader);
    expect(retryRes.status).toBe(200);
    expect(retryRes.data.status).toBe('duplicate_ignored');
    expect(retryRes.data.resultDocId).toBe(successRes.data.resultDocId);

    const finalBalances = cluster.getRows('stock_balances');
    expect(finalBalances[0].onHandQty).toBe(8);
    expect(cluster.getRows('stock_movements').length).toBe(1);
    expect(cluster.getRows('journal_entries').length).toBe(1);
  });

  it('E. Final Concurrency Test: two terminals simultaneously selling the final unit', async () => {
    const cluster = new AcidSqlCluster();
    seedStaffAndSettings(cluster);
    const fab: FabricItem = {
      id: 'fab_last_unit',
      code: 'LU-01',
      barcode: '890000000003',
      name: 'Last Unit Fabric',
      category: 'Wool',
      weave: 'Twill',
      color: 'Grey',
      colorHex: '#808080',
      widthInches: 58,
      gsm: 250,
      rollId: 'R-3',
      batchNumber: 'B-3',
      unit: 'meters',
      costPrice: 1000,
      retailPrice: 2000,
      wholesalePrice: 1600,
      minWholesaleQty: 10,
      taxRatePercent: 5,
      hsnCode: '5111',
      featuredImage: '',
      description: 'Last Unit',
      stockByLocation: { loc_main: 2 },
    };
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('stock_balances', [
      {
        id: 'fab_last_unit__base__wh_loc_main_showroom',
        fabricId: 'fab_last_unit',
        variantId: 'base',
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        onHandQty: 2,
        reservedQty: 0,
        inTransitQty: 0,
        availableQty: 2,
        avgUnitCost: 1000,
        totalValuation: 2000,
        updatedAt: '2026-11-15T09:00:00.000Z',
      },
    ]);

    const harness = await createTestHarness(cluster);
    openClosers.push(harness.close);

    const loginRes = await harness.postJson('/api/auth/login', { username: 'admin', password: 'admin_pass_123' });
    const authHeader = { Authorization: `Bearer ${loginRes.data.token}` };

    const saleT1 = {
      id: 'sale_t1',
      invoiceNumber: 'INV-T1',
      locationId: 'loc_main',
      date: '2026-11-15',
      items: [{ fabric: fab, quantity: 2, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
      subtotal: 4000,
      grandTotal: 4200,
      payments: { cash: 4200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
    };

    const saleT2 = {
      id: 'sale_t2',
      invoiceNumber: 'INV-T2',
      locationId: 'loc_main',
      date: '2026-11-15',
      items: [{ fabric: fab, quantity: 2, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
      subtotal: 4000,
      grandTotal: 4200,
      payments: { cash: 4200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
    };

    const [res1, res2] = await Promise.all([
      harness.postJson('/api/erp/sales/post', { idempotencyKey: 'idem_conc_1', sale: saleT1 }, authHeader),
      harness.postJson('/api/erp/sales/post', { idempotencyKey: 'idem_conc_2', sale: saleT2 }, authHeader),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const balances = cluster.getRows('stock_balances');
    expect(balances[0].onHandQty).toBe(0);

    expect(cluster.getRows('stock_movements').length).toBe(1);
    expect(cluster.getRows('journal_entries').length).toBe(1);
    expect(cluster.getRows('audit_events').length).toBe(1);

    const rejectedPayload = res1.status === 409 ? { idempotencyKey: 'idem_conc_1', sale: saleT1 } : { idempotencyKey: 'idem_conc_2', sale: saleT2 };
    const retryRejected = await harness.postJson('/api/erp/sales/post', rejectedPayload, authHeader);
    expect(retryRejected.status).toBe(409);
    expect(cluster.getRows('stock_movements').length).toBe(1);
  });
});
