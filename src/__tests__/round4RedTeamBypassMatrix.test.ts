import http from 'http';
import express from 'express';
import { afterAll, describe, expect, it } from 'vitest';
import { buildDefaultChartOfAccounts, buildDefaultFiscalPeriod } from '../erp/accountingEngine';
import { makeStockBalanceId } from '../erp/stockLedgerEngine';
import { getDefaultWarehouseId } from '../erp/warehouseEngine';
import {
  hashSecretScrypt,
  issueOverrideToken,
  rolePermitsAction,
} from '../server/erpAuth';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { executeFirestoreOperationalBatch } from '../server/firestoreErpEngine';
import {
  CASHIER_MAX_CASH_OUT_WITHOUT_OVERRIDE,
  validateGrnAgainstAuthoritativePo,
  validatePositiveAdjustmentUnitCost,
  validateSupplierInvoiceAgainstPoGrn,
} from '../server/returnAndPaymentSecurity';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { authorizeMySqlOperation } from '../utils/mysqlSecurityPolicy';
import { FabricItem, SaleTransaction } from '../types';
import fs from 'fs';
import path from 'path';

const SIGNING_SECRET = 'round4_red_team_signing_secret_minimum_32_bytes_ok!';

function makeFabric(overrides: Partial<FabricItem> = {}): FabricItem {
  return {
    id: 'fab_silk_1',
    code: 'SLK-01',
    barcode: '8900009998881',
    name: 'Pure Silk Brocade',
    category: 'Silk',
    weave: 'Jacquard',
    color: 'Ivory',
    colorHex: '#f8fafc',
    widthInches: 44,
    gsm: 180,
    rollId: 'R-01',
    batchNumber: 'B-01',
    unit: 'meters',
    stockByLocation: { loc_main: 100, loc_branch_2: 50 },
    costPrice: 1000,
    retailPrice: 2000,
    wholesalePrice: 1600,
    minWholesaleQty: 10,
    taxRatePercent: 0,
    hsnCode: '5007',
    featuredImage: '',
    description: 'Fine silk',
    ...overrides,
  };
}

function makeSale(overrides: Partial<SaleTransaction> = {}): SaleTransaction {
  return {
    id: 'sale_orig_1',
    invoiceNumber: 'INV-R4-001',
    date: '2026-11-15T10:00:00.000Z',
    locationId: 'loc_main',
    customerId: 'cust_alice',
    customerName: 'Alice',
    cashierId: 'usr_cashier',
    cashierName: 'POS Cashier',
    items: [
      {
        fabric: makeFabric(),
        selectedVariantId: 'base',
        quantity: 5,
        unitPrice: 2000,
        discountPercent: 0,
        taxRatePercent: 0,
        costAtSale: 1000,
        subtotal: 10000,
        taxAmount: 0,
        lineTotal: 10000,
      } as any,
    ],
    subtotal: 10000,
    discountTotal: 0,
    taxTotal: 0,
    grandTotal: 10000,
    paymentMode: 'cash',
    amountPaid: 10000,
    changeDue: 0,
    status: 'completed',
    returnStatus: 'none',
    ...overrides,
  } as unknown as SaleTransaction;
}

