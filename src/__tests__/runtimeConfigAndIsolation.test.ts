import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { registerErpServerRoutes } from '../server/erpRoutes';
import {
  buildDevMysqlFallbackDefaults,
  isProductionNodeEnv,
  isSelfHostedDbConfigEnabled,
  resolveAuthoritativeBackendConstraint,
  resolveSessionSecret,
  validateProductionStartupConfig,
} from '../server/runtimeConfig';
import {
  buildServerOwnedMysqlConfig,
  openPinnedMySqlConnection,
} from '../server/mysqlSecurityTransport';
import {
  createApiRateLimiter,
  parseTrustProxySetting,
  resolveTrustedClientIp,
} from '../server/rateLimiter';
import {
  readPersistedBackendAuthority,
  resolveSystemDatabaseState,
  writePersistedBackendAuthority,
} from '../server/backendAuthorityStore';
import { getFirebaseProjectConfig } from '../server/firebaseAdmin';
import { registerSystemProvisioningRoutes } from '../server/systemProvisioningRoutes';
import { parseAndValidateFirebaseJson } from '../components/settings/DatabaseSetupWizardModal';
import {
  fetchSystemCapabilities,
  getLastCapabilitiesError,
  getSafeClientDbConfig,
  sanitizeDatabaseConfigForStorage,
} from '../lib/mysqlAdapter';
import {
  isMySqlBootstrapEligible,
  issueSessionTokenForUser,
  sealMySqlBootstrapState,
  verifyServerBootstrapSecret,
} from '../server/erpAuth';
import { isFirestoreBootstrapMode } from '../server/firestoreAuth';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';

const TEST_SECRET = 'runtime_config_test_signing_secret_32_bytes_min';

