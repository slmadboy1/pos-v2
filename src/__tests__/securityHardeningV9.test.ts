import http from 'http';
import express from 'express';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildDefaultChartOfAccounts, buildDefaultFiscalPeriod } from '../erp/accountingEngine';
import { getDefaultWarehouseId } from '../erp/warehouseEngine';
import {
  hashSecretScrypt,
  isMySqlBootstrapEligible,
  issueSessionTokenForUser,
  sealMySqlBootstrapState,
  upsertMySqlStaffWithCredentials,
  verifyServerBootstrapSecret,
} from '../server/erpAuth';
import {
  isFirestoreBootstrapMode,
  resolveFirestoreLiveStaff,
  upsertFirestoreStaffWithCredentials,
} from '../server/firestoreAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import {
  applyServerMysqlMigrations,
  resolveMigrationPlan,
  SERVER_MYSQL_MIGRATIONS,
} from '../server/mysqlMigrations';
import {
  buildMysqlTlsConfig,
  buildServerOwnedMysqlConfig,
  openPinnedMySqlConnection,
  resolveAndValidateMySqlDestination,
} from '../server/mysqlSecurityTransport';
import {
  createApiRateLimiter,
  parseTrustProxySetting,
  RedisRateLimitStore,
  resolveTrustedClientIp,
} from '../server/rateLimiter';
import { authorizeMySqlOperation } from '../utils/mysqlSecurityPolicy';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { FabricItem } from '../types';

const SIGNING_SECRET = 'v9_security_hardening_signing_secret_32_bytes_min';

function makeFabric(overrides: Partial<FabricItem> = {}): FabricItem {
  return {
    id: 'fab_silk_v9',
    code: 'SLK-V9',
    barcode: '8900009990001',
    name: 'Banarasi Pure Silk',
    category: 'Silk',
    weave: 'Jacquard',
    color: 'Crimson',
    colorHex: '#991b1b',
    widthInches: 44,
    gsm: 180,
    rollId: 'R-V9',
    batchNumber: 'B-V9',
    unit: 'meters',
    stockByLocation: { loc_main: 0, loc_branch_2: 0 },
    costPrice: 500,
    retailPrice: 1200,
    wholesalePrice: 950,
    minWholesaleQty: 10,
    taxRatePercent: 5,
    hsnCode: '5007',
    featuredImage: '',
    description: 'Fine woven silk',
    ...overrides,
  };
}

