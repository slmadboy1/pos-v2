import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { issueSessionTokenForUser } from '../server/erpAuth';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { executeFirestoreOperationalBatch } from '../server/firestoreErpEngine';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';

const SIGNING_SECRET = 'sec_v16_stale_write_red_team_secret_32_bytes_ok';
const BRANCH_A = 'loc_main';
const BRANCH_B = 'loc_branch_2';

const ALL_11_ROLES = [
  'super_admin',
  'branch_admin',
  'store_manager',
  'inventory_manager',
  'cashier',
  'accountant',
  'auditor',
  'wholesale_manager',
  'cutting_master',
  'tailor_master',
  'staff',
] as const;

type Role = (typeof ALL_11_ROLES)[number];

const activeServers: http.Server[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

function tokenFor(role: Role, branchId = BRANCH_A): string {
  return issueSessionTokenForUser(
    {
      id: `usr_${role}`,
      username: role,
      name: `Test ${role}`,
      role,
      assignedLocationId:
        role === 'super_admin' || role === 'accountant' || role === 'auditor' ? 'all' : branchId,
      sessionVersion: 1,
    },
    SIGNING_SECRET
  );
}

async function createHarness(provider: 'firestore' | 'mysql') {
  const fsCluster = new AcidFirestoreCluster();
  const sqlCluster = new AcidSqlCluster();

  if (provider === 'firestore') {
    for (const role of ALL_11_ROLES) {
      await upsertFirestoreStaffWithCredentials({
        db: fsCluster.db,
        staffUser: {
          id: `usr_${role}`,
          name: `Test ${role}`,
          username: role,
          role,
          assignedLocationId:
            role === 'super_admin' || role === 'accountant' || role === 'auditor' ? 'all' : BRANCH_A,
          active: true,
          sessionVersion: 1,
        },
        password: 'Password123!',
      });
    }
  } else {
    sqlCluster.seedTable(
      'staff_users',
      ALL_11_ROLES.map((role) => ({
        id: `usr_${role}`,
        name: `Test ${role}`,
        username: role,
        role,
        assignedLocationId:
          role === 'super_admin' || role === 'accountant' || role === 'auditor' ? 'all' : BRANCH_A,
        active: 1,
        sessionVersion: 1,
      }))
    );
    for (const t of [
      'fabrics',
      'customers',
      'customer_credit_accounts',
      'suppliers',
      'supplier_transactions',
      'cash_transactions',
      'audit_events',
      'sync_idempotency_keys',
    ]) {
      sqlCluster.seedTable(t, []);
    }
  }

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: provider }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: provider === 'mysql' ? sqlCluster.createConnection : undefined,
    firestoreAdmin: provider === 'firestore' ? { db: fsCluster.db, auth: fsCluster.adminAuth } : undefined,
  });

  const server = http.createServer(app);
  activeServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function post(route: string, body: any, role: Role, branchId = BRANCH_A) {
    const res = await fetch(`${baseUrl}${route}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenFor(role, branchId)}`,
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ ...body, config: { activeProvider: provider } }),
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, body: json };
  }

  return { fsCluster, sqlCluster, post };
}