async function createHarness(opts: {
  provider: 'mysql' | 'firestore';
  mysql?: AcidSqlCluster;
  firestore?: AcidFirestoreCluster;
}) {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: opts.provider }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: opts.mysql?.createConnection,
    firestoreAdmin: opts.firestore
      ? { db: opts.firestore.db, auth: opts.firestore.adminAuth }
      : undefined,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function postJson(route: string, body: any, headers: Record<string, string> = {}) {
    const res = await fetch(`${baseUrl}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }

  return {
    postJson,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function login(
  postJson: (p: string, b: any) => Promise<any>,
  username: string,
  password: string,
  provider: 'mysql' | 'firestore'
) {
  const res = await postJson('/api/auth/login', {
    username,
    password,
    config: { activeProvider: provider },
  });
  expect(res.status, `Login failed for ${username} on ${provider}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data.token as string;
}

describe('Round 4 Deep Red-Team Bypass Matrix (MySQL + Firestore Parity)', () => {
  const closers: Array<() => Promise<void>> = [];
  afterAll(async () => {
    for (const c of closers) await c();
  });

  async function buildSeededPair() {
    const sql = new AcidSqlCluster();
    const fsDb = new AcidFirestoreCluster();
    const fp = buildDefaultFiscalPeriod('2026-11-15');
    const coa = buildDefaultChartOfAccounts();
    const fab = makeFabric();
    const whMain = getDefaultWarehouseId('loc_main', 'showroom');
    const whMainBack = getDefaultWarehouseId('loc_main', 'back_store');
    const whB2 = getDefaultWarehouseId('loc_branch_2', 'showroom');

    const staff = [
      { id: 'usr_super', name: 'Super Admin', username: 'super', role: 'super_admin', assignedLocationId: 'all', active: true, sessionVersion: 1 },
      { id: 'usr_ba_a', name: 'Branch A Admin', username: 'ba_a', role: 'branch_admin', assignedLocationId: 'loc_main', active: true, sessionVersion: 1 },
      { id: 'usr_mgr_a', name: 'Manager A', username: 'mgr_a', role: 'store_manager', assignedLocationId: 'loc_main', active: true, sessionVersion: 1 },
      { id: 'usr_acct_a', name: 'Accountant A', username: 'acct_a', role: 'accountant', assignedLocationId: 'loc_main', active: true, sessionVersion: 1 },
      { id: 'usr_cash_a', name: 'Cashier A', username: 'cash_a', role: 'cashier', assignedLocationId: 'loc_main', active: true, sessionVersion: 1 },
    ];

    const passHash = hashSecretScrypt('pass_123456');
    const pinHash = hashSecretScrypt('9999', passHash.salt);

    sql.seedTable('staff_users', staff.map((s) => ({ ...s, active: 1 })));
    sql.seedTable(
      'staff_credentials_private',
      staff.map((s) => ({
        staffId: s.id,
        username: s.username,
        passwordHash: passHash.hash,
        pinHash: pinHash.hash,
        credentialSalt: passHash.salt,
        sessionVersion: 1,
      }))
    );
    sql.seedTable('store_settings', [{ id: 'global_config', allowNegativeStock: 0, businessName: 'RAZT' }]);
    sql.seedTable('fiscal_periods', [fp]);
    sql.seedTable('chart_of_accounts', coa);
    sql.seedTable('fabrics', [fab]);
    sql.seedTable('warehouse_locations', [
      { id: whMain, branchId: 'loc_main', name: 'Main Showroom', type: 'showroom' },
      { id: whMainBack, branchId: 'loc_main', name: 'Main Backstore', type: 'back_store' },
      { id: whB2, branchId: 'loc_branch_2', name: 'Branch 2 Showroom', type: 'showroom' },
    ]);
    sql.seedTable('stock_balances', [
      { id: makeStockBalanceId(fab.id, 'base', whMain), fabricId: fab.id, variantId: 'base', branchId: 'loc_main', warehouseLocationId: whMain, onHandQty: 100, reservedQty: 0, inTransitQty: 0, avgUnitCost: 1000, inventoryValue: 100000 },
      { id: makeStockBalanceId(fab.id, 'base', whMainBack), fabricId: fab.id, variantId: 'base', branchId: 'loc_main', warehouseLocationId: whMainBack, onHandQty: 20, reservedQty: 0, inTransitQty: 0, avgUnitCost: 1000, inventoryValue: 20000 },
      { id: makeStockBalanceId(fab.id, 'base', whB2), fabricId: fab.id, variantId: 'base', branchId: 'loc_branch_2', warehouseLocationId: whB2, onHandQty: 50, reservedQty: 0, inTransitQty: 0, avgUnitCost: 1000, inventoryValue: 50000 },
    ]);
    sql.seedTable('customers', [{ id: 'cust_alice', name: 'Alice', phone: '0771112222', loyaltyPoints: 0, totalPurchases: 10000, outstandingBalance: 0 }]);
    sql.seedTable('suppliers', [{ id: 'sup_1', name: 'Silk Mill', phone: '0112223333', totalPurchases: 0, paidAmount: 0, outstandingPayable: 0 }]);

    for (const s of staff) {
      await upsertFirestoreStaffWithCredentials({
        db: fsDb.db as any,
        staffUser: { id: s.id, name: s.name, username: s.username, role: s.role as any, assignedLocationId: s.assignedLocationId, active: true, sessionVersion: 1 },
        password: 'pass_123456',
        pin: '9999',
      });
    }
    fsDb.seedDoc('storeSettings', 'global_config', { id: 'global_config', allowNegativeStock: false, businessName: 'RAZT' });
    fsDb.seedDoc('fiscalPeriods', fp.id, fp);
    for (const acc of coa) fsDb.seedDoc('chartOfAccounts', acc.code, acc);
    fsDb.seedDoc('fabrics', fab.id, fab);
    fsDb.seedDoc('warehouseLocations', whMain, { id: whMain, branchId: 'loc_main', name: 'Main Showroom', type: 'showroom' });
    fsDb.seedDoc('warehouseLocations', whMainBack, { id: whMainBack, branchId: 'loc_main', name: 'Main Backstore', type: 'back_store' });
    fsDb.seedDoc('warehouseLocations', whB2, { id: whB2, branchId: 'loc_branch_2', name: 'Branch 2 Showroom', type: 'showroom' });
    fsDb.seedDoc('stockBalances', makeStockBalanceId(fab.id, 'base', whMain), { id: makeStockBalanceId(fab.id, 'base', whMain), fabricId: fab.id, variantId: 'base', branchId: 'loc_main', warehouseLocationId: whMain, onHandQty: 100, reservedQty: 0, inTransitQty: 0, avgUnitCost: 1000, inventoryValue: 100000 });
    fsDb.seedDoc('stockBalances', makeStockBalanceId(fab.id, 'base', whMainBack), { id: makeStockBalanceId(fab.id, 'base', whMainBack), fabricId: fab.id, variantId: 'base', branchId: 'loc_main', warehouseLocationId: whMainBack, onHandQty: 20, reservedQty: 0, inTransitQty: 0, avgUnitCost: 1000, inventoryValue: 20000 });
    fsDb.seedDoc('stockBalances', makeStockBalanceId(fab.id, 'base', whB2), { id: makeStockBalanceId(fab.id, 'base', whB2), fabricId: fab.id, variantId: 'base', branchId: 'loc_branch_2', warehouseLocationId: whB2, onHandQty: 50, reservedQty: 0, inTransitQty: 0, avgUnitCost: 1000, inventoryValue: 50000 });
    fsDb.seedDoc('customers', 'cust_alice', { id: 'cust_alice', name: 'Alice', phone: '0771112222', loyaltyPoints: 0, totalPurchases: 10000, outstandingBalance: 0 });
    fsDb.seedDoc('suppliers', 'sup_1', { id: 'sup_1', name: 'Silk Mill', phone: '0112223333', totalPurchases: 0, paidAmount: 0, outstandingPayable: 0 });

    const sqlH = await createHarness({ provider: 'mysql', mysql: sql });
    const fsH = await createHarness({ provider: 'firestore', firestore: fsDb });
    closers.push(sqlH.close, fsH.close);

    return { sql, fsDb, sqlH, fsH, fab, whMain, whMainBack, whB2 };
  }

  it('P0.1: Blocks standalone returns (originalSaleId = null) on BOTH MySQL & Firestore', async () => {
    const { sqlH, fsH, fab } = await buildSeededPair();
    for (const [label, h, prov] of [['mysql', sqlH, 'mysql'], ['firestore', fsH, 'firestore']] as const) {
      const token = await login(h.postJson, 'mgr_a', 'pass_123456', prov);
      const res = await h.postJson(
        '/api/erp/returns/post',
        {
          idempotencyKey: `r4_standalone_${label}`,
          returnRecord: {
            id: `ret_st_${label}`,
            returnNumber: 'RET-ST-1',
            originalSaleId: null,
            locationId: 'loc_main',
            date: '2026-11-15',
            type: 'cash_refund',
            returnedItems: [{ fabricId: fab.id, fabricName: fab.name, fabricCode: fab.code, quantity: 1, unitPrice: 2000, refundAmount: 2000 }],
            totalRefundValue: 2000,
            restockCogs: 1000,
            settlementMethod: 'cash',
          },
        },
        { Authorization: `Bearer ${token}` }
      );
      expect(res.status, `${label} standalone return status`).toBe(400);
      expect(String(res.data.error)).toContain('ORIGINAL_SALE_REQUIRED');
    }
  });

  it('P0.2: Blocks cross-branch warehouseLocationId spoofing on sales & stock adjustments (MySQL + Firestore)', async () => {
    const { sqlH, fsH, fab, whB2 } = await buildSeededPair();
    for (const [label, h, prov] of [['mysql', sqlH, 'mysql'], ['firestore', fsH, 'firestore']] as const) {
      const mgrTok = await login(h.postJson, 'mgr_a', 'pass_123456', prov);
      const saleRes = await h.postJson(
        '/api/erp/sales/post',
        {
          idempotencyKey: `r4_wh_sale_${label}`,
          sale: {
            id: `sale_wh_${label}`,
            invoiceNumber: 'INV-WH-1',
            date: '2026-11-15',
            locationId: 'loc_main',
            items: [{ fabricId: fab.id, fabric: fab, quantity: 1, unitPrice: 2000, subtotal: 2000, lineTotal: 2000, warehouseLocationId: whB2 }],
            subtotal: 2000,
            grandTotal: 2000,
            payments: { cash: 2000 },
          },
        },
        { Authorization: `Bearer ${mgrTok}` }
      );
      expect(saleRes.status, `${label} cross-branch warehouse sale`).toBe(403);
      expect(String(saleRes.data.error)).toContain('WAREHOUSE_BRANCH_MISMATCH');

      const adjRes = await h.postJson(
        '/api/erp/stock/adjust',
        {
          idempotencyKey: `r4_wh_adj_${label}`,
          fabricId: fab.id,
          branchId: 'loc_main',
          warehouseLocationId: whB2,
          deltaQty: 5,
          unitCost: 1000,
          movementType: 'manual_adjustment',
          reason: 'Cross-branch spoof',
        },
        { Authorization: `Bearer ${mgrTok}` }
      );
      expect(adjRes.status, `${label} cross-branch warehouse adjust`).toBe(403);
      expect(String(adjRes.data.error)).toContain('WAREHOUSE_BRANCH_MISMATCH');
    }
  });

  it('P0.3 & P0.4: Locks down generic MySQL mutate & Firestore operational/commit protected fields', async () => {
    const cashierAuth = {
      authenticated: true,
      role: 'cashier',
      staffId: 'usr_cash_a',
      assignedLocationId: 'loc_main',
    };
    // MySQL policy checks
    expect(authorizeMySqlOperation({ table: 'fabrics', operation: 'UPDATE', data: { id: 'f1', retailPrice: 1 }, existingData: { id: 'f1', retailPrice: 2000 }, auth: cashierAuth }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'fabrics', operation: 'UPDATE', data: { id: 'f1', colorSizeVariants: [] }, existingData: { id: 'f1', colorSizeVariants: [{ id: 'v1' }] }, auth: cashierAuth }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'customers', operation: 'UPDATE', data: { id: 'c1', outstandingBalance: 0 }, existingData: { id: 'c1', outstandingBalance: 5000 }, auth: cashierAuth }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'suppliers', operation: 'UPDATE', data: { id: 's1', outstandingPayable: 0 }, existingData: { id: 's1', outstandingPayable: 9000 }, auth: cashierAuth }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'pricing_rules', operation: 'INSERT', data: { id: 'p1', discountPercent: 99 }, auth: cashierAuth }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'warehouse_locations', operation: 'UPDATE', data: { id: 'w1', branchId: 'loc_branch_2' }, existingData: { id: 'w1', branchId: 'loc_main' }, auth: cashierAuth }).allowed).toBe(false);
    // Allowed non-financial customer edit
    expect(authorizeMySqlOperation({ table: 'customers', operation: 'UPDATE', data: { id: 'c1', name: 'Alice', phone: '0779998888', locationId: 'loc_main' }, existingData: { id: 'c1', name: 'Alice', phone: '0771112222', locationId: 'loc_main' }, auth: cashierAuth }).allowed).toBe(true);

    // Firestore Admin SDK operational/commit bypass checks
    const { fsDb } = await buildSeededPair();
    const nowSec = Math.floor(Date.now() / 1000);
    const cashierSession = { staffId: 'usr_cash_a', name: 'Cashier A', username: 'cash_a', role: 'cashier' as const, assignedLocationId: 'loc_main', sessionVersion: 1, iat: nowSec, exp: nowSec + 3600 };
    const blockedOps = [
      { op: 'set' as const, collection: 'fabrics', docId: 'fab_silk_1', data: { retailPrice: 1 } },
      { op: 'set' as const, collection: 'customers', docId: 'cust_alice', data: { outstandingBalance: 0 } },
      { op: 'set' as const, collection: 'suppliers', docId: 'sup_1', data: { outstandingPayable: 0 } },
      { op: 'set' as const, collection: 'cheques', docId: 'chq_1', data: { status: 'cleared', amount: 1 } },
      { op: 'set' as const, collection: 'inwardPurchaseOrders', docId: 'po_1', data: { status: 'approved' } },
      { op: 'set' as const, collection: 'pricingRules', docId: 'pr_1', data: { discountPercent: 99 } },
    ];
    for (const op of blockedOps) {
      await expect(
        executeFirestoreOperationalBatch({ db: fsDb.db as any, session: cashierSession, operations: [op] })
      ).rejects.toThrow(/(MUTATION_VIA_ATOMIC_ERP_ONLY|RBAC_FORBIDDEN|FORBIDDEN_COLLECTION)/);
    }
  });

  it('P0.5: Blocks cashier cash_out without manager override & allows with valid override (MySQL + Firestore)', async () => {
    expect(CASHIER_MAX_CASH_OUT_WITHOUT_OVERRIDE).toBe(0);
    const { sqlH, fsH } = await buildSeededPair();
    for (const [label, h, prov] of [['mysql', sqlH, 'mysql'], ['firestore', fsH, 'firestore']] as const) {
      const cashTok = await login(h.postJson, 'cash_a', 'pass_123456', prov);
      const blocked = await h.postJson(
        '/api/erp/cash/expense',
        {
          idempotencyKey: `r4_cout_no_ovr_${label}`,
          cashTx: { id: `ctx_no_${label}`, date: '2026-11-15', locationId: 'loc_main', type: 'cash_out', category: 'petty_cash', amount: 500, description: 'Tea' },
        },
        { Authorization: `Bearer ${cashTok}` }
      );
      expect(blocked.status, `${label} cashier cash_out blocked`).toBe(403);
      expect(String(blocked.data.error)).toContain('CASHIER_CASHOUT_OVERRIDE_REQUIRED');

      const ovrToken = issueOverrideToken(
        { id: 'usr_mgr_a', name: 'Manager A', role: 'store_manager', assignedLocationId: 'loc_main' },
        'cash_operation',
        'loc_main',
        SIGNING_SECRET,
        { targetId: `ctx_ok_${label}`, maxAmount: 500 }
      );
      const allowed = await h.postJson(
        '/api/erp/cash/expense',
        {
          idempotencyKey: `r4_cout_ok_${label}`,
          overrideToken: ovrToken,
          cashTx: { id: `ctx_ok_${label}`, date: '2026-11-15', locationId: 'loc_main', type: 'cash_out', category: 'petty_cash', amount: 500, description: 'Tea approved' },
        },
        { Authorization: `Bearer ${cashTok}` }
      );
      expect(allowed.status, `${label} cashier cash_out with override`).toBe(200);
    }
  });

  it('P0.6: Blocks voiding a partially or fully returned sale (MySQL + Firestore)', async () => {
    const { sql, fsDb, sqlH, fsH } = await buildSeededPair();
    const partialSale = makeSale({ id: 'sale_partial_ret', returnStatus: 'partial_return' as any });
    sql.seedTable('sales', [partialSale]);
    fsDb.seedDoc('sales', partialSale.id, partialSale);

    for (const [label, h, prov] of [['mysql', sqlH, 'mysql'], ['firestore', fsH, 'firestore']] as const) {
      const baTok = await login(h.postJson, 'ba_a', 'pass_123456', prov);
      const res = await h.postJson(
        '/api/erp/sales/void',
        { idempotencyKey: `r4_void_ret_${label}`, saleId: partialSale.id, locationId: 'loc_main', reason: 'Try to double reverse' },
        { Authorization: `Bearer ${baTok}` }
      );
      expect(res.status, `${label} void returned sale`).toBe(409);
      expect(String(res.data.error)).toContain('SALE_HAS_RETURNS');
    }

    // Even if returnStatus is 'none', an existing returns doc referencing originalSaleId MUST block void!
    const sneakySale = makeSale({ id: 'sale_with_ret_row', returnStatus: 'none' as any });
    sql.seedTable('sales', [sneakySale]);
    sql.seedTable('returns', [{ id: 'ret_ref_1', originalSaleId: sneakySale.id, locationId: 'loc_main', totalRefundValue: 2000 }]);
    fsDb.seedDoc('sales', sneakySale.id, sneakySale);
    fsDb.seedDoc('returns', 'ret_ref_1', { id: 'ret_ref_1', originalSaleId: sneakySale.id, locationId: 'loc_main', totalRefundValue: 2000 });

    for (const [label, h, prov] of [['mysql', sqlH, 'mysql'], ['firestore', fsH, 'firestore']] as const) {
      const baTok = await login(h.postJson, 'ba_a', 'pass_123456', prov);
      const res = await h.postJson(
        '/api/erp/sales/void',
        { idempotencyKey: `r4_void_row_${label}`, saleId: sneakySale.id, locationId: 'loc_main', reason: 'Sneaky void' },
        { Authorization: `Bearer ${baTok}` }
      );
      expect(res.status, `${label} void sale with return row`).toBe(409);
      expect(String(res.data.error)).toContain('SALE_HAS_RETURNS');
    }
  });

  it('P0.7: Tailoring consume requires real order, branch, matching fabric, qty limit & blocks double-consume', async () => {
    const { sql, fsDb, sqlH, fsH, fab } = await buildSeededPair();
    const validOrder = { id: 'tlr_valid_1', orderNumber: 'TLR-1', locationId: 'loc_main', linkedFabricId: fab.id, fabricMetersConsumed: 3, bookingDate: '2026-11-15', status: 'fabric_cut' };
    const branch2Order = { id: 'tlr_b2_1', orderNumber: 'TLR-B2', locationId: 'loc_branch_2', linkedFabricId: fab.id, fabricMetersConsumed: 2, bookingDate: '2026-11-15', status: 'fabric_cut' };
    sql.seedTable('tailoring_orders', [validOrder, branch2Order]);
    fsDb.seedDoc('tailoringOrders', validOrder.id, validOrder);
    fsDb.seedDoc('tailoringOrders', branch2Order.id, branch2Order);

    for (const [label, h, prov] of [['mysql', sqlH, 'mysql'], ['firestore', fsH, 'firestore']] as const) {
      const mgrTok = await login(h.postJson, 'mgr_a', 'pass_123456', prov);
      const auth = { Authorization: `Bearer ${mgrTok}` };

      const fakeOrder = await h.postJson('/api/erp/tailoring/consume', { idempotencyKey: `tlr_fake_${label}`, orderId: 'tlr_does_not_exist', fabricId: fab.id, branchId: 'loc_main', metersConsumed: 2 }, auth);
      expect(fakeOrder.status).toBe(404);
      expect(String(fakeOrder.data.error)).toContain('TAILORING_ORDER_NOT_FOUND');

      const wrongBranch = await h.postJson('/api/erp/tailoring/consume', { idempotencyKey: `tlr_xb_${label}`, orderId: branch2Order.id, fabricId: fab.id, branchId: 'loc_main', metersConsumed: 2 }, auth);
      expect(wrongBranch.status).toBe(403);

      const wrongFab = await h.postJson('/api/erp/tailoring/consume', { idempotencyKey: `tlr_wf_${label}`, orderId: validOrder.id, fabricId: 'fab_other', branchId: 'loc_main', metersConsumed: 2 }, auth);
      expect(wrongFab.status).toBe(400);
      expect(String(wrongFab.data.error)).toContain('MATERIAL_NOT_IN_ORDER');

      const overQty = await h.postJson('/api/erp/tailoring/consume', { idempotencyKey: `tlr_oq_${label}`, orderId: validOrder.id, fabricId: fab.id, branchId: 'loc_main', metersConsumed: 10 }, auth);
      expect(overQty.status).toBe(400);
      expect(String(overQty.data.error)).toContain('INVALID_QUANTITY');

      const firstOk = await h.postJson('/api/erp/tailoring/consume', { idempotencyKey: `tlr_ok1_${label}`, order: validOrder }, auth);
      expect(firstOk.status).toBe(200);

      // Second consume with DIFFERENT idempotencyKey MUST fail 409!
      const doubleConsume = await h.postJson('/api/erp/tailoring/consume', { idempotencyKey: `tlr_ok2_${label}`, order: validOrder }, auth);
      expect(doubleConsume.status).toBe(409);
      expect(String(doubleConsume.data.error)).toContain('TAILORING_ALREADY_CONSUMED');
    }
  });

  it('P1.9, P1.10 & P1.11: GRN/PO integrity, no client po/grn fallback, and concurrent duplicate GRN invoice block', async () => {
    // Pure helper validation
    expect(() =>
      validateGrnAgainstAuthoritativePo({
        po: { id: 'po_1', status: 'ordered', supplierId: 'sup_1', locationId: 'loc_main', items: [{ fabricId: 'fab_1', orderedMeters: 10, receivedMeters: 8, unitCostRate: 1000 }] },
        grn: { supplierId: 'sup_1', locationId: 'loc_main', items: [{ fabricIdTarget: 'fab_1', acceptedMeters: 5, unitCostRate: 99999 }] },
      })
    ).toThrow(/GRN_EXCEEDS_PO/);

    expect(() =>
      validateSupplierInvoiceAgainstPoGrn({
        invoice: { purchaseOrderId: 'po_missing', supplierId: 'sup_1', locationId: 'loc_main', lines: [] },
        po: null,
        grn: null,
      })
    ).toThrow(/PO_NOT_FOUND/);

    // End-to-end concurrent duplicate invoice for ONE GRN on BOTH MySQL & Firestore
    const { sql, fsDb, sqlH, fsH, fab } = await buildSeededPair();
    const grnDoc = {
      id: 'grn_conc_1',
      grnNumber: 'GRN-C-1',
      supplierId: 'sup_1',
      locationId: 'loc_main',
      date: '2026-11-15',
      totalAcceptedAmount: 10000,
      items: [{ fabricIdTarget: fab.id, acceptedMeters: 10, unitCostRate: 1000 }],
    };
    sql.seedTable('goods_received_notes', [grnDoc]);
    fsDb.seedDoc('goodsReceivedNotes', grnDoc.id, grnDoc);

    for (const [label, h, prov] of [['mysql', sqlH, 'mysql'], ['firestore', fsH, 'firestore']] as const) {
      const mgrTok = await login(h.postJson, 'mgr_a', 'pass_123456', prov);
      const auth = { Authorization: `Bearer ${mgrTok}` };
      const [r1, r2] = await Promise.all([
        h.postJson('/api/erp/purchasing/invoice', { idempotencyKey: `inv_c1_${label}`, invoiceInput: { id: `sinv_c1_${label}`, grnId: grnDoc.id, supplierId: 'sup_1', locationId: 'loc_main', invoiceDate: '2026-11-15', lines: [{ fabricId: fab.id, quantity: 10, unitCost: 1000 }] } }, auth),
        h.postJson('/api/erp/purchasing/invoice', { idempotencyKey: `inv_c2_${label}`, invoiceInput: { id: `sinv_c2_${label}`, grnId: grnDoc.id, supplierId: 'sup_1', locationId: 'loc_main', invoiceDate: '2026-11-15', lines: [{ fabricId: fab.id, quantity: 10, unitCost: 1000 }] } }, auth),
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses, `${label} concurrent GRN invoice`).toEqual([200, 409]);

      // Non-existent PO reference with forged client body.po MUST be rejected 404!
      const forgedPoRes = await h.postJson(
        '/api/erp/purchasing/grn',
        {
          idempotencyKey: `grn_forged_${label}`,
          linkedPo: { id: 'po_fake', supplierId: 'sup_1', locationId: 'loc_main', status: 'ordered', items: [] },
          grn: { id: `grn_fake_${label}`, purchaseOrderId: 'po_fake', supplierId: 'sup_1', locationId: 'loc_main', date: '2026-11-15', items: [{ fabricIdTarget: fab.id, acceptedMeters: 2, unitCostRate: 1 }] },
        },
        auth
      );
      expect(forgedPoRes.status).toBe(404);
      expect(String(forgedPoRes.data.error)).toContain('PO_NOT_FOUND');
    }
  });

  it('P1.14 & P1.16: Idempotency fails closed (503) & positive adjustment rejects huge cost variance without override', async () => {
    expect(() =>
      validatePositiveAdjustmentUnitCost({
        existingAvgCost: 1000,
        clientUnitCost: 5000,
        hasOverride: false,
        isManagerOrAbove: true,
      })
    ).toThrow(/COST_OVERRIDE_REQUIRED/);

    // Verify positive adjustment cost guard over HTTP on BOTH engines
    const { sqlH, fsH, fab } = await buildSeededPair();
    for (const [label, h, prov] of [['mysql', sqlH, 'mysql'], ['firestore', fsH, 'firestore']] as const) {
      const mgrTok = await login(h.postJson, 'mgr_a', 'pass_123456', prov);
      const res = await h.postJson(
        '/api/erp/stock/adjust',
        { idempotencyKey: `r4_adj_cost_${label}`, fabricId: fab.id, branchId: 'loc_main', deltaQty: 5, unitCost: 9000, movementType: 'manual_adjustment', reason: 'Inflate inventory' },
        { Authorization: `Bearer ${mgrTok}` }
      );
      expect(res.status, `${label} inflated adj cost`).toBe(403);
      expect(String(res.data.error)).toContain('COST_OVERRIDE_REQUIRED');
    }

    // Verify erpRoutes fails closed on missing sync_idempotency_keys table
    const erpRoutesSrc = fs.readFileSync(path.join(process.cwd(), 'src/server/erpRoutes.ts'), 'utf8');
    expect(erpRoutesSrc).toContain("'IDEMPOTENCY_UNAVAILABLE'");
    expect(erpRoutesSrc).not.toContain('skipping idempotency');
  });

  it('P0.8, P1.15, P2.17 & P2.18: Provisioning bypass removed, REPLACE INTO removed, settings order fixed, journal_post restricted', async () => {
    // P2.18: branch_admin cannot post manual journal; accountant & super_admin can
    expect(rolePermitsAction('branch_admin', 'journal_post')).toBe(false);
    expect(rolePermitsAction('accountant', 'journal_post')).toBe(true);
    expect(rolePermitsAction('super_admin', 'journal_post')).toBe(true);

    const { sqlH, fsH } = await buildSeededPair();
    for (const [label, h, prov] of [['mysql', sqlH, 'mysql'], ['firestore', fsH, 'firestore']] as const) {
      const baTok = await login(h.postJson, 'ba_a', 'pass_123456', prov);
      const baRes = await h.postJson(
        '/api/erp/accounting/journal',
        {
          idempotencyKey: `r4_je_ba_${label}`,
          entry: {
            locationId: 'loc_main',
            postingDate: '2026-11-15',
            description: 'Branch admin try',
            lines: [
              { accountCode: '6010', debit: 100, credit: 0 },
              { accountCode: '1010', debit: 0, credit: 100 },
            ],
          },
        },
        { Authorization: `Bearer ${baTok}` }
      );
      expect(baRes.status).toBe(403);

      const acctTok = await login(h.postJson, 'acct_a', 'pass_123456', prov);
      const crossLineRes = await h.postJson(
        '/api/erp/accounting/journal',
        {
          idempotencyKey: `r4_je_xb_${label}`,
          entry: {
            locationId: 'loc_main',
            postingDate: '2026-11-15',
            description: 'Cross branch line',
            lines: [
              { accountCode: '6010', debit: 100, credit: 0, locationId: 'loc_branch_2' },
              { accountCode: '1010', debit: 0, credit: 100, locationId: 'loc_main' },
            ],
          },
        },
        { Authorization: `Bearer ${acctTok}` }
      );
      expect(crossLineRes.status).toBe(403);
      expect(String(crossLineRes.data.error)).toContain('JOURNAL_BRANCH_DENIED');
    }

    // Source invariants
    const provSrc = fs.readFileSync(path.join(process.cwd(), 'src/server/systemProvisioningRoutes.ts'), 'utf8');
    expect(provSrc).not.toMatch(/Boolean\(req\.body\?\.forceReplace\)/);

    const serverSrc = fs
      .readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8')
      .split('\n')
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n');
    expect(serverSrc).not.toMatch(/REPLACE\s+INTO/i);

    const fbSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/firebase.ts'), 'utf8');
    expect(fbSrc).toContain('extractPublicStoreSettings');
    expect(fbSrc).toMatch(
      /sanitizeFirestorePayload\s*\(\s*stripOversizedStrings\s*\(\s*\{?\s*(\.\.\.)?sanitizeSettingsForCloud\s*\(\s*settings\s*\)/
    );
    const fallbackMatches = fbSrc.match(/sanitizeSettingsForCloud\s*\(\s*settings\s*\)/g) || [];
    expect(fallbackMatches.length).toBeGreaterThanOrEqual(2);
  });
});