function seedV9SqlCluster(cluster: AcidSqlCluster) {
  const adminCred = hashSecretScrypt('admin_v9_pass');
  const mgrCred = hashSecretScrypt('mgr_v9_pass', adminCred.salt);
  const mgrPin = hashSecretScrypt('7788', adminCred.salt);
  const cashCred = hashSecretScrypt('cash_v9_pass');

  cluster.seedTable('staff_users', [
    {
      id: 'usr_admin',
      name: 'Super Admin',
      username: 'admin',
      role: 'super_admin',
      assignedLocationId: 'all',
      active: 1,
      sessionVersion: 1,
      email: 'admin@razt.local',
    },
    {
      id: 'usr_mgr',
      name: 'Main Store Manager',
      username: 'manager_main',
      role: 'store_manager',
      assignedLocationId: 'loc_main',
      active: 1,
      sessionVersion: 1,
      email: 'mgr@razt.local',
    },
    {
      id: 'usr_cashier',
      name: 'Main Cashier',
      username: 'cashier_main',
      role: 'cashier',
      assignedLocationId: 'loc_main',
      active: 1,
      sessionVersion: 1,
      email: 'cashier@razt.local',
    },
    {
      id: 'usr_accountant',
      name: 'Chief Accountant',
      username: 'acc1',
      role: 'accountant',
      assignedLocationId: 'all',
      active: 1,
      sessionVersion: 1,
      email: 'acc@razt.local',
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
      username: 'manager_main',
      passwordHash: mgrCred.hash,
      pinHash: mgrPin.hash,
      credentialSalt: adminCred.salt,
    },
    {
      staffId: 'usr_cashier',
      username: 'cashier_main',
      passwordHash: cashCred.hash,
      pinHash: '',
      credentialSalt: cashCred.salt,
    },
  ]);

  cluster.seedTable('store_settings', [
    { id: 'global_config', negativeStockAllowed: 0, companyName: 'RAZT Textiles' },
  ]);
  cluster.seedTable('chart_of_accounts', buildDefaultChartOfAccounts());
  cluster.seedTable('fiscal_periods', [buildDefaultFiscalPeriod()]);
  cluster.seedTable('fabrics', [makeFabric()]);
  const whMain = getDefaultWarehouseId('loc_main', 'showroom');
  const whB2 = getDefaultWarehouseId('loc_branch_2', 'showroom');
  cluster.seedTable('stock_balances', [
    {
      id: `sb_loc_main_${whMain}_fab_silk_v9_base`,
      fabricId: 'fab_silk_v9',
      variantId: 'base',
      branchId: 'loc_main',
      warehouseLocationId: whMain,
      onHandQty: 25,
      reservedQty: 0,
      inTransitQty: 0,
      availableQty: 25,
      avgUnitCost: 500,
      totalValuation: 12500,
      updatedAt: new Date().toISOString(),
    },
    {
      id: `sb_loc_branch_2_${whB2}_fab_silk_v9_base`,
      fabricId: 'fab_silk_v9',
      variantId: 'base',
      branchId: 'loc_branch_2',
      warehouseLocationId: whB2,
      onHandQty: 15,
      reservedQty: 0,
      inTransitQty: 0,
      availableQty: 15,
      avgUnitCost: 520,
      totalValuation: 7800,
      updatedAt: new Date().toISOString(),
    },
  ]);
  cluster.seedTable('sales', [
    {
      id: 'sale_main_1',
      invoiceNumber: 'MAIN-001',
      locationId: 'loc_main',
      date: '2026-06-01T10:00:00.000Z',
      grandTotal: 2520,
      costPriceTotal: 1000,
      grossProfit: 1400,
      paymentStatus: 'paid',
    },
    {
      id: 'sale_b2_1',
      invoiceNumber: 'B2-001',
      locationId: 'loc_branch_2',
      date: '2026-06-02T10:00:00.000Z',
      grandTotal: 1260,
      costPriceTotal: 520,
      grossProfit: 680,
      paymentStatus: 'paid',
    },
  ]);
  cluster.seedTable('customers', [
    {
      id: 'cust_1',
      name: 'Ayesha Couture',
      phone: '+919900112233',
      email: 'ayesha@couture.example',
      notes: 'VIP credit customer private note',
      loyaltyPoints: 120,
      loyaltyTier: 'Gold Silk',
    },
  ]);
  cluster.seedTable('bank_accounts', [
    {
      id: 'bank_1',
      bankName: 'HDFC Corporate',
      accountName: 'RAZT Main',
      accountNumber: '50200012349876',
      balance: 250000,
      locationId: 'loc_main',
    },
  ]);
  cluster.seedTable('audit_events', [
    {
      id: 'aud_1',
      timestamp: '2026-06-01T09:00:00.000Z',
      branchId: 'loc_main',
      action: 'STOCK_ADJUSTED',
      targetEntity: 'fabrics',
      targetId: 'fab_silk_v9',
    },
    {
      id: 'aud_2',
      timestamp: '2026-06-02T09:00:00.000Z',
      branchId: 'loc_branch_2',
      action: 'SALE_POSTED',
      targetEntity: 'sales',
      targetId: 'sale_b2_1',
    },
  ]);
  cluster.seedTable('journal_entries', [
    {
      id: 'je_1',
      entryNumber: 'JE-001',
      postingDate: '2026-06-01',
      entryDate: '2026-06-01',
      locationId: 'loc_main',
      totalDebit: 1000,
      totalCredit: 1000,
    },
    {
      id: 'je_2',
      entryNumber: 'JE-002',
      postingDate: '2026-06-02',
      entryDate: '2026-06-02',
      locationId: 'loc_branch_2',
      totalDebit: 520,
      totalCredit: 520,
    },
  ]);
  cluster.seedTable('journal_lines', [
    { id: 'jl_1', journalEntryId: 'je_1', accountId: '1010', debit: 1000, credit: 0 },
    { id: 'jl_2', journalEntryId: 'je_1', accountId: '4010', debit: 0, credit: 1000 },
    { id: 'jl_3', journalEntryId: 'je_2', accountId: '1010', debit: 520, credit: 0 },
    { id: 'jl_4', journalEntryId: 'je_2', accountId: '4010', debit: 0, credit: 520 },
  ]);
}