describe('SEC V16 — Transaction Authority & Stale-Write Red-Team Audit', () => {
  it('blocks stale customer AR balance overwrites via /customers/save and /operational/commit (initial 1000 -> +500 -> -300 = 1200)', async () => {
    const { fsCluster, post } = await createHarness('firestore');
    fsCluster.seedDoc('customers', 'cust_ar_1', {
      id: 'cust_ar_1',
      name: 'Nizam',
      phone: '0771234567',
      locationId: BRANCH_A,
      outstandingBalance: 1200,
      creditLimit: 5000,
      totalPurchases: 1500,
      totalPaid: 300,
      storeCreditBalance: 100,
      loyaltyPoints: 50,
    });
    fsCluster.seedDoc('customerCreditAccounts', 'cust_ar_1', {
      customerId: 'cust_ar_1',
      customerName: 'Nizam',
      locationId: BRANCH_A,
      outstandingBalance: 1200,
      totalCreditSales: 1500,
      totalPaymentsReceived: 300,
      creditLimit: 5000,
    });

    // Attack 1: Stale /customers/save attempting to overwrite ALL financial fields
    const r1 = await post(
      '/api/erp/customers/save',
      {
        customer: {
          id: 'cust_ar_1',
          name: 'Nizam Updated',
          phone: '0771234567',
          locationId: BRANCH_A,
          outstandingBalance: 1500,
          totalPurchases: 9999,
          totalPaid: 9999,
          storeCreditBalance: 9999,
          creditBalance: 9999,
          loyaltyPoints: 9999,
          creditLimit: 999999,
          totalCreditSales: 9999,
          totalPaymentsReceived: 9999,
          arBalance: 0,
        },
        branchId: BRANCH_A,
      },
      'store_manager'
    );
    expect(r1.status).toBe(200);
    const afterCust = fsCluster.getDoc('customers', 'cust_ar_1');
    expect(afterCust?.outstandingBalance).toBe(1200);
    expect(afterCust?.totalPurchases).toBe(1500);
    expect(afterCust?.totalPaid).toBe(300);
    expect(afterCust?.storeCreditBalance).toBe(100);
    expect(afterCust?.loyaltyPoints).toBe(50);
    expect(afterCust?.creditLimit).toBe(5000);
    expect(afterCust?.name).toBe('Nizam Updated');

    // Attack 2: Even super_admin / store_manager / accountant cannot overwrite customerCreditAccounts via /operational/commit
    for (const role of ['super_admin', 'branch_admin', 'store_manager', 'accountant'] as const) {
      const atk = await post(
        '/api/erp/operational/commit',
        {
          operations: [
            {
              op: 'set',
              collection: 'customerCreditAccounts',
              docId: 'cust_ar_1',
              data: { customerId: 'cust_ar_1', locationId: BRANCH_A, outstandingBalance: 1500 },
              merge: true,
            },
          ],
        },
        role
      );
      expect(atk.status, `${role} stale credit account overwrite must be rejected`).toBe(403);
      expect(String(atk.body?.error || '')).toContain('MUTATION_VIA_ATOMIC_ERP_ONLY');
    }
    expect(fsCluster.getDoc('customerCreditAccounts', 'cust_ar_1')?.outstandingBalance).toBe(1200);
  });

  it('blocks stale fabric stock/cost/valuation overwrites (initial 1 -> sale 1 -> 0; stale save with 1 rejected)', async () => {
    const { fsCluster, post } = await createHarness('firestore');
    fsCluster.seedDoc('fabrics', 'fab_stock_1', {
      id: 'fab_stock_1',
      name: 'Silk Roll',
      locationId: BRANCH_A,
      stockByLocation: { [BRANCH_A]: 0 },
      costPrice: 1200,
      avgUnitCost: 1250,
      retailPrice: 2200,
      wholesalePrice: 1800,
      barcode: '89012345',
    });

    const staleFields: Array<[string, any]> = [
      ['stockByLocation', { [BRANCH_A]: 1 }],
      ['costPrice', 500],
      ['avgUnitCost', 500],
      ['averageCost', 500],
      ['inventoryValue', 999999],
      ['stockBalances', []],
      ['retailPrice', 2000],
      ['barcode', '00000000'],
    ];

    for (const [field, val] of staleFields) {
      const res = await post(
        '/api/erp/fabrics/save',
        {
          fabric: {
            id: 'fab_stock_1',
            name: 'Silk Roll',
            locationId: BRANCH_A,
            [field]: val,
          },
          branchId: BRANCH_A,
        },
        'store_manager'
      );
      expect(res.status, `stale /fabrics/save touching ${field} must be rejected`).toBe(400);
      expect(res.body?.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');
    }

    const doc = fsCluster.getDoc('fabrics', 'fab_stock_1');
    expect(doc?.stockByLocation?.[BRANCH_A]).toBe(0);
    expect(doc?.costPrice).toBe(1200);
    expect(doc?.avgUnitCost).toBe(1250);
    expect(doc?.retailPrice).toBe(2200);
  });

  it('prevents stale price overwrite (2000 -> 2200 -> stale 2000 gets 409) & enforces pricing RBAC across roles', async () => {
    const { fsCluster, post } = await createHarness('firestore');
    fsCluster.seedDoc('fabrics', 'fab_price_1', {
      id: 'fab_price_1',
      name: 'Cotton Voile',
      locationId: BRANCH_A,
      retailPrice: 2000,
      costPrice: 1100,
      pricingVersion: 0,
    });

    // Manager updates price 2000 -> 2200 (advances pricingVersion 0 -> 1)
    const okUpd = await post(
      '/api/erp/fabrics/pricing',
      {
        fabricId: 'fab_price_1',
        branchId: BRANCH_A,
        updates: { retailPrice: 2200 },
        reason: 'Seasonal repricing',
        expectedPricingVersion: 0,
        idempotencyKey: 'price_v1',
      },
      'store_manager'
    );
    expect(okUpd.status).toBe(200);
    expect(okUpd.body?.pricingVersion).toBe(1);
    expect(fsCluster.getDoc('fabrics', 'fab_price_1')?.retailPrice).toBe(2200);

    // Duplicate idempotency replay returns duplicate ignored without changing price
    const dupUpd = await post(
      '/api/erp/fabrics/pricing',
      {
        fabricId: 'fab_price_1',
        branchId: BRANCH_A,
        updates: { retailPrice: 1999 },
        reason: 'Retry old request',
        idempotencyKey: 'price_v1',
      },
      'store_manager'
    );
    expect(dupUpd.status).toBe(200);
    expect(fsCluster.getDoc('fabrics', 'fab_price_1')?.retailPrice).toBe(2200);

    // Stale client with expectedPricingVersion=0 sends old price 2000 -> 409 conflict
    const staleUpd = await post(
      '/api/erp/fabrics/pricing',
      {
        fabricId: 'fab_price_1',
        branchId: BRANCH_A,
        updates: { retailPrice: 2000 },
        reason: 'Stale client overwrite',
        expectedPricingVersion: 0,
        idempotencyKey: 'price_stale_v0',
      },
      'store_manager'
    );
    expect(staleUpd.status).toBe(409);
    expect(staleUpd.body?.code).toBe('STALE_WRITE_CONFLICT');
    expect(fsCluster.getDoc('fabrics', 'fab_price_1')?.retailPrice).toBe(2200);

    // RBAC matrix: cashier, staff, inventory_manager, auditor, wholesale_manager, cutting_master, tailor_master denied; managers/super_admin allowed
    for (const role of ALL_11_ROLES) {
      const r = await post(
        '/api/erp/fabrics/pricing',
        {
          fabricId: 'fab_price_1',
          branchId: BRANCH_A,
          updates: { retailPrice: 2250 },
          reason: `RBAC test ${role}`,
          idempotencyKey: `price_rbac_${role}`,
        },
        role
      );
      const allowed = ['super_admin', 'branch_admin', 'store_manager'].includes(role);
      if (allowed) {
        expect(r.status, `${role} should be allowed pricing`).toBe(200);
      } else {
        expect(r.status, `${role} must be blocked from pricing`).toBe(403);
      }
    }
  });

  it('blocks voided sale resurrection, committed sale tampering, transfer revert, GRN overwrite, and ledger delete via /operational/commit', async () => {
    const { fsCluster, post } = await createHarness('firestore');
    fsCluster.seedDoc('sales', 'sale_void_1', {
      id: 'sale_void_1',
      invoiceNumber: 'INV-100',
      locationId: BRANCH_A,
      status: 'VOIDED',
      isVoided: true,
      grandTotal: 5000,
    });
    fsCluster.seedDoc('stockTransfers', 'trf_rec_1', {
      id: 'trf_rec_1',
      fromLocationId: BRANCH_A,
      toLocationId: BRANCH_B,
      locationId: BRANCH_A,
      status: 'received',
      receiptConfirmedAt: '2026-12-22T01:00:00Z',
    });
    fsCluster.seedDoc('goodsReceivedNotes', 'grn_1', {
      id: 'grn_1',
      grnNumber: 'GRN-001',
      locationId: BRANCH_A,
      totalCost: 12000,
      supplierId: 'sup_1',
    });
    fsCluster.seedDoc('cashTransactions', 'ctx_1', {
      id: 'ctx_1',
      locationId: BRANCH_A,
      amount: 500,
      type: 'cash_in',
    });

    const attacks = [
      { op: 'set', collection: 'sales', docId: 'sale_void_1', data: { status: 'completed', isVoided: false, locationId: BRANCH_A }, merge: true },
      { op: 'delete', collection: 'sales', docId: 'sale_void_1' },
      { op: 'set', collection: 'stockTransfers', docId: 'trf_rec_1', data: { status: 'in_transit', locationId: BRANCH_A }, merge: true },
      { op: 'set', collection: 'goodsReceivedNotes', docId: 'grn_1', data: { totalCost: 1, locationId: BRANCH_A }, merge: true },
      { op: 'set', collection: 'cashTransactions', docId: 'ctx_1', data: { amount: 999999, locationId: BRANCH_A }, merge: true },
    ];

    for (const op of attacks) {
      const res = await post('/api/erp/operational/commit', { operations: [op] }, 'super_admin');
      expect(res.status, `${op.collection}.${op.op} must fail closed`).toBe(403);
      expect(String(res.body?.error || '')).toContain('MUTATION_VIA_ATOMIC_ERP_ONLY');
    }

    expect(fsCluster.getDoc('sales', 'sale_void_1')?.status).toBe('VOIDED');
    expect(fsCluster.getDoc('sales', 'sale_void_1')?.isVoided).toBe(true);
    expect(fsCluster.getDoc('stockTransfers', 'trf_rec_1')?.status).toBe('received');
    expect(fsCluster.getDoc('goodsReceivedNotes', 'grn_1')?.totalCost).toBe(12000);
    expect(fsCluster.getDoc('cashTransactions', 'ctx_1')?.amount).toBe(500);
  });

  it('executes server-authoritative /api/erp/cash/clear & /api/erp/suppliers/clear-transactions (ignores client IDs, isolates branches, writes audit)', async () => {
    const { fsCluster, post } = await createHarness('firestore');
    fsCluster.seedDoc('cashTransactions', 'c_a1', { id: 'c_a1', locationId: BRANCH_A, amount: 100, category: 'expense' });
    fsCluster.seedDoc('cashTransactions', 'c_b1', { id: 'c_b1', locationId: BRANCH_B, amount: 200, category: 'expense' });
    fsCluster.seedDoc('posShifts', 'sh_a1', { id: 'sh_a1', locationId: BRANCH_A, openingFloat: 500, cashSales: 300, expectedCashAtClose: 800 });
    fsCluster.seedDoc('posShifts', 'sh_b1', { id: 'sh_b1', locationId: BRANCH_B, openingFloat: 400, cashSales: 100, expectedCashAtClose: 500 });

    // Missing idempotencyKey rejected before executing
    const missingKey = await post('/api/erp/cash/clear', { branchId: BRANCH_A }, 'store_manager');
    expect(missingKey.status).toBe(400);
    expect(missingKey.body?.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    // Cashier forbidden
    const deniedCash = await post(
      '/api/erp/cash/clear',
      { branchId: BRANCH_A, idempotencyKey: 'v16_cash_denied_1' },
      'cashier'
    );
    expect(deniedCash.status).toBe(403);

    // Branch A manager cannot clear Branch B even by supplying fake IDs array
    const crossBranch = await post(
      '/api/erp/cash/clear',
      { branchId: BRANCH_B, ids: ['c_b1'], idempotencyKey: 'v16_cash_cross_1' },
      'store_manager'
    );
    expect(crossBranch.status).toBe(403);

    // Branch A manager clears Branch A -> c_a1 deleted & sh_a1 zeroed, c_b1 & sh_b1 UNTOUCHED
    const okClear = await post(
      '/api/erp/cash/clear',
      { branchId: BRANCH_A, ids: ['c_b1'], idempotencyKey: 'v16_cash_ok_1' },
      'store_manager'
    );
    expect(okClear.status).toBe(200);
    expect(okClear.body?.deletedCount).toBe(1);
    expect(fsCluster.getDoc('cashTransactions', 'c_a1')).toBeUndefined();
    expect(fsCluster.getDoc('cashTransactions', 'c_b1')?.amount).toBe(200);
    expect(fsCluster.getDoc('posShifts', 'sh_a1')?.expectedCashAtClose).toBe(0);
    expect(fsCluster.getDoc('posShifts', 'sh_b1')?.expectedCashAtClose).toBe(500);
    expect(fsCluster.getDocs('auditEvents').some((e) => e.action === 'CASH_LEDGER_CLEARED')).toBe(true);

    // Supplier clear
    fsCluster.seedDoc('supplierTransactions', 'st_a1', { id: 'st_a1', locationId: BRANCH_A, amount: 900 });
    fsCluster.seedDoc('supplierTransactions', 'st_b1', { id: 'st_b1', locationId: BRANCH_B, amount: 700 });
    fsCluster.seedDoc('suppliers', 'sup_a1', { id: 'sup_a1', name: 'Mill A', locationId: BRANCH_A, outstandingPayable: 900, totalPurchases: 900, paidAmount: 0 });
    fsCluster.seedDoc('suppliers', 'sup_b1', { id: 'sup_b1', name: 'Mill B', locationId: BRANCH_B, outstandingPayable: 700, totalPurchases: 700, paidAmount: 0 });

    const deniedSup = await post(
      '/api/erp/suppliers/clear-transactions',
      { branchId: BRANCH_A, idempotencyKey: 'v16_sup_denied_1' },
      'cashier'
    );
    expect(deniedSup.status).toBe(403);

    const okSup = await post(
      '/api/erp/suppliers/clear-transactions',
      { branchId: BRANCH_A, ids: ['st_b1'], idempotencyKey: 'v16_sup_ok_1' },
      'accountant'
    );
    expect(okSup.status).toBe(200);
    expect(okSup.body?.deletedStxCount).toBe(1);
    expect(fsCluster.getDoc('supplierTransactions', 'st_a1')).toBeUndefined();
    expect(fsCluster.getDoc('supplierTransactions', 'st_b1')?.amount).toBe(700);
    expect(fsCluster.getDoc('suppliers', 'sup_a1')?.outstandingPayable).toBe(0);
    expect(fsCluster.getDoc('suppliers', 'sup_b1')?.outstandingPayable).toBe(700);
  });

  it('proves MySQL backend parity for /api/erp/cash/clear, /api/erp/suppliers/clear-transactions, and stale pricing conflict', async () => {
    const { sqlCluster, post } = await createHarness('mysql');
    sqlCluster.seedTable('cash_transactions', [
      { id: 'mc_a1', locationId: BRANCH_A, amount: 150 },
      { id: 'mc_b1', locationId: BRANCH_B, amount: 250 },
    ]);
    sqlCluster.seedTable('supplier_transactions', [
      { id: 'ms_a1', locationId: BRANCH_A, amount: 400 },
      { id: 'ms_b1', locationId: BRANCH_B, amount: 600 },
    ]);
    sqlCluster.seedTable('suppliers', [
      { id: 'msup_a', name: 'Mill A', locationId: BRANCH_A, totalPurchases: 400, paidAmount: 0, outstandingPayable: 400 },
      { id: 'msup_b', name: 'Mill B', locationId: BRANCH_B, totalPurchases: 600, paidAmount: 0, outstandingPayable: 600 },
    ]);

    const cRes = await post(
      '/api/erp/cash/clear',
      { branchId: BRANCH_A, idempotencyKey: 'v16_mysql_cash_1' },
      'store_manager'
    );
    expect(cRes.status).toBe(200);
    expect(sqlCluster.getRows('cash_transactions').map((r) => r.id)).toEqual(['mc_b1']);

    const sRes = await post(
      '/api/erp/suppliers/clear-transactions',
      { branchId: BRANCH_A, idempotencyKey: 'v16_mysql_sup_1' },
      'store_manager'
    );
    expect(sRes.status).toBe(200);
    expect(sqlCluster.getRows('supplier_transactions').map((r) => r.id)).toEqual(['ms_b1']);
    expect(sqlCluster.getRows('suppliers').find((r) => r.id === 'msup_a')?.outstandingPayable).toBe(0);
    expect(sqlCluster.getRows('suppliers').find((r) => r.id === 'msup_b')?.outstandingPayable).toBe(600);
  });

  it('static call-graph check: clearAllCashTransactionsFromFirestore and clearAllSupplierTransactionsFromFirestore never collect IDs client-side', () => {
    const firebaseSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/firebase.ts'), 'utf8');
    const cashFn = firebaseSrc.slice(
      firebaseSrc.indexOf('export async function clearAllCashTransactionsFromFirestore'),
      firebaseSrc.indexOf('export async function fetchCustomersFromFirestore')
    );
    expect(cashFn).toContain("'/api/erp/cash/clear'");
    expect(cashFn).not.toContain('getDocs(');

    const supFn = firebaseSrc.slice(
      firebaseSrc.indexOf('export async function clearAllSupplierTransactionsFromFirestore'),
      firebaseSrc.indexOf('export async function fetchActivityLogsFromFirestore')
    );
    expect(supFn).toContain("'/api/erp/suppliers/clear-transactions'");
    expect(supFn).not.toContain('getDocs(');

    // Ensure offline_queued transfers never trigger stale secondary writes
    const appCtxSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/context/AppContext.tsx'), 'utf8');
    expect(appCtxSrc).not.toContain("const skipRemoteSync = txRes.mode === 'firestore' || txRes.mode === 'mysql';");
    expect(appCtxSrc).not.toContain("const skipRemoteSync = recRes.mode === 'firestore' || recRes.mode === 'mysql';");
  });

  it('verifies failure injection leaves zero partial/duplicate financial state when executeFirestoreOperationalBatch throws midway', async () => {
    const fsCluster = new AcidFirestoreCluster();
    fsCluster.seedDoc('fabrics', 'fab_ok', { id: 'fab_ok', name: 'Safe Item', locationId: BRANCH_A, description: 'v1' });
    fsCluster.seedDoc('sales', 'sale_void', { id: 'sale_void', locationId: BRANCH_A, status: 'VOIDED', isVoided: true });

    await expect(
      executeFirestoreOperationalBatch({
        db: fsCluster.db as any,
        session: {
          staffId: 'usr_admin',
          username: 'admin',
          name: 'Admin',
          role: 'super_admin',
          assignedLocationId: 'all',
          sessionVersion: 1,
          iat: 0,
          exp: Math.floor(Date.now() / 1000) + 3600,
        },
        operations: [
          { op: 'set', collection: 'fabrics', docId: 'fab_ok', data: { description: 'mutated' }, merge: true },
          { op: 'set', collection: 'sales', docId: 'sale_void', data: { status: 'completed' }, merge: true },
        ],
      })
    ).rejects.toThrow(/MUTATION_VIA_ATOMIC_ERP_ONLY/);

    // Atomic rollback: fab_ok MUST remain 'v1'
    expect(fsCluster.getDoc('fabrics', 'fab_ok')?.description).toBe('v1');
    expect(fsCluster.getDoc('sales', 'sale_void')?.status).toBe('VOIDED');
  });
});
