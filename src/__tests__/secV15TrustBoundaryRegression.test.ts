import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { issueSessionTokenForUser } from '../server/erpAuth';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { executeFirestoreOperationalBatch } from '../server/firestoreErpEngine';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { createApiRateLimiter } from '../server/rateLimiter';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';

const SIGNING_SECRET = 'sec_v15_trust_boundary_test_secret_32_bytes_ok';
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
      assignedLocationId: role === 'super_admin' || role === 'accountant' || role === 'auditor' ? 'all' : branchId,
      sessionVersion: 1,
    },
    SIGNING_SECRET
  );
}

async function seedAllRolesFirestore(cluster: AcidFirestoreCluster) {
  for (const role of ALL_11_ROLES) {
    await upsertFirestoreStaffWithCredentials({
      db: cluster.db,
      staffUser: {
        id: `usr_${role}`,
        name: `Test ${role}`,
        username: role,
        role,
        assignedLocationId: role === 'super_admin' || role === 'accountant' || role === 'auditor' ? 'all' : BRANCH_A,
        active: true,
        sessionVersion: 1,
      },
      password: 'Password123!',
    });
  }
}

function seedAllRolesMySql(cluster: AcidSqlCluster) {
  cluster.seedTable(
    'staff_users',
    ALL_11_ROLES.map((role) => ({
      id: `usr_${role}`,
      name: `Test ${role}`,
      username: role,
      role,
      assignedLocationId: role === 'super_admin' || role === 'accountant' || role === 'auditor' ? 'all' : BRANCH_A,
      active: 1,
      sessionVersion: 1,
    }))
  );
  // Seed empty tables required by queries/writes so AcidSqlCluster queries succeed
  for (const t of ['fabrics', 'customers', 'customer_credit_accounts', 'suppliers', 'supplier_invoices', 'supplier_transactions', 'audit_events', 'sync_idempotency_keys']) {
    cluster.seedTable(t, []);
  }
}

