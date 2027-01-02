import http from 'http';
import net from 'net';
import path from 'path';
import express from 'express';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import {
  buildDefaultChartOfAccounts,
  buildDefaultFiscalPeriod,
} from '../erp/accountingEngine';
import {
  createOfflineQueueEnvelope,
  processTransactionalOfflineQueue,
} from '../erp/offlineSyncEngine';
import {
  cookieCsrfProtection,
  hashSecretScrypt,
} from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { getFirebaseProjectConfig } from '../server/firebaseAdmin';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { applyServerMysqlMigrations, SERVER_MYSQL_MIGRATIONS } from '../server/mysqlMigrations';
import {
  createApiRateLimiter,
  parseTrustProxySetting,
  RedisRateLimitStore,
  resolveTrustedClientIp,
} from '../server/rateLimiter';
import { sanitizeServerErrorMessage } from '../server/runtimeConfig';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { REAL_MYSQL_INNODB_TABLES } from '../test-utils/mysqlRealInnoDbSchema';
import { FabricItem } from '../types';

const SIGNING_SECRET = 'sec_v11_prod_audit_signing_secret_32_bytes_ok';
const TEST_DATE = '2026-11-20';
const round2 = (n: number) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

function makeFabric(overrides: Partial<FabricItem> = {}): FabricItem {
  return {
    id: 'fab_v11_main',
    code: 'V11-01',
    barcode: '8901234561101',
    name: 'SEC V11 Silk Satin',
    category: 'Silk',
    weave: 'Satin',
    color: 'Ivory',
    colorHex: '#f8fafc',
    widthInches: 44,
    gsm: 180,
    rollId: 'R-V11',
    batchNumber: 'B-V11',
    unit: 'meters',
    stockByLocation: { loc_main: 0, loc_branch_2: 0 },
    costPrice: 500,
    retailPrice: 1200,
    wholesalePrice: 950,
    minWholesaleQty: 15,
    taxRatePercent: 5,
    hsnCode: '5007',
    featuredImage: '',
    description: 'Production audit silk SKU',
    ...overrides,
  };
}

