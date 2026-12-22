import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { issueSessionTokenForUser } from '../server/erpAuth';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';

const SIGNING_SECRET = 'sec_v17_clear_concurrency_parity_secret_32_bytes';
const BRANCH_A = 'loc_main';
const BRANCH_B = 'loc_branch_2';

const ROLES = [
  'super_admin',
  'branch_admin',
  'store_manager',
  'inventory_manager',
  'cashier',
  'accountant',
  'auditor',
] as const;

type Role = (typeof ROLES)[number];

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

/**
 * Wraps an AcidFirestoreCluster db so collection queries implement genuine
 * orderBy('__name__') + startAfter(docSnap) + limit(n) cursor pagination,
 * plus optional hook fired on query execution to simulate mid-clear races.
 */
function wrapWithCursorPagination(
  baseDb: any,
  opts?: {
    onQuery?: (collectionName: string, callIndex: number) => void;
  }
) {
  const queryCounts = new Map<string, number>();

  const makeQuery = (
    collectionName: string,
    filters: Array<{ field: string; op: string; value: any }>,
    orderByName: boolean,
    afterId: string | null,
    limitCount: number | null
  ): any => ({
    where: (field: string, op: string, value: any) =>
      makeQuery(collectionName, [...filters, { field, op, value }], orderByName, afterId, limitCount),
    orderBy: (field: string) =>
      makeQuery(collectionName, filters, field === '__name__' ? true : orderByName, afterId, limitCount),
    startAfter: (docSnap: any) =>
      makeQuery(collectionName, filters, orderByName, docSnap?.id ?? String(docSnap), limitCount),
    limit: (n: number) => makeQuery(collectionName, filters, orderByName, afterId, n),
    get: async () => {
      const nextCount = (queryCounts.get(collectionName) || 0) + 1;
      queryCounts.set(collectionName, nextCount);
      if (opts?.onQuery) opts.onQuery(collectionName, nextCount);

      const snap = await baseDb.collection(collectionName).get();
      let docs = Array.isArray(snap?.docs) ? [...snap.docs] : [];
      for (const f of filters) {
        if (f.op === '==') {
          docs = docs.filter((d: any) => (d.data() || {})[f.field] === f.value);
        }
      }
      if (orderByName) {
        docs.sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
      }
      if (afterId !== null) {
        docs = docs.filter((d: any) => String(d.id).localeCompare(afterId) > 0);
      }
      if (limitCount !== null) {
        docs = docs.slice(0, limitCount);
      }
      return { docs, empty: docs.length === 0, size: docs.length };
    },
  });

  return {
    collection: (name: string) => {
      const baseCol = baseDb.collection(name);
      return {
        doc: (id?: string) => baseCol.doc(id),
        where: (field: string, op: string, value: any) =>
          makeQuery(name, [{ field, op, value }], false, null, null),
        orderBy: (field: string) =>
          makeQuery(name, [], field === '__name__', null, null),
        limit: (n: number) => makeQuery(name, [], false, null, n),
        get: () => makeQuery(name, [], false, null, null).get(),
      };
    },
    doc: (p: string) => baseDb.doc(p),
    runTransaction: (fn: any) => baseDb.runTransaction(fn),
  };
}