async function createRouteHarness(opts?: {
  signingSecret?: string;
  env?: Record<string, string | undefined>;
  cluster?: AcidSqlCluster;
  fsCluster?: AcidFirestoreCluster;
}) {
  const cluster = opts?.cluster || new AcidSqlCluster();
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  registerErpServerRoutes({
    app,
    signingSecret: opts?.signingSecret ?? TEST_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: (bodyCfg, cfgOpts) => {
      const res = buildServerOwnedMysqlConfig({
        bodyConfig: bodyCfg,
        authRole: cfgOpts?.authRole,
        isBootstrap: cfgOpts?.isBootstrap,
        env: opts?.env || process.env,
      });
      if (!res.allowed || !res.config) {
        const err = new Error(res.error || 'Blocked') as Error & {
          code?: string;
          statusCode?: number;
        };
        err.code = res.code;
        err.statusCode = res.statusCode || 403;
        throw err;
      }
      return res.config;
    },
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: cluster.createConnection,
    ...(opts?.fsCluster
      ? {
          firestoreAdmin: {
            db: opts.fsCluster.db,
          },
        }
      : {}),
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Port bind failed');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    post: async (path: string, body: any, headers: Record<string, string> = {}) => {
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    },
    get: async (path: string, headers: Record<string, string> = {}) => {
      const res = await fetch(`${baseUrl}${path}`, { method: 'GET', headers });
      return { status: res.status, data: await res.json() };
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('Runtime Config, Production Fail-Closed Defaults & Backend Exclusivity', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('fails closed when SESSION_SECRET is missing, short, or placeholder in NODE_ENV=production', () => {
    expect(() => resolveSessionSecret({ NODE_ENV: 'production' })).toThrow('PRODUCTION_CONFIG_ERROR');
    expect(() =>
      resolveSessionSecret({ NODE_ENV: 'production', SESSION_SECRET: 'too_short_secret' })
    ).toThrow('PRODUCTION_CONFIG_ERROR');
    expect(() =>
      resolveSessionSecret({
        NODE_ENV: 'production',
        SESSION_SECRET: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      })
    ).toThrow('PRODUCTION_CONFIG_ERROR');
    expect(() =>
      resolveSessionSecret({
        NODE_ENV: 'production',
        SESSION_SECRET: 'placeholder_secret_that_is_over_32_characters_long',
      })
    ).toThrow('PRODUCTION_CONFIG_ERROR');

    const validProd = resolveSessionSecret({
      NODE_ENV: 'production',
      SESSION_SECRET: '9f8e7d6c5b4a39281716151413121110_prod_entropy_ok',
    });
    expect(validProd.source).toBe('env');

    // Development uses ephemeral in-memory randomBytes without requiring env vars
    const devSecret = resolveSessionSecret({ NODE_ENV: 'development' });
    expect(devSecret.source).toBe('dev_ephemeral');
    expect(devSecret.secret.length).toBeGreaterThanOrEqual(64);
  });

  it('validates complete production readiness and refuses partial MySQL or weak bootstrap configs', () => {
    const missingSecret = validateProductionStartupConfig(
      { NODE_ENV: 'production' },
      { firebaseConfigured: true }
    );
    expect(missingSecret.valid).toBe(false);
    expect(missingSecret.errors.some((e) => e.includes('SESSION_SECRET'))).toBe(true);

    const partialMysql = validateProductionStartupConfig(
      {
        NODE_ENV: 'production',
        SESSION_SECRET: '9f8e7d6c5b4a39281716151413121110_prod_entropy_ok',
        MYSQL_HOST: 'db.prod.example.com',
        MYSQL_USER: 'erp_user',
      },
      { firebaseConfigured: true }
    );
    expect(partialMysql.valid).toBe(false);
    expect(partialMysql.errors.some((e) => e.includes('Incomplete server MySQL configuration'))).toBe(true);

    const weakBootstrap = validateProductionStartupConfig(
      {
        NODE_ENV: 'production',
        SESSION_SECRET: '9f8e7d6c5b4a39281716151413121110_prod_entropy_ok',
        ERP_BOOTSTRAP_ENABLED: 'true',
        ERP_BOOTSTRAP_SECRET: 'placeholder_123456',
      },
      { firebaseConfigured: true }
    );
    expect(weakBootstrap.valid).toBe(false);
    expect(weakBootstrap.errors.some((e) => e.includes('ERP_BOOTSTRAP_SECRET'))).toBe(true);

    const lockedMysqlNoCreds = validateProductionStartupConfig(
      {
        NODE_ENV: 'production',
        SESSION_SECRET: '9f8e7d6c5b4a39281716151413121110_prod_entropy_ok',
        ERP_AUTHORITATIVE_BACKEND: 'mysql',
      },
      { firebaseConfigured: true }
    );
    expect(lockedMysqlNoCreds.valid).toBe(false);
    expect(lockedMysqlNoCreds.errors.some((e) => e.includes('ERP_AUTHORITATIVE_BACKEND=mysql'))).toBe(true);

    const validFirestoreProd = validateProductionStartupConfig(
      {
        NODE_ENV: 'production',
        SESSION_SECRET: '9f8e7d6c5b4a39281716151413121110_prod_entropy_ok',
        ERP_AUTHORITATIVE_BACKEND: 'firestore',
      },
      { firebaseConfigured: true }
    );
    expect(validFirestoreProd.valid).toBe(true);
    expect(validFirestoreProd.selfHostedDbConfigEnabled).toBe(false);

    // Clean first-run production boot without DB config or backend lock boots into Setup Wizard (warning, not error)
    const cleanFirstRunProd = validateProductionStartupConfig(
      {
        NODE_ENV: 'production',
        SESSION_SECRET: '9f8e7d6c5b4a39281716151413121110_prod_entropy_ok',
      },
      { firebaseConfigured: false }
    );
    expect(cleanFirstRunProd.valid).toBe(true);
    expect(cleanFirstRunProd.warnings.some((w) => w.includes('FIRST_RUN_SETUP_REQUIRED'))).toBe(true);
  });

  it('defaults ERP_SELF_HOSTED_DB_CONFIG to disabled and blocks client MySQL config/connectionUri in production', () => {
    expect(isSelfHostedDbConfigEnabled({})).toBe(false);
    expect(isSelfHostedDbConfigEnabled({ ERP_SELF_HOSTED_DB_CONFIG: 'false' })).toBe(false);
    expect(isSelfHostedDbConfigEnabled({ ERP_SELF_HOSTED_DB_CONFIG: 'true' })).toBe(true);

    expect(() => buildDevMysqlFallbackDefaults({ NODE_ENV: 'production' })).toThrow(
      'PRODUCTION_CONFIG_ERROR'
    );

    const prodEnv = {
      NODE_ENV: 'production',
      MYSQL_HOST: 'prod-db.internal.example',
      MYSQL_PORT: '3306',
      MYSQL_USER: 'erp_prod_rw',
      MYSQL_PASSWORD: 'StrongProdPassword!99',
      MYSQL_DATABASE: 'razt_erp_prod',
    };

    // Blocks host, password, AND connectionUri from browser in production
    const blockedUri = buildServerOwnedMysqlConfig({
      bodyConfig: { connectionUri: 'mysql://attacker:pw@evil.example.com:3306/db' },
      authRole: 'super_admin',
      env: prodEnv,
    });
    expect(blockedUri.allowed).toBe(false);
    expect(blockedUri.statusCode).toBe(403);
    expect(blockedUri.code).toBe('CLIENT_MYSQL_CONFIG_FORBIDDEN');

    // Server env config succeeds in production with TLS enabled by default
    const okProd = buildServerOwnedMysqlConfig({
      bodyConfig: { activeProvider: 'mysql' },
      authRole: 'cashier',
      env: prodEnv,
    });
    expect(okProd.allowed).toBe(true);
    expect(okProd.config?.host).toBe('prod-db.internal.example');
    expect(okProd.config?.ssl).toBeDefined();
    expect(okProd.config?.ssl?.rejectUnauthorized).toBe(true);

    // Even when ERP_SELF_HOSTED_DB_CONFIG=true in production, missing server env vars MUST NOT fall back to dev defaults
    const noFallthrough = buildServerOwnedMysqlConfig({
      bodyConfig: { activeProvider: 'mysql' },
      authRole: 'super_admin',
      env: {
        NODE_ENV: 'production',
        ERP_SELF_HOSTED_DB_CONFIG: 'true',
      },
    });
    expect(noFallthrough.allowed).toBe(false);
    expect(noFallthrough.statusCode).toBe(503);
    expect(noFallthrough.code).toBe('MYSQL_SERVER_NOT_CONFIGURED');
  });

  it('rejects weak/placeholder ERP_BOOTSTRAP_SECRET and prevents bootstrap reopening when operational tables contain rows', async () => {
    const weakBoot = verifyServerBootstrapSecret({
      providedSecret: 'placeholder_secret_123',
      env: {
        ERP_BOOTSTRAP_ENABLED: 'true',
        ERP_BOOTSTRAP_SECRET: 'placeholder_secret_123',
      },
    });
    expect(weakBoot.valid).toBe(false);

    // MySQL: zero staff_users, but sales already has a row -> bootstrap MUST remain closed
    const cluster = new AcidSqlCluster();
    cluster.seedTable('staff_users', []);
    cluster.seedTable('store_settings', []);
    cluster.seedTable('sales', [{ id: 'sale_historical_1', grandTotal: 500 }]);
    const conn = await cluster.createConnection();
    const eligibleWithSales = await isMySqlBootstrapEligible(conn);
    expect(eligibleWithSales.eligible).toBe(false);

    // Even after sealing explicitly, bootstrap never reopens when staff/tables cleared
    await sealMySqlBootstrapState(conn, 'usr_superadmin');
    const eligibleSealed = await isMySqlBootstrapEligible(conn);
    expect(eligibleSealed.eligible).toBe(false);
    await conn.end();

    // Firestore: zero staffUsers, but sales has a doc -> bootstrap MUST remain closed
    const fsCluster = new AcidFirestoreCluster();
    await fsCluster.db.runTransaction(async (tx) => {
      tx.set(fsCluster.db.collection('sales').doc('s_1'), { id: 's_1', grandTotal: 100 });
    });
    const fsEligible = await isFirestoreBootstrapMode(fsCluster.db, {
      providedSecret: 'very_strong_bootstrap_secret_1234',
      env: {
        ERP_BOOTSTRAP_ENABLED: 'true',
        ERP_BOOTSTRAP_SECRET: 'very_strong_bootstrap_secret_1234',
      },
    });
    expect(fsEligible).toBe(false);
  });

  it('enforces backend mutual exclusivity (ERP_AUTHORITATIVE_BACKEND) and blocks unsupported providers', async () => {
    process.env.ERP_AUTHORITATIVE_BACKEND = 'mysql';
    expect(resolveAuthoritativeBackendConstraint().backend).toBe('mysql');

    const harness = await createRouteHarness();
    try {
      const unsupported = await harness.post('/api/erp/sales/post', {
        config: { activeProvider: 'postgresql' },
        sale: { id: 's_1', locationId: 'loc_main', grandTotal: 100, items: [{ fabricId: 'fab_1', quantity: 1, unitPrice: 100 }] },
      });
      expect(unsupported.status).toBe(400);
      expect(unsupported.data.code).toBe('UNSUPPORTED_AUTHORITATIVE_PROVIDER');

      const mismatch = await harness.post('/api/erp/sales/post', {
        config: { activeProvider: 'firestore' },
        sale: { id: 's_1', locationId: 'loc_main', grandTotal: 100, items: [{ fabricId: 'fab_1', quantity: 1, unitPrice: 100 }] },
      });
      expect(mismatch.status).toBe(409);
      expect(mismatch.data.code).toBe('AUTHORITATIVE_BACKEND_MISMATCH');

      const opCommitMismatch = await harness.post('/api/erp/operational/commit', {
        operations: [],
      });
      expect(opCommitMismatch.status).toBe(409);
      expect(opCommitMismatch.data.code).toBe('AUTHORITATIVE_BACKEND_MISMATCH');
    } finally {
      await harness.close();
    }
  });

  it('fails closed on GET /api/auth/session and production routes if secrets or backend DB are unavailable', async () => {
    process.env.NODE_ENV = 'production';
    expect(isProductionNodeEnv()).toBe(true);

    // 1. Weak signingSecret in production blocks routes cleanly (503 PRODUCTION_CONFIG_ERROR)
    const weakHarness = await createRouteHarness({
      signingSecret: 'short',
    });
    try {
      const blocked = await weakHarness.post('/api/erp/query/sales', {
        config: { activeProvider: 'mysql' },
      });
      expect(blocked.status).toBe(503);
      expect(blocked.data.code).toBe('PRODUCTION_CONFIG_ERROR');
    } finally {
      await weakHarness.close();
    }

    // 2. Failing MySQL connection on GET /api/auth/session fails CLOSED (503 AUTH_DB_UNAVAILABLE) rather than returning authenticated: true
    const brokenCluster = new AcidSqlCluster();
    const brokenConn = await brokenCluster.createConnection();
    await brokenConn.end();
    const prodEnv = {
      NODE_ENV: 'production',
      MYSQL_HOST: 'prod-db.internal.example',
      MYSQL_PORT: '3306',
      MYSQL_USER: 'erp_prod_rw',
      MYSQL_PASSWORD: 'StrongProdPassword!99',
      MYSQL_DATABASE: 'razt_erp_prod',
    };
    const token = issueSessionTokenForUser(
      {
        id: 'usr_cashier',
        username: 'cashier',
        name: 'Cashier',
        role: 'cashier',
        assignedLocationId: 'loc_main',
        sessionVersion: 1,
      },
      TEST_SECRET
    );
    const app = express();
    app.use(express.json());
    registerErpServerRoutes({
      app,
      signingSecret: TEST_SECRET,
      apiRateLimiter: (_req, _res, next) => next(),
      getMysqlConfig: (bodyCfg) =>
        buildServerOwnedMysqlConfig({ bodyConfig: bodyCfg, env: prodEnv }).config,
      isPrivateOrRestrictedHost: () => null,
      formatMySqlError: (err) => err?.message || 'Down',
      createConnection: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    const srv = http.createServer(app);
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const addr = srv.address();
    if (!addr || typeof addr === 'string') throw new Error('Port bind failed');
    try {
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/auth/session?provider=mysql`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      expect(res.status).toBe(503);
      expect(data.authenticated).toBe(false);
      expect(data.code).toBe('AUTH_DB_UNAVAILABLE');
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
    }
  });

  it('works safely in development with ERP_SELF_HOSTED_DB_CONFIG=false, MYSQL_ALLOW_PRIVATE_SERVER_HOST=false, TRUST_PROXY=false and unset MYSQL_*/REDIS_URL/secrets, while failing closed in production', async () => {
    const devSafeEnv: Record<string, string | undefined> = {
      NODE_ENV: 'development',
      ERP_SELF_HOSTED_DB_CONFIG: 'false',
      MYSQL_ALLOW_PRIVATE_SERVER_HOST: 'false',
      TRUST_PROXY: 'false',
      // Intentionally unset: MYSQL_*, MYSQL_SSL_CA, REDIS_URL, SESSION_SECRET, ERP_BOOTSTRAP_SECRET
    };

    // 1. Development startup config validates cleanly on Firestore without MySQL/Redis/secrets
    const devValidation = validateProductionStartupConfig(devSafeEnv, { firebaseConfigured: true });
    expect(devValidation.valid).toBe(true);
    expect(devValidation.isProduction).toBe(false);
    expect(devValidation.selfHostedDbConfigEnabled).toBe(false);
    expect(devValidation.mysqlServerConfigured).toBe(false);

    // 2. Ephemeral dev SESSION_SECRET works in memory; rate limiter runs cleanly in memory; TRUST_PROXY=false blocks spoofing
    const devSecret = resolveSessionSecret(devSafeEnv);
    expect(devSecret.source).toBe('dev_ephemeral');
    expect(devSecret.secret.length).toBeGreaterThanOrEqual(64);

    const devLimiter = createApiRateLimiter({
      trustProxy: devSafeEnv.TRUST_PROXY,
      redisUrl: devSafeEnv.REDIS_URL,
    });
    expect(devLimiter.getStoreMode?.()).toBe('memory');

    const trustPolicy = parseTrustProxySetting(devSafeEnv.TRUST_PROXY);
    expect(trustPolicy.enabled).toBe(false);
    expect(
      resolveTrustedClientIp(
        {
          headers: { 'x-forwarded-for': '203.0.113.10' },
          socket: { remoteAddress: '198.51.100.20' } as any,
        },
        trustPolicy
      )
    ).toBe('198.51.100.20');

    // 3. Even in development, ERP_SELF_HOSTED_DB_CONFIG=false blocks browser-supplied MySQL host/credentials
    const devClientOverride = buildServerOwnedMysqlConfig({
      bodyConfig: {
        activeProvider: 'mysql',
        host: 'attacker.db.example',
        username: 'root',
        password: 'pw',
      },
      authRole: 'super_admin',
      env: devSafeEnv,
    });
    expect(devClientOverride.allowed).toBe(false);
    expect(devClientOverride.statusCode).toBe(403);
    expect(devClientOverride.code).toBe('CLIENT_MYSQL_CONFIG_FORBIDDEN');

    // Client adapter also strips connection overrides when self-hosted mode is disabled
    expect(
      getSafeClientDbConfig({
        activeProvider: 'mysql',
        host: 'localhost',
        username: 'root',
        password: 'secret',
        connectionUri: 'mysql://root:secret@localhost:3306/db',
      })
    ).toEqual({ activeProvider: 'mysql' });

    // 4. MYSQL_ALLOW_PRIVATE_SERVER_HOST=false blocks private/loopback/internal hosts and DNS-resolved private IPs
    await expect(
      openPinnedMySqlConnection(
        {
          host: 'internal-db.local',
          port: 3306,
          user: 'erp',
          password: 'pw',
          database: 'textile_pos_erp',
          connectTimeout: 5000,
          source: 'server_env',
        },
        {
          env: devSafeEnv,
          dnsLookup: async () => [{ address: '10.0.0.12', family: 4 }],
          connectFn: async () => ({}) as any,
        }
      )
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });

    await expect(
      openPinnedMySqlConnection(
        {
          host: 'db.private-vpc.example',
          port: 3306,
          user: 'erp',
          password: 'pw',
          database: 'textile_pos_erp',
          connectTimeout: 5000,
          source: 'server_env',
        },
        {
          env: devSafeEnv,
          dnsLookup: async () => [{ address: '10.0.0.12', family: 4 }],
          connectFn: async () => ({}) as any,
        }
      )
    ).rejects.toMatchObject({ code: 'SSRF_DNS_PRIVATE_IP' });

    // 5. Bootstrap remains disabled & fails closed when ERP_BOOTSTRAP_SECRET is unset or < 16 chars
    expect(verifyServerBootstrapSecret({ providedSecret: 'anything', env: devSafeEnv }).valid).toBe(false);
    expect(
      verifyServerBootstrapSecret({
        providedSecret: 'short_12_chr',
        env: { ...devSafeEnv, ERP_BOOTSTRAP_ENABLED: 'true', ERP_BOOTSTRAP_SECRET: 'short_12_chr' },
      }).valid
    ).toBe(false);

    // 6. Switching ONLY NODE_ENV=production on the exact same unset env MUST fail closed with zero fallbacks
    const prodUnsetEnv = { ...devSafeEnv, NODE_ENV: 'production' };
    const prodValidation = validateProductionStartupConfig(prodUnsetEnv, { firebaseConfigured: true });
    expect(prodValidation.valid).toBe(false);
    expect(prodValidation.errors.some((e) => e.includes('SESSION_SECRET'))).toBe(true);
    expect(() => resolveSessionSecret(prodUnsetEnv)).toThrow('PRODUCTION_CONFIG_ERROR');

    const prodNoMysql = buildServerOwnedMysqlConfig({
      bodyConfig: { activeProvider: 'mysql' },
      authRole: 'super_admin',
      env: prodUnsetEnv,
    });
    expect(prodNoMysql.allowed).toBe(false);
    expect(prodNoMysql.statusCode).toBe(503);
    expect(prodNoMysql.code).toBe('MYSQL_SERVER_NOT_CONFIGURED');

    const prodClientOverride = buildServerOwnedMysqlConfig({
      bodyConfig: { activeProvider: 'mysql', host: '127.0.0.1' },
      authRole: 'super_admin',
      env: prodUnsetEnv,
    });
    expect(prodClientOverride.allowed).toBe(false);
    expect(prodClientOverride.statusCode).toBe(403);
    expect(prodClientOverride.code).toBe('CLIENT_MYSQL_CONFIG_FORBIDDEN');
  });

  it('resolves all 4 database startup states and persists single authoritative backend across restarts', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'razt-prov-'));
    try {
      const authorityFilePath = path.join(tmpDir, 'erp-authority.json');
      const firebaseConfigPath = path.join(tmpDir, 'firebase-applet-config.json');

      // 1. Neither configured -> setupRequired
      expect(
        resolveSystemDatabaseState({
          env: {},
          firebaseConfigured: false,
          authorityFilePath,
        })
      ).toMatchObject({
        setupRequired: true,
        conflict: false,
        effectiveAuthoritativeBackend: null,
      });

      // 2. Firebase only -> Firestore authoritative
      expect(
        resolveSystemDatabaseState({
          env: {},
          firebaseConfigured: true,
          authorityFilePath,
        })
      ).toMatchObject({
        setupRequired: false,
        conflict: false,
        effectiveAuthoritativeBackend: 'firestore',
      });

      // 3. MySQL only -> MySQL authoritative
      const mysqlOnlyEnv = {
        MYSQL_HOST: 'db.prod.example.com',
        MYSQL_USER: 'erp_user',
        MYSQL_PASSWORD: 'StrongPassword!123',
      };
      expect(
        resolveSystemDatabaseState({
          env: mysqlOnlyEnv,
          firebaseConfigured: false,
          authorityFilePath,
        })
      ).toMatchObject({
        setupRequired: false,
        conflict: false,
        effectiveAuthoritativeBackend: 'mysql',
      });

      // 4. Both configured without persisted choice -> conflict
      expect(
        resolveSystemDatabaseState({
          env: mysqlOnlyEnv,
          firebaseConfigured: true,
          authorityFilePath,
        })
      ).toMatchObject({
        setupRequired: false,
        conflict: true,
        effectiveAuthoritativeBackend: null,
      });

      // 5. Real HTTP provisioning lifecycle (JSON config -> MySQL fail-closed -> MySQL verified persistence -> enforcement)
      let failMysqlConnect = true;
      const cluster = new AcidSqlCluster();
      const envState: Record<string, string | undefined> = {
        NODE_ENV: 'production',
        ERP_SELF_HOSTED_DB_CONFIG: 'false',
        SESSION_SECRET: TEST_SECRET,
      };
      const app = express();
      app.use(express.json({ limit: '2mb' }));
      registerSystemProvisioningRoutes({
        app,
        apiRateLimiter: (_req, _res, next) => next(),
        signingSecret: TEST_SECRET,
        authorityFilePath,
        firebaseConfigPath,
        env: envState,
        createConnection: async () => {
          if (failMysqlConnect) {
            throw Object.assign(new Error('ECONNREFUSED'), { code: 'ECONNREFUSED' });
          }
          const conn = await cluster.createConnection();
          const origQuery = conn.query.bind(conn);
          (conn as any).query = async (sql: string, params?: any[]) => {
            const trimmed = String(sql || '').trim().toUpperCase();
            if (trimmed === 'SELECT 1') return [[{ '1': 1 }], []];
            if (trimmed.startsWith('USE ')) return [[], []];
            return origQuery(sql, params);
          };
          return conn;
        },
      });
      registerErpServerRoutes({
        app,
        signingSecret: TEST_SECRET,
        apiRateLimiter: (_req, _res, next) => next(),
        getMysqlConfig: (bodyCfg, cfgOpts) =>
          buildServerOwnedMysqlConfig({
            bodyConfig: bodyCfg,
            authRole: cfgOpts?.authRole,
            isBootstrap: cfgOpts?.isBootstrap,
            env: envState,
          }).config,
        resolvePersistedBackend: () =>
          readPersistedBackendAuthority(authorityFilePath)?.authoritativeBackend || null,
        isPrivateOrRestrictedHost: () => null,
        formatMySqlError: (err) => err?.message || 'MySQL Error',
        createConnection: cluster.createConnection,
      });

      const srv = http.createServer(app);
      await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
      const addr = srv.address();
      if (!addr || typeof addr === 'string') throw new Error('Port bind failed');
      const base = `http://127.0.0.1:${addr.port}`;

      try {
        // Initial capabilities: neither configured -> setupRequired, zero secrets leaked
        const cap0 = await (await fetch(`${base}/api/system/capabilities`)).json();
        expect(cap0.setupRequired).toBe(true);
        expect(cap0.conflict).toBe(false);
        expect(JSON.stringify(cap0)).not.toContain('StrongPassword');

        // Runtime firebase web config must be unconfigured when no config file exists
        const webCfg0 = await (await fetch(`${base}/api/system/firebase-web-config`)).json();
        expect(webCfg0).toEqual({ configured: false, config: null });

        // Reject invalid/placeholder Firebase JSON
        const badFb = await fetch(`${base}/api/system/configure-firebase`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ config: { projectId: 'remixed-project-id' } }),
        });
        expect(badFb.status).toBe(400);

        // Accept valid Firebase JSON on initial setup
        const validFbRes = await fetch(`${base}/api/system/configure-firebase`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            config: {
              apiKey: 'AIzaSyTestValidPublicWebKey123456',
              authDomain: 'my-textile-erp.firebaseapp.com',
              projectId: 'my-textile-erp',
              storageBucket: 'my-textile-erp.firebasestorage.app',
              messagingSenderId: '9988776655',
              appId: '1:9988776655:web:abcdef123456',
              firestoreDatabaseId: '(default)',
            },
          }),
        });
        expect(validFbRes.status).toBe(200);
        const validFbData = await validFbRes.json();
        expect(validFbData.capabilities.firebaseConfigured).toBe(true);

        const webCfg1 = await (await fetch(`${base}/api/system/firebase-web-config`)).json();
        expect(webCfg1.configured).toBe(true);
        expect(webCfg1.config?.projectId).toBe('my-textile-erp');

        // Once configured, anonymous callers CANNOT overwrite Firebase config
        const overwriteRes = await fetch(`${base}/api/system/configure-firebase`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            config: {
              apiKey: 'AIzaSyAttackerOverwriteKey123456',
              authDomain: 'evil-erp.firebaseapp.com',
              projectId: 'evil-erp-id',
              appId: '1:111:web:222',
            },
          }),
        });
        expect(overwriteRes.status).toBe(403);
        expect((await overwriteRes.json()).code).toBe('SETUP_ALREADY_CONFIGURED');

        // Reject browser-supplied MySQL creds when ERP_SELF_HOSTED_DB_CONFIG=false
        const blockedBrowserMysql = await fetch(`${base}/api/system/activate-backend`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'mysql',
            config: { host: 'db.attacker.example', username: 'root', password: 'pw' },
          }),
        });
        expect(blockedBrowserMysql.status).toBe(403);
        expect((await blockedBrowserMysql.json()).code).toBe('CLIENT_MYSQL_CONFIG_FORBIDDEN');

        // Configure server-side MYSQL_* env vars -> conflict state until explicitly activated
        envState.MYSQL_HOST = 'db.prod.example.com';
        envState.MYSQL_USER = 'erp_prod_rw';
        envState.MYSQL_PASSWORD = 'StrongServerMysqlPassword!99';
        envState.MYSQL_DATABASE = 'textile_pos_erp';
        const capConflict = await (await fetch(`${base}/api/system/capabilities`)).json();
        expect(capConflict.conflict).toBe(true);
        expect(capConflict.mysqlServerConfigured).toBe(true);
        expect(JSON.stringify(capConflict)).not.toContain('StrongServerMysqlPassword');
        expect(JSON.stringify(capConflict)).not.toContain('db.prod.example.com');

        // If MySQL connection test fails, authority MUST NOT persist
        const failedActivate = await fetch(`${base}/api/system/activate-backend`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: 'mysql' }),
        });
        expect(failedActivate.status).toBe(503);
        expect(readPersistedBackendAuthority(authorityFilePath)).toBeNull();

        // Once MySQL connection succeeds, authority persists server-side and locks capabilities
        failMysqlConnect = false;
        const okActivate = await fetch(`${base}/api/system/activate-backend`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: 'mysql' }),
        });
        expect(okActivate.status).toBe(200);
        const okActivateJson = await okActivate.json();
        expect(okActivateJson.authoritativeBackend).toBe('mysql');
        expect(okActivateJson.capabilities.persistedAuthoritativeBackend).toBe('mysql');
        expect(okActivateJson.capabilities.conflict).toBe(false);
        expect(JSON.stringify(okActivateJson)).not.toContain('StrongServerMysqlPassword');

        // Subsequent ERP calls targeting Firestore are rejected due to persisted MySQL authority
        const mismatchCall = await fetch(`${base}/api/erp/query/sales`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ config: { activeProvider: 'firestore' } }),
        });
        expect(mismatchCall.status).toBe(409);
        expect((await mismatchCall.json()).code).toBe('AUTHORITATIVE_BACKEND_MISMATCH');

        // Unauthenticated attempt to switch back to Firestore is blocked
        const unauthSwitch = await fetch(`${base}/api/system/activate-backend`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: 'firestore' }),
        });
        expect(unauthSwitch.status).toBe(403);

        // Clearing firebase-applet-config.json when persisted authority was firestore MUST fail closed without losing authority lock
        const clearedAuthFile = path.join(tmpDir, 'cleared-authority.json');
        const emptyFbFile = path.join(tmpDir, 'empty-firebase.json');
        fs.writeFileSync(emptyFbFile, '{}', 'utf8');
        writePersistedBackendAuthority({ authoritativeBackend: 'firestore' }, clearedAuthFile);
        expect(
          getFirebaseProjectConfig(emptyFbFile, { GOOGLE_CLOUD_PROJECT: 'cloud-run-env-project' }).configured
        ).toBe(false);
        expect(
          resolveSystemDatabaseState({
            env: { ERP_SELF_HOSTED_DB_CONFIG: 'false' },
            firebaseConfigured: getFirebaseProjectConfig(emptyFbFile, {
              GOOGLE_CLOUD_PROJECT: 'cloud-run-env-project',
            }).configured,
            authorityFilePath: clearedAuthFile,
          })
        ).toMatchObject({
          setupRequired: false,
          firebaseConfigured: false,
          effectiveAuthoritativeBackend: null,
          persistedAuthoritativeBackend: 'firestore',
          configErrorCode: 'FIREBASE_CONFIG_MISSING',
        });
      } finally {
        await new Promise<void>((r) => srv.close(() => r()));
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('validates client Firebase JSON uploads and scrubs MySQL passwords from client storage objects', () => {
    expect(parseAndValidateFirebaseJson('not-json').valid).toBe(false);
    expect(parseAndValidateFirebaseJson('{"projectId":"placeholder"}').valid).toBe(false);

    const okJson = parseAndValidateFirebaseJson(
      JSON.stringify({
        apiKey: 'AIzaSyValidPublicBrowserKey12345',
        authDomain: 'shop-erp.firebaseapp.com',
        projectId: 'shop-erp-prod',
        appId: '1:123456:web:abcdef',
      })
    );
    expect(okJson.valid).toBe(true);
    expect(okJson.config?.firestoreDatabaseId).toBe('(default)');

    const scrubbed = sanitizeDatabaseConfigForStorage({
      activeProvider: 'mysql',
      host: 'db.example.com',
      port: 3306,
      databaseName: 'erp_db',
      username: 'erp_user',
      password: 'SuperSecretPassword!123',
      sslMode: true,
      connectionUri: 'mysql://erp_user:SuperSecretPassword!123@db.example.com:3306/erp_db',
    });
    expect(scrubbed.password).toBe('');
    expect(scrubbed.connectionUri).toBe('mysql://erp_user:***@db.example.com:3306/erp_db');
  });

  it('retries transient /api/system/capabilities errors during cold start and surfaces diagnostic messages on failure', async () => {
    const origFetch = globalThis.fetch;
    try {
      let calls = 0;
      globalThis.fetch = (async () => {
        calls += 1;
        if (calls === 1) {
          return new Response('Service starting', { status: 503 });
        }
        return new Response(
          JSON.stringify({
            environment: 'development',
            selfHostedDbConfigEnabled: false,
            authoritativeBackendLock: null,
            mysqlServerConfigured: false,
            firebaseConfigured: false,
            bootstrapEnabled: false,
            setupRequired: true,
            conflict: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const recovered = await fetchSystemCapabilities(true);
      expect(calls).toBe(2);
      expect(recovered?.setupRequired).toBe(true);
      expect(getLastCapabilitiesError()).toBeNull();

      globalThis.fetch = (async () =>
        new Response('<html>500</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })) as typeof fetch;

      const staticHtmlFallback = await fetchSystemCapabilities(true);
      expect(staticHtmlFallback?.setupRequired).toBe(true);
      expect(staticHtmlFallback?.isStaticClientDeployment).toBe(true);

      globalThis.fetch = (async () =>
        new Response('Internal Server Error', {
          status: 500,
          headers: { 'Content-Type': 'text/plain' },
        })) as typeof fetch;

      const failed500 = await fetchSystemCapabilities(true);
      expect(failed500).toBeNull();
      expect(getLastCapabilitiesError()).toContain('HTTP 500');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
