import fs from 'fs';
import http from 'http';
import path from 'path';
import express from 'express';
import { afterAll, describe, expect, it } from 'vitest';
import { buildDefaultChartOfAccounts, buildDefaultFiscalPeriod } from '../erp/accountingEngine';
import { makeStockBalanceId } from '../erp/stockLedgerEngine';
import { getDefaultWarehouseId } from '../erp/warehouseEngine';
import { hashSecretScrypt } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { executeFirestoreOperationalBatch } from '../server/firestoreErpEngine';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { authorizeMySqlOperation } from '../utils/mysqlSecurityPolicy';
import { FabricItem } from '../types';

const SIGNING_SECRET = 'round5_firestore_parity_red_team_secret_min_32_bytes!';
const BRANCH_A = 'loc_kattankudy';
const BRANCH_B = 'loc_kinniya';

function getRuleBlock(rulesSrc: string, collectionName: string): string {
  const re = new RegExp(`match\\s+/${collectionName}/\\{[^}]+\\}\\s*\\{([\\s\\S]*?)\\n\\s*\\}`, 'm');
  const m = rulesSrc.match(re);
  expect(m, `Expected firestore.rules block for /${collectionName}`).not.toBeNull();
  return m![1];
}

function makeFabric(overrides: Partial<FabricItem> = {}): FabricItem {
  return {
    id: 'fab_r5_1',
    code: 'R5-SLK',
    barcode: '8900005550001',
    name: 'Kattankudy Silk',
    category: 'Silk',
    weave: 'Plain',
    color: 'Emerald',
    colorHex: '#10b981',
    widthInches: 44,
    gsm: 160,
    rollId: 'R-501',
    batchNumber: 'B-501',
    unit: 'meters',
    stockByLocation: { [BRANCH_A]: 50, [BRANCH_B]: 40 },
    costPrice: 1000,
    retailPrice: 2500,
    wholesalePrice: 2000,
    minWholesaleQty: 10,
    taxRatePercent: 0,
    hsnCode: '5007',
    featuredImage: '',
    description: 'Silk roll',
    ...overrides,
  };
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
  expect(res.status, `Login failed for ${username} (${provider})`).toBe(200);
  return res.data.token as string;
}

