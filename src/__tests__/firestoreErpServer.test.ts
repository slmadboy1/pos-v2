import http from 'http';
import express from 'express';
import { afterAll, describe, expect, it } from 'vitest';
import { buildDefaultFiscalPeriod } from '../erp/accountingEngine';
import { hashSecretScrypt } from '../server/erpAuth';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { FabricItem } from '../types';

const SIGNING_SECRET = 'firestore_erp_server_test_signing_secret_32b_ok';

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

async function createDualHarness(opts: {
  firestore?: AcidFirestoreCluster;
  mysql?: AcidSqlCluster;
  defaultProvider: 'firestore' | 'mysql';
}) {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: opts.defaultProvider }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: opts.mysql?.createConnection,
    firestoreAdmin: opts.firestore
      ? { db: opts.firestore.db, auth: opts.firestore.adminAuth }
      : undefined,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral HTTP server');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function postJson(routePath: string, body: any, headers: Record<string, string> = {}) {
    const res = await fetch(`${baseUrl}${routePath}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  return {
    postJson,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function seedFirestoreBase(cluster: AcidFirestoreCluster) {
  await upsertFirestoreStaffWithCredentials({
    db: cluster.db,
    staffUser: {
      id: 'usr_admin',
      name: 'Super Admin',
      username: 'admin',
      role: 'super_admin',
      assignedLocationId: 'all',
      active: true,
    },
    password: 'admin_pass_123',
  });
  await upsertFirestoreStaffWithCredentials({
    db: cluster.db,
    staffUser: {
      id: 'usr_mgr',
      name: 'Branch Manager',
      username: 'manager',
      role: 'store_manager',
      assignedLocationId: 'loc_main',
      active: true,
    },
    password: 'mgr_pass_123',
    pin: '8899',
  });
  await upsertFirestoreStaffWithCredentials({
    db: cluster.db,
    staffUser: {
      id: 'usr_cashier',
      name: 'POS Cashier',
      username: 'cashier1',
      role: 'cashier',
      assignedLocationId: 'loc_main',
      active: true,
    },
    password: 'cash_pass_123',
  });

  cluster.seedDoc('storeSettings', 'global_config', {
    id: 'global_config',
    featureModules: { negativeStockAllowed: false },
  });
  const fp = buildDefaultFiscalPeriod('2026-11-15');
  cluster.seedDoc('fiscalPeriods', fp.id, fp);
}

function seedSqlBase(cluster: AcidSqlCluster) {
  const adminCred = hashSecretScrypt('admin_pass_123');
  const mgrPwd = hashSecretScrypt('mgr_pass_123', adminCred.salt);
  const mgrPin = hashSecretScrypt('8899', adminCred.salt);
  const cashierCred = hashSecretScrypt('cash_pass_123');

  cluster.seedTable('staff_users', [
    { id: 'usr_admin', name: 'Super Admin', username: 'admin', role: 'super_admin', assignedLocationId: 'all', active: 1 },
    { id: 'usr_mgr', name: 'Branch Manager', username: 'manager', role: 'store_manager', assignedLocationId: 'loc_main', active: 1 },
    { id: 'usr_cashier', name: 'POS Cashier', username: 'cashier1', role: 'cashier', assignedLocationId: 'loc_main', active: 1 },
  ]);
  cluster.seedTable('staff_credentials_private', [
    { staffId: 'usr_admin', username: 'admin', passwordHash: adminCred.hash, pinHash: '', credentialSalt: adminCred.salt },
    { staffId: 'usr_mgr', username: 'manager', passwordHash: mgrPwd.hash, pinHash: mgrPin.hash, credentialSalt: adminCred.salt },
    { staffId: 'usr_cashier', username: 'cashier1', passwordHash: cashierCred.hash, pinHash: '', credentialSalt: cashierCred.salt },
  ]);
  cluster.seedTable('store_settings', [
    { id: 'store_main', featureModules: JSON.stringify({ negativeStockAllowed: false }) },
  ]);
  cluster.seedTable('fiscal_periods', [buildDefaultFiscalPeriod('2026-11-15')]);
}

describe('Firestore Backend ACID Concurrency, Rollback, Missing-Cost, Integrity & MySQL Parity Tests', () => {
  const closers: Array<() => Promise<void>> = [];

  afterAll(async () => {
    while (closers.length > 0) {
      await closers.pop()!();
    }
  });

  async function login(
    postJson: (p: string, b: any, h?: Record<string, string>) => Promise<{ status: number; data: any }>,
    username: string,
    password: string,
    provider: 'firestore' | 'mysql'
  ) {
    const r = await postJson('/api/auth/login', {
      username,
      password,
      config: { activeProvider: provider },
    });
    expect(r.status).toBe(200);
    return r.data.token as string;
  }

  it('1. Two terminals sell the final unit simultaneously -> strictly 1 commits and 1 fails (409 INSUFFICIENT_AVAILABLE_STOCK)', async () => {
    const cluster = new AcidFirestoreCluster();
    await seedFirestoreBase(cluster);
    const fab = makeFabric();
    cluster.seedDoc('fabrics', fab.id, { ...fab, stockByLocation: { loc_main: 1 } });
    cluster.seedDoc('stockBalances', 'fab_merino_1__base__wh_loc_main_showroom', {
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
    });

    const harness = await createDualHarness({ firestore: cluster, defaultProvider: 'firestore' });
    closers.push(harness.close);
    const token = await login(harness.postJson, 'cashier1', 'cash_pass_123', 'firestore');

    const makeSaleBody = (suffix: string) => ({
      config: { activeProvider: 'firestore' },
      idempotencyKey: `idem_fs_race_${suffix}`,
      sale: {
        id: `sale_fs_${suffix}`,
        invoiceNumber: `INV-FS-${suffix}`,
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
      harness.postJson('/api/erp/sales/post', makeSaleBody('T1'), { Authorization: `Bearer ${token}` }),
      harness.postJson('/api/erp/sales/post', makeSaleBody('T2'), { Authorization: `Bearer ${token}` }),
    ]);

    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1.data : r2.data;
    expect(String(loser.error)).toContain('INSUFFICIENT_AVAILABLE_STOCK');
    expect(cluster.getDocs('sales').length).toBe(1);
    expect(cluster.getDocs('journalEntries').length).toBe(1);
    expect(cluster.getDocs('stockMovements').length).toBe(1);
    expect(cluster.getDoc('stockBalances', 'fab_merino_1__base__wh_loc_main_showroom')?.onHandQty).toBe(0);
  });

  it('2. Duplicate request & post-commit offline timeout retry return duplicate_ignored with zero double GL/stock/audit effects', async () => {
    const cluster = new AcidFirestoreCluster();
    await seedFirestoreBase(cluster);
    const fab = makeFabric();
    cluster.seedDoc('fabrics', fab.id, { ...fab, stockByLocation: { loc_main: 10 } });
    cluster.seedDoc('stockBalances', 'fab_merino_1__base__wh_loc_main_showroom', {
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
    });

    const harness = await createDualHarness({ firestore: cluster, defaultProvider: 'firestore' });
    closers.push(harness.close);
    const token = await login(harness.postJson, 'cashier1', 'cash_pass_123', 'firestore');

    const body = {
      config: { activeProvider: 'firestore' },
      idempotencyKey: 'idem_fs_retry_1',
      sale: {
        id: 'sale_fs_retry_1',
        invoiceNumber: 'INV-RETRY-1',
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

    const first = await harness.postJson('/api/erp/sales/post', body, { Authorization: `Bearer ${token}` });
    expect(first.status).toBe(200);
    expect(first.data.status).toBe('applied');

    // Simulate offline client reconnect / network-drop post-commit retry with identical idempotencyKey
    const retry1 = await harness.postJson('/api/erp/sales/post', body, { Authorization: `Bearer ${token}` });
    const retry2 = await harness.postJson('/api/erp/sales/post', body, { Authorization: `Bearer ${token}` });
    expect(retry1.status).toBe(200);
    expect(retry1.data.status).toBe('duplicate_ignored');
    expect(retry2.status).toBe(200);
    expect(retry2.data.status).toBe('duplicate_ignored');

    expect(cluster.getDocs('sales').length).toBe(1);
    expect(cluster.getDocs('journalEntries').length).toBe(1);
    expect(cluster.getDocs('stockMovements').length).toBe(1);
    expect(cluster.getDocs('auditEvents').length).toBe(1);
    expect(cluster.getDoc('stockBalances', 'fab_merino_1__base__wh_loc_main_showroom')?.onHandQty).toBe(7);
  });

  it('3. Failure during GL or audit write rolls back entire Firestore transaction with zero partial state', async () => {
    const cluster = new AcidFirestoreCluster();
    await seedFirestoreBase(cluster);
    const fab = makeFabric();
    cluster.seedDoc('fabrics', fab.id, { ...fab, stockByLocation: { loc_main: 10 } });
    cluster.seedDoc('stockBalances', 'fab_merino_1__base__wh_loc_main_showroom', {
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
    });

    const harness = await createDualHarness({ firestore: cluster, defaultProvider: 'firestore' });
    closers.push(harness.close);
    const token = await login(harness.postJson, 'cashier1', 'cash_pass_123', 'firestore');

    // Inject failure on auditEvents write inside commit
    cluster.failNextWriteOn('auditEvents');
    const failedSale = await harness.postJson(
      '/api/erp/sales/post',
      {
        config: { activeProvider: 'firestore' },
        idempotencyKey: 'idem_fs_rollback_audit',
        sale: {
          id: 'sale_fs_rb_1',
          invoiceNumber: 'INV-RB-1',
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
      },
      { Authorization: `Bearer ${token}` }
    );
    expect(failedSale.status).toBe(400);
    expect(failedSale.data.success).toBe(false);

    // Zero partial records anywhere!
    expect(cluster.getDocs('sales').length).toBe(0);
    expect(cluster.getDocs('journalEntries').length).toBe(0);
    expect(cluster.getDocs('journalLines').length).toBe(0);
    expect(cluster.getDocs('stockMovements').length).toBe(0);
    expect(cluster.getDocs('auditEvents').length).toBe(0);
    expect(cluster.getDoc('syncIdempotencyKeys', 'idem_fs_rollback_audit')).toBeUndefined();
    expect(cluster.getDoc('stockBalances', 'fab_merino_1__base__wh_loc_main_showroom')?.onHandQty).toBe(10);
  });

  it('4. Concurrent credit limit check, duplicate cheque prevention, concurrent transfers & strict costing failure', async () => {
    const cluster = new AcidFirestoreCluster();
    await seedFirestoreBase(cluster);
    const fabWithCost = makeFabric({ taxRatePercent: 0 });
    const fabZeroCost = makeFabric({ id: 'fab_no_cost', code: 'NC-01', costPrice: 0, retailPrice: 1200, taxRatePercent: 0, stockByLocation: { loc_main: 5 } });
    cluster.seedDoc('fabrics', fabWithCost.id, { ...fabWithCost, stockByLocation: { loc_main: 20, loc_branch_2: 0 } });
    cluster.seedDoc('fabrics', fabZeroCost.id, fabZeroCost);
    cluster.seedDoc('stockBalances', 'fab_merino_1__base__wh_loc_main_showroom', {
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
    });
    cluster.seedDoc('stockBalances', 'fab_no_cost__base__wh_loc_main_showroom', {
      id: 'fab_no_cost__base__wh_loc_main_showroom',
      fabricId: 'fab_no_cost',
      variantId: 'base',
      branchId: 'loc_main',
      warehouseLocationId: 'wh_loc_main_showroom',
      onHandQty: 5,
      reservedQty: 0,
      inTransitQty: 0,
      availableQty: 5,
      avgUnitCost: 0,
      totalValuation: 0,
      updatedAt: '2026-11-15T09:00:00.000Z',
    });
    cluster.seedDoc('customers', 'cust_1', {
      id: 'cust_1',
      name: 'Customer A',
      creditLimit: 8000,
      outstandingBalance: 2000,
      totalPurchases: 2000,
      loyaltyPoints: 0,
    });
    cluster.seedDoc('customerCreditAccounts', 'cust_1', {
      customerId: 'cust_1',
      customerName: 'Customer A',
      creditLimit: 8000,
      outstandingBalance: 2000,
      totalCreditSales: 2000,
      totalPaymentsReceived: 0,
    });
    cluster.seedDoc('suppliers', 'sup_1', {
      id: 'sup_1',
      name: 'Mill A',
      outstandingPayable: 5000,
      paidAmount: 0,
      totalPurchases: 5000,
    });
    cluster.seedDoc('stockTransferNotes', 'stn_1', {
      id: 'stn_1',
      stnNumber: 'STN-FS-1',
      sourceLocationId: 'loc_main',
      destinationLocationId: 'loc_branch_2',
      status: 'pending',
      inTransitDispatched: false,
      items: [{ fabricId: 'fab_merino_1', fabricName: fabWithCost.name, metersToTransfer: 4 }],
    });

    const harness = await createDualHarness({ firestore: cluster, defaultProvider: 'firestore' });
    closers.push(harness.close);
    const adminToken = await login(harness.postJson, 'admin', 'admin_pass_123', 'firestore');
    const cashierToken = await login(harness.postJson, 'cashier1', 'cash_pass_123', 'firestore');

    // A) Concurrent customer credit sales racing near 8000 limit (current 2000 + 4000 each -> max 1 can succeed)
    const buildCreditSale = (suffix: string) => ({
      config: { activeProvider: 'firestore' },
      idempotencyKey: `idem_cred_race_${suffix}`,
      sale: {
        id: `sale_cred_${suffix}`,
        invoiceNumber: `INV-CRED-${suffix}`,
        locationId: 'loc_main',
        customerId: 'cust_1',
        customerName: 'Customer A',
        customerPhone: '',
        date: '2026-11-15',
        items: [{ fabric: fabWithCost, quantity: 2, unitPrice: 2000, discountPercent: 0, taxRatePercent: 0 }],
        subtotal: 4000,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 4000,
        payments: { cash: 0, card: 0, cheque: 0, creditHandExchange: 4000, upiOnline: 0 },
        paymentStatus: 'credit',
        cashierName: 'POS Cashier',
      },
    });
    const [cr1, cr2] = await Promise.all([
      harness.postJson('/api/erp/sales/post', buildCreditSale('1'), { Authorization: `Bearer ${cashierToken}` }),
      harness.postJson('/api/erp/sales/post', buildCreditSale('2'), { Authorization: `Bearer ${cashierToken}` }),
    ]);
    expect([cr1.status, cr2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    expect(cluster.getDoc('customerCreditAccounts', 'cust_1')?.outstandingBalance).toBe(6000);

    // B) Duplicate cheque rejection
    const chq1 = await harness.postJson(
      '/api/erp/credit/payment',
      {
        config: { activeProvider: 'firestore' },
        txId: 'cctx_1',
        customerId: 'cust_1',
        customerName: 'Customer A',
        locationId: 'loc_main',
        amount: 1000,
        paymentMode: 'cheque',
        referenceNumber: 'CHQ-FS-99',
        chequeRecord: {
          id: 'chq_1',
          chequeNumber: 'CHQ-FS-99',
          type: 'received',
          partyId: 'cust_1',
          partyName: 'Customer A',
          locationId: 'loc_main',
          amount: 1000,
          status: 'pending',
        },
      },
      { Authorization: `Bearer ${adminToken}` }
    );
    expect(chq1.status).toBe(200);

    const chqDup = await harness.postJson(
      '/api/erp/purchasing/payment',
      {
        config: { activeProvider: 'firestore' },
        paymentId: 'spay_dup_1',
        supplierId: 'sup_1',
        supplierName: 'Mill A',
        locationId: 'loc_main',
        date: '2026-11-15',
        amount: 1000,
        paymentMethod: 'cheque',
        referenceNumber: 'CHQ-FS-99',
        chequeRecord: {
          id: 'chq_2',
          chequeNumber: 'CHQ-FS-99',
          type: 'issued',
          partyId: 'sup_1',
          partyName: 'Mill A',
          locationId: 'loc_main',
          amount: 1000,
          status: 'pending',
        },
      },
      { Authorization: `Bearer ${adminToken}` }
    );
    expect(chqDup.status).toBe(409);
    expect(String(chqDup.data.error)).toContain('DUPLICATE_CHEQUE');

    // C) Concurrent transfer dispatch & concurrent transfer receipt
    const [d1, d2] = await Promise.all([
      harness.postJson(
        '/api/erp/transfers/dispatch',
        {
          config: { activeProvider: 'firestore' },
          transferId: 'stn_1',
          stnNumber: 'STN-FS-1',
          fromBranchId: 'loc_main',
          toBranchId: 'loc_branch_2',
          idempotencyKey: 'fs_tr_disp_1',
          items: [{ fabricId: 'fab_merino_1', fabricName: fabWithCost.name, metersToTransfer: 4 }],
        },
        { Authorization: `Bearer ${adminToken}` }
      ),
      harness.postJson(
        '/api/erp/transfers/dispatch',
        {
          config: { activeProvider: 'firestore' },
          transferId: 'stn_1',
          stnNumber: 'STN-FS-1',
          fromBranchId: 'loc_main',
          toBranchId: 'loc_branch_2',
          idempotencyKey: 'fs_tr_disp_2',
          items: [{ fabricId: 'fab_merino_1', fabricName: fabWithCost.name, metersToTransfer: 4 }],
        },
        { Authorization: `Bearer ${adminToken}` }
      ),
    ]);
    expect([d1.status, d2.status].sort((a, b) => a - b)).toEqual([200, 409]);

    const [rc1, rc2] = await Promise.all([
      harness.postJson(
        '/api/erp/transfers/receive',
        {
          config: { activeProvider: 'firestore' },
          transferId: 'stn_1',
          stnNumber: 'STN-FS-1',
          fromBranchId: 'loc_main',
          toBranchId: 'loc_branch_2',
          idempotencyKey: 'fs_tr_rcv_1',
          items: [{ fabricId: 'fab_merino_1', fabricName: fabWithCost.name, metersToTransfer: 4 }],
        },
        { Authorization: `Bearer ${adminToken}` }
      ),
      harness.postJson(
        '/api/erp/transfers/receive',
        {
          config: { activeProvider: 'firestore' },
          transferId: 'stn_1',
          stnNumber: 'STN-FS-1',
          fromBranchId: 'loc_main',
          toBranchId: 'loc_branch_2',
          idempotencyKey: 'fs_tr_rcv_2',
          items: [{ fabricId: 'fab_merino_1', fabricName: fabWithCost.name, metersToTransfer: 4 }],
        },
        { Authorization: `Bearer ${adminToken}` }
      ),
    ]);
    expect([rc1.status, rc2.status].sort((a, b) => a - b)).toEqual([200, 409]);

    // D) Missing cost data on normal sale fails loudly instead of falling back
    const missingCostSale = await harness.postJson(
      '/api/erp/sales/post',
      {
        config: { activeProvider: 'firestore' },
        idempotencyKey: 'idem_missing_cost_1',
        sale: {
          id: 'sale_nc_1',
          invoiceNumber: 'INV-NC-1',
          locationId: 'loc_main',
          customerName: 'Walk-in',
          customerPhone: '',
          date: '2026-11-15',
          items: [{ fabric: fabZeroCost, quantity: 1, unitPrice: 1200, discountPercent: 0, taxRatePercent: 0 }],
          subtotal: 1200,
          discountTotal: 0,
          taxTotal: 0,
          grandTotal: 1200,
          payments: { cash: 1200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
          paymentStatus: 'paid',
          cashierName: 'Super Admin',
        },
      },
      { Authorization: `Bearer ${adminToken}` }
    );
    expect(missingCostSale.status).toBe(409);
    expect(String(missingCostSale.data.error)).toContain('MISSING_COST_DATA');
  });

  it('5. Stress test: 50+ mixed ERP transactions on Firestore followed by /api/erp/integrity-check (0 failures)', async () => {
    const cluster = new AcidFirestoreCluster();
    await seedFirestoreBase(cluster);
    const fab = makeFabric();
    cluster.seedDoc('fabrics', fab.id, { ...fab, stockByLocation: { loc_main: 0, loc_branch_2: 0 } });
    cluster.seedDoc('customers', 'cust_stress', {
      id: 'cust_stress',
      name: 'Stress Client',
      creditLimit: 500000,
      outstandingBalance: 0,
      totalPurchases: 0,
      loyaltyPoints: 0,
    });
    cluster.seedDoc('customerCreditAccounts', 'cust_stress', {
      customerId: 'cust_stress',
      customerName: 'Stress Client',
      creditLimit: 500000,
      outstandingBalance: 0,
      totalCreditSales: 0,
      totalPaymentsReceived: 0,
    });
    cluster.seedDoc('suppliers', 'sup_stress', {
      id: 'sup_stress',
      name: 'Stress Mill',
      outstandingPayable: 0,
      paidAmount: 0,
      totalPurchases: 0,
    });

    const harness = await createDualHarness({ firestore: cluster, defaultProvider: 'firestore' });
    closers.push(harness.close);
    const adminToken = await login(harness.postJson, 'admin', 'admin_pass_123', 'firestore');
    const authHeader = { Authorization: `Bearer ${adminToken}` };

    // 15 GRNs (receives 10m each = 150m total through real GRN + GL 1200 / 2020)
    for (let i = 1; i <= 15; i++) {
      const grnId = `grn_s_${i}`;
      const res = await harness.postJson(
        '/api/erp/purchasing/grn',
        {
          config: { activeProvider: 'firestore' },
          idempotencyKey: `idem_grn_s_${i}`,
          grn: {
            id: grnId,
            grnNumber: `GRN-S-${i}`,
            supplierId: 'sup_stress',
            supplierName: 'Stress Mill',
            locationId: 'loc_main',
            locationName: 'Main Showroom',
            date: '2026-11-15',
            receivedBy: 'Super Admin',
            items: [
              {
                fabricIdTarget: 'fab_merino_1',
                fabricName: fab.name,
                fabricCode: fab.code,
                unit: 'meters',
                orderedMeters: 10,
                receivedMeters: 10,
                rejectedMeters: 0,
                acceptedMeters: 10,
                costPerUnit: 1050,
              },
            ],
          },
        },
        authHeader
      );
      expect(res.status).toBe(200);
    }

    // Stage 120m from back_store -> showroom for POS sales, returns, tailoring & adjustments
    const stageOut = await harness.postJson(
      '/api/erp/stock/adjust',
      {
        config: { activeProvider: 'firestore' },
        idempotencyKey: 'idem_stage_out_s',
        fabricId: 'fab_merino_1',
        fabricName: fab.name,
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_back_store',
        deltaQty: -120,
        movementType: 'stock_adjustment',
        reason: 'Stage to showroom',
      },
      authHeader
    );
    expect(stageOut.status).toBe(200);
    const stageIn = await harness.postJson(
      '/api/erp/stock/adjust',
      {
        config: { activeProvider: 'firestore' },
        idempotencyKey: 'idem_stage_in_s',
        fabricId: 'fab_merino_1',
        fabricName: fab.name,
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        deltaQty: 120,
        unitCost: 1050,
        movementType: 'stock_adjustment',
        reason: 'Stage into showroom',
      },
      authHeader
    );
    expect(stageIn.status).toBe(200);

    // 20 Sales (mix of cash + credit)
    for (let i = 1; i <= 20; i++) {
      const isCredit = i % 2 === 0;
      const res = await harness.postJson(
        '/api/erp/sales/post',
        {
          config: { activeProvider: 'firestore' },
          idempotencyKey: `idem_sale_s_${i}`,
          sale: {
            id: `sale_s_${i}`,
            invoiceNumber: `INV-S-${i}`,
            locationId: 'loc_main',
            customerId: isCredit ? 'cust_stress' : undefined,
            customerName: isCredit ? 'Stress Client' : 'Walk-in',
            customerPhone: '',
            date: '2026-11-15',
            items: [{ fabric: fab, quantity: 2, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
            subtotal: 4000,
            discountTotal: 0,
            taxTotal: 200,
            grandTotal: 4200,
            payments: isCredit
              ? { cash: 0, card: 0, cheque: 0, creditHandExchange: 4200, upiOnline: 0 }
              : { cash: 4200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
            paymentStatus: isCredit ? 'credit' : 'paid',
            cashierName: 'Super Admin',
          },
        },
        authHeader
      );
      expect(res.status).toBe(200);
    }

    // 5 Returns
    for (let i = 1; i <= 5; i++) {
      const res = await harness.postJson(
        '/api/erp/returns/post',
        {
          config: { activeProvider: 'firestore' },
          idempotencyKey: `idem_ret_s_${i}`,
          returnRecord: {
            id: `ret_s_${i}`,
            returnNumber: `RET-S-${i}`,
            originalSaleId: `sale_s_${i * 2 - 1}`,
            originalInvoiceNumber: `INV-S-${i * 2 - 1}`,
            locationId: 'loc_main',
            date: '2026-11-15',
            type: 'refund',
            returnedItems: [{ fabricId: 'fab_merino_1', fabricName: fab.name, quantity: 1, unitPrice: 2000, refundAmount: 2000 }],
            totalRefundValue: 2000,
            taxReversed: 100,
            refundMethod: 'cash',
            processedBy: 'Super Admin',
          },
        },
        authHeader
      );
      expect(res.status).toBe(200);
    }

    // 5 Customer Credit Payments
    for (let i = 1; i <= 5; i++) {
      const res = await harness.postJson(
        '/api/erp/credit/payment',
        {
          config: { activeProvider: 'firestore' },
          idempotencyKey: `idem_arpay_s_${i}`,
          txId: `cctx_s_${i}`,
          customerId: 'cust_stress',
          customerName: 'Stress Client',
          locationId: 'loc_main',
          amount: 2000,
          paymentMode: 'cash',
          referenceNumber: `RCP-S-${i}`,
        },
        authHeader
      );
      expect(res.status).toBe(200);
    }

    // 5 Cash Expenses + 3 Stock Adjustments + 2 Tailoring Consumptions = 55 total ERP transactions!
    for (let i = 1; i <= 5; i++) {
      const res = await harness.postJson(
        '/api/erp/cash/expense',
        {
          config: { activeProvider: 'firestore' },
          idempotencyKey: `idem_exp_s_${i}`,
          cashTx: {
            id: `ctx_exp_s_${i}`,
            locationId: 'loc_main',
            date: '2026-11-15',
            type: 'cash_out',
            category: 'expense',
            amount: 500,
            description: `Utility expense #${i}`,
            handledBy: 'Super Admin',
          },
        },
        authHeader
      );
      expect(res.status).toBe(200);
    }

    for (let i = 1; i <= 3; i++) {
      const res = await harness.postJson(
        '/api/erp/stock/adjust',
        {
          config: { activeProvider: 'firestore' },
          idempotencyKey: `idem_adj_s_${i}`,
          fabricId: 'fab_merino_1',
          branchId: 'loc_main',
          deltaQty: -1,
          movementType: 'damaged',
          reason: `End trim damage #${i}`,
        },
        authHeader
      );
      expect(res.status).toBe(200);
    }

    for (let i = 1; i <= 2; i++) {
      const orderDoc = {
        id: `tlr_s_${i}`,
        orderNumber: `TLR-S-${i}`,
        locationId: 'loc_main',
        customerName: 'Bespoke Guest',
        linkedFabricId: 'fab_merino_1',
        metersConsumed: 2,
        bookingDate: '2026-11-15',
        stitchingCharge: 3500,
      };
      cluster.seedDoc('tailoringOrders', orderDoc.id, orderDoc);
      const res = await harness.postJson(
        '/api/erp/tailoring/consume',
        {
          config: { activeProvider: 'firestore' },
          idempotencyKey: `idem_tlr_s_${i}`,
          order: orderDoc,
        },
        authHeader
      );
      expect(res.status).toBe(200);
    }

    const integrityRes = await harness.postJson(
      '/api/erp/integrity-check',
      { config: { activeProvider: 'firestore' } },
      authHeader
    );
    expect(integrityRes.status).toBe(200);
    expect(integrityRes.data.report.overallStatus).toBe('PASS');
    expect(integrityRes.data.report.criticalCount).toBe(0);
    expect(integrityRes.data.report.warningCount).toBe(0);
  });

  it('6. Full 11-Operation Parity: Firestore and MySQL produce identical stock, AVCO, COGS, GL totals, AR/AP, tax & integrity results', async () => {
    const fsCluster = new AcidFirestoreCluster();
    const sqlCluster = new AcidSqlCluster();

    await seedFirestoreBase(fsCluster);
    seedSqlBase(sqlCluster);

    const fab = makeFabric();
    const initialCust = {
      id: 'cust_parity',
      name: 'Parity Customer',
      creditLimit: 100000,
      outstandingBalance: 0,
      totalPurchases: 0,
      loyaltyPoints: 0,
    };
    const initialCustAcc = {
      customerId: 'cust_parity',
      customerName: 'Parity Customer',
      creditLimit: 100000,
      outstandingBalance: 0,
      totalCreditSales: 0,
      totalPaymentsReceived: 0,
    };
    const initialSup = {
      id: 'sup_parity',
      name: 'Parity Mill',
      outstandingPayable: 0,
      paidAmount: 0,
      totalPurchases: 0,
    };
    const initialStn = {
      id: 'stn_parity_1',
      stnNumber: 'STN-PAR-1',
      sourceLocationId: 'loc_main',
      destinationLocationId: 'loc_branch_2',
      status: 'pending',
      inTransitDispatched: false,
      items: [{ fabricId: 'fab_merino_1', fabricName: fab.name, metersToTransfer: 6 }],
    };

    fsCluster.seedDoc('fabrics', fab.id, { ...fab, stockByLocation: { loc_main: 0, loc_branch_2: 0 } });
    fsCluster.seedDoc('customers', initialCust.id, initialCust);
    fsCluster.seedDoc('customerCreditAccounts', initialCustAcc.customerId, initialCustAcc);
    fsCluster.seedDoc('suppliers', initialSup.id, initialSup);
    fsCluster.seedDoc('stockTransferNotes', initialStn.id, initialStn);

    sqlCluster.seedTable('fabrics', [{ ...fab, stockByLocation: { loc_main: 0, loc_branch_2: 0 } }]);
    sqlCluster.seedTable('customers', [initialCust]);
    sqlCluster.seedTable('customer_credit_accounts', [initialCustAcc]);
    sqlCluster.seedTable('suppliers', [initialSup]);
    sqlCluster.seedTable('stock_transfer_notes', [{ ...initialStn, inTransitDispatched: 0 }]);

    const fsHarness = await createDualHarness({ firestore: fsCluster, defaultProvider: 'firestore' });
    const sqlHarness = await createDualHarness({ mysql: sqlCluster, defaultProvider: 'mysql' });
    closers.push(fsHarness.close, sqlHarness.close);

    const fsToken = await login(fsHarness.postJson, 'admin', 'admin_pass_123', 'firestore');
    const sqlToken = await login(sqlHarness.postJson, 'admin', 'admin_pass_123', 'mysql');

    async function execBoth(routePath: string, payload: Record<string, any>) {
      const [fsRes, sqlRes] = await Promise.all([
        fsHarness.postJson(
          routePath,
          { ...payload, config: { activeProvider: 'firestore' } },
          { Authorization: `Bearer ${fsToken}` }
        ),
        sqlHarness.postJson(
          routePath,
          { ...payload, config: { activeProvider: 'mysql' } },
          { Authorization: `Bearer ${sqlToken}` }
        ),
      ]);
      expect(fsRes.status, `Firestore failed on ${routePath}: ${JSON.stringify(fsRes.data)}`).toBe(200);
      expect(sqlRes.status, `MySQL failed on ${routePath}: ${JSON.stringify(sqlRes.data)}`).toBe(200);
      return { fs: fsRes.data, sql: sqlRes.data };
    }

    // 1. GRN (receives 20m @ 1300/m -> AVCO initialized identically on both)
    await execBoth('/api/erp/purchasing/grn', {
      idempotencyKey: 'par_grn_1',
      grn: {
        id: 'grn_par_1',
        grnNumber: 'GRN-PAR-1',
        supplierId: 'sup_parity',
        supplierName: 'Parity Mill',
        locationId: 'loc_main',
        locationName: 'Main Showroom',
        date: '2026-11-15',
        receivedBy: 'Super Admin',
        items: [
          {
            fabricIdTarget: 'fab_merino_1',
            fabricName: fab.name,
            fabricCode: fab.code,
            unit: 'meters',
            orderedMeters: 20,
            receivedMeters: 20,
            rejectedMeters: 0,
            acceptedMeters: 20,
            costPerUnit: 1300,
          },
        ],
      },
    });

    // 2. Supplier Invoice (matched to GRN)
    await execBoth('/api/erp/purchasing/invoice', {
      idempotencyKey: 'par_sinv_1',
      existingCount: 0,
      invoiceInput: {
        grnId: 'grn_par_1',
        supplierId: 'sup_parity',
        supplierName: 'Parity Mill',
        supplierBillNumber: 'MILL-BILL-1',
        locationId: 'loc_main',
        invoiceDate: '2026-11-15',
        subtotal: 26000,
        taxTotal: 0,
        grandTotal: 26000,
        lines: [
          {
            fabricId: 'fab_merino_1',
            fabricName: fab.name,
            quantity: 20,
            unitCost: 1300,
            lineTotal: 26000,
          },
        ],
      },
    });

    // 3. Supplier Payment
    await execBoth('/api/erp/purchasing/payment', {
      idempotencyKey: 'par_spay_1',
      paymentId: 'spay_par_1',
      supplierId: 'sup_parity',
      supplierName: 'Parity Mill',
      locationId: 'loc_main',
      date: '2026-11-15',
      amount: 8000,
      paymentMethod: 'cash',
      referenceNumber: 'PV-PAR-1',
    });

    // Stage 20m from back_store -> showroom identically across both clusters
    await execBoth('/api/erp/stock/adjust', {
      idempotencyKey: 'par_stage_out_1',
      fabricId: 'fab_merino_1',
      fabricName: fab.name,
      branchId: 'loc_main',
      warehouseLocationId: 'wh_loc_main_back_store',
      deltaQty: -20,
      movementType: 'stock_adjustment',
      reason: 'Stage GRN to showroom',
    });
    await execBoth('/api/erp/stock/adjust', {
      idempotencyKey: 'par_stage_in_1',
      fabricId: 'fab_merino_1',
      fabricName: fab.name,
      branchId: 'loc_main',
      warehouseLocationId: 'wh_loc_main_showroom',
      deltaQty: 20,
      unitCost: 1300,
      movementType: 'stock_adjustment',
      reason: 'Stage GRN into showroom',
    });

    // 4. Sale (4m on cash + credit mix)
    const saleParity = await execBoth('/api/erp/sales/post', {
      idempotencyKey: 'par_sale_1',
      sale: {
        id: 'sale_par_1',
        invoiceNumber: 'INV-PAR-1',
        locationId: 'loc_main',
        customerId: 'cust_parity',
        customerName: 'Parity Customer',
        customerPhone: '',
        date: '2026-11-15',
        items: [{ fabric: fab, quantity: 4, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 }],
        subtotal: 8000,
        discountTotal: 0,
        taxTotal: 400,
        grandTotal: 8400,
        payments: { cash: 3400, card: 0, cheque: 0, creditHandExchange: 5000, upiOnline: 0 },
        paymentStatus: 'partial',
        cashierName: 'Super Admin',
      },
    });
    expect(saleParity.fs.costOfGoodsSold).toBe(saleParity.sql.costOfGoodsSold);

    // 5. Return (1m cash refund)
    await execBoth('/api/erp/returns/post', {
      idempotencyKey: 'par_ret_1',
      returnRecord: {
        id: 'ret_par_1',
        returnNumber: 'RET-PAR-1',
        originalSaleId: 'sale_par_1',
        originalInvoiceNumber: 'INV-PAR-1',
        locationId: 'loc_main',
        date: '2026-11-15',
        type: 'refund',
        returnedItems: [{ fabricId: 'fab_merino_1', fabricName: fab.name, quantity: 1, unitPrice: 2000, refundAmount: 2000 }],
        totalRefundValue: 2000,
        taxReversed: 100,
        refundMethod: 'cash',
        processedBy: 'Super Admin',
      },
    });

    // 6. Customer Payment
    await execBoth('/api/erp/credit/payment', {
      idempotencyKey: 'par_arpay_1',
      txId: 'cctx_par_1',
      customerId: 'cust_parity',
      customerName: 'Parity Customer',
      locationId: 'loc_main',
      amount: 4000,
      paymentMode: 'cash',
      referenceNumber: 'RCP-PAR-1',
    });

    // 7. Tailoring Consumption
    const parTlrOrder = {
      id: 'tlr_par_1',
      orderNumber: 'TLR-PAR-1',
      locationId: 'loc_main',
      customerName: 'Suit Client',
      linkedFabricId: 'fab_merino_1',
      metersConsumed: 3,
      bookingDate: '2026-11-15',
      stitchingCharge: 4500,
    };
    fsCluster.seedDoc('tailoringOrders', parTlrOrder.id, parTlrOrder);
    sqlCluster.seedTable('tailoring_orders', [parTlrOrder]);
    await execBoth('/api/erp/tailoring/consume', {
      idempotencyKey: 'par_tlr_1',
      order: parTlrOrder,
    });

    // 8. Stock Adjustment
    await execBoth('/api/erp/stock/adjust', {
      idempotencyKey: 'par_adj_1',
      fabricId: 'fab_merino_1',
      branchId: 'loc_main',
      deltaQty: -2,
      movementType: 'manual_adjustment',
      reason: 'Cycle count variance',
    });

    // 9. Transfer Dispatch
    await execBoth('/api/erp/transfers/dispatch', {
      idempotencyKey: 'par_trd_1',
      transferId: 'stn_parity_1',
      stnNumber: 'STN-PAR-1',
      fromBranchId: 'loc_main',
      toBranchId: 'loc_branch_2',
      items: [{ fabricId: 'fab_merino_1', fabricName: fab.name, metersToTransfer: 6 }],
    });

    // 10. Transfer Receipt
    await execBoth('/api/erp/transfers/receive', {
      idempotencyKey: 'par_trr_1',
      transferId: 'stn_parity_1',
      stnNumber: 'STN-PAR-1',
      fromBranchId: 'loc_main',
      toBranchId: 'loc_branch_2',
      items: [{ fabricId: 'fab_merino_1', fabricName: fab.name, metersToTransfer: 6 }],
    });

    // 11. Cash Expense
    await execBoth('/api/erp/cash/expense', {
      idempotencyKey: 'par_exp_1',
      cashTx: {
        id: 'ctx_par_1',
        locationId: 'loc_main',
        date: '2026-11-15',
        type: 'cash_out',
        category: 'expense',
        amount: 750,
        description: 'Packaging materials',
        handledBy: 'Super Admin',
      },
    });

    // Compare resulting ledger states identically across BOTH clusters
    const fsShowroom = fsCluster.getDoc('stockBalances', 'fab_merino_1__base__wh_loc_main_showroom')!;
    const sqlShowroom = sqlCluster
      .getRows('stock_balances')
      .find((b) => b.id === 'fab_merino_1__base__wh_loc_main_showroom')!;
    expect(fsShowroom.onHandQty).toBe(sqlShowroom.onHandQty);
    expect(fsShowroom.inTransitQty).toBe(sqlShowroom.inTransitQty);
    expect(fsShowroom.availableQty).toBe(sqlShowroom.availableQty);
    expect(fsShowroom.avgUnitCost).toBe(sqlShowroom.avgUnitCost);

    const fsDest = fsCluster.getDoc('stockBalances', 'fab_merino_1__base__wh_loc_branch_2_showroom')!;
    const sqlDest = sqlCluster
      .getRows('stock_balances')
      .find((b) => b.id === 'fab_merino_1__base__wh_loc_branch_2_showroom')!;
    expect(fsDest.onHandQty).toBe(sqlDest.onHandQty);
    expect(fsDest.avgUnitCost).toBe(sqlDest.avgUnitCost);

    // GL Debits & Credits parity
    const fsJes = fsCluster.getDocs('journalEntries');
    const sqlJes = sqlCluster.getRows('journal_entries');
    expect(fsJes.length).toBe(sqlJes.length);
    const fsTotalDebit = Math.round(fsJes.reduce((s, e) => s + Number(e.totalDebit || 0), 0) * 100) / 100;
    const sqlTotalDebit = Math.round(sqlJes.reduce((s, e) => s + Number(e.totalDebit || 0), 0) * 100) / 100;
    expect(fsTotalDebit).toBe(sqlTotalDebit);

    // Customer AR & Supplier AP parity
    expect(fsCluster.getDoc('customerCreditAccounts', 'cust_parity')?.outstandingBalance).toBe(
      sqlCluster.getRows('customer_credit_accounts').find((c) => c.customerId === 'cust_parity')?.outstandingBalance
    );
    expect(fsCluster.getDoc('suppliers', 'sup_parity')?.outstandingPayable).toBe(
      sqlCluster.getRows('suppliers').find((s) => s.id === 'sup_parity')?.outstandingPayable
    );

    // Both clusters pass 12-invariant integrity check with 0 failures
    const [fsInt, sqlInt] = await Promise.all([
      fsHarness.postJson('/api/erp/integrity-check', { config: { activeProvider: 'firestore' } }, { Authorization: `Bearer ${fsToken}` }),
      sqlHarness.postJson('/api/erp/integrity-check', { config: { activeProvider: 'mysql' } }, { Authorization: `Bearer ${sqlToken}` }),
    ]);
    expect(fsInt.data.report.overallStatus).toBe('PASS');
    expect(fsInt.data.report.criticalCount).toBe(0);
    expect(fsInt.data.report.warningCount).toBe(0);
    expect(sqlInt.data.report.overallStatus).toBe('PASS');
    expect(sqlInt.data.report.criticalCount).toBe(0);
    expect(sqlInt.data.report.warningCount).toBe(0);
  });
});