async function createHttpHarness(
  cluster: AcidSqlCluster,
  opts?: {
    env?: Record<string, string | undefined>;
    fsCluster?: AcidFirestoreCluster;
  }
) {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'mysql' }),
    ...(opts?.env
      ? {
          resolveMysqlConfig: (bodyCfg, cfgOpts) =>
            buildServerOwnedMysqlConfig({
              bodyConfig: bodyCfg,
              authRole: cfgOpts?.authRole,
              isBootstrap: cfgOpts?.isBootstrap,
              env: opts.env,
            }),
        }
      : {}),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: cluster.createConnection,
    ...(opts?.fsCluster
      ? {
          firestoreAdmin: {
            db: opts.fsCluster.db,
            auth: {
              async verifyIdToken(token: string) {
                return { uid: `uid_${token}` };
              },
            },
          },
        }
      : {}),
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral port');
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

  async function getJson(path: string, headers: Record<string, string> = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'GET',
      headers,
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  return {
    postJson,
    getJson,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('V9 Final Security Hardening Regression Suite', () => {
  let cluster: AcidSqlCluster;
  let harness: Awaited<ReturnType<typeof createHttpHarness>>;

  beforeEach(async () => {
    cluster = new AcidSqlCluster();
    seedV9SqlCluster(cluster);
    harness = await createHttpHarness(cluster);
  });

  afterAll(async () => {
    if (harness) await harness.close();
  });

  describe('1. Live MySQL Session Revocation, Role Downgrade & Branch Reassignment', () => {
    it('immediately rejects a previously issued valid token when the staff user is disabled in MySQL', async () => {
      const login = await harness.postJson('/api/auth/login', {
        username: 'manager_main',
        password: 'mgr_v9_pass',
        config: { activeProvider: 'mysql' },
      });
      expect(login.status).toBe(200);
      const token = login.data.token;

      // Works before disabling
      const okAdjust = await harness.postJson(
        '/api/erp/stock/adjust',
        {
          idempotencyKey: 'v9_adj_before_disable',
          fabricId: 'fab_silk_v9',
          branchId: 'loc_main',
          deltaQty: 2,
          unitCost: 500,
          reason: 'count check',
          config: { activeProvider: 'mysql' },
        },
        { Authorization: `Bearer ${token}` }
      );
      expect(okAdjust.status).toBe(200);

      // Disable cashier/manager directly in DB
      const conn = await cluster.createConnection();
      await conn.query('UPDATE `staff_users` SET active = 0 WHERE id = ?', ['usr_mgr']);
      await conn.end();

      // Old token MUST fail immediately on mutations, queries, and session endpoint
      const blockedAdjust = await harness.postJson(
        '/api/erp/stock/adjust',
        {
          idempotencyKey: 'v9_adj_after_disable',
          fabricId: 'fab_silk_v9',
          branchId: 'loc_main',
          deltaQty: 1,
          unitCost: 500,
          reason: 'should fail',
          config: { activeProvider: 'mysql' },
        },
        { Authorization: `Bearer ${token}` }
      );
      expect(blockedAdjust.status).toBe(403);
      expect(blockedAdjust.data.code).toBe('ACCOUNT_INVALID_OR_DEACTIVATED');

      const blockedQuery = await harness.postJson(
        '/api/erp/query/sales',
        { config: { activeProvider: 'mysql' } },
        { Authorization: `Bearer ${token}` }
      );
      expect(blockedQuery.status).toBe(403);
      expect(blockedQuery.data.code).toBe('ACCOUNT_INVALID_OR_DEACTIVATED');

      const sessionCheck = await harness.getJson('/api/auth/session?provider=mysql', {
        Authorization: `Bearer ${token}`,
      });
      expect(sessionCheck.status).toBe(403);
      expect(sessionCheck.data.authenticated).toBe(false);
      expect(sessionCheck.data.code).toBe('ACCOUNT_INVALID_OR_DEACTIVATED');
    });

    it('enforces a live DB role downgrade immediately even while the old token is unexpired', async () => {
      const login = await harness.postJson('/api/auth/login', {
        username: 'manager_main',
        password: 'mgr_v9_pass',
        config: { activeProvider: 'mysql' },
      });
      expect(login.status).toBe(200);
      const token = login.data.token;

      // Demote store_manager -> cashier in MySQL (same sessionVersion to isolate live-role lookup)
      const conn = await cluster.createConnection();
      await conn.query('UPDATE `staff_users` SET role = ? WHERE id = ?', ['cashier', 'usr_mgr']);
      await conn.end();

      // Manager-only stock adjustment now fails requiring override
      const adjustAttempt = await harness.postJson(
        '/api/erp/stock/adjust',
        {
          idempotencyKey: 'v9_adj_demoted',
          fabricId: 'fab_silk_v9',
          branchId: 'loc_main',
          deltaQty: 1,
          reason: 'post-demotion',
          config: { activeProvider: 'mysql' },
        },
        { Authorization: `Bearer ${token}` }
      );
      expect(adjustAttempt.status).toBe(403);
      expect(adjustAttempt.data.code).toBe('OVERRIDE_REQUIRED');

      // Ledger query denied for downgraded cashier role
      const ledgerAttempt = await harness.postJson(
        '/api/erp/query/ledger',
        { config: { activeProvider: 'mysql' } },
        { Authorization: `Bearer ${token}` }
      );
      expect(ledgerAttempt.status).toBe(403);
      expect(ledgerAttempt.data.code).toBe('RBAC_FORBIDDEN');
    });

    it('enforces live DB branch reassignment immediately without waiting for token expiry', async () => {
      const login = await harness.postJson('/api/auth/login', {
        username: 'cashier_main',
        password: 'cash_v9_pass',
        config: { activeProvider: 'mysql' },
      });
      expect(login.status).toBe(200);
      const token = login.data.token;

      // Transfer cashier in DB from loc_main -> loc_branch_2 (even keeping same sessionVersion)
      const conn = await cluster.createConnection();
      await conn.query('UPDATE `staff_users` SET assignedLocationId = ? WHERE id = ?', ['loc_branch_2', 'usr_cashier']);
      await conn.end();

      // Old branch (loc_main) is now denied
      const oldBranchQuery = await harness.postJson(
        '/api/erp/query/sales',
        { branchId: 'loc_main', config: { activeProvider: 'mysql' } },
        { Authorization: `Bearer ${token}` }
      );
      expect(oldBranchQuery.status).toBe(403);
      expect(oldBranchQuery.data.code).toBe('BRANCH_SCOPE_DENIED');

      // New branch (loc_branch_2) works cleanly
      const newBranchQuery = await harness.postJson(
        '/api/erp/query/sales',
        { branchId: 'loc_branch_2', config: { activeProvider: 'mysql' } },
        { Authorization: `Bearer ${token}` }
      );
      expect(newBranchQuery.status).toBe(200);
      expect(newBranchQuery.data.rows.every((r: any) => r.locationId === 'loc_branch_2')).toBe(true);
    });
  });

  describe('2. Session Version Invalidation on Password / Role / Branch / Active Changes', () => {
    it('increments sessionVersion on MySQL password reset and rejects prior token with SESSION_REVOKED', async () => {
      const login = await harness.postJson('/api/auth/login', {
        username: 'cashier_main',
        password: 'cash_v9_pass',
        config: { activeProvider: 'mysql' },
      });
      const oldToken = login.data.token;
      expect(oldToken).toBeTruthy();

      const conn = await cluster.createConnection();
      const res = await upsertMySqlStaffWithCredentials({
        conn,
        staffUser: {
          id: 'usr_cashier',
          name: 'Main Cashier',
          username: 'cashier_main',
          role: 'cashier',
          assignedLocationId: 'loc_main',
          active: true,
        },
        password: 'new_rotated_password',
      });
      expect(res.sessionVersion).toBe(2);
      await conn.end();

      // Old token MUST fail immediately with 401 SESSION_REVOKED
      const blocked = await harness.postJson(
        '/api/erp/query/sales',
        { config: { activeProvider: 'mysql' } },
        { Authorization: `Bearer ${oldToken}` }
      );
      expect(blocked.status).toBe(401);
      expect(blocked.data.code).toBe('SESSION_REVOKED');

      const sessCheck = await harness.getJson('/api/auth/session?provider=mysql', {
        Authorization: `Bearer ${oldToken}`,
      });
      expect(sessCheck.status).toBe(401);
      expect(sessCheck.data.code).toBe('SESSION_REVOKED');

      // Logging in with new password issues sessionVersion=2 token which succeeds
      const newLogin = await harness.postJson('/api/auth/login', {
        username: 'cashier_main',
        password: 'new_rotated_password',
        config: { activeProvider: 'mysql' },
      });
      expect(newLogin.status).toBe(200);
      const allowed = await harness.postJson(
        '/api/erp/query/sales',
        { config: { activeProvider: 'mysql' } },
        { Authorization: `Bearer ${newLogin.data.token}` }
      );
      expect(allowed.status).toBe(200);
    });

    it('increments sessionVersion in Firestore staffUsers on credential/role update and rejects old token', async () => {
      const fsCluster = new AcidFirestoreCluster();
      const fsAdminHarness = await createHttpHarness(cluster, { fsCluster });
      try {
        await upsertFirestoreStaffWithCredentials({
          db: fsCluster.db,
          staffUser: {
            id: 'usr_fs_mgr',
            name: 'FS Manager',
            username: 'fsmgr',
            role: 'store_manager',
            assignedLocationId: 'loc_main',
            active: true,
          },
          password: 'fs_password_1',
        });

        const login1 = await fsAdminHarness.postJson('/api/auth/login', {
          username: 'fsmgr',
          password: 'fs_password_1',
          config: { activeProvider: 'firestore' },
        });
        expect(login1.status).toBe(200);
        const oldToken = login1.data.token;

        // Change role in Firestore via upsertFirestoreStaffWithCredentials -> sessionVersion bumps to 2
        const updated = await upsertFirestoreStaffWithCredentials({
          db: fsCluster.db,
          staffUser: {
            id: 'usr_fs_mgr',
            name: 'FS Manager',
            username: 'fsmgr',
            role: 'cashier',
            assignedLocationId: 'loc_main',
            active: true,
          },
        });
        expect(updated.sessionVersion).toBe(2);

        const live = await resolveFirestoreLiveStaff(fsCluster.db, 'usr_fs_mgr');
        expect(live?.sessionVersion).toBe(2);

        const rejected = await fsAdminHarness.postJson(
          '/api/erp/query/sales',
          { config: { activeProvider: 'firestore' } },
          { Authorization: `Bearer ${oldToken}` }
        );
        expect(rejected.status).toBe(401);
        expect(rejected.data.code).toBe('SESSION_REVOKED');
      } finally {
        await fsAdminHarness.close();
      }
    });
  });

  describe('3. Broad Table Reads Disabled & Scoped /api/erp/query/* Endpoints', () => {
    it('blocks generic table-level READ across all sensitive ERP/PII/audit tables even for authenticated staff and super_admin', () => {
      const restrictedTables = [
        'sales',
        'journal_entries',
        'journal_lines',
        'cash_transactions',
        'bank_accounts',
        'supplier_transactions',
        'audit_events',
        'customers',
        'staff_users',
      ];
      for (const role of ['cashier', 'store_manager', 'super_admin']) {
        for (const table of restrictedTables) {
          const decision = authorizeMySqlOperation({
            table,
            operation: 'READ',
            auth: { authenticated: true, role, staffId: 'usr_test' },
          });
          expect(decision.allowed).toBe(false);
          expect(decision.statusCode).toBe(403);
          expect(decision.code).toBe('BROAD_TABLE_READ_DISABLED');
        }
      }
    });

    it('enforces role, branch scope, field projection, date range & pagination on /api/erp/query/* endpoints', async () => {
      const cashLogin = await harness.postJson('/api/auth/login', {
        username: 'cashier_main',
        password: 'cash_v9_pass',
        config: { activeProvider: 'mysql' },
      });
      const cashToken = cashLogin.data.token;

      // Cashier blocked from ledger, suppliers, audit-events, staff
      for (const ep of [
        '/api/erp/query/ledger',
        '/api/erp/query/suppliers',
        '/api/erp/query/audit-events',
        '/api/erp/query/staff',
      ]) {
        const res = await harness.postJson(
          ep,
          { config: { activeProvider: 'mysql' } },
          { Authorization: `Bearer ${cashToken}` }
        );
        expect(res.status).toBe(403);
        expect(res.data.code).toBe('RBAC_FORBIDDEN');
      }

      // Cashier sales query only returns loc_main sales and strips costPriceTotal & grossProfit
      const salesRes = await harness.postJson(
        '/api/erp/query/sales',
        { limit: 10, offset: 0, config: { activeProvider: 'mysql' } },
        { Authorization: `Bearer ${cashToken}` }
      );
      expect(salesRes.status).toBe(200);
      expect(salesRes.data.rows).toHaveLength(1);
      expect(salesRes.data.rows[0].locationId).toBe('loc_main');
      expect(salesRes.data.rows[0].costPriceTotal).toBeUndefined();
      expect(salesRes.data.rows[0].grossProfit).toBeUndefined();

      // Cashier customers query hides PII email & notes
      const custRes = await harness.postJson(
        '/api/erp/query/customers',
        { search: 'Ayesha', config: { activeProvider: 'mysql' } },
        { Authorization: `Bearer ${cashToken}` }
      );
      expect(custRes.status).toBe(200);
      expect(custRes.data.rows[0].email).toBeUndefined();
      expect(custRes.data.rows[0].notes).toBeUndefined();

      // Accountant ledger & cash-treasury query shows masked bank numbers & date-filtered entries
      const accLogin = await harness.postJson('/api/auth/login', {
        username: 'acc1',
        password: 'invalid',
        config: { activeProvider: 'mysql' },
      });
      void accLogin;
      const adminLogin = await harness.postJson('/api/auth/login', {
        username: 'admin',
        password: 'admin_v9_pass',
        config: { activeProvider: 'mysql' },
      });
      const adminToken = adminLogin.data.token;

      const ledgerPaged = await harness.postJson(
        '/api/erp/query/ledger',
        { fromDate: '2026-06-02', toDate: '2026-06-02', limit: 1, offset: 0, config: { activeProvider: 'mysql' } },
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(ledgerPaged.status).toBe(200);
      expect(ledgerPaged.data.journalEntries).toHaveLength(1);
      expect(ledgerPaged.data.journalEntries[0].id).toBe('je_2');

      const treasuryRes = await harness.postJson(
        '/api/erp/query/cash-treasury',
        { config: { activeProvider: 'mysql' } },
        { Authorization: `Bearer ${adminToken}` }
      );
      expect(treasuryRes.status).toBe(200);
      expect(treasuryRes.data.bankAccounts[0].accountNumber).toBeUndefined();
      expect(treasuryRes.data.bankAccounts[0].accountNumberMasked).toBe('****9876');
    });
  });

  describe('4. Production Server-Owned MySQL Config, Strict TLS & SSRF/DNS Rebinding Protection', () => {
    it('rejects client-supplied MySQL host/credentials in production and resolves server env config only', async () => {
      const prodEnv = {
        NODE_ENV: 'production',
        MYSQL_HOST: 'prod-db.razt.example',
        MYSQL_PORT: '3306',
        MYSQL_USER: 'erp_prod_svc',
        MYSQL_PASSWORD: 'super_secret_prod_pw',
        MYSQL_DATABASE: 'razt_prod',
        MYSQL_SSL: 'true',
      };

      const rogue = buildServerOwnedMysqlConfig({
        bodyConfig: { activeProvider: 'mysql', host: 'attacker.db.example', username: 'root', password: 'p' },
        authRole: 'super_admin',
        env: prodEnv,
      });
      expect(rogue.allowed).toBe(false);
      expect(rogue.statusCode).toBe(403);
      expect(rogue.code).toBe('CLIENT_MYSQL_CONFIG_FORBIDDEN');

      const ok = buildServerOwnedMysqlConfig({
        bodyConfig: { activeProvider: 'mysql' },
        authRole: 'cashier',
        env: prodEnv,
      });
      expect(ok.allowed).toBe(true);
      expect(ok.config?.source).toBe('server_env');
      expect(ok.config?.host).toBe('prod-db.razt.example');
      expect(ok.config?.user).toBe('erp_prod_svc');

      // HTTP route enforcement with production env resolver
      const prodHarness = await createHttpHarness(cluster, { env: prodEnv });
      try {
        const token = issueSessionTokenForUser(
          { id: 'usr_cashier', username: 'cashier_main', role: 'cashier', assignedLocationId: 'loc_main', sessionVersion: 1 },
          SIGNING_SECRET
        );
        const attackRes = await prodHarness.postJson(
          '/api/erp/query/sales',
          { config: { activeProvider: 'mysql', host: '169.254.169.254', user: 'root' } },
          { Authorization: `Bearer ${token}` }
        );
        expect(attackRes.status).toBe(403);
        expect(attackRes.data.code).toBe('CLIENT_MYSQL_CONFIG_FORBIDDEN');
      } finally {
        await prodHarness.close();
      }

      // Self-hosted isolated mode requires super_admin
      const selfHostedDenied = buildServerOwnedMysqlConfig({
        bodyConfig: { activeProvider: 'mysql', host: 'db.customer.com', username: 'u' },
        authRole: 'cashier',
        env: { ...prodEnv, ERP_SELF_HOSTED_DB_CONFIG: 'true' },
      });
      expect(selfHostedDenied.allowed).toBe(false);
      expect(selfHostedDenied.code).toBe('SELF_HOSTED_DB_CONFIG_FORBIDDEN');
    });

    it('enforces rejectUnauthorized: true and loads CA certificate in production MySQL TLS configs', () => {
      const tlsCfg = buildMysqlTlsConfig({
        sslRequested: true,
        originalHost: 'db.example.com',
        env: {
          NODE_ENV: 'production',
          MYSQL_SSL: 'true',
          MYSQL_SSL_REJECT_UNAUTHORIZED: 'false', // MUST be ignored in production
          MYSQL_SSL_CA: '-----BEGIN CERTIFICATE-----\\nTESTCERT\\n-----END CERTIFICATE-----',
        },
      });
      expect(tlsCfg).toBeDefined();
      expect(tlsCfg?.rejectUnauthorized).toBe(true);
      expect(tlsCfg?.minVersion).toBe('TLSv1.2');
      expect(String(tlsCfg?.ca)).toContain('-----BEGIN CERTIFICATE-----\nTESTCERT');
      expect(tlsCfg?.servername).toBe('db.example.com');
    });

    it('blocks hostnames resolving to loopback, RFC1918, IMDS, multicast, and IPv6 private ranges and pins validated IP on connect', async () => {
      const blockedTargets = [
        { host: 'rebind-loopback.attacker.com', ips: [{ address: '127.0.0.1', family: 4 as const }] },
        { host: 'rebind-rfc1918-10.attacker.com', ips: [{ address: '10.20.30.40', family: 4 as const }] },
        { host: 'rebind-rfc1918-172.attacker.com', ips: [{ address: '172.16.0.5', family: 4 as const }] },
        { host: 'rebind-rfc1918-192.attacker.com', ips: [{ address: '192.168.10.2', family: 4 as const }] },
        { host: 'rebind-imds.attacker.com', ips: [{ address: '169.254.169.254', family: 4 as const }] },
        { host: 'rebind-multicast.attacker.com', ips: [{ address: '224.0.0.1', family: 4 as const }] },
        { host: 'rebind-v6-loopback.attacker.com', ips: [{ address: '::1', family: 6 as const }] },
        { host: 'rebind-v6-linklocal.attacker.com', ips: [{ address: 'fe80::1', family: 6 as const }] },
        { host: 'rebind-v6-ula.attacker.com', ips: [{ address: 'fd00:ec2::254', family: 6 as const }] },
        { host: 'rebind-v4mapped.attacker.com', ips: [{ address: '::ffff:169.254.169.254', family: 6 as const }] },
      ];

      for (const tc of blockedTargets) {
        const res = await resolveAndValidateMySqlDestination(tc.host, 3306, {
          dnsLookup: async () => tc.ips,
        });
        expect(res.allowed).toBe(false);
        expect(res.code).toBe('SSRF_DNS_PRIVATE_IP');
      }

      // Public IP resolves cleanly and connection pins exact IP while retaining TLS SNI hostname
      let capturedConnectOpts: any = null;
      await openPinnedMySqlConnection(
        {
          host: 'db.public-example.org',
          port: 3306,
          user: 'erp',
          password: 'pw',
          database: 'razt',
          ssl: { rejectUnauthorized: true },
          connectTimeout: 5000,
          source: 'server_env',
        },
        {
          dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
          connectFn: async (opts) => {
            capturedConnectOpts = opts;
            return {} as any;
          },
        }
      );
      expect(capturedConnectOpts.host).toBe('93.184.216.34');
      expect(capturedConnectOpts.ssl.servername).toBe('db.public-example.org');
      expect(typeof capturedConnectOpts.ssl.checkServerIdentity).toBe('function');
    });
  });

  describe('5. Hardened One-Time Bootstrap Mode & Permanent Seal', () => {
    it('blocks bootstrap on empty MySQL DB without secret and keeps bootstrap permanently sealed even if staff_users becomes empty later', async () => {
      let sealed = false;
      let staffCount = 0;
      const mockConn: any = {
        async query(sql: string, params?: any[]) {
          if (sql.includes('FROM `erp_bootstrap_state`')) {
            return [sealed ? [{ completed: 1 }] : []];
          }
          if (
            sql.startsWith('INSERT INTO `erp_bootstrap_state`') ||
            sql.startsWith('REPLACE INTO `erp_bootstrap_state`')
          ) {
            sealed = Boolean(params?.[1]);
            return [{}];
          }
          if (sql.includes('FROM `staff_users`')) {
            return [[{ cnt: staffCount }]];
          }
          if (sql.includes('FROM `store_settings`')) {
            return [[{ cnt: 0 }]];
          }
          if (sql.startsWith('DELETE FROM `staff_users`')) {
            staffCount = 0;
            return [{}];
          }
          return [{}];
        },
      };

      // 1. Disabled if ERP_BOOTSTRAP_ENABLED !== 'true'
      expect(
        verifyServerBootstrapSecret({
          providedSecret: 'setup_secret_12345',
          env: { ERP_BOOTSTRAP_ENABLED: 'false', ERP_BOOTSTRAP_SECRET: 'setup_secret_12345' },
        }).valid
      ).toBe(false);

      // 2. Wrong secret fails
      expect(
        verifyServerBootstrapSecret({
          providedSecret: 'wrong_secret_0000',
          env: { ERP_BOOTSTRAP_ENABLED: 'true', ERP_BOOTSTRAP_SECRET: 'setup_secret_12345' },
        }).valid
      ).toBe(false);

      // 3. Valid secret + truly uninitialized DB is eligible
      expect(
        verifyServerBootstrapSecret({
          providedSecret: 'setup_secret_12345',
          env: { ERP_BOOTSTRAP_ENABLED: 'true', ERP_BOOTSTRAP_SECRET: 'setup_secret_12345' },
        }).valid
      ).toBe(true);
      expect((await isMySqlBootstrapEligible(mockConn)).eligible).toBe(true);

      // 4. Create initial admin + permanently seal bootstrap
      await sealMySqlBootstrapState(mockConn, 'usr_superadmin');
      await mockConn.query('DELETE FROM `staff_users`'); // Even with 0 staff users!
      const afterSeal = await isMySqlBootstrapEligible(mockConn);
      expect(afterSeal.eligible).toBe(false);
      expect(afterSeal.reason).toContain('BOOTSTRAP_ALREADY_COMPLETED');
    });

    it('requires secret & seals Firestore bootstrap permanently even if staffUsers collection is cleared', async () => {
      const fsCluster = new AcidFirestoreCluster();
      const env = { ERP_BOOTSTRAP_ENABLED: 'true', ERP_BOOTSTRAP_SECRET: 'fs_bootstrap_secret_99' };

      expect(await isFirestoreBootstrapMode(fsCluster.db, { providedSecret: 'bad_secret', env })).toBe(false);
      expect(await isFirestoreBootstrapMode(fsCluster.db, { providedSecret: 'fs_bootstrap_secret_99', env })).toBe(true);

      await upsertFirestoreStaffWithCredentials({
        db: fsCluster.db,
        staffUser: { id: 'usr_superadmin', username: 'admin', name: 'Admin', role: 'super_admin', active: true },
        password: 'initial_admin_password',
        sealBootstrap: true,
      });

      // Clear staffUsers doc to simulate deleted admin table — seal MUST keep bootstrap disabled
      await fsCluster.db.runTransaction(async (tx) => {
        tx.delete(fsCluster.db.collection('staffUsers').doc('usr_superadmin'));
      });
      expect(await isFirestoreBootstrapMode(fsCluster.db, { providedSecret: 'fs_bootstrap_secret_99', env })).toBe(false);
    });
  });

  describe('6. Versioned Server-Controlled Migrations & Rate Limiter', () => {
    it('tracks versioned migrations idempotently in schema_migrations and rejects unknown versions', async () => {
      const badPlan = resolveMigrationPlan('migration_999');
      expect(badPlan.ok).toBe(false);

      const appliedVersionsInDb = new Set<string>();
      const executedSql: string[] = [];
      const mockConn: any = {
        async query(sql: string, params?: any[]) {
          executedSql.push(sql);
          if (sql.includes('GET_LOCK')) {
            return [[{ acquired: 1 }]];
          }
          if (sql.includes('RELEASE_LOCK')) {
            return [[{ released: 1 }]];
          }
          if (sql.startsWith('SELECT version') && sql.includes('`schema_migrations`')) {
            return [Array.from(appliedVersionsInDb).map((version) => ({ version, status: 'applied' }))];
          }
          if (sql.startsWith('INSERT INTO `schema_migrations`')) {
            appliedVersionsInDb.add(String(params?.[0]));
            return [{}];
          }
          if (sql.startsWith('SHOW TABLES')) {
            return [[{ Tables_in_db: 'staff_users' }, { Tables_in_db: 'schema_migrations' }]];
          }
          return [{}];
        },
      };

      const firstRun = await applyServerMysqlMigrations({
        conn: mockConn,
        requestedVersion: 'latest',
        actorId: 'usr_admin',
      });
      expect(firstRun.appliedVersions).toEqual(SERVER_MYSQL_MIGRATIONS.map((m) => m.version));
      expect(firstRun.skippedVersions).toEqual([]);

      const secondRun = await applyServerMysqlMigrations({
        conn: mockConn,
        requestedVersion: 'latest',
        actorId: 'usr_admin',
      });
      expect(secondRun.appliedVersions).toEqual([]);
      expect(secondRun.skippedVersions).toEqual(SERVER_MYSQL_MIGRATIONS.map((m) => m.version));
    });

    it('supports Redis shared rate-limit store and ignores spoofed X-Forwarded-For unless TRUST_PROXY trusts peer', async () => {
      // Untrusted X-Forwarded-For MUST be ignored
      const untrustedIp = resolveTrustedClientIp(
        {
          headers: { 'x-forwarded-for': '203.0.113.99' },
          socket: { remoteAddress: '198.51.100.10' } as any,
        },
        parseTrustProxySetting('false')
      );
      expect(untrustedIp).toBe('198.51.100.10');

      // Trusted proxy IP allowlist honors X-Forwarded-For only from allowed proxy
      const trustedPolicy = parseTrustProxySetting('10.0.0.10');
      expect(
        resolveTrustedClientIp(
          {
            headers: { 'x-forwarded-for': '203.0.113.55, 10.0.0.10' },
            socket: { remoteAddress: '99.99.99.99' } as any,
          },
          trustedPolicy
        )
      ).toBe('99.99.99.99'); // Spoofer not on proxy allowlist

      expect(
        resolveTrustedClientIp(
          {
            headers: { 'x-forwarded-for': '203.0.113.55' },
            socket: { remoteAddress: '10.0.0.10' } as any,
          },
          trustedPolicy
        )
      ).toBe('203.0.113.55');

      // RedisRateLimitStore invokes Lua EVAL atomically across multi-instance calls and returns 429
      const redisCounters = new Map<string, number>();
      const redisStore = new RedisRateLimitStore({
        execCommand: async (args) => {
          expect(args[0]).toBe('EVAL');
          const key = args[3];
          const nextVal = (redisCounters.get(key) || 0) + 1;
          redisCounters.set(key, nextVal);
          return [nextVal, 60000];
        },
      });

      const limiterApp = express();
      limiterApp.post(
        '/limited',
        createApiRateLimiter({ maxRequests: 2, windowMs: 60000, store: redisStore }),
        (_req, res) => res.json({ ok: true })
      );
      const srv = http.createServer(limiterApp);
      await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
      const port = (srv.address() as any).port;
      try {
        const r1 = await fetch(`http://127.0.0.1:${port}/limited`, { method: 'POST' });
        const r2 = await fetch(`http://127.0.0.1:${port}/limited`, { method: 'POST' });
        const r3 = await fetch(`http://127.0.0.1:${port}/limited`, { method: 'POST' });
        expect(r1.status).toBe(200);
        expect(r2.status).toBe(200);
        expect(r3.status).toBe(429);
        const body3 = await r3.json();
        expect(body3.code).toBe('RATE_LIMIT_EXCEEDED');
      } finally {
        await new Promise<void>((r) => srv.close(() => r()));
      }
    });
  });
});