describe('Round 5: Firestore Direct-Client Lockdown, Branch Isolation & MySQL/Firestore Parity (24 Vectors)', () => {
  const rulesSrc = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
  const closers: Array<() => Promise<void>> = [];
  afterAll(async () => {
    for (const c of closers) await c();
  });

  async function buildPair() {
    const sql = new AcidSqlCluster();
    const fsDb = new AcidFirestoreCluster();
    const fp = buildDefaultFiscalPeriod('2026-11-15');
    const coa = buildDefaultChartOfAccounts();
    const fab = makeFabric();
    const whA = getDefaultWarehouseId(BRANCH_A, 'showroom');
    const whB = getDefaultWarehouseId(BRANCH_B, 'showroom');

    const staff = [
      { id: 'usr_super', name: 'Super Admin', username: 'super', role: 'super_admin', assignedLocationId: 'all', active: true, sessionVersion: 1 },
      { id: 'usr_mgr_kty', name: 'Kattankudy Manager', username: 'mgr_kty', role: 'store_manager', assignedLocationId: BRANCH_A, active: true, sessionVersion: 1 },
      { id: 'usr_cash_kty', name: 'Kattankudy Cashier', username: 'cash_kty', role: 'cashier', assignedLocationId: BRANCH_A, active: true, sessionVersion: 1 },
    ];
    const passHash = hashSecretScrypt('pass_123456');
    const pinHash = hashSecretScrypt('8888', passHash.salt);

    sql.seedTable('staff_users', staff.map((s) => ({ ...s, active: 1 })));
    sql.seedTable('staff_credentials_private', staff.map((s) => ({ staffId: s.id, username: s.username, passwordHash: passHash.hash, pinHash: pinHash.hash, credentialSalt: passHash.salt, sessionVersion: 1 })));
    sql.seedTable('store_settings', [{ id: 'global_config', allowNegativeStock: 0 }]);
    sql.seedTable('fiscal_periods', [fp]);
    sql.seedTable('chart_of_accounts', coa);
    sql.seedTable('fabrics', [fab]);
    sql.seedTable('warehouse_locations', [
      { id: whA, branchId: BRANCH_A, name: 'Kattankudy Showroom', type: 'showroom' },
      { id: whB, branchId: BRANCH_B, name: 'Kinniya Showroom', type: 'showroom' },
    ]);
    sql.seedTable('stock_balances', [
      { id: makeStockBalanceId(fab.id, 'base', whA), fabricId: fab.id, variantId: 'base', branchId: BRANCH_A, warehouseLocationId: whA, onHandQty: 50, reservedQty: 0, inTransitQty: 0, avgUnitCost: 1000, inventoryValue: 50000 },
      { id: makeStockBalanceId(fab.id, 'base', whB), fabricId: fab.id, variantId: 'base', branchId: BRANCH_B, warehouseLocationId: whB, onHandQty: 40, reservedQty: 0, inTransitQty: 0, avgUnitCost: 1000, inventoryValue: 40000 },
    ]);
    sql.seedTable('customers', [{ id: 'cust_1', name: 'Nizam', phone: '0771002000', locationId: BRANCH_A, outstandingBalance: 5000, creditLimit: 10000 }]);
    sql.seedTable('suppliers', [{ id: 'sup_1', name: 'Lanka Mill', phone: '0112003000', locationId: BRANCH_A, outstandingPayable: 25000, totalPurchases: 50000 }]);
    sql.seedTable('pos_shifts', [{ id: 'shift_other', cashierId: 'usr_other_cashier', locationId: BRANCH_A, shiftNumber: 'SH-2', openingFloat: 5000, expectedCash: 12000, status: 'open' }]);
    sql.seedTable('tailoring_orders', [{ id: 'tlr_r5_1', orderNumber: 'TLR-R5-1', locationId: BRANCH_A, linkedFabricId: fab.id, fabricMetersConsumed: 3, bookingDate: '2026-11-15', status: 'fabric_cut', totalAmount: 9000 }]);

    for (const s of staff) {
      await upsertFirestoreStaffWithCredentials({
        db: fsDb.db as any,
        staffUser: { ...s, role: s.role as any },
        password: 'pass_123456',
        pin: '8888',
      });
    }
    fsDb.seedDoc('storeSettings', 'global_config', { id: 'global_config', allowNegativeStock: false });
    fsDb.seedDoc('fiscalPeriods', fp.id, fp);
    for (const acc of coa) fsDb.seedDoc('chartOfAccounts', acc.code, acc);
    fsDb.seedDoc('fabrics', fab.id, fab);
    fsDb.seedDoc('warehouseLocations', whA, { id: whA, branchId: BRANCH_A, name: 'Kattankudy Showroom', type: 'showroom' });
    fsDb.seedDoc('warehouseLocations', whB, { id: whB, branchId: BRANCH_B, name: 'Kinniya Showroom', type: 'showroom' });
    fsDb.seedDoc('stockBalances', makeStockBalanceId(fab.id, 'base', whA), { id: makeStockBalanceId(fab.id, 'base', whA), fabricId: fab.id, variantId: 'base', branchId: BRANCH_A, warehouseLocationId: whA, onHandQty: 50, reservedQty: 0, inTransitQty: 0, avgUnitCost: 1000, inventoryValue: 50000 });
    fsDb.seedDoc('stockBalances', makeStockBalanceId(fab.id, 'base', whB), { id: makeStockBalanceId(fab.id, 'base', whB), fabricId: fab.id, variantId: 'base', branchId: BRANCH_B, warehouseLocationId: whB, onHandQty: 40, reservedQty: 0, inTransitQty: 0, avgUnitCost: 1000, inventoryValue: 40000 });
    fsDb.seedDoc('customers', 'cust_1', { id: 'cust_1', name: 'Nizam', phone: '0771002000', locationId: BRANCH_A, outstandingBalance: 5000, creditLimit: 10000 });
    fsDb.seedDoc('suppliers', 'sup_1', { id: 'sup_1', name: 'Lanka Mill', phone: '0112003000', locationId: BRANCH_A, outstandingPayable: 25000, totalPurchases: 50000 });
    fsDb.seedDoc('posShifts', 'shift_other', { id: 'shift_other', cashierId: 'usr_other_cashier', locationId: BRANCH_A, shiftNumber: 'SH-2', openingFloat: 5000, expectedCash: 12000, status: 'open' });
    fsDb.seedDoc('tailoringOrders', 'tlr_r5_1', { id: 'tlr_r5_1', orderNumber: 'TLR-R5-1', locationId: BRANCH_A, linkedFabricId: fab.id, fabricMetersConsumed: 3, bookingDate: '2026-11-15', status: 'fabric_cut', totalAmount: 9000 });

    const sqlH = await createHarness({ provider: 'mysql', mysql: sql });
    const fsH = await createHarness({ provider: 'firestore', firestore: fsDb });
    closers.push(sqlH.close, fsH.close);
    return { sql, fsDb, sqlH, fsH, fab, whA, whB };
  }

  it('Hardens firestore.rules to deny all direct-client writes to authoritative ERP collections (Vectors 1–10, 13–20)', () => {
    const fullyLockedCollections = [
      'fabrics',
      'publicCatalog',
      'purchaseOrders',
      'inwardPurchaseOrders',
      'wholesaleOrders',
      'posShifts',
      'dayClosingReports',
      'handExchanges',
      'fabricRemnants',
      'warehouseLocations',
      'pricingRules',
      'bankAccounts',
      'sales',
      'returns',
      'returnVouchers',
      'cashTransactions',
      'cheques',
      'supplierInvoices',
      'supplierTransactions',
      'stockBalances',
      'stockMovements',
      'journalEntries',
      'journalLines',
      'auditEvents',
    ];
    for (const col of fullyLockedCollections) {
      const block = getRuleBlock(rulesSrc, col);
      expect(block, `/${col} must deny direct client create/update/delete`).toMatch(
        /allow\s+(?:read,\s*write|create,\s*update,\s*delete):\s*if\s+false;/
      );
    }

    // customers, fabrics, customerCreditAccounts: strictly server-only read/write (zero client PII/cost/AR bypass)
    for (const lockedCol of ['customers', 'fabrics', 'customerCreditAccounts']) {
      const lockedBlock = getRuleBlock(rulesSrc, lockedCol);
      expect(lockedBlock, `/${lockedCol} must be completely locked from direct client read/write`).toMatch(
        /allow\s+read,\s*write:\s*if\s+false;/
      );
      expect(lockedBlock).not.toMatch(/allow\s+read:\s*if\s+isStaff/);
    }

    // suppliers: no create/delete; update strictly profile allowlist for privileged roles
    const supBlock = getRuleBlock(rulesSrc, 'suppliers');
    expect(supBlock).toMatch(/allow\s+create:\s*if\s+false;/);
    expect(supBlock).toMatch(/allow\s+delete:\s*if\s+false;/);
    expect(supBlock).toContain('affectedKeys().hasOnly([');
    expect(supBlock).not.toContain("'outstandingPayable'");
    expect(supBlock).not.toContain("'paidAmount'");
    expect(supBlock).not.toContain("'totalPurchases'");

    // tailoringOrders: no create/delete; update strictly workflow allowlist + branch check
    const tlrBlock = getRuleBlock(rulesSrc, 'tailoringOrders');
    expect(tlrBlock).toMatch(/allow\s+create:\s*if\s+false;/);
    expect(tlrBlock).toMatch(/allow\s+delete:\s*if\s+false;/);
    expect(tlrBlock).toContain('hasBranchAccess(resource.data.locationId)');
    expect(tlrBlock).not.toContain("'totalAmount'");
    expect(tlrBlock).not.toContain("'advancePaid'");
    expect(tlrBlock).not.toContain("'balanceDue'");
    expect(tlrBlock).not.toContain("'linkedFabricId'");
    expect(tlrBlock).not.toContain("'materialConsumedMovementId'");

    // storeSettings: global_config restricted to super_admin; only public_config & branding_assets are public read
    const settingsBlock = getRuleBlock(rulesSrc, 'storeSettings');
    expect(settingsBlock).toContain("'public_config'");
    expect(settingsBlock).toContain("'branding_assets'");
    expect(settingsBlock).toContain('isSuperAdmin()');
    expect(settingsBlock).not.toMatch(/allow\s+read:\s*if\s+true;/);
  });

  it('Enforces MySQL generic-mutation parity & branch isolation across all 24 vectors', () => {
    const ktyCashier = { authenticated: true, role: 'cashier', staffId: 'usr_cash_kty', assignedLocationId: BRANCH_A };
    const ktyMgr = { authenticated: true, role: 'store_manager', staffId: 'usr_mgr_kty', assignedLocationId: BRANCH_A };

    // Vectors 1-3: fabrics pricing
    expect(authorizeMySqlOperation({ table: 'fabrics', operation: 'UPDATE', data: { id: 'f1', name: 'Silk', retailPrice: 1 }, existingData: { id: 'f1', name: 'Silk', retailPrice: 2500 }, auth: ktyCashier }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'fabrics', operation: 'UPDATE', data: { id: 'f1', name: 'Silk', costPrice: 1 }, existingData: { id: 'f1', name: 'Silk', costPrice: 1000 }, auth: ktyCashier }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'fabrics', operation: 'UPDATE', data: { id: 'f1', name: 'Silk', wholesalePrice: 1 }, existingData: { id: 'f1', name: 'Silk', wholesalePrice: 2000 }, auth: ktyCashier }).allowed).toBe(false);

    // Vectors 4-6: customer & supplier financial fields
    expect(authorizeMySqlOperation({ table: 'customers', operation: 'UPDATE', data: { id: 'c1', name: 'Nizam', outstandingBalance: 0 }, existingData: { id: 'c1', name: 'Nizam', outstandingBalance: 5000 }, auth: ktyCashier }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'customers', operation: 'UPDATE', data: { id: 'c1', name: 'Nizam', creditLimit: 9999999 }, existingData: { id: 'c1', name: 'Nizam', creditLimit: 10000 }, auth: ktyCashier }).allowed).toBe(false);
    expect(authorizeMySqlOperation({ table: 'suppliers', operation: 'UPDATE', data: { id: 's1', name: 'Mill', outstandingPayable: 0 }, existingData: { id: 's1', name: 'Mill', outstandingPayable: 25000 }, auth: ktyCashier }).allowed).toBe(false);

    // Vectors 7-10, 14-17: atomic-ERP-only tables blocked via generic mutate even with valid numbers
    const atomicBlocked = [
      'purchase_orders',
      'inward_purchase_orders',
      'wholesale_orders',
      'pos_shifts',
      'day_closing_reports',
      'hand_exchanges',
      'fabric_remnants',
      'warehouse_locations',
      'pricing_rules',
    ];
    for (const tbl of atomicBlocked) {
      const res = authorizeMySqlOperation({ table: tbl, operation: 'INSERT', data: { id: 'x1', locationId: BRANCH_A, amount: 100, totalAmount: 100 }, auth: ktyCashier });
      expect(res.allowed, `${tbl} must be blocked`).toBe(false);
      expect(res.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');
    }

    // Vectors 11, 21, 22: Kattankudy cashier/manager cannot write Kinniya locationId
    const crossBranchCash = authorizeMySqlOperation({
      table: 'customers',
      operation: 'UPDATE',
      data: { id: 'c1', name: 'Nizam', locationId: BRANCH_B },
      existingData: { id: 'c1', name: 'Nizam', locationId: BRANCH_A },
      auth: ktyCashier,
    });
    expect(crossBranchCash.allowed).toBe(false);
    expect(crossBranchCash.code).toBe('BRANCH_SCOPE_DENIED');

    const crossBranchMgr = authorizeMySqlOperation({
      table: 'customers',
      operation: 'INSERT',
      data: { id: 'c2', name: 'Ghost', locationId: BRANCH_B },
      auth: ktyMgr,
    });
    expect(crossBranchMgr.allowed).toBe(false);
    expect(crossBranchMgr.code).toBe('BRANCH_SCOPE_DENIED');

    // Tailoring order financial/consumption fields blocked for cashier
    expect(
      authorizeMySqlOperation({
        table: 'tailoring_orders',
        operation: 'UPDATE',
        data: { id: 'tlr_1', totalAmount: 1 },
        existingData: { id: 'tlr_1', totalAmount: 9000, locationId: BRANCH_A },
        auth: ktyCashier,
      }).allowed
    ).toBe(false);
  });

  it('Enforces Firestore Admin SDK operational/commit parity (Vectors 1–20, 22) and leaves DB untouched', async () => {
    const { fsDb } = await buildPair();
    const nowSec = Math.floor(Date.now() / 1000);
    const cashierSession = { staffId: 'usr_cash_kty', name: 'Kattankudy Cashier', username: 'cash_kty', role: 'cashier' as const, assignedLocationId: BRANCH_A, sessionVersion: 1, iat: nowSec, exp: nowSec + 3600 };

    const attacks = [
      { op: 'set' as const, collection: 'fabrics', docId: 'fab_r5_1', data: { retailPrice: 1 } },
      { op: 'set' as const, collection: 'fabrics', docId: 'fab_r5_1', data: { costPrice: 1 } },
      { op: 'set' as const, collection: 'fabrics', docId: 'fab_r5_1', data: { wholesalePrice: 1 } },
      { op: 'set' as const, collection: 'customers', docId: 'cust_1', data: { outstandingBalance: 0 } },
      { op: 'set' as const, collection: 'customers', docId: 'cust_1', data: { creditLimit: 999999 } },
      { op: 'set' as const, collection: 'suppliers', docId: 'sup_1', data: { outstandingPayable: 0 } },
      { op: 'set' as const, collection: 'purchaseOrders', docId: 'po_fake', data: { poNumber: 'PO-1', totalAmount: 1 } },
      { op: 'set' as const, collection: 'wholesaleOrders', docId: 'wo_fake', data: { orderNumber: 'WO-1', totalAmount: 1 } },
      { op: 'set' as const, collection: 'posShifts', docId: 'shift_other', data: { expectedCash: 0, closingCashCounted: 0 } },
      { op: 'set' as const, collection: 'posShifts', docId: 'shift_other', data: { notes: 'tamper other cashier' } },
      { op: 'set' as const, collection: 'dayClosingReports', docId: 'dcr_1', data: { locationId: BRANCH_A, status: 'draft' } },
      { op: 'set' as const, collection: 'handExchanges', docId: 'hex_1', data: { locationId: BRANCH_A, amount: 5000 } },
      { op: 'set' as const, collection: 'fabricRemnants', docId: 'rem_1', data: { lengthMeters: 10, totalDiscountedPrice: 100 } },
      { op: 'set' as const, collection: 'tailoringOrders', docId: 'tlr_r5_1', data: { totalAmount: 1 } },
      { op: 'set' as const, collection: 'customers', docId: 'cust_1', data: { name: 'Hacked', locationId: BRANCH_B } },
    ];

    for (const op of attacks) {
      await expect(
        executeFirestoreOperationalBatch({ db: fsDb.db as any, session: cashierSession, operations: [op] })
      ).rejects.toThrow(/(MUTATION_VIA_ATOMIC_ERP_ONLY|RBAC_FORBIDDEN|FORBIDDEN_COLLECTION|BRANCH_SCOPE_DENIED)/);
    }

    // Assert authoritative DB state remained completely untouched
    expect(fsDb.getDoc('fabrics', 'fab_r5_1')?.retailPrice).toBe(2500);
    expect(fsDb.getDoc('fabrics', 'fab_r5_1')?.costPrice).toBe(1000);
    expect(fsDb.getDoc('customers', 'cust_1')?.outstandingBalance).toBe(5000);
    expect(fsDb.getDoc('customers', 'cust_1')?.creditLimit).toBe(10000);
    expect(fsDb.getDoc('suppliers', 'sup_1')?.outstandingPayable).toBe(25000);
    expect(fsDb.getDoc('posShifts', 'shift_other')?.expectedCash).toBe(12000);
    expect(fsDb.getDoc('tailoringOrders', 'tlr_r5_1')?.totalAmount).toBe(9000);
  });

  it('Blocks cross-branch warehouse & offline-queued replay attacks with full DB/GL/stock/cash/audit integrity (Vectors 12, 18, 21, 23, 24)', async () => {
    const { sql, fsDb, sqlH, fsH, fab, whA, whB } = await buildPair();

    for (const [label, h, prov] of [['mysql', sqlH, 'mysql'], ['firestore', fsH, 'firestore']] as const) {
      const cashTok = await login(h.postJson, 'cash_kty', 'pass_123456', prov);
      const mgrTok = await login(h.postJson, 'mgr_kty', 'pass_123456', prov);

      // Vector 12: Kattankudy cashier attempts to reference Kinniya warehouse on sale
      const badWhSale = await h.postJson(
        '/api/erp/sales/post',
        {
          idempotencyKey: `r5_wh_b_${label}`,
          sale: {
            id: `sale_r5_wh_${label}`,
            invoiceNumber: 'INV-R5-WH',
            date: '2026-11-15',
            locationId: BRANCH_A,
            items: [{ fabricId: fab.id, fabric: fab, quantity: 1, unitPrice: 2500, subtotal: 2500, lineTotal: 2500, warehouseLocationId: whB }],
            subtotal: 2500,
            grandTotal: 2500,
            payments: { cash: 2500 },
          },
        },
        { Authorization: `Bearer ${cashTok}` }
      );
      expect(badWhSale.status, `${label} cross-branch warehouse sale`).toBe(403);
      expect(String(badWhSale.data.error)).toContain('WAREHOUSE_BRANCH_MISMATCH');

      // Vector 21: Kattankudy manager attempts stock adjust in Kinniya
      const badMgrBranch = await h.postJson(
        '/api/erp/stock/adjust',
        { idempotencyKey: `r5_mgr_b_${label}`, fabricId: fab.id, branchId: BRANCH_B, warehouseLocationId: whB, deltaQty: 10, unitCost: 1000, reason: 'Cross-branch' },
        { Authorization: `Bearer ${mgrTok}` }
      );
      expect(badMgrBranch.status, `${label} manager cross-branch adjust`).toBe(403);

      // Vector 18 & 23 & 24: Tailoring consumption once succeeds; replay with DIFFERENT idempotency key fails 409!
      const tlr1 = await h.postJson(
        '/api/erp/tailoring/consume',
        { idempotencyKey: `r5_tlr_k1_${label}`, orderId: 'tlr_r5_1', fabricId: fab.id, branchId: BRANCH_A, metersConsumed: 3 },
        { Authorization: `Bearer ${mgrTok}` }
      );
      expect(tlr1.status, `${label} first tailoring consume`).toBe(200);

      const tlrReplayDiffKey = await h.postJson(
        '/api/erp/tailoring/consume',
        { idempotencyKey: `r5_tlr_k2_${label}`, orderId: 'tlr_r5_1', fabricId: fab.id, branchId: BRANCH_A, metersConsumed: 3 },
        { Authorization: `Bearer ${mgrTok}` }
      );
      expect(tlrReplayDiffKey.status, `${label} replay with different key`).toBe(409);
      expect(String(tlrReplayDiffKey.data.error)).toContain('TAILORING_ALREADY_CONSUMED');
    }

    // Verify exact inventory state (50 - 3 = 47 at Kattankudy, 40 untouched at Kinniya) on BOTH engines
    const sqlBalA = sql.getRows('stock_balances').find((b) => b.warehouseLocationId === whA);
    const sqlBalB = sql.getRows('stock_balances').find((b) => b.warehouseLocationId === whB);
    expect(Number(sqlBalA?.onHandQty)).toBe(47);
    expect(Number(sqlBalB?.onHandQty)).toBe(40);

    const fsBalA = fsDb.getDoc('stockBalances', makeStockBalanceId(fab.id, 'base', whA));
    const fsBalB = fsDb.getDoc('stockBalances', makeStockBalanceId(fab.id, 'base', whB));
    expect(Number(fsBalA?.onHandQty)).toBe(47);
    expect(Number(fsBalB?.onHandQty)).toBe(40);

    // Confirm zero executable REPLACE INTO in production src/
    const dumpSrc = fs.readFileSync(path.join(process.cwd(), 'src/erp/migrationBackfillEngine.ts'), 'utf8');
    expect(dumpSrc).not.toMatch(/REPLACE\s+INTO/i);
    expect(dumpSrc).toContain('ON DUPLICATE KEY UPDATE');

    // Confirm GL stayed strictly balanced on both engines
    const sqlDr = sql.getRows('journal_lines').reduce((s, l) => s + Number(l.debit || 0), 0);
    const sqlCr = sql.getRows('journal_lines').reduce((s, l) => s + Number(l.credit || 0), 0);
    expect(sqlDr).toBeCloseTo(sqlCr, 2);
    expect(sqlDr).toBe(3000);

    const fsDr = fsDb.getDocs('journalLines').reduce((s, l) => s + Number(l.debit || 0), 0);
    const fsCr = fsDb.getDocs('journalLines').reduce((s, l) => s + Number(l.credit || 0), 0);
    expect(fsDr).toBeCloseTo(fsCr, 2);
    expect(fsDr).toBe(3000);
  });
});