async function createHarness(provider: 'firestore' | 'mysql') {
  const fsCluster = new AcidFirestoreCluster();
  const sqlCluster = new AcidSqlCluster();
  if (provider === 'firestore') {
    await seedAllRolesFirestore(fsCluster);
  } else {
    seedAllRolesMySql(sqlCluster);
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
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind server');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const post = async (route: string, role: Role, body: Record<string, any>) => {
    const res = await fetch(`${baseUrl}${route}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${tokenFor(role)}`,
      },
      body: JSON.stringify({ ...body, config: { activeProvider: provider } }),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  return { fsCluster, sqlCluster, post };
}

describe('SEC V15 — Client/Server Trust-Boundary Completion & Dual-Backend Matrix', () => {
  for (const provider of ['firestore', 'mysql'] as const) {
    describe(`[${provider.toUpperCase()}] 11-Role Authoritative Master-Data RBAC Matrix`, () => {
      it('enforces /api/erp/fabrics/save, /pricing, and /delete across all 11 roles', async () => {
        const { fsCluster, sqlCluster, post } = await createHarness(provider);
        const fabricRoles = new Set<Role>(['super_admin', 'branch_admin', 'store_manager', 'inventory_manager']);
        const pricingRoles = new Set<Role>(['super_admin', 'branch_admin', 'store_manager']);

        for (const role of ALL_11_ROLES) {
          const fabId = `fab_${role}`;
          const createRes = await post('/api/erp/fabrics/save', role, {
            branchId: BRANCH_A,
            fabric: {
              id: fabId,
              code: `C-${role}`,
              name: `Silk ${role}`,
              category: 'Silk',
              unit: 'meters',
              locationId: BRANCH_A,
              costPrice: 500,
              retailPrice: 1200,
              wholesalePrice: 950,
              taxRatePercent: 5,
              stockByLocation: { [BRANCH_A]: 10 },
            },
          });
          if (fabricRoles.has(role)) {
            expect(createRes.status, `${provider} create fabric as ${role}`).toBe(200);
            expect(createRes.data.success).toBe(true);
          } else {
            expect(createRes.status, `${provider} create fabric denied for ${role}`).toBe(403);
          }
        }

        // Seed one canonical fabric to test pricing, protected-field rejection, and delete
        const seedFab = {
          id: 'fab_target',
          code: 'TGT-01',
          name: 'Target Merino',
          category: 'Wool',
          unit: 'meters',
          locationId: BRANCH_A,
          costPrice: 800,
          retailPrice: 1500,
          wholesalePrice: 1200,
          taxRatePercent: 5,
          stockByLocation: { [BRANCH_A]: 25 },
        };
        if (provider === 'firestore') {
          fsCluster.seedDoc('fabrics', 'fab_target', seedFab);
        } else {
          sqlCluster.seedTable('fabrics', [...sqlCluster.getRows('fabrics'), seedFab]);
        }

        // Reject protected pricing change via /fabrics/save
        const bypassRes = await post('/api/erp/fabrics/save', 'store_manager', {
          branchId: BRANCH_A,
          fabric: { ...seedFab, retailPrice: 1 },
        });
        expect(bypassRes.status).toBe(400);
        expect(bypassRes.data.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

        // Safe profileOnly update succeeds without mutating pricing or stock
        const profRes = await post('/api/erp/fabrics/save', 'store_manager', {
          branchId: BRANCH_A,
          profileOnly: true,
          fabric: { ...seedFab, name: 'Target Merino Updated', retailPrice: 1, stockByLocation: { [BRANCH_A]: 9999 } },
        });
        expect(profRes.status).toBe(200);
        const storedAfterProf = provider === 'firestore'
          ? fsCluster.getDoc('fabrics', 'fab_target')
          : sqlCluster.getRows('fabrics').find((r: any) => r.id === 'fab_target');
        expect(storedAfterProf?.name).toBe('Target Merino Updated');
        expect(Number(storedAfterProf?.retailPrice)).toBe(1500);

        // /api/erp/fabrics/pricing RBAC across all 11 roles
        for (const role of ALL_11_ROLES) {
          const priceRes = await post('/api/erp/fabrics/pricing', role, {
            fabricId: 'fab_target',
            branchId: BRANCH_A,
            updates: { retailPrice: 1600 },
            reason: `Pricing audit ${role}`,
            idempotencyKey: `fp_${provider}_${role}`,
          });
          if (pricingRoles.has(role)) {
            expect(priceRes.status, `${provider} pricing as ${role}`).toBe(200);
          } else {
            expect(priceRes.status, `${provider} pricing denied for ${role}`).toBe(403);
          }
        }

        // /api/erp/fabrics/delete denied for non-managers, allowed for store_manager
        const delDenied = await post('/api/erp/fabrics/delete', 'cashier', { fabricId: 'fab_target', branchId: BRANCH_A });
        expect(delDenied.status).toBe(403);
        const delOk = await post('/api/erp/fabrics/delete', 'store_manager', { fabricId: 'fab_target', branchId: BRANCH_A });
        expect(delOk.status).toBe(200);
      });

      it('enforces /api/erp/customers/save, /credit/limit, /customers/delete and atomic credit account init', async () => {
        const { fsCluster, sqlCluster, post } = await createHarness(provider);
        const saveRoles = new Set<Role>(['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'wholesale_manager']);
        const limitRoles = new Set<Role>(['super_admin', 'branch_admin', 'store_manager', 'accountant', 'wholesale_manager']);

        for (const role of ALL_11_ROLES) {
          const res = await post('/api/erp/customers/save', role, {
            branchId: BRANCH_A,
            customer: {
              id: `cust_${role}`,
              name: `Customer ${role}`,
              phone: '0771234567',
              locationId: BRANCH_A,
              creditLimit: 50000,
              outstandingBalance: 99999,
            },
          });
          if (saveRoles.has(role)) {
            expect(res.status, `${provider} customer save as ${role}`).toBe(200);
            // Server must ALWAYS zero out outstandingBalance on create
            const storedCust = provider === 'firestore'
              ? fsCluster.getDoc('customers', `cust_${role}`)
              : sqlCluster.getRows('customers').find((r: any) => r.id === `cust_${role}`);
            expect(Number(storedCust?.outstandingBalance)).toBe(0);
            // Credit account must exist automatically
            const storedAcc = provider === 'firestore'
              ? fsCluster.getDoc('customerCreditAccounts', `cust_${role}`)
              : sqlCluster.getRows('customer_credit_accounts').find((r: any) => r.customerId === `cust_${role}`);
            expect(storedAcc).toBeTruthy();
            expect(Number(storedAcc?.outstandingBalance)).toBe(0);
            // Cashier/wholesale_manager cannot self-grant initial creditLimit > 0
            if (!limitRoles.has(role)) {
              expect(Number(storedCust?.creditLimit)).toBe(0);
              expect(Number(storedAcc?.creditLimit)).toBe(0);
            }
          } else {
            expect(res.status, `${provider} customer save denied for ${role}`).toBe(403);
          }
        }

        // /api/erp/credit/limit across all 11 roles
        for (const role of ALL_11_ROLES) {
          const res = await post('/api/erp/credit/limit', role, {
            customerId: 'cust_cashier',
            creditLimit: 25000,
            creditPeriodDays: 45,
            branchId: BRANCH_A,
            reason: `Limit test ${role}`,
          });
          if (limitRoles.has(role)) {
            expect(res.status, `${provider} credit limit as ${role}`).toBe(200);
          } else {
            expect(res.status, `${provider} credit limit denied for ${role}`).toBe(403);
          }
        }

        // Update customer with forged outstandingBalance -> server keeps balance untouched
        const updRes = await post('/api/erp/customers/save', 'store_manager', {
          branchId: BRANCH_A,
          customer: { id: 'cust_cashier', name: 'Renamed Customer', outstandingBalance: 77777 },
        });
        expect(updRes.status).toBe(200);
        const custAfterUpd = provider === 'firestore'
          ? fsCluster.getDoc('customers', 'cust_cashier')
          : sqlCluster.getRows('customers').find((r: any) => r.id === 'cust_cashier');
        expect(custAfterUpd?.name).toBe('Renamed Customer');
        expect(Number(custAfterUpd?.outstandingBalance)).toBe(0);

        // Non-zero balance blocks customer delete
        if (provider === 'firestore') {
          fsCluster.seedDoc('customers', 'cust_debt', { id: 'cust_debt', name: 'Debtor', locationId: BRANCH_A, outstandingBalance: 500 });
          fsCluster.seedDoc('customerCreditAccounts', 'cust_debt', { customerId: 'cust_debt', outstandingBalance: 500 });
        } else {
          sqlCluster.seedTable('customers', [...sqlCluster.getRows('customers'), { id: 'cust_debt', name: 'Debtor', outstandingBalance: 500 }]);
          sqlCluster.seedTable('customer_credit_accounts', [...sqlCluster.getRows('customer_credit_accounts'), { customerId: 'cust_debt', customerName: 'Debtor', outstandingBalance: 500 }]);
        }
        const delDebt = await post('/api/erp/customers/delete', 'super_admin', { customerId: 'cust_debt', branchId: BRANCH_A });
        expect(delDebt.status).toBe(409);

        // Zero balance deletes cleanly for authorized role, forbidden for cashier
        const delCashier = await post('/api/erp/customers/delete', 'cashier', { customerId: 'cust_cashier', branchId: BRANCH_A });
        expect(delCashier.status).toBe(403);
        const delOk = await post('/api/erp/customers/delete', 'store_manager', { customerId: 'cust_cashier', branchId: BRANCH_A });
        expect(delOk.status).toBe(200);
      });

      it('enforces /api/erp/suppliers/save and /delete (with immutable AP balances & cascade unlink)', async () => {
        const { fsCluster, sqlCluster, post } = await createHarness(provider);
        const saveRoles = new Set<Role>(['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant']);
        const delRoles = new Set<Role>(['super_admin', 'branch_admin', 'store_manager', 'accountant']);

        for (const role of ALL_11_ROLES) {
          const res = await post('/api/erp/suppliers/save', role, {
            branchId: BRANCH_A,
            supplier: {
              id: `sup_${role}`,
              name: `Mill ${role}`,
              locationId: BRANCH_A,
              outstandingPayable: 99999,
            },
          });
          if (saveRoles.has(role)) {
            expect(res.status, `${provider} supplier save as ${role}`).toBe(200);
            const stored = provider === 'firestore'
              ? fsCluster.getDoc('suppliers', `sup_${role}`)
              : sqlCluster.getRows('suppliers').find((r: any) => r.id === `sup_${role}`);
            expect(Number(stored?.outstandingPayable)).toBe(0);
          } else {
            expect(res.status, `${provider} supplier save denied for ${role}`).toBe(403);
          }
        }

        if (provider === 'firestore') {
          fsCluster.seedDoc('fabrics', 'fab_linked', { id: 'fab_linked', name: 'Linked Cotton', locationId: BRANCH_A, supplierId: 'sup_store_manager', supplierName: 'Mill store_manager' });
        }

        for (const role of ['cashier', 'staff', 'inventory_manager', 'store_manager'] as Role[]) {
          const res = await post('/api/erp/suppliers/delete', role, {
            supplierId: 'sup_store_manager',
            cascade: true,
            branchId: BRANCH_A,
          });
          if (delRoles.has(role)) {
            expect(res.status, `${provider} supplier delete as ${role}`).toBe(200);
          } else {
            expect(res.status, `${provider} supplier delete denied for ${role}`).toBe(403);
          }
        }

        if (provider === 'firestore') {
          expect(fsCluster.getDoc('fabrics', 'fab_linked')?.supplierId).toBe('');
        }
      });

      it('paginates > 200 records cleanly for fabrics, customers (+creditAccounts), and suppliers', async () => {
        const { fsCluster, sqlCluster, post } = await createHarness(provider);
        const fabs: any[] = [];
        const custs: any[] = [];
        const accs: any[] = [];
        const sups: any[] = [];
        for (let i = 0; i < 245; i += 1) {
          const pad = String(i).padStart(3, '0');
          const fab = { id: `fab_p_${pad}`, code: `FP-${pad}`, name: `Fabric ${pad}`, locationId: BRANCH_A, costPrice: 100, retailPrice: 200, stockByLocation: { [BRANCH_A]: 5 } };
          const cust = { id: `cust_p_${pad}`, name: `Customer ${pad}`, phone: `077000${pad}`, locationId: BRANCH_A, creditLimit: 1000, outstandingBalance: 0 };
          const acc = { customerId: `cust_p_${pad}`, customerName: `Customer ${pad}`, creditLimit: 1000, outstandingBalance: 0, isBlocked: 0 };
          const sup = { id: `sup_p_${pad}`, name: `Supplier ${pad}`, locationId: BRANCH_A, outstandingPayable: 0 };
          if (provider === 'firestore') {
            fsCluster.seedDoc('fabrics', fab.id, fab);
            fsCluster.seedDoc('customers', cust.id, cust);
            fsCluster.seedDoc('customerCreditAccounts', acc.customerId, acc);
            fsCluster.seedDoc('suppliers', sup.id, sup);
          } else {
            fabs.push(fab);
            custs.push(cust);
            accs.push(acc);
            sups.push(sup);
          }
        }
        if (provider === 'mysql') {
          sqlCluster.seedTable('fabrics', fabs);
          sqlCluster.seedTable('customers', custs);
          sqlCluster.seedTable('customer_credit_accounts', accs);
          sqlCluster.seedTable('suppliers', sups);
        }

        const fabP1 = await post('/api/erp/query/fabrics', 'super_admin', { limit: 200, offset: 0 });
        const fabP2 = await post('/api/erp/query/fabrics', 'super_admin', { limit: 200, offset: 200 });
        expect(fabP1.data.rows.length).toBe(200);
        expect(fabP1.data.hasMore).toBe(true);
        expect(fabP2.data.rows.length).toBe(45);
        expect(fabP2.data.hasMore).toBe(false);

        const custP1 = await post('/api/erp/query/customers', 'super_admin', { limit: 200, offset: 0 });
        const custP2 = await post('/api/erp/query/customers', 'super_admin', { limit: 200, offset: 200 });
        expect(custP1.data.rows.length).toBe(200);
        expect(custP1.data.creditAccounts.length).toBe(200);
        expect(custP1.data.hasMore).toBe(true);
        expect(custP2.data.rows.length).toBe(45);
        expect(custP2.data.creditAccounts.length).toBe(45);
        expect(custP2.data.hasMore).toBe(false);

        const supP1 = await post('/api/erp/query/suppliers', 'super_admin', { limit: 200, offset: 0 });
        const supP2 = await post('/api/erp/query/suppliers', 'super_admin', { limit: 200, offset: 200 });
        expect(supP1.data.suppliers.length).toBe(200);
        expect(supP1.data.suppliersHasMore).toBe(true);
        expect(supP2.data.suppliers.length).toBe(45);
        expect(supP2.data.suppliersHasMore).toBe(false);
      });
    });
  }

  it('hardens executeFirestoreOperationalBatch against unauthorized pricingRules, bankAccounts, customerCreditAccounts, and new fabric protected fields', async () => {
    const cluster = new AcidFirestoreCluster();
    const cashier = { staffId: 'u_c', username: 'c', name: 'C', role: 'cashier' as const, assignedLocationId: BRANCH_A, sessionVersion: 1, iat: 0, exp: 9999999999 };
    const manager = { staffId: 'u_m', username: 'm', name: 'M', role: 'store_manager' as const, assignedLocationId: BRANCH_A, sessionVersion: 1, iat: 0, exp: 9999999999 };

    await expect(
      executeFirestoreOperationalBatch({
        db: cluster.db,
        session: cashier,
        operations: [{ op: 'set', collection: 'pricingRules', docId: 'pr_1', data: { name: 'Hack' } }],
      })
    ).rejects.toThrow(/RBAC_FORBIDDEN/);

    await expect(
      executeFirestoreOperationalBatch({
        db: cluster.db,
        session: cashier,
        operations: [{ op: 'set', collection: 'bankAccounts', docId: 'bank_1', data: { balance: 99999 } }],
      })
    ).rejects.toThrow(/FORBIDDEN_COLLECTION|RBAC_FORBIDDEN/);

    await expect(
      executeFirestoreOperationalBatch({
        db: cluster.db,
        session: cashier,
        operations: [{ op: 'set', collection: 'customerCreditAccounts', docId: 'cust_1', data: { creditLimit: 99999 } }],
      })
    ).rejects.toThrow(/RBAC_FORBIDDEN/);

    for (const field of ['barcode', 'purchasePrice', 'supplierName', 'landedCost', 'vendorCode']) {
      await expect(
        executeFirestoreOperationalBatch({
          db: cluster.db,
          session: manager,
          operations: [{ op: 'set', collection: 'fabrics', docId: 'fab_1', data: { locationId: BRANCH_A, [field]: 'x' } }],
        })
      ).rejects.toThrow(/MUTATION_VIA_ATOMIC_ERP_ONLY/);
    }
    await expect(
      executeFirestoreOperationalBatch({
        db: cluster.db,
        session: manager,
        operations: [{ op: 'set', collection: 'fabrics', docId: 'fab_1', data: { locationId: BRANCH_B } }],
      })
    ).rejects.toThrow(/BRANCH_SCOPE_DENIED/);

    // Manager CAN write pricingRules via server operational batch
    const ok = await executeFirestoreOperationalBatch({
      db: cluster.db,
      session: manager,
      operations: [{ op: 'set', collection: 'pricingRules', docId: 'pr_ok', data: { name: 'Eid Promo', active: true } }],
    });
    expect(ok.appliedCount).toBe(1);
    expect(cluster.getDoc('pricingRules', 'pr_ok')?.name).toBe('Eid Promo');
  });

  it('keeps zero direct client collection/doc accesses on locked collections in firebase.ts and erpPersistence.ts', () => {
    const firebaseSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/firebase.ts'), 'utf8');
    const erpPersistSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/erpPersistence.ts'), 'utf8');

    const forbiddenDirectPattern = /(collection|doc)\(db,\s*(FABRICS|CUSTOMERS|CUSTOMER_CREDIT_ACCOUNTS|SUPPLIERS|BANK_ACCOUNTS|JOURNAL|STOCK_BALANCES|STOCK_MOVEMENTS|PRICING_RULES|AUDIT_EVENTS)_COLLECTION/;
    expect(firebaseSrc).not.toMatch(forbiddenDirectPattern);
    expect(firebaseSrc).not.toContain("fetch('/api/erp/query/fabrics'");
    expect(firebaseSrc).not.toContain("fetch('/api/erp/query/customers'");
    expect(erpPersistSrc).toContain("'/api/erp/query/ledger'");
    expect(erpPersistSrc).toContain("'/api/erp/query/stock'");
    expect(erpPersistSrc).toContain("'pricingRules'");
  });

  it('fails closed (HTTP 503) in createApiRateLimiter when requireSharedStoreInProd=true and REDIS_URL is missing', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevReqRedis = process.env.RATE_LIMIT_REQUIRE_REDIS;
    const prevRedisUrl = process.env.REDIS_URL;
    process.env.NODE_ENV = 'production';
    process.env.RATE_LIMIT_REQUIRE_REDIS = 'true';
    delete process.env.REDIS_URL;
    try {
      const limiter = createApiRateLimiter({
        windowMs: 60_000,
        maxRequests: 10,
        requireSharedStoreInProd: true,
      });
      const app = express();
      app.get('/ping', limiter, (_req, res) => res.json({ ok: true }));
      const server = http.createServer(app);
      activeServers.push(server);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const addr = server.address() as { port: number };
      const res = await fetch(`http://127.0.0.1:${addr.port}/ping`);
      const body = await res.json();
      expect(res.status).toBe(503);
      expect(body.code).toBe('RATE_LIMIT_SHARED_STORE_REQUIRED');
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevReqRedis === undefined) delete process.env.RATE_LIMIT_REQUIRE_REDIS;
      else process.env.RATE_LIMIT_REQUIRE_REDIS = prevReqRedis;
      if (prevRedisUrl === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = prevRedisUrl;
    }
  });
});