async function createHarness(
  provider: 'firestore' | 'mysql',
  opts?: {
    cursorDb?: boolean;
    onQuery?: (collectionName: string, callIndex: number) => void;
  }
) {
  const fsCluster = new AcidFirestoreCluster();
  const sqlCluster = new AcidSqlCluster();

  if (provider === 'firestore') {
    for (const role of ROLES) {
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
      ROLES.map((role) => ({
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
      'cash_transactions',
      'pos_shifts',
      'supplier_transactions',
      'suppliers',
      'audit_events',
      'sync_idempotency_keys',
    ]) {
      sqlCluster.seedTable(t, []);
    }
  }

  const exposedFsDb =
    provider === 'firestore' && opts?.cursorDb
      ? wrapWithCursorPagination(fsCluster.db, { onQuery: opts.onQuery })
      : fsCluster.db;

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
    firestoreAdmin:
      provider === 'firestore'
        ? { db: exposedFsDb, auth: fsCluster.adminAuth }
        : undefined,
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

describe('SEC V17 — Destructive Clear Completeness, Race Safety, Idempotency & Parity', () => {
  it.each([501, 1000, 5005])(
    'Firestore /api/erp/cash/clear drains ALL %i branch cash records + 250 shifts with cursor pagination and isolates Branch B',
    async (count) => {
      const { fsCluster, post } = await createHarness('firestore', { cursorDb: true });

      for (let i = 0; i < count; i += 1) {
        fsCluster.seedDoc('cashTransactions', `ca_${String(i).padStart(5, '0')}`, {
          id: `ca_${String(i).padStart(5, '0')}`,
          locationId: BRANCH_A,
          amount: 10,
          category: 'expense',
        });
      }
      // Branch B untouched
      fsCluster.seedDoc('cashTransactions', 'cb_keep_1', {
        id: 'cb_keep_1',
        locationId: BRANCH_B,
        amount: 999,
        category: 'expense',
      });
      // >200 shifts to prove shift reset also paginates past 200
      for (let i = 0; i < 250; i += 1) {
        fsCluster.seedDoc('posShifts', `sha_${String(i).padStart(4, '0')}`, {
          id: `sha_${String(i).padStart(4, '0')}`,
          locationId: BRANCH_A,
          openingFloat: 500,
          cashSales: 100,
          expectedCashAtClose: 600,
        });
      }
      fsCluster.seedDoc('posShifts', 'shb_keep_1', {
        id: 'shb_keep_1',
        locationId: BRANCH_B,
        openingFloat: 400,
        cashSales: 200,
        expectedCashAtClose: 600,
      });

      const res = await post(
        '/api/erp/cash/clear',
        { branchId: BRANCH_A, idempotencyKey: `v17_cash_fs_${count}` },
        'store_manager'
      );

      expect(res.status).toBe(200);
      expect(res.body?.deletedCount).toBe(count);
      expect(res.body?.zeroedShifts).toBe(250);
      expect(res.body?.clearPassCount).toBeGreaterThanOrEqual(Math.ceil(count / 200));

      const remA = fsCluster.getDocs('cashTransactions').filter((d) => d.locationId === BRANCH_A);
      const remB = fsCluster.getDocs('cashTransactions').filter((d) => d.locationId === BRANCH_B);
      expect(remA.length).toBe(0);
      expect(remB.length).toBe(1);
      expect(remB[0].id).toBe('cb_keep_1');

      const shiftsA = fsCluster.getDocs('posShifts').filter((d) => d.locationId === BRANCH_A);
      expect(shiftsA.every((s) => s.expectedCashAtClose === 0 && s.openingFloat === 0)).toBe(true);
      expect(fsCluster.getDoc('posShifts', 'shb_keep_1')?.expectedCashAtClose).toBe(600);

      const audits = fsCluster.getDocs('auditEvents').filter((a) => a.action === 'CASH_LEDGER_CLEARED');
      expect(audits.length).toBe(1);
      expect(audits[0].newValue.deletedCount).toBe(count);
    },
    30000
  );

  it('Firestore /api/erp/suppliers/clear-transactions drains 1205 stx + 605 linked cash rows + 260 suppliers with cursor pagination', async () => {
    const { fsCluster, post } = await createHarness('firestore', { cursorDb: true });

    for (let i = 0; i < 1205; i += 1) {
      fsCluster.seedDoc('supplierTransactions', `sta_${String(i).padStart(5, '0')}`, {
        id: `sta_${String(i).padStart(5, '0')}`,
        locationId: BRANCH_A,
        amount: 25,
      });
    }
    fsCluster.seedDoc('supplierTransactions', 'stb_keep_1', {
      id: 'stb_keep_1',
      locationId: BRANCH_B,
      amount: 777,
    });
    for (let i = 0; i < 605; i += 1) {
      fsCluster.seedDoc('cashTransactions', `csp_${String(i).padStart(5, '0')}`, {
        id: `csp_${String(i).padStart(5, '0')}`,
        locationId: BRANCH_A,
        category: 'supplier_payment',
        amount: 15,
      });
    }
    // Non-supplier cash tx in Branch A must stay untouched
    fsCluster.seedDoc('cashTransactions', 'cexp_keep_1', {
      id: 'cexp_keep_1',
      locationId: BRANCH_A,
      category: 'expense',
      amount: 55,
    });
    for (let i = 0; i < 260; i += 1) {
      fsCluster.seedDoc('suppliers', `supa_${String(i).padStart(4, '0')}`, {
        id: `supa_${String(i).padStart(4, '0')}`,
        name: `Mill A ${i}`,
        locationId: BRANCH_A,
        totalPurchases: 500,
        paidAmount: 200,
        outstandingPayable: 300,
      });
    }
    fsCluster.seedDoc('suppliers', 'supb_keep_1', {
      id: 'supb_keep_1',
      name: 'Mill B',
      locationId: BRANCH_B,
      totalPurchases: 900,
      paidAmount: 100,
      outstandingPayable: 800,
    });

    const res = await post(
      '/api/erp/suppliers/clear-transactions',
      { branchId: BRANCH_A, idempotencyKey: 'v17_sup_fs_1205' },
      'accountant'
    );

    expect(res.status).toBe(200);
    expect(res.body?.deletedStxCount).toBe(1205);
    expect(res.body?.deletedCashCount).toBe(605);
    expect(res.body?.resetSupplierCount).toBe(260);

    expect(fsCluster.getDocs('supplierTransactions').filter((d) => d.locationId === BRANCH_A).length).toBe(0);
    expect(fsCluster.getDoc('supplierTransactions', 'stb_keep_1')?.amount).toBe(777);
    expect(
      fsCluster.getDocs('cashTransactions').filter((d) => d.locationId === BRANCH_A && d.category === 'supplier_payment')
        .length
    ).toBe(0);
    expect(fsCluster.getDoc('cashTransactions', 'cexp_keep_1')?.amount).toBe(55);
    expect(
      fsCluster
        .getDocs('suppliers')
        .filter((d) => d.locationId === BRANCH_A)
        .every((s) => s.outstandingPayable === 0 && s.totalPurchases === 0 && s.paidAmount === 0)
    ).toBe(true);
    expect(fsCluster.getDoc('suppliers', 'supb_keep_1')?.outstandingPayable).toBe(800);
  }, 30000);

  it('super_admin cursor pagination skips unauthorized-like gaps cleanly & catches mid-clear raced-in transactions', async () => {
    let injectedCash = false;
    let injectedSup = false;
    let fsClusterRef: AcidFirestoreCluster;

    const { fsCluster, post } = await createHarness('firestore', {
      cursorDb: true,
      onQuery: (collectionName, callIndex) => {
        // Inject a brand-new Branch A cash tx right after the first cashTransactions drain pass begins
        if (collectionName === 'cashTransactions' && callIndex === 2 && !injectedCash) {
          injectedCash = true;
          fsClusterRef.seedDoc('cashTransactions', 'ca_raced_in_mid_clear', {
            id: 'ca_raced_in_mid_clear',
            locationId: BRANCH_A,
            amount: 420,
            category: 'expense',
          });
        }
        // Inject a brand-new Branch A supplier tx mid-clear
        if (collectionName === 'supplierTransactions' && callIndex === 2 && !injectedSup) {
          injectedSup = true;
          fsClusterRef.seedDoc('supplierTransactions', 'sta_raced_in_mid_clear', {
            id: 'sta_raced_in_mid_clear',
            locationId: BRANCH_A,
            amount: 310,
          });
        }
      },
    });
    fsClusterRef = fsCluster;

    // Seed 250 initial Branch A cash rows (sorted '00000'..'00249') + 250 supplier rows
    for (let i = 0; i < 250; i += 1) {
      fsCluster.seedDoc('cashTransactions', `00_ca_${String(i).padStart(4, '0')}`, {
        id: `00_ca_${String(i).padStart(4, '0')}`,
        locationId: BRANCH_A,
        amount: 5,
        category: 'expense',
      });
      fsCluster.seedDoc('supplierTransactions', `00_st_${String(i).padStart(4, '0')}`, {
        id: `00_st_${String(i).padStart(4, '0')}`,
        locationId: BRANCH_A,
        amount: 7,
      });
    }

    const cRes = await post(
      '/api/erp/cash/clear',
      { branchId: BRANCH_A, idempotencyKey: 'v17_race_cash_01' },
      'store_manager'
    );
    expect(cRes.status).toBe(200);
    expect(injectedCash).toBe(true);
    expect(cRes.body?.deletedCount).toBe(251);
    expect(fsCluster.getDoc('cashTransactions', 'ca_raced_in_mid_clear')).toBeUndefined();
    expect(fsCluster.getDocs('cashTransactions').filter((d) => d.locationId === BRANCH_A).length).toBe(0);

    const sRes = await post(
      '/api/erp/suppliers/clear-transactions',
      { branchId: BRANCH_A, idempotencyKey: 'v17_race_sup_01' },
      'store_manager'
    );
    expect(sRes.status).toBe(200);
    expect(injectedSup).toBe(true);
    expect(sRes.body?.deletedStxCount).toBe(251);
    expect(fsCluster.getDoc('supplierTransactions', 'sta_raced_in_mid_clear')).toBeUndefined();
    expect(fsCluster.getDocs('supplierTransactions').filter((d) => d.locationId === BRANCH_A).length).toBe(0);
  });

  it('enforces mandatory idempotencyKey, replay caching, payload mismatch 409, and concurrent double-click safety (Firestore & MySQL)', async () => {
    for (const provider of ['firestore', 'mysql'] as const) {
      const { fsCluster, sqlCluster, post } = await createHarness(provider);

      if (provider === 'firestore') {
        fsCluster.seedDoc('cashTransactions', 'ic_1', { id: 'ic_1', locationId: BRANCH_A, amount: 100 });
        fsCluster.seedDoc('cashTransactions', 'ic_b', { id: 'ic_b', locationId: BRANCH_B, amount: 200 });
      } else {
        sqlCluster.seedTable('cash_transactions', [
          { id: 'ic_1', locationId: BRANCH_A, amount: 100 },
          { id: 'ic_b', locationId: BRANCH_B, amount: 200 },
        ]);
      }

      // Missing & malformed keys -> 400
      for (const bad of [undefined, '', 'short', 'bad key with spaces!']) {
        const badRes = await post(
          '/api/erp/cash/clear',
          { branchId: BRANCH_A, ...(bad !== undefined ? { idempotencyKey: bad } : {}) },
          'super_admin'
        );
        expect(badRes.status, `${provider} bad key ${String(bad)}`).toBe(400);
        expect(badRes.body?.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
      }

      // Concurrent double-submit with identical idempotencyKey
      const key = `v17_idemp_${provider}_001`;
      const [r1, r2] = await Promise.all([
        post('/api/erp/cash/clear', { branchId: BRANCH_A, idempotencyKey: key }, 'super_admin'),
        post('/api/erp/cash/clear', { branchId: BRANCH_A, idempotencyKey: key }, 'super_admin'),
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect([statuses]).toContainEqual(
        statuses[1] === 409 ? [200, 409] : [200, 200]
      );

      // Replay with same key & same payload -> 200 duplicate: true, original deletedCount=1
      const replay = await post('/api/erp/cash/clear', { branchId: BRANCH_A, idempotencyKey: key }, 'super_admin');
      expect(replay.status).toBe(200);
      expect(replay.body?.status).toBe('duplicate_ignored');
      expect(replay.body?.duplicate).toBe(true);
      expect(replay.body?.deletedCount).toBe(1);

      // Same key with DIFFERENT branchId -> 409 IDEMPOTENCY_PAYLOAD_MISMATCH
      const mismatch = await post('/api/erp/cash/clear', { branchId: BRANCH_B, idempotencyKey: key }, 'super_admin');
      expect(mismatch.status).toBe(409);
      expect(mismatch.body?.code).toBe('IDEMPOTENCY_PAYLOAD_MISMATCH');

      // Branch B record remains intact & ONLY 1 audit event was written
      if (provider === 'firestore') {
        expect(fsCluster.getDoc('cashTransactions', 'ic_b')?.amount).toBe(200);
        expect(fsCluster.getDocs('auditEvents').filter((a) => a.action === 'CASH_LEDGER_CLEARED').length).toBe(1);
      } else {
        expect(sqlCluster.getRows('cash_transactions').map((r) => r.id)).toEqual(['ic_b']);
        expect(sqlCluster.getRows('audit_events').filter((a) => a.action === 'CASH_LEDGER_CLEARED').length).toBe(1);
      }
    }
  });

  it('MySQL parity: clears 501+ cash & 501+ supplier records + linked supplier_payment cash + resets 250 shifts/suppliers', async () => {
    const { sqlCluster, post } = await createHarness('mysql');
    const cashRows = [];
    const shiftRows = [];
    const stxRows = [];
    const supRows = [];
    for (let i = 0; i < 1005; i += 1) {
      cashRows.push({
        id: `mc_${i}`,
        locationId: BRANCH_A,
        amount: 10,
        category: i < 200 ? 'supplier_payment' : 'expense',
      });
    }
    cashRows.push({ id: 'mc_b_keep', locationId: BRANCH_B, amount: 500, category: 'expense' });
    for (let i = 0; i < 250; i += 1) {
      shiftRows.push({
        id: `msh_${i}`,
        locationId: BRANCH_A,
        openingFloat: 300,
        cashSales: 100,
        cashRefunds: 0,
        cashExpenses: 20,
        expectedCashAtClose: 380,
      });
      supRows.push({
        id: `msup_${i}`,
        name: `Sup ${i}`,
        locationId: BRANCH_A,
        totalPurchases: 800,
        paidAmount: 200,
        outstandingPayable: 600,
      });
    }
    supRows.push({
      id: 'msup_b_keep',
      name: 'Sup B',
      locationId: BRANCH_B,
      totalPurchases: 500,
      paidAmount: 0,
      outstandingPayable: 500,
    });
    for (let i = 0; i < 600; i += 1) {
      stxRows.push({ id: `mst_${i}`, locationId: BRANCH_A, amount: 20 });
    }
    stxRows.push({ id: 'mst_b_keep', locationId: BRANCH_B, amount: 900 });

    sqlCluster.seedTable('cash_transactions', cashRows);
    sqlCluster.seedTable('pos_shifts', shiftRows);
    sqlCluster.seedTable('supplier_transactions', stxRows);
    sqlCluster.seedTable('suppliers', supRows);

    const sRes = await post(
      '/api/erp/suppliers/clear-transactions',
      { branchId: BRANCH_A, idempotencyKey: 'v17_mysql_sup_600' },
      'store_manager'
    );
    expect(sRes.status).toBe(200);
    expect(sRes.body?.deletedStxCount).toBe(600);
    expect(sRes.body?.deletedCashCount).toBe(200);
    expect(sRes.body?.resetSupplierCount).toBe(250);
    expect(sqlCluster.getRows('supplier_transactions').map((r) => r.id)).toEqual(['mst_b_keep']);
    expect(
      sqlCluster.getRows('suppliers').filter((s) => s.locationId === BRANCH_A).every((s) => s.outstandingPayable === 0)
    ).toBe(true);
    expect(sqlCluster.getRows('suppliers').find((s) => s.id === 'msup_b_keep')?.outstandingPayable).toBe(500);

    // Remaining Branch A cash = 1005 - 200 = 805
    const cRes = await post(
      '/api/erp/cash/clear',
      { branchId: BRANCH_A, idempotencyKey: 'v17_mysql_cash_805' },
      'store_manager'
    );
    expect(cRes.status).toBe(200);
    expect(cRes.body?.deletedCount).toBe(805);
    expect(cRes.body?.zeroedShifts).toBe(250);
    expect(sqlCluster.getRows('cash_transactions').map((r) => r.id)).toEqual(['mc_b_keep']);
    expect(
      sqlCluster.getRows('pos_shifts').every((s) => s.expectedCashAtClose === 0 && s.openingFloat === 0)
    ).toBe(true);
  });

  it('pricing concurrency: 12 simultaneous clients targeting expectedPricingVersion=0 -> exactly 1 wins, 11 get 409', async () => {
    const { fsCluster, post } = await createHarness('firestore');
    fsCluster.seedDoc('fabrics', 'fab_race_price', {
      id: 'fab_race_price',
      name: 'Velvet Roll',
      locationId: BRANCH_A,
      retailPrice: 2000,
      costPrice: 1000,
      pricingVersion: 0,
    });

    const attempts = Array.from({ length: 12 }, (_, idx) =>
      post(
        '/api/erp/fabrics/pricing',
        {
          fabricId: 'fab_race_price',
          branchId: BRANCH_A,
          updates: { retailPrice: 2100 + idx * 10 },
          reason: `Concurrent repricing ${idx}`,
          expectedPricingVersion: 0,
          idempotencyKey: `v17_price_race_${idx}`,
        },
        'store_manager'
      )
    );

    const results = await Promise.all(attempts);
    const wins = results.filter((r) => r.status === 200);
    const conflicts = results.filter((r) => r.status === 409 && r.body?.code === 'STALE_WRITE_CONFLICT');
    expect(wins.length).toBe(1);
    expect(conflicts.length).toBe(11);
    expect(wins[0].body?.pricingVersion).toBe(1);
    expect(fsCluster.getDoc('fabrics', 'fab_race_price')?.pricingVersion).toBe(1);
  });

  it('static call-graph audit: client clear helpers always send explicit idempotencyKey and avoid getDocs', () => {
    const firebaseSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/firebase.ts'), 'utf8');
    const cashBlock = firebaseSrc.slice(
      firebaseSrc.indexOf('export async function clearAllCashTransactionsFromFirestore'),
      firebaseSrc.indexOf('export async function fetchCustomersFromFirestore')
    );
    expect(cashBlock).toContain('idempotencyKey: key');
    expect(cashBlock).not.toContain('getDocs(');

    const supBlock = firebaseSrc.slice(
      firebaseSrc.indexOf('export async function clearAllSupplierTransactionsFromFirestore'),
      firebaseSrc.indexOf('export async function fetchActivityLogsFromFirestore')
    );
    expect(supBlock).toContain('idempotencyKey: key');
    expect(supBlock).not.toContain('getDocs(');

    const appCtxSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/context/AppContext.tsx'), 'utf8');
    expect(appCtxSrc).toContain('clearAllCashTransactionsFromFirestore(operationalLocationId, idempotencyKey)');
    expect(appCtxSrc).toContain('clearAllSupplierTransactionsFromFirestore(operationalLocationId, idempotencyKey)');
  });
});