async function createHttpHarness(opts: {
  mysql?: AcidSqlCluster;
  firestore?: AcidFirestoreCluster;
  provider: 'mysql' | 'firestore';
  rateLimiter?: express.RequestHandler;
  useCsrf?: boolean;
}) {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  if (opts.useCsrf) {
    app.use('/api', cookieCsrfProtection);
  }
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: opts.rateLimiter || ((_req, _res, next) => next()),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: opts.provider }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => sanitizeServerErrorMessage(err, 'A database error occurred.'),
    createConnection: opts.mysql?.createConnection,
    firestoreAdmin: opts.firestore ? { db: opts.firestore.db, auth: opts.firestore.adminAuth } : undefined,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind HTTP port');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function requestJson(
    method: 'GET' | 'POST',
    routePath: string,
    body?: any,
    headers: Record<string, string> = {}
  ) {
    const res = await fetch(`${baseUrl}${routePath}`, {
      method,
      headers: {
        ...(method !== 'GET' ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      ...(method !== 'GET' ? { body: JSON.stringify(body ?? {}) } : {}),
    });
    const setCookieHeader = res.headers.get('set-cookie') || '';
    const data = await res.json();
    return { status: res.status, data, setCookieHeader };
  }

  return {
    baseUrl,
    postJson: (p: string, b: any, h: Record<string, string> = {}) => requestJson('POST', p, b, h),
    getJson: (p: string, h: Record<string, string> = {}) => requestJson('GET', p, undefined, h),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function seedBaseMySql(cluster: AcidSqlCluster) {
  const adminCred = hashSecretScrypt('admin_pass_123');
  const mgrCred = hashSecretScrypt('mgr_pass_123', adminCred.salt);
  const cashCred = hashSecretScrypt('cash_pass_123', adminCred.salt);

  cluster.seedTable('locations', [
    { id: 'loc_main', name: 'Colombo Flagship', code: 'CMB', type: 'showroom' },
    { id: 'loc_branch_2', name: 'Kandy Branch', code: 'KDY', type: 'showroom' },
  ]);
  cluster.seedTable('warehouse_locations', [
    {
      id: 'wh_loc_main_back_store',
      code: 'WH-CMB-BS',
      name: 'Main Back Store',
      nodeType: 'warehouse',
      purposeType: 'bulk_storage',
      branchId: 'loc_main',
      active: 1,
      pathLabel: 'CMB / Back Store',
    },
    {
      id: 'wh_loc_main_showroom',
      code: 'WH-CMB-SR',
      name: 'Main Showroom',
      nodeType: 'showroom',
      purposeType: 'retail_selling',
      branchId: 'loc_main',
      active: 1,
      pathLabel: 'CMB / Showroom',
    },
    {
      id: 'wh_loc_branch_2_showroom',
      code: 'WH-KDY-SR',
      name: 'Kandy Showroom',
      nodeType: 'showroom',
      purposeType: 'retail_selling',
      branchId: 'loc_branch_2',
      active: 1,
      pathLabel: 'KDY / Showroom',
    },
  ]);
  cluster.seedTable('staff_users', [
    { id: 'usr_admin', name: 'Super Admin', username: 'admin', role: 'super_admin', assignedLocationId: 'all', active: 1, sessionVersion: 1 },
    { id: 'usr_mgr_a', name: 'Branch Manager', username: 'mgr_a', role: 'store_manager', assignedLocationId: 'loc_main', active: 1, sessionVersion: 1 },
    { id: 'usr_cash_a', name: 'Cashier A', username: 'cash_a', role: 'cashier', assignedLocationId: 'loc_main', active: 1, sessionVersion: 1 },
  ]);
  cluster.seedTable('staff_credentials_private', [
    { staffId: 'usr_admin', username: 'admin', passwordHash: adminCred.hash, pinHash: '', credentialSalt: adminCred.salt },
    { staffId: 'usr_mgr_a', username: 'mgr_a', passwordHash: mgrCred.hash, pinHash: '', credentialSalt: adminCred.salt },
    { staffId: 'usr_cash_a', username: 'cash_a', passwordHash: cashCred.hash, pinHash: '', credentialSalt: adminCred.salt },
  ]);
  cluster.seedTable('store_settings', [
    { id: 'store_main', featureModules: JSON.stringify({ negativeStockAllowed: false }) },
  ]);
  cluster.seedTable('chart_of_accounts', buildDefaultChartOfAccounts());
  cluster.seedTable('fiscal_periods', [buildDefaultFiscalPeriod(TEST_DATE)]);
}

/**
 * Lightweight real-socket RESP server mimicking Redis INCR/PEXPIRE/PTTL inside EVAL
 * so RedisRateLimitStore runs over genuine TCP sockets during multi-instance tests.
 */
async function startEmbeddedRespServer() {
  const counts = new Map<string, { count: number; expiresAt: number }>();

  const server = net.createServer((socket) => {
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      while (buffer.length > 0) {
        if (!buffer.startsWith('*')) break;
        const lines = buffer.split('\r\n');
        const argCount = Number(lines[0].slice(1));
        if (!Number.isInteger(argCount) || lines.length < 1 + argCount * 2 + 1) break;

        const args: string[] = [];
        let cursor = 1;
        let consumedLen = lines[0].length + 2;
        let incomplete = false;
        for (let i = 0; i < argCount; i++) {
          const lenLine = lines[cursor];
          const valLine = lines[cursor + 1];
          if (lenLine === undefined || valLine === undefined) {
            incomplete = true;
            break;
          }
          args.push(valLine);
          consumedLen += lenLine.length + 2 + valLine.length + 2;
          cursor += 2;
        }
        if (incomplete) break;
        buffer = buffer.slice(consumedLen);

        const cmd = String(args[0] || '').toUpperCase();
        if (cmd === 'EVAL') {
          const key = String(args[3] || 'default');
          const windowMs = Math.max(1000, Number(args[4] || 60000));
          const now = Date.now();
          let entry = counts.get(key);
          if (!entry || now > entry.expiresAt) {
            entry = { count: 1, expiresAt: now + windowMs };
            counts.set(key, entry);
          } else {
            entry.count += 1;
          }
          const ttl = Math.max(1, entry.expiresAt - now);
          socket.write(`*2\r\n:${entry.count}\r\n:${ttl}\r\n`);
        } else {
          socket.write('+OK\r\n');
        }
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('RESP bind failed');

  return {
    redisUrl: `redis://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('SEC V11 — Production Readiness & Infrastructure Red-Team Suite', () => {
  const closers: Array<() => Promise<void>> = [];
  const origNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = origNodeEnv;
  });

  afterAll(async () => {
    while (closers.length > 0) {
      await closers.pop()!();
    }
  });

  // -------------------------------------------------------------------------
  // 1. LOGOUT REVOCATION (MYSQL & FIRESTORE) + CROSS-INSTANCE ENFORCEMENT
  // -------------------------------------------------------------------------
  it('V11-01 [MySQL]: POST /api/auth/logout bumps sessionVersion, clears cookie, and revokes stolen Bearer tokens + cookies immediately', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseMySql(cluster);
    const h = await createHttpHarness({ mysql: cluster, provider: 'mysql', useCsrf: true });
    closers.push(h.close);

    const loginRes = await h.postJson('/api/auth/login', { username: 'cash_a', password: 'cash_pass_123' });
    expect(loginRes.status).toBe(200);
    const token = loginRes.data.token as string;
    expect(loginRes.setCookieHeader).toContain('razt_erp_session=');
    const cookieVal = loginRes.setCookieHeader.split(';')[0];

    // Token & cookie both work prior to logout
    const preSess = await h.getJson('/api/auth/session', { Authorization: `Bearer ${token}` });
    expect(preSess.status).toBe(200);
    expect(preSess.data.authenticated).toBe(true);

    // Logout using session cookie + same-host origin
    const logoutRes = await h.postJson(
      '/api/auth/logout',
      {},
      {
        Cookie: cookieVal,
        Host: new URL(h.baseUrl).host,
        Origin: h.baseUrl,
      }
    );
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.data.sessionRevoked).toBe(true);
    expect(logoutRes.setCookieHeader).toContain('Max-Age=0');
    expect(Number(cluster.getRows('staff_users').find((u) => u.id === 'usr_cash_a')?.sessionVersion)).toBe(2);

    // Replay captured Bearer token -> MUST fail closed with 401 SESSION_REVOKED
    const replayBearer = await h.getJson('/api/auth/session', { Authorization: `Bearer ${token}` });
    expect(replayBearer.status).toBe(401);
    expect(replayBearer.data.code).toBe('SESSION_REVOKED');

    // Replay captured Cookie -> MUST fail closed with 401 SESSION_REVOKED
    const replayCookie = await h.getJson('/api/auth/session', { Cookie: cookieVal });
    expect(replayCookie.status).toBe(401);
    expect(replayCookie.data.code).toBe('SESSION_REVOKED');

    // Replay captured Bearer token on ERP transaction -> blocked 401 SESSION_REVOKED
    const replayTx = await h.postJson(
      '/api/erp/cash/expense',
      { idempotencyKey: 'v11_revoked_tx', cashTx: { id: 'ctx_rev_1', locationId: 'loc_main', amount: 10, date: TEST_DATE } },
      { Authorization: `Bearer ${token}` }
    );
    expect(replayTx.status).toBe(401);
    expect(replayTx.data.code).toBe('SESSION_REVOKED');
  });

  it('V11-02 [Firestore]: POST /api/auth/logout increments Firestore sessionVersion and revokes previously issued tokens', async () => {
    const fsCluster = new AcidFirestoreCluster();
    await upsertFirestoreStaffWithCredentials({
      db: fsCluster.db,
      staffUser: { id: 'usr_cash_fs', name: 'FS Cashier', username: 'cash_fs', role: 'cashier', assignedLocationId: 'loc_main', active: true },
      password: 'cash_fs_password_1',
    });

    const h = await createHttpHarness({ firestore: fsCluster, provider: 'firestore' });
    closers.push(h.close);

    const loginRes = await h.postJson('/api/auth/login', { username: 'cash_fs', password: 'cash_fs_password_1' });
    expect(loginRes.status).toBe(200);
    const token = loginRes.data.token as string;

    const logoutRes = await h.postJson('/api/auth/logout', {}, { Authorization: `Bearer ${token}` });
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.data.sessionRevoked).toBe(true);

    const replay = await h.getJson('/api/auth/session', { Authorization: `Bearer ${token}` });
    expect(replay.status).toBe(401);
    expect(replay.data.code).toBe('SESSION_REVOKED');
  });

  it('V11-03 [Multi-Instance + Real TCP Redis]: Cross-instance logout revocation and shared Redis rate-limit enforcement across 2 HTTP instances', async () => {
    const sharedDb = new AcidSqlCluster();
    seedBaseMySql(sharedDb);
    const respServer = await startEmbeddedRespServer();
    closers.push(respServer.close);

    const rlStoreA = new RedisRateLimitStore({ redisUrl: respServer.redisUrl, keyPrefix: 'v11:rl:' });
    const rlStoreB = new RedisRateLimitStore({ redisUrl: respServer.redisUrl, keyPrefix: 'v11:rl:' });

    const limiterA = createApiRateLimiter({ store: rlStoreA, maxRequests: 4, windowMs: 60000 });
    const limiterB = createApiRateLimiter({ store: rlStoreB, maxRequests: 4, windowMs: 60000 });

    const instanceA = await createHttpHarness({ mysql: sharedDb, provider: 'mysql', rateLimiter: limiterA });
    const instanceB = await createHttpHarness({ mysql: sharedDb, provider: 'mysql', rateLimiter: limiterB });
    closers.push(instanceA.close, instanceB.close);

    // 1. Login on Instance A (rate-limited hit #1)
    const loginA = await instanceA.postJson('/api/auth/login', { username: 'cash_a', password: 'cash_pass_123' });
    expect(loginA.status).toBe(200);
    const token = loginA.data.token as string;

    // 2. Hit Instance B with token (unthrottled session + rate-limited integrity check hit #2)
    const sessB = await instanceB.getJson('/api/auth/session', { Authorization: `Bearer ${token}` });
    expect(sessB.status).toBe(200);
    const checkB = await instanceB.postJson('/api/erp/integrity-check', {}, { Authorization: `Bearer ${token}` });
    expect(checkB.status).toBe(200);

    // 3. Logout on Instance B (DB sessionVersion -> 2)
    const logoutB = await instanceB.postJson('/api/auth/logout', {}, { Authorization: `Bearer ${token}` });
    expect(logoutB.status).toBe(200);
    expect(logoutB.data.sessionRevoked).toBe(true);

    // 4. Instance A immediately rejects the revoked token
    const sessA = await instanceA.getJson('/api/auth/session', { Authorization: `Bearer ${token}` });
    expect(sessA.status).toBe(401);
    expect(sessA.data.code).toBe('SESSION_REVOKED');

    // 5. Cumulative Redis rate-limit across A + B (maxRequests=4): hits #3 & #4 allowed, hit #5 -> 429
    const hit3 = await instanceA.postJson('/api/erp/integrity-check', {}, { Authorization: `Bearer ${token}` });
    expect(hit3.status).toBe(401); // within limit, rejected for revoked session
    const hit4 = await instanceB.postJson('/api/erp/integrity-check', {}, { Authorization: `Bearer ${token}` });
    expect(hit4.status).toBe(401);
    const hit5 = await instanceA.postJson('/api/erp/integrity-check', {}, { Authorization: `Bearer ${token}` });
    expect(hit5.status).toBe(429);
    expect(hit5.data.code).toBe('RATE_LIMIT_EXCEEDED');

    // 6. When Redis fails in strict production mode (RATE_LIMIT_REQUIRE_REDIS=true), fail closed 503
    process.env.NODE_ENV = 'production';
    const brokenRedis = new RedisRateLimitStore({
      execCommand: async () => {
        throw new Error('ECONNREFUSED 127.0.0.1:6379');
      },
    });
    const strictLimiter = createApiRateLimiter({
      store: brokenRedis,
      maxRequests: 10,
      requireSharedStoreInProd: true,
    });
    const strictApp = express();
    strictApp.use(strictLimiter);
    strictApp.get('/ping', (_req, res) => res.json({ ok: true }));
    const strictSrv = http.createServer(strictApp);
    await new Promise<void>((r) => strictSrv.listen(0, '127.0.0.1', () => r()));
    closers.push(() => new Promise<void>((r) => strictSrv.close(() => r())));
    const strictAddr = strictSrv.address() as net.AddressInfo;
    const strictRes = await fetch(`http://127.0.0.1:${strictAddr.port}/ping`);
    expect(strictRes.status).toBe(503);
    const strictBody = await strictRes.json();
    expect(strictBody.code).toBe('RATE_LIMIT_STORE_UNAVAILABLE');
  });

  // -------------------------------------------------------------------------
  // 2. CSRF PROTECTION + REVERSE PROXY X-FORWARDED-FOR SPOOFING
  // -------------------------------------------------------------------------
  it('V11-04 [CSRF]: Rejects cross-origin cookie mutation even when X-Requested-With: XMLHttpRequest is spoofed', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseMySql(cluster);
    const h = await createHttpHarness({ mysql: cluster, provider: 'mysql', useCsrf: true });
    closers.push(h.close);

    const loginRes = await h.postJson('/api/auth/login', { username: 'mgr_a', password: 'mgr_pass_123' });
    const cookieVal = loginRes.setCookieHeader.split(';')[0];

    // Cross-origin request attempting bypass via X-Requested-With -> MUST 403 CSRF_BLOCKED
    const crossSiteAttempt = await h.postJson(
      '/api/erp/cash/expense',
      { idempotencyKey: 'csrf_1', cashTx: { id: 'ctx_csrf_1', locationId: 'loc_main', amount: 50, date: TEST_DATE } },
      {
        Cookie: cookieVal,
        Origin: 'https://evil-attacker.example',
        'X-Requested-With': 'XMLHttpRequest',
      }
    );
    expect(crossSiteAttempt.status).toBe(403);
    expect(crossSiteAttempt.data.code).toBe('CSRF_BLOCKED');

    // Cookie request missing Origin AND missing X-Requested-With -> MUST 403 CSRF_BLOCKED
    const formSubmitAttempt = await h.postJson(
      '/api/erp/cash/expense',
      { idempotencyKey: 'csrf_2', cashTx: { id: 'ctx_csrf_2', locationId: 'loc_main', amount: 50, date: TEST_DATE } },
      { Cookie: cookieVal }
    );
    expect(formSubmitAttempt.status).toBe(403);
    expect(formSubmitAttempt.data.code).toBe('CSRF_BLOCKED');
  });

  it('V11-05 [Proxy Spoofing]: X-Forwarded-For is ignored when TRUST_PROXY is off or peer IP is not allowlisted, and handles ::ffff: mapping', () => {
    const spoofedReq = {
      headers: { 'x-forwarded-for': '203.0.113.99, 198.51.100.7' },
      socket: { remoteAddress: '::ffff:192.0.2.50' },
    } as any;

    expect(resolveTrustedClientIp(spoofedReq, parseTrustProxySetting('false'))).toBe('192.0.2.50');
    expect(resolveTrustedClientIp(spoofedReq, parseTrustProxySetting('10.0.0.5'))).toBe('192.0.2.50');

    const trustedReq = {
      headers: { 'x-forwarded-for': '203.0.113.99, 10.0.0.5' },
      socket: { remoteAddress: '::ffff:10.0.0.5' },
    } as any;
    expect(resolveTrustedClientIp(trustedReq, parseTrustProxySetting('10.0.0.5'))).toBe('10.0.0.5');
    expect(resolveTrustedClientIp(trustedReq, parseTrustProxySetting('2'))).toBe('203.0.113.99');
  });

  // -------------------------------------------------------------------------
  // 3. DEADLOCK RETRY & RETURN -> VOID BLOCK IN MYSQL SCHEMA
  // -------------------------------------------------------------------------
  it('V11-06 [Deadlock]: ER_LOCK_DEADLOCK mid-transaction rolls back cleanly and retries idempotently once without corrupting stock/GL', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseMySql(cluster);
    const fab = makeFabric({ stockByLocation: { loc_main: 10 } });
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('stock_balances', [
      {
        id: `${fab.id}__base__wh_loc_main_showroom`,
        fabricId: fab.id,
        variantId: 'base',
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        onHandQty: 10,
        reservedQty: 0,
        inTransitQty: 0,
        availableQty: 10,
        avgUnitCost: 500,
        totalValuation: 5000,
        updatedAt: `${TEST_DATE}T08:00:00Z`,
      },
    ]);

    // Inject transient InnoDB ER_LOCK_DEADLOCK on first INSERT into sales
    cluster.addFault({
      id: 'deadlock_sales_once',
      table: 'sales',
      op: 'INSERT',
      errorCode: 'ER_LOCK_DEADLOCK',
      errorMessage: 'Deadlock found when trying to get lock; try restarting transaction',
      once: true,
    });

    const h = await createHttpHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const login = await h.postJson('/api/auth/login', { username: 'cash_a', password: 'cash_pass_123' });
    const auth = { Authorization: `Bearer ${login.data.token}` };

    const res = await h.postJson(
      '/api/erp/sales/post',
      {
        idempotencyKey: 'v11_deadlock_sale_1',
        sale: {
          id: 'sale_v11_dl_1',
          invoiceNumber: 'INV-V11-DL-1',
          locationId: 'loc_main',
          customerName: 'Walk-in',
          customerPhone: '',
          date: TEST_DATE,
          items: [{ fabric: fab, quantity: 2, unitPrice: 1200, discountPercent: 0, taxRatePercent: 5 }],
          subtotal: 2400,
          discountTotal: 0,
          taxTotal: 120,
          grandTotal: 2520,
          payments: { cash: 2520, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
          paymentStatus: 'paid',
          cashierName: 'Cashier A',
        },
      },
      auth
    );

    expect(res.status).toBe(200);
    expect(res.data.status).toBe('applied');
    expect(cluster.getRows('sales')).toHaveLength(1);
    expect(cluster.getRows('stock_movements')).toHaveLength(1);
    expect(cluster.getRows('journal_entries')).toHaveLength(1);
    expect(Number(cluster.getRows('stock_balances')[0].onHandQty)).toBe(8);
  });

  it('V11-07 [Return -> Void Block]: insertReturnStrictSql persists originalSaleId & taxReversedTotal so void always fails closed (409 SALE_HAS_RETURNS)', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseMySql(cluster);
    const fab = makeFabric({ stockByLocation: { loc_main: 10 } });
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('stock_balances', [
      {
        id: `${fab.id}__base__wh_loc_main_showroom`,
        fabricId: fab.id,
        variantId: 'base',
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        onHandQty: 10,
        reservedQty: 0,
        inTransitQty: 0,
        availableQty: 10,
        avgUnitCost: 500,
        totalValuation: 5000,
        updatedAt: `${TEST_DATE}T08:00:00Z`,
      },
    ]);

    const h = await createHttpHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const mgrLogin = await h.postJson('/api/auth/login', { username: 'mgr_a', password: 'mgr_pass_123' });
    const auth = { Authorization: `Bearer ${mgrLogin.data.token}` };

    const saleRes = await h.postJson(
      '/api/erp/sales/post',
      {
        idempotencyKey: 'v11_ret_void_sale',
        sale: {
          id: 'sale_v11_rv_1',
          invoiceNumber: 'INV-V11-RV-1',
          locationId: 'loc_main',
          customerName: 'Walk-in',
          customerPhone: '',
          date: TEST_DATE,
          items: [{ fabric: fab, quantity: 3, unitPrice: 1200, discountPercent: 0, taxRatePercent: 5 }],
          subtotal: 3600,
          discountTotal: 0,
          taxTotal: 180,
          grandTotal: 3780,
          payments: { cash: 3780, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
          paymentStatus: 'paid',
          cashierName: 'Branch Manager',
        },
      },
      auth
    );
    expect(saleRes.status).toBe(200);

    const retRes = await h.postJson(
      '/api/erp/returns/post',
      {
        idempotencyKey: 'v11_ret_void_return',
        returnRecord: {
          id: 'ret_v11_rv_1',
          returnNumber: 'RET-V11-1',
          originalSaleId: 'sale_v11_rv_1',
          originalInvoiceNumber: 'INV-V11-RV-1',
          locationId: 'loc_main',
          customerName: 'Walk-in',
          date: TEST_DATE,
          type: 'cash_refund',
          returnedItems: [{ fabricId: fab.id, fabricName: fab.name, fabricCode: fab.code, quantity: 1, unitPrice: 1200, refundAmount: 1260 }],
          totalRefundValue: 1260,
          taxReversedTotal: 60,
          differenceAmount: -1260,
          settlementMethod: 'cash',
          processedBy: 'Branch Manager',
        },
      },
      auth
    );
    expect(retRes.status).toBe(200);

    // Inspect raw committed MySQL return row: originalSaleId & taxReversedTotal MUST be stored
    const savedReturn = cluster.getRows('returns').find((r) => r.id === 'ret_v11_rv_1');
    expect(savedReturn?.originalSaleId).toBe('sale_v11_rv_1');
    expect(Number(savedReturn?.taxReversedTotal)).toBe(60);

    // Attempt to void the original sale -> MUST reject 409 SALE_HAS_RETURNS
    const voidRes = await h.postJson(
      '/api/erp/sales/void',
      {
        idempotencyKey: 'v11_void_blocked',
        saleId: 'sale_v11_rv_1',
        locationId: 'loc_main',
        reason: 'Attempt double unwind after return',
      },
      auth
    );
    expect(voidRes.status).toBe(409);
    expect(voidRes.data.code).toBe('SALE_HAS_RETURNS');
  });

  // -------------------------------------------------------------------------
  // 4. SCHEMA & MIGRATION PARITY + PRODUCTION ERROR SANITIZATION
  // -------------------------------------------------------------------------
  it('V11-08 [Schema & Migrations]: InnoDB DDLs include CHECK constraints & full route columns, and migrations tolerate partial re-runs idempotently', async () => {
    const tableByName = new Map(REAL_MYSQL_INNODB_TABLES.map((t) => [t.name, t.ddl]));

    expect(tableByName.get('sales')).toContain('status VARCHAR');
    expect(tableByName.get('sales')).toContain('voidedAt VARCHAR');
    expect(tableByName.get('sales')).toContain('chk_sales_nonneg');
    expect(tableByName.get('journal_entries')).toContain('chk_je_balanced');
    expect(tableByName.get('journal_lines')).toContain('chk_jl_nonneg');
    expect(tableByName.get('stock_balances')).toContain('chk_sb_buckets_nonneg');
    expect(tableByName.get('stock_transfer_notes')).toContain('inTransitTotalCost');
    expect(tableByName.get('cash_transactions')).toContain('performedBy');
    expect(tableByName.get('cash_transactions')).toContain('shiftId');
    expect(tableByName.get('bank_accounts')).toContain('locationId');
    expect(tableByName.get('customer_credit_txs')).toContain('createdBy');
    expect(tableByName.get('supplier_transactions')).toContain('locationId');
    expect(tableByName.get('inter_branch_settlements')).toContain('referenceId');
    expect(SERVER_MYSQL_MIGRATIONS.some((m) => m.version === 'migration_004')).toBe(true);

    // Mock mysql connection simulating ER_DUP_FIELDNAME & ER_DUP_KEYNAME on partial re-run
    const recordedStatements: string[] = [];
    const mockConn: any = {
      query: async (sql: string) => {
        recordedStatements.push(sql);
        if (sql.includes('GET_LOCK')) {
          return [[{ acquired: 1 }]];
        }
        if (sql.includes('RELEASE_LOCK')) {
          return [[{ released: 1 }]];
        }
        if (sql.startsWith('SELECT version') && sql.includes('`schema_migrations`')) {
          return [[{ version: 'migration_001', status: 'applied' }]];
        }
        if (sql.startsWith('ALTER TABLE `staff_users` ADD COLUMN `sessionVersion`')) {
          const err: any = new Error('Duplicate column name');
          err.code = 'ER_DUP_FIELDNAME';
          throw err;
        }
        if (sql.startsWith('ALTER TABLE `sales` ADD COLUMN `status`')) {
          const err: any = new Error('Duplicate key name');
          err.code = 'ER_DUP_KEYNAME';
          throw err;
        }
        if (sql.startsWith('SHOW TABLES')) {
          return [[{ Tables_in_db: 'sales' }, { Tables_in_db: 'pos_shifts' }, { Tables_in_db: 'rfqs' }]];
        }
        return [{ affectedRows: 1 }];
      },
    };

    const res = await applyServerMysqlMigrations({
      conn: mockConn,
      requestedVersion: 'latest',
      actorId: 'usr_admin',
    });

    expect(res.skippedVersions).toEqual(['migration_001']);
    expect(res.appliedVersions).toEqual([
      'migration_002',
      'migration_003',
      'migration_004',
      'migration_005',
      'migration_006',
      'migration_007',
      'migration_008',
      'migration_009',
      'migration_010',
      'migration_011',
    ]);
    expect(recordedStatements.some((s) => s.includes('CREATE TABLE IF NOT EXISTS pricing_rules'))).toBe(true);
    expect(recordedStatements.some((s) => s.includes('CREATE TABLE IF NOT EXISTS pos_shifts'))).toBe(true);
  });

  it('V11-09 [Error Leakage]: Production mode masks raw SQL/path/host stack errors while preserving explicit ERP domain codes', () => {
    const prodEnv = { NODE_ENV: 'production' };
    const devEnv = { NODE_ENV: 'development' };

    const rawSqlErr = new Error(
      "You have an error in your SQL syntax; check the manual that corresponds to your MySQL server version near 'WHERE table `sales`' at /app/applet/src/server/erpRoutes.ts:1820"
    );
    expect(sanitizeServerErrorMessage(rawSqlErr, 'Operational error occurred.', prodEnv)).toBe(
      'Operational error occurred.'
    );
    expect(sanitizeServerErrorMessage(rawSqlErr, 'Operational error occurred.', devEnv)).toContain(
      'SQL syntax'
    );

    const safeDomainErr = new Error('INSUFFICIENT_STOCK: Only 1 meter available in showroom.');
    expect(sanitizeServerErrorMessage(safeDomainErr, 'Operational error occurred.', prodEnv)).toBe(
      'INSUFFICIENT_STOCK: Only 1 meter available in showroom.'
    );

    const leakyDomainErr = new Error('AUDIT_UNAVAILABLE: Table `audit_events` does not exist ER_NO_SUCH_TABLE');
    expect(sanitizeServerErrorMessage(leakyDomainErr, 'Audit failed.', prodEnv)).toBe(
      'AUDIT_UNAVAILABLE: Operation rejected or failed server verification.'
    );
  });

  // -------------------------------------------------------------------------
  // 5. OFFLINE QUEUE TAMPERING + PUBLIC CATALOG CONFIG + MANAGER FILTER
  // -------------------------------------------------------------------------
  it('V11-10 [Offline Sync Security]: Tampered queued price/role/revoked-session replays fail closed and duplicate replay is idempotent', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseMySql(cluster);
    const fab = makeFabric({ stockByLocation: { loc_main: 10 }, retailPrice: 1200 });
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('stock_balances', [
      {
        id: `${fab.id}__base__wh_loc_main_showroom`,
        fabricId: fab.id,
        variantId: 'base',
        branchId: 'loc_main',
        warehouseLocationId: 'wh_loc_main_showroom',
        onHandQty: 10,
        reservedQty: 0,
        inTransitQty: 0,
        availableQty: 10,
        avgUnitCost: 500,
        totalValuation: 5000,
        updatedAt: `${TEST_DATE}T08:00:00Z`,
      },
    ]);

    const h = await createHttpHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const cashLogin = await h.postJson('/api/auth/login', { username: 'cash_a', password: 'cash_pass_123' });
    const cashAuth = { Authorization: `Bearer ${cashLogin.data.token}` };

    // Enqueue 2 offline items: Item A tampered price (1 vs 1200), Item B valid sale
    const tamperedItem = createOfflineQueueEnvelope({
      actionType: 'sale',
      payload: {
        id: 'sale_offline_tamper',
        invoiceNumber: 'INV-OFF-1',
        locationId: 'loc_main',
        customerName: 'Walk-in',
        customerPhone: '',
        date: TEST_DATE,
        items: [{ fabric: { ...fab, retailPrice: 1 }, quantity: 2, unitPrice: 1, discountPercent: 0, taxRatePercent: 0 }],
        subtotal: 2,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 2,
        payments: { cash: 2, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
        paymentStatus: 'paid',
        cashierName: 'Cashier A',
      },
    });
    const validItem = createOfflineQueueEnvelope({
      actionType: 'sale',
      payload: {
        id: 'sale_offline_valid',
        invoiceNumber: 'INV-OFF-2',
        locationId: 'loc_main',
        customerName: 'Walk-in',
        customerPhone: '',
        date: TEST_DATE,
        items: [{ fabric: fab, quantity: 2, unitPrice: 1200, discountPercent: 0, taxRatePercent: 5 }],
        subtotal: 2400,
        discountTotal: 0,
        taxTotal: 120,
        grandTotal: 2520,
        payments: { cash: 2520, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
        paymentStatus: 'paid',
        cashierName: 'Cashier A',
      },
    });

    const syncRes1 = await processTransactionalOfflineQueue({
      queue: [tamperedItem, validItem],
      existingIdempotencyRecords: [],
      handlers: {
        sale: async (payload, item) => {
          const r = await h.postJson(
            '/api/erp/sales/post',
            { idempotencyKey: item.idempotencyKey, sale: payload },
            cashAuth
          );
          return r.status === 200
            ? { success: true, status: r.data.status, resultDocId: r.data.resultDocId }
            : { success: false, status: 'failed', error: r.data.code || r.data.error };
        },
      },
    });

    expect(syncRes1.failedCount).toBe(1);
    expect(syncRes1.appliedCount).toBe(1);
    expect(syncRes1.updatedQueue.find((q) => q.id === tamperedItem.id)?.errorMsg).toBe('PRICE_TAMPERING_DETECTED');

    // Duplicate replay of validItem with existing idempotency records MUST ignore cleanly (0 new stock deducted)
    const syncRes2 = await processTransactionalOfflineQueue({
      queue: [validItem],
      existingIdempotencyRecords: syncRes1.newIdempotencyRecords,
      handlers: {
        sale: async () => {
          throw new Error('Should not re-dispatch already synced idempotencyKey');
        },
      },
    });
    expect(syncRes2.duplicateCount).toBe(1);
    expect(Number(cluster.getRows('stock_balances')[0].onHandQty)).toBe(8);

    // Revoke session via logout, then replay offline item -> rejected 401 SESSION_REVOKED
    await h.postJson('/api/auth/logout', {}, cashAuth);
    const revokedReplay = await h.postJson(
      '/api/erp/sales/post',
      { idempotencyKey: 'off_after_logout', sale: validItem.payload },
      cashAuth
    );
    expect(revokedReplay.status).toBe(401);
    expect(revokedReplay.data.code).toBe('SESSION_REVOKED');
  });

  it('V11-11 [Config & UI Safety]: getFirebaseProjectConfig returns configured:false when missing and missing branch never passes manager filter', () => {
    const missingCfg = getFirebaseProjectConfig(
      path.join('/tmp', 'nonexistent_razt_firebase_applet_config_v11.json'),
      {}
    );
    expect(missingCfg.configured).toBe(false);

    const staff = [
      { id: 'u1', role: 'store_manager', active: true, assignedLocationId: '' },
      { id: 'u2', role: 'store_manager', active: true, assignedLocationId: 'loc_main' },
      { id: 'u3', role: 'super_admin', active: true, assignedLocationId: '' },
    ];
    const currentLocationId = 'loc_branch_2';
    const eligible = staff.filter(
      (u) =>
        u.active !== false &&
        ['super_admin', 'branch_admin', 'store_manager', 'accountant'].includes(u.role) &&
        (u.role === 'super_admin' ||
          u.assignedLocationId === 'all' ||
          (Boolean(u.assignedLocationId) && u.assignedLocationId === currentLocationId))
    );
    expect(eligible.map((u) => u.id)).toEqual(['u3']);
  });

  // -------------------------------------------------------------------------
  // 6. FULL-CYCLE PRODUCTION E2E SMOKE TEST + 12/12 INTEGRITY CHECK
  // -------------------------------------------------------------------------
  it('V11-12 [Production Full-Cycle Smoke Test]: PO -> GRN -> Staging -> Supplier Invoice -> Sale (multi-tender AR) -> Customer Payment -> Return -> Supplier Payment -> Cash Expense -> Period Close -> 12/12 Integrity Clean', async () => {
    const cluster = new AcidSqlCluster();
    seedBaseMySql(cluster);

    const fab = makeFabric({ id: 'fab_smoke_1', code: 'SMK-101', costPrice: 500, retailPrice: 1200, taxRatePercent: 5 });
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('suppliers', [
      {
        id: 'sup_smoke_1',
        name: 'Royal Ceylon Mills',
        phone: '0112233445',
        email: 'ar@royalmills.lk',
        address: 'Colombo 11',
        taxNumber: 'VAT-1001',
        paymentTermsDays: 30,
        outstandingPayable: 0,
      },
    ]);
    cluster.seedTable('customers', [
      {
        id: 'cust_smoke_1',
        name: 'Amaya Bridal',
        phone: '0771112233',
        totalPurchases: 0,
        totalPaid: 0,
        outstandingBalance: 0,
        creditLimit: 50000,
        loyaltyPoints: 0,
        storeCreditBalance: 0,
      },
    ]);
    cluster.seedTable('customer_credit_accounts', [
      {
        customerId: 'cust_smoke_1',
        creditLimit: 50000,
        outstandingBalance: 0,
        status: 'active',
        updatedAt: `${TEST_DATE}T08:00:00Z`,
      },
    ]);
    cluster.seedTable('bank_accounts', [
      { id: 'bank_smoke_1', bankName: 'Commercial Bank', accountNumber: '100200300', locationId: 'loc_main', balance: 250000 },
    ]);
    const po = {
      id: 'po_smoke_1',
      poNumber: 'PO-SMK-001',
      supplierId: 'sup_smoke_1',
      supplierName: 'Royal Ceylon Mills',
      locationId: 'loc_main',
      date: '2026-11-10',
      expectedDeliveryDate: '2026-11-12',
      status: 'approved',
      items: [
        { id: 'poi_1', fabricId: fab.id, fabricName: fab.name, fabricCode: fab.code, orderedMeters: 40, unitCostRate: 500, totalCost: 20000 },
      ],
      totalAmount: 20000,
      notes: 'Production smoke PO',
    };
    cluster.seedTable('inward_purchase_orders', [po]);

    const h = await createHttpHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const adminLogin = await h.postJson('/api/auth/login', { username: 'admin', password: 'admin_pass_123' });
    const auth = { Authorization: `Bearer ${adminLogin.data.token}` };

    // 1. GRN (40m @ 500 = 20,000 into back_store)
    const grn = {
      id: 'grn_smoke_1',
      grnNumber: 'GRN-SMK-001',
      poId: po.id,
      poNumber: po.poNumber,
      supplierId: 'sup_smoke_1',
      supplierName: 'Royal Ceylon Mills',
      locationId: 'loc_main',
      date: '2026-11-12',
      items: [
        {
          id: 'grni_1',
          poItemId: 'poi_1',
          fabricId: fab.id,
          fabricIdTarget: fab.id,
          fabricName: fab.name,
          fabricCode: fab.code,
          billedMeters: 40,
          actualMetersReceived: 40,
          shortageMeters: 0,
          rejectedMeters: 0,
          acceptedMeters: 40,
          unitCostRate: 500,
          lineAcceptedAmount: 20000,
        },
      ],
      totalAcceptedAmount: 20000,
      totalShortageMeters: 0,
      inspectedBy: 'Super Admin',
      status: 'verified_stocked',
    };
    expect((await h.postJson('/api/erp/purchasing/grn', { idempotencyKey: 'smk_grn_1', grn }, auth)).status).toBe(200);

    // 2. Stage 30m from back_store to showroom
    expect(
      (
        await h.postJson(
          '/api/erp/stock/adjust',
          {
            fabricId: fab.id,
            fabricName: fab.name,
            branchId: 'loc_main',
            warehouseLocationId: 'wh_loc_main_back_store',
            deltaQty: -30,
            movementType: 'stock_adjustment',
            reason: 'Stage to showroom',
            idempotencyKey: 'smk_adj_out',
          },
          auth
        )
      ).status
    ).toBe(200);
    expect(
      (
        await h.postJson(
          '/api/erp/stock/adjust',
          {
            fabricId: fab.id,
            fabricName: fab.name,
            branchId: 'loc_main',
            warehouseLocationId: 'wh_loc_main_showroom',
            deltaQty: 30,
            unitCost: 500,
            movementType: 'stock_adjustment',
            reason: 'Receive in showroom',
            idempotencyKey: 'smk_adj_in',
          },
          auth
        )
      ).status
    ).toBe(200);

    // 3. Supplier Invoice (20,000)
    expect(
      (
        await h.postJson(
          '/api/erp/purchasing/invoice',
          {
            idempotencyKey: 'smk_sinv_1',
            existingCount: 0,
            invoice: {
              id: 'sinv_smoke_1',
              invoiceNumber: 'SINV-SMK-001',
              supplierBillNumber: 'RM-991',
              supplierId: 'sup_smoke_1',
              supplierName: 'Royal Ceylon Mills',
              purchaseOrderId: po.id,
              poNumber: po.poNumber,
              grnId: grn.id,
              grnNumber: grn.grnNumber,
              locationId: 'loc_main',
              invoiceDate: '2026-11-13',
              dueDate: '2026-12-13',
              lines: [
                {
                  id: 'sil_1',
                  poItemId: 'poi_1',
                  grnItemId: 'grni_1',
                  fabricId: fab.id,
                  fabricName: fab.name,
                  fabricCode: fab.code,
                  billedQty: 40,
                  billedUnitCost: 500,
                  taxPercent: 0,
                  taxAmount: 0,
                  lineTotal: 20000,
                },
              ],
              subtotal: 20000,
              taxTotal: 0,
              grandTotal: 20000,
              paidAmount: 0,
              balanceDue: 20000,
              status: 'posted',
            },
          },
          auth
        )
      ).status
    ).toBe(200);

    // 4. Multi-tender Sale (10m @ 1200 + 5% tax = 12,600: 7,600 cash + 5,000 AR credit)
    expect(
      (
        await h.postJson(
          '/api/erp/sales/post',
          {
            idempotencyKey: 'smk_sale_1',
            sale: {
              id: 'sale_smoke_1',
              invoiceNumber: 'INV-SMK-001',
              locationId: 'loc_main',
              customerId: 'cust_smoke_1',
              customerName: 'Amaya Bridal',
              customerPhone: '0771112233',
              date: '2026-11-14',
              items: [{ fabric: fab, quantity: 10, unitPrice: 1200, discountPercent: 0, taxRatePercent: 5 }],
              subtotal: 12000,
              discountTotal: 0,
              taxTotal: 600,
              taxBreakdown: [{ taxRate: 5, taxableAmount: 12000, taxAmount: 600 }],
              grandTotal: 12600,
              payments: { cash: 7600, card: 0, cheque: 0, creditHandExchange: 5000, upiOnline: 0 },
              paymentStatus: 'partial',
              cashierName: 'Super Admin',
            },
          },
          auth
        )
      ).status
    ).toBe(200);

    // 5. Customer AR Payment (2,000 cash -> remaining AR = 3,000)
    expect(
      (
        await h.postJson(
          '/api/erp/credit/payment',
          {
            idempotencyKey: 'smk_cpay_1',
            txId: 'cctx_smk_1',
            customerId: 'cust_smoke_1',
            customerName: 'Amaya Bridal',
            locationId: 'loc_main',
            amount: 2000,
            paymentMode: 'cash',
            referenceNumber: 'RCPT-SMK-1',
          },
          auth
        )
      ).status
    ).toBe(200);

    // 6. Partial Return (2m @ 1260 incl 5% tax = 2,520 cash refund)
    expect(
      (
        await h.postJson(
          '/api/erp/returns/post',
          {
            idempotencyKey: 'smk_ret_1',
            returnRecord: {
              id: 'ret_smoke_1',
              returnNumber: 'RET-SMK-001',
              originalSaleId: 'sale_smoke_1',
              originalInvoiceNumber: 'INV-SMK-001',
              locationId: 'loc_main',
              customerId: 'cust_smoke_1',
              customerName: 'Amaya Bridal',
              date: '2026-11-15',
              type: 'cash_refund',
              returnedItems: [
                { fabricId: fab.id, fabricName: fab.name, fabricCode: fab.code, quantity: 2, unitPrice: 1200, refundAmount: 2520 },
              ],
              totalRefundValue: 2520,
              taxReversedTotal: 120,
              differenceAmount: -2520,
              settlementMethod: 'cash',
              processedBy: 'Super Admin',
            },
          },
          auth
        )
      ).status
    ).toBe(200);

    // 7. Supplier Payment (12,000 bank_transfer -> remaining AP = 8,000)
    expect(
      (
        await h.postJson(
          '/api/erp/purchasing/payment',
          {
            idempotencyKey: 'smk_spay_1',
            paymentId: 'spay_smk_1',
            supplierId: 'sup_smoke_1',
            supplierName: 'Royal Ceylon Mills',
            locationId: 'loc_main',
            date: '2026-11-16',
            amount: 12000,
            paymentMethod: 'bank_transfer',
            referenceNumber: 'NEFT-SMK-1',
          },
          auth
        )
      ).status
    ).toBe(200);

    // 8. Cash Expense (350 petty cash)
    expect(
      (
        await h.postJson(
          '/api/erp/cash/expense',
          {
            idempotencyKey: 'smk_exp_1',
            cashTx: {
              id: 'cash_smk_1',
              date: '2026-11-17',
              locationId: 'loc_main',
              type: 'cash_out',
              category: 'petty_cash',
              amount: 350,
              description: 'Packaging ribbons',
              handledBy: 'Super Admin',
              fromType: 'cash_drawer',
            },
          },
          auth
        )
      ).status
    ).toBe(200);

    // 9. Accounting Period Close + 12/12 Integrity Check
    const fpRow = cluster.getRows('fiscal_periods')[0];
    expect(
      (
        await h.postJson(
          '/api/erp/accounting/close-period',
          {
            idempotencyKey: 'smk_close_1',
            fiscalPeriod: fpRow,
            locationId: 'loc_main',
          },
          auth
        )
      ).status
    ).toBe(200);

    const integrityRes = await h.postJson('/api/erp/integrity-check', {}, auth);
    expect(integrityRes.status).toBe(200);
    expect(
      (integrityRes.data.report.invariants || []).filter((c: any) => c.status !== 'PASS')
    ).toEqual([]);
    expect(integrityRes.data.report.overallStatus).toBe('PASS');
    expect(integrityRes.data.report.criticalCount).toBe(0);
    expect(integrityRes.data.report.warningCount).toBe(0);

    // Verify exact subledger & inventory ending balances directly from DB rows
    const creditAcc = cluster.getRows('customer_credit_accounts').find((c) => c.customerId === 'cust_smoke_1');
    expect(round2(creditAcc?.outstandingBalance)).toBe(3000);
    const supRow = cluster.getRows('suppliers').find((s) => s.id === 'sup_smoke_1');
    expect(round2(supRow?.outstandingPayable)).toBe(8000);
    const bsBal = cluster.getRows('stock_balances').find((b) => b.warehouseLocationId === 'wh_loc_main_back_store');
    const srBal = cluster.getRows('stock_balances').find((b) => b.warehouseLocationId === 'wh_loc_main_showroom');
    const retBal = cluster.getRows('stock_balances').find((b) => b.warehouseLocationId === 'wh_loc_main_returns');
    expect(round2(bsBal?.onHandQty)).toBe(10);
    expect(round2(srBal?.onHandQty)).toBe(20);
    expect(round2(retBal?.onHandQty)).toBe(2);
    expect(round2((bsBal?.onHandQty || 0) + (srBal?.onHandQty || 0) + (retBal?.onHandQty || 0))).toBe(32);
  });
});
