import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { registerSystemProvisioningRoutes } from '../server/systemProvisioningRoutes';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { buildServerOwnedMysqlConfig } from '../server/mysqlSecurityTransport';
import {
  readPersistedBackendAuthority,
  resolveSystemDatabaseState,
  writePersistedBackendAuthority,
} from '../server/backendAuthorityStore';
import {
  readEncryptedMysqlCredentials,
  resolveCredentialStoreKey,
} from '../server/mysqlCredentialStore';
import { issueSessionTokenForUser } from '../server/erpAuth';
import { sanitizeDatabaseConfigForStorage } from '../lib/mysqlAdapter';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';

const SESSION_SECRET = 'prod_session_signing_secret_minimum_32_bytes_entropy_ok';
const CREDENTIAL_KEY = 'separate_master_encryption_key_32_bytes_minimum_entropy';
const BOOTSTRAP_SECRET = 'bootstrap_admin_secret_minimum_32_bytes_entropy';

describe('Self-Hosted MySQL Credential Store & Restart Authority Lifecycle', () => {
  it('refuses to treat persisted MySQL authority as valid when ERP_SELF_HOSTED_DB_CONFIG=true lacks both MYSQL_* env vars and encrypted credentials', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'razt-sh-inconsistent-'));
    try {
      const authorityFilePath = path.join(tmpDir, 'erp-authority.json');
      const credentialStorePath = path.join(tmpDir, 'erp-mysql-credentials.enc.json');

      // Authority file claims mysql, but server has neither MYSQL_* env nor encrypted credential store
      writePersistedBackendAuthority({ authoritativeBackend: 'mysql' }, authorityFilePath);

      const state = resolveSystemDatabaseState({
        env: {
          NODE_ENV: 'production',
          ERP_SELF_HOSTED_DB_CONFIG: 'true',
          ERP_CREDENTIAL_ENCRYPTION_KEY: CREDENTIAL_KEY,
        },
        firebaseConfigured: false,
        authorityFilePath,
        credentialStorePath,
      });

      expect(state.mysqlServerConfigured).toBe(false);
      expect(state.effectiveAuthoritativeBackend).toBeNull();
      expect(state.persistedAuthoritativeBackend).toBe('mysql');
      expect(state.setupRequired).toBe(false);
      expect(state.configErrorCode).toBe('MYSQL_CONFIG_MISSING');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('requires separate encryption key when persisting self-hosted credentials without MYSQL_* env vars', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'razt-sh-keysep-'));
    try {
      const credentialStorePath = path.join(tmpDir, 'erp-mysql-credentials.enc.json');
      const samePathCheck = resolveCredentialStoreKey({
        env: { NODE_ENV: 'production', ERP_SELF_HOSTED_DB_CONFIG: 'true' },
        credentialStorePath,
        credentialKeyFilePath: credentialStorePath,
      });
      expect(samePathCheck.ok).toBe(false);
      expect(samePathCheck.code).toBe('CREDENTIAL_KEY_SEPARATION_VIOLATION');

      const missingKeyCheck = resolveCredentialStoreKey({
        env: { NODE_ENV: 'production', ERP_SELF_HOSTED_DB_CONFIG: 'true' },
        credentialStorePath,
      });
      expect(missingKeyCheck.ok).toBe(false);
      expect(missingKeyCheck.code).toBe('CREDENTIAL_ENCRYPTION_KEY_MISSING');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('configures self-hosted MySQL, validates connection, persists authority and encrypted credentials separately, survives full server restart without MYSQL_* env or client creds, and never leaks password', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'razt-sh-lifecycle-'));
    const authorityFilePath = path.join(tmpDir, 'erp-authority.json');
    const credentialStorePath = path.join(tmpDir, 'erp-mysql-credentials.enc.json');
    const credentialKeyFilePath = path.join(tmpDir, 'separate-secrets', 'mysql-master.key');
    const firebaseConfigPath = path.join(tmpDir, 'firebase-applet-config.json');
    fs.mkdirSync(path.dirname(credentialKeyFilePath), { recursive: true });
    fs.writeFileSync(credentialKeyFilePath, CREDENTIAL_KEY, { encoding: 'utf8', mode: 0o600 });
    fs.writeFileSync(firebaseConfigPath, '{}', 'utf8');

    const SUPER_SECRET_DB_PASSWORD = 'UltraSecretSelfHostedMySqlPwd!2026#';
    const cluster = new AcidSqlCluster();
    cluster.seedTable('staff_users', [
      {
        id: 'usr_superadmin',
        username: 'superadmin',
        name: 'Super Admin',
        role: 'super_admin',
        assignedLocationId: 'all',
        active: true,
        sessionVersion: 1,
      },
    ]);
    cluster.seedTable('sales', [{ id: 'sale_1', grandTotal: 1500, branchId: 'loc_main' }]);

    const capturedConfigsOnConnect: Array<{ host: string; user: string; password: string; database: string; source: string }> = [];

    const createAppServer = (opts: { failConnect: boolean }) => {
      const envState: Record<string, string | undefined> = {
        NODE_ENV: 'production',
        ERP_SELF_HOSTED_DB_CONFIG: 'true',
        ERP_BOOTSTRAP_ENABLED: 'true',
        ERP_BOOTSTRAP_SECRET: BOOTSTRAP_SECRET,
        SESSION_SECRET,
        // Intentionally NO MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD in env!
      };

      const app = express();
      app.use(express.json({ limit: '2mb' }));

      registerSystemProvisioningRoutes({
        app,
        apiRateLimiter: (_req, _res, next) => next(),
        signingSecret: SESSION_SECRET,
        authorityFilePath,
        firebaseConfigPath,
        credentialStorePath,
        credentialKeyFilePath,
        env: envState,
        createConnection: async (cfg) => {
          capturedConfigsOnConnect.push({
            host: cfg.host,
            user: cfg.user,
            password: cfg.password,
            database: cfg.database,
            source: cfg.source,
          });
          if (opts.failConnect) {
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
        signingSecret: SESSION_SECRET,
        apiRateLimiter: (_req, _res, next) => next(),
        getMysqlConfig: (bodyCfg, cfgOpts) => {
          const resCfg = buildServerOwnedMysqlConfig({
            bodyConfig: bodyCfg,
            authRole: cfgOpts?.authRole,
            isBootstrap: cfgOpts?.isBootstrap,
            env: envState,
            credentialStorePath,
            credentialKeyFilePath,
          });
          if (!resCfg.allowed || !resCfg.config) {
            const err = new Error(resCfg.error || 'Config rejected') as Error & {
              code?: string;
              statusCode?: number;
            };
            err.code = resCfg.code;
            err.statusCode = resCfg.statusCode;
            throw err;
          }
          return resCfg.config;
        },
        resolvePersistedBackend: () =>
          readPersistedBackendAuthority(authorityFilePath)?.authoritativeBackend || null,
        isPrivateOrRestrictedHost: () => null,
        formatMySqlError: (err) => err?.message || 'MySQL Error',
        createConnection: async (cfg: any) => {
          capturedConfigsOnConnect.push({
            host: cfg.host,
            user: cfg.user,
            password: cfg.password,
            database: cfg.database,
            source: cfg.source,
          });
          return cluster.createConnection();
        },
      });

      return { app, envState };
    };

    try {
      // --- SERVER INSTANCE #1: Initial setup / provisioning ---
      const instance1State = { failConnect: true };
      const { app: app1 } = createAppServer(instance1State);
      const srv1 = http.createServer(app1);
      await new Promise<void>((r) => srv1.listen(0, '127.0.0.1', () => r()));
      const addr1 = srv1.address();
      if (!addr1 || typeof addr1 === 'string') throw new Error('Port bind failed');
      const base1 = `http://127.0.0.1:${addr1.port}`;

      try {
        const capInitial = await (await fetch(`${base1}/api/system/capabilities`)).json();
        expect(capInitial.setupRequired).toBe(true);
        expect(capInitial.selfHostedDbConfigEnabled).toBe(true);
        expect(capInitial.selfHostedEncryptionConfigured).toBe(true);

        // Failed MySQL connection MUST NOT persist authority or encrypted credentials
        const failRes = await fetch(`${base1}/api/system/activate-backend`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Erp-Bootstrap-Secret': BOOTSTRAP_SECRET,
          },
          body: JSON.stringify({
            provider: 'mysql',
            config: {
              activeProvider: 'mysql',
              host: 'db.selfhosted.example.com',
              port: 3306,
              databaseName: 'textile_pos_erp',
              username: 'erp_selfhosted_user',
              password: SUPER_SECRET_DB_PASSWORD,
              sslMode: true,
            },
          }),
        });
        expect(failRes.status).toBe(503);
        expect(readPersistedBackendAuthority(authorityFilePath)).toBeNull();
        expect(fs.existsSync(credentialStorePath)).toBe(false);

        // Connection succeeds -> persist authority + encrypted credentials
        instance1State.failConnect = false;
        const okRes = await fetch(`${base1}/api/system/activate-backend`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Erp-Bootstrap-Secret': BOOTSTRAP_SECRET,
          },
          body: JSON.stringify({
            provider: 'mysql',
            config: {
              activeProvider: 'mysql',
              host: 'db.selfhosted.example.com',
              port: 3306,
              databaseName: 'textile_pos_erp',
              username: 'erp_selfhosted_user',
              password: SUPER_SECRET_DB_PASSWORD,
              sslMode: true,
            },
          }),
        });
        expect(okRes.status).toBe(200);
        const okJson = await okRes.json();
        expect(okJson.authoritativeBackend).toBe('mysql');

        // Verify password / host / user never leaked in activation response, capabilities, authority file, or raw encrypted file
        expect(JSON.stringify(okJson)).not.toContain(SUPER_SECRET_DB_PASSWORD);
        expect(JSON.stringify(okJson)).not.toContain('erp_selfhosted_user');
        expect(JSON.stringify(okJson)).not.toContain('db.selfhosted.example.com');

        const authorityRaw = fs.readFileSync(authorityFilePath, 'utf8');
        expect(JSON.parse(authorityRaw).authoritativeBackend).toBe('mysql');
        expect(authorityRaw).not.toContain(SUPER_SECRET_DB_PASSWORD);
        expect(authorityRaw).not.toContain('erp_selfhosted_user');
        expect(authorityRaw).not.toContain('db.selfhosted.example.com');

        const encStoreRaw = fs.readFileSync(credentialStorePath, 'utf8');
        expect(encStoreRaw).not.toContain(SUPER_SECRET_DB_PASSWORD);
        expect(encStoreRaw).not.toContain('erp_selfhosted_user');
        expect(encStoreRaw).not.toContain('db.selfhosted.example.com');
        expect(encStoreRaw).not.toContain(CREDENTIAL_KEY);

        // Client storage scrubbing removes password cleanly
        const clientSanitized = sanitizeDatabaseConfigForStorage({
          activeProvider: 'mysql',
          password: SUPER_SECRET_DB_PASSWORD,
        });
        expect(clientSanitized.password).toBe('');
      } finally {
        await new Promise<void>((r) => srv1.close(() => r()));
      }

      // --- SERVER INSTANCE #2: Simulate process restart & fresh browser request WITHOUT credentials ---
      capturedConfigsOnConnect.length = 0;
      const { app: app2, envState: env2 } = createAppServer({ failConnect: false });
      const srv2 = http.createServer(app2);
      await new Promise<void>((r) => srv2.listen(0, '127.0.0.1', () => r()));
      const addr2 = srv2.address();
      if (!addr2 || typeof addr2 === 'string') throw new Error('Port bind failed');
      const base2 = `http://127.0.0.1:${addr2.port}`;

      try {
        // 1. Capabilities after restart still report mysql authoritative & setupRequired=false, zero secrets leaked
        const capsAfterRestart = await (await fetch(`${base2}/api/system/capabilities`)).json();
        expect(capsAfterRestart.persistedAuthoritativeBackend).toBe('mysql');
        expect(capsAfterRestart.effectiveAuthoritativeBackend).toBe('mysql');
        expect(capsAfterRestart.mysqlServerConfigured).toBe(true);
        expect(capsAfterRestart.setupRequired).toBe(false);
        expect(JSON.stringify(capsAfterRestart)).not.toContain(SUPER_SECRET_DB_PASSWORD);
        expect(JSON.stringify(capsAfterRestart)).not.toContain('erp_selfhosted_user');
        expect(JSON.stringify(capsAfterRestart)).not.toContain('db.selfhosted.example.com');

        // 2. Decrypt directly on server shows exact config resolved securely
        const decrypted = readEncryptedMysqlCredentials({
          env: env2,
          credentialStorePath,
          credentialKeyFilePath,
        });
        expect(decrypted).toMatchObject({
          host: 'db.selfhosted.example.com',
          port: 3306,
          user: 'erp_selfhosted_user',
          password: SUPER_SECRET_DB_PASSWORD,
          database: 'textile_pos_erp',
        });

        // 3. Fresh client request with ONLY { config: { activeProvider: 'mysql' } } (browser cleared credentials)
        const adminToken = issueSessionTokenForUser(
          {
            id: 'usr_superadmin',
            username: 'superadmin',
            role: 'super_admin',
            assignedLocationId: 'all',
            sessionVersion: 1,
          },
          SESSION_SECRET
        );
        const queryRes = await fetch(`${base2}/api/erp/query/sales`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ config: { activeProvider: 'mysql' } }),
        });
        expect(queryRes.status).toBe(200);
        const queryJson = await queryRes.json();
        expect(queryJson.success).toBe(true);
        expect(Array.isArray(queryJson.rows)).toBe(true);
        expect(queryJson.rows.length).toBe(1);
        expect(queryJson.rows[0].id).toBe('sale_1');
        expect(JSON.stringify(queryJson)).not.toContain(SUPER_SECRET_DB_PASSWORD);

        // Verify the connection actually received the decrypted credentials from self_hosted_encrypted_store
        expect(capturedConfigsOnConnect.length).toBeGreaterThanOrEqual(1);
        expect(capturedConfigsOnConnect[0]).toEqual({
          host: 'db.selfhosted.example.com',
          user: 'erp_selfhosted_user',
          password: SUPER_SECRET_DB_PASSWORD,
          database: 'textile_pos_erp',
          source: 'self_hosted_encrypted_store',
        });

        // 4. Verify wrong key / corrupted key fails closed without losing the locked backend
        const wrongKeyState = resolveSystemDatabaseState({
          env: {
            NODE_ENV: 'production',
            ERP_SELF_HOSTED_DB_CONFIG: 'true',
            ERP_CREDENTIAL_ENCRYPTION_KEY: 'wrong_key_with_sufficient_length_32_bytes!!',
          },
          firebaseConfigured: false,
          authorityFilePath,
          credentialStorePath,
        });
        expect(wrongKeyState.effectiveAuthoritativeBackend).toBeNull();
        expect(wrongKeyState.persistedAuthoritativeBackend).toBe('mysql');
        expect(wrongKeyState.setupRequired).toBe(false);
        expect(wrongKeyState.configError).toBeTruthy();
        expect(wrongKeyState.configErrorCode).toBe('CREDENTIAL_STORE_DECRYPT_FAILED');
      } finally {
        await new Promise<void>((r) => srv2.close(() => r()));
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('allows full-field MySQL setup during a truly fresh install when encryption key is set, refuses missing key or missing DB, survives restart without ERP_SELF_HOSTED_DB_CONFIG, and blocks later overrides', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'razt-fresh-mysql-'));
    const authorityFilePath = path.join(tmpDir, 'erp-authority.json');
    const credentialStorePath = path.join(tmpDir, 'erp-mysql-credentials.enc.json');
    const firebaseConfigPath = path.join(tmpDir, 'firebase-applet-config.json');
    fs.writeFileSync(firebaseConfigPath, '{}', 'utf8');

    const FRESH_PW = 'FreshInstallMysqlSecret!2026#';
    const cluster = new AcidSqlCluster();
    let dbExistsFlag = false;

    const startServer = (envOverrides: Record<string, string | undefined>) => {
      const envState: Record<string, string | undefined> = {
        NODE_ENV: 'production',
        ERP_SELF_HOSTED_DB_CONFIG: 'false',
        SESSION_SECRET,
        ...envOverrides,
      };
      const app = express();
      app.use(express.json({ limit: '2mb' }));
      registerSystemProvisioningRoutes({
        app,
        apiRateLimiter: (_req, _res, next) => next(),
        signingSecret: SESSION_SECRET,
        authorityFilePath,
        firebaseConfigPath,
        credentialStorePath,
        env: envState,
        createConnection: async () => {
          const conn = await cluster.createConnection();
          const origQuery = conn.query.bind(conn);
          (conn as any).query = async (sql: string, params?: any[]) => {
            const trimmed = String(sql || '').trim().toUpperCase();
            if (trimmed === 'SELECT 1') return [[{ '1': 1 }], []];
            if (trimmed.startsWith('USE ')) {
              if (!dbExistsFlag) {
                throw Object.assign(new Error('Unknown database'), { code: 'ER_BAD_DB_ERROR' });
              }
              return [[], []];
            }
            return origQuery(sql, params);
          };
          return conn;
        },
      });
      const srv = http.createServer(app);
      return new Promise<{ srv: http.Server; base: string }>((resolve) => {
        srv.listen(0, '127.0.0.1', () => {
          const addr = srv.address();
          if (!addr || typeof addr === 'string') throw new Error('Port bind failed');
          resolve({ srv, base: `http://127.0.0.1:${addr.port}` });
        });
      });
    };

    try {
      // 1. Missing encryption key -> fails closed, writes nothing
      const noKey = await startServer({});
      try {
        const cap0 = await (await fetch(`${noKey.base}/api/system/capabilities`)).json();
        expect(cap0.setupRequired).toBe(true);
        expect(cap0.selfHostedDbConfigEnabled).toBe(false);
        expect(cap0.encryptionKeyConfigured).toBe(false);

        const missingKeyRes = await fetch(`${noKey.base}/api/system/activate-backend`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'mysql',
            config: {
              activeProvider: 'mysql',
              host: 'db.fresh.example.com',
              port: 3306,
              databaseName: 'razt_fresh',
              username: 'razt_user',
              password: FRESH_PW,
              sslMode: true,
            },
          }),
        });
        expect(missingKeyRes.status).toBe(503);
        expect((await missingKeyRes.json()).code).toBe('CREDENTIAL_ENCRYPTION_KEY_MISSING');
        expect(fs.existsSync(credentialStorePath)).toBe(false);
        expect(readPersistedBackendAuthority(authorityFilePath)).toBeNull();
      } finally {
        await new Promise<void>((r) => noKey.srv.close(() => r()));
      }

      // 2. With encryption key: missing DB -> 400 MYSQL_DATABASE_NOT_FOUND, writes nothing
      const inst1 = await startServer({ ERP_CREDENTIAL_ENCRYPTION_KEY: CREDENTIAL_KEY });
      try {
        const cap1 = await (await fetch(`${inst1.base}/api/system/capabilities`)).json();
        expect(cap1.setupRequired).toBe(true);
        expect(cap1.encryptionKeyConfigured).toBe(true);

        const missingDbRes = await fetch(`${inst1.base}/api/system/activate-backend`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'mysql',
            config: {
              activeProvider: 'mysql',
              host: 'db.fresh.example.com',
              port: 3306,
              databaseName: 'razt_fresh',
              username: 'razt_user',
              password: FRESH_PW,
              sslMode: true,
            },
          }),
        });
        expect(missingDbRes.status).toBe(400);
        expect((await missingDbRes.json()).code).toBe('MYSQL_DATABASE_NOT_FOUND');
        expect(fs.existsSync(credentialStorePath)).toBe(false);
        expect(readPersistedBackendAuthority(authorityFilePath)).toBeNull();

        // 3. DB exists -> activates, writes encrypted store (never plaintext), locks authority
        dbExistsFlag = true;
        const okRes = await fetch(`${inst1.base}/api/system/activate-backend`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'mysql',
            config: {
              activeProvider: 'mysql',
              host: 'db.fresh.example.com',
              port: 3306,
              databaseName: 'razt_fresh',
              username: 'razt_user',
              password: FRESH_PW,
              sslMode: true,
            },
          }),
        });
        expect(okRes.status).toBe(200);
        const okJson = await okRes.json();
        expect(okJson.authoritativeBackend).toBe('mysql');
        expect(okJson.dbExists).toBe(true);
        expect(JSON.stringify(okJson)).not.toContain(FRESH_PW);

        const rawStore = fs.readFileSync(credentialStorePath, 'utf8');
        expect(rawStore).not.toContain(FRESH_PW);
        expect(readPersistedBackendAuthority(authorityFilePath)?.authoritativeBackend).toBe('mysql');
        expect(
          readEncryptedMysqlCredentials({
            env: { ERP_CREDENTIAL_ENCRYPTION_KEY: CREDENTIAL_KEY },
            credentialStorePath,
            allowWithoutSelfHostedFlag: true,
          })?.password
        ).toBe(FRESH_PW);
      } finally {
        await new Promise<void>((r) => inst1.srv.close(() => r()));
      }

      // 4. Restart with ERP_SELF_HOSTED_DB_CONFIG=false -> stays locked to mysql & blocks overrides
      const inst2 = await startServer({ ERP_CREDENTIAL_ENCRYPTION_KEY: CREDENTIAL_KEY });
      try {
        const cap2 = await (await fetch(`${inst2.base}/api/system/capabilities`)).json();
        expect(cap2.setupRequired).toBe(false);
        expect(cap2.mysqlServerConfigured).toBe(true);
        expect(cap2.effectiveAuthoritativeBackend).toBe('mysql');

        const statusRes = await (await fetch(`${inst2.base}/api/system/setup-status`)).json();
        expect(statusRes.status).toBe('fresh_install');
        expect(statusRes.provider).toBe('mysql');

        const overrideRes = await fetch(`${inst2.base}/api/system/activate-backend`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'mysql',
            config: {
              activeProvider: 'mysql',
              host: 'evil.example.com',
              port: 3306,
              databaseName: 'evil',
              username: 'root',
              password: 'pw',
            },
          }),
        });
        expect(overrideRes.status).toBe(403);
        expect((await overrideRes.json()).code).toBe('CLIENT_MYSQL_CONFIG_FORBIDDEN');
      } finally {
        await new Promise<void>((r) => inst2.srv.close(() => r()));
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
