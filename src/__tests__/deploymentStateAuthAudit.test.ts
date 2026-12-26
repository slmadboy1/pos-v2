import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  readPersistedBackendAuthorityDetailed,
  resolveSystemDatabaseState,
  writePersistedBackendAuthority,
} from '../server/backendAuthorityStore';
import {
  readEncryptedMysqlCredentialsDetailed,
  writeEncryptedMysqlCredentials,
} from '../server/mysqlCredentialStore';
import { getFirebaseProjectConfig } from '../server/firebaseAdmin';
import { hashSecretScrypt, issueSessionTokenForUser } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AuthThrottleGuard } from '../server/authThrottle';
import { onRequest as cloudflareProxyOnRequest } from '../../functions/api/[[path]]';

const TEST_SESSION_SECRET = 'audit-session-secret-0123456789abcdef-strong-key';
const TEST_ENC_KEY = 'audit-enc-key-9876543210fedcba-strong-entropy-key';
const TEST_DB_PASSWORD = 'SuperSecretMysqlPassword!#9911';
const TEST_STAFF_PASSWORD = 'StaffLoginPass!#4422';

function startTestServer(app: express.Express): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((res) => server.close(() => res())),
      });
    });
  });
}

function makeTempDir(prefix = 'razt-deploy-audit-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeMockFirestore(options: {
  staffDocs?: Record<string, any>;
  credDocs?: Record<string, any>;
  throwOnGet?: Error;
}) {
  const staffMap = new Map(Object.entries(options.staffDocs || {}));
  const credMap = new Map(Object.entries(options.credDocs || {}));

  const makeDocRef = (col: string, id: string) => ({
    id,
    path: `${col}/${id}`,
    get: async () => {
      if (options.throwOnGet) throw options.throwOnGet;
      const src = col === 'staffCredentialsPrivate' ? credMap : staffMap;
      const val = src.get(id);
      return { exists: val !== undefined, id, data: () => val };
    },
    set: async (data: any) => {
      const src = col === 'staffCredentialsPrivate' ? credMap : staffMap;
      src.set(id, data);
    },
  });

  return {
    collection: (col: string) => ({
      doc: (id: string) => makeDocRef(col, id),
      where: (field: string, _op: string, value: any) => ({
        limit: () => ({
          get: async () => {
            if (options.throwOnGet) throw options.throwOnGet;
            const src = col === 'staffCredentialsPrivate' ? credMap : staffMap;
            const matched = [...src.entries()]
              .filter(([, d]) => d && d[field] === value)
              .map(([id, d]) => ({ id, data: () => d, ref: makeDocRef(col, id) }));
            return { empty: matched.length === 0, docs: matched };
          },
        }),
      }),
      get: async () => {
        if (options.throwOnGet) throw options.throwOnGet;
        const src = col === 'staffCredentialsPrivate' ? credMap : staffMap;
        const docs = [...src.entries()].map(([id, d]) => ({ id, data: () => d }));
        return { empty: docs.length === 0, docs };
      },
    }),
    runTransaction: async (fn: any) => fn({ get: async (ref: any) => ref.get(), set: () => {} }),
  } as any;
}

describe('Deployment-State & Authentication Reliability Audit', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAuthBackend = process.env.ERP_AUTHORITATIVE_BACKEND;

  afterEach(() => {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevAuthBackend === undefined) delete process.env.ERP_AUTHORITATIVE_BACKEND;
    else process.env.ERP_AUTHORITATIVE_BACKEND = prevAuthBackend;
    vi.restoreAllMocks();
  });

  it('fails closed on corrupt, empty, or invalid authority store files and never falls back to auto-detection', () => {
    const dir = makeTempDir();
    try {
      const authorityFilePath = path.join(dir, 'erp-authority.json');

      // Malformed JSON
      fs.writeFileSync(authorityFilePath, '{not-json', 'utf8');
      const malformed = readPersistedBackendAuthorityDetailed(authorityFilePath);
      expect(malformed.status).toBe('error');
      const stateMalformed = resolveSystemDatabaseState({
        env: {},
        firebaseConfigured: true,
        authorityFilePath,
      });
      expect(stateMalformed.effectiveAuthoritativeBackend).toBeNull();
      expect(stateMalformed.setupRequired).toBe(false);
      expect(stateMalformed.configErrorCode).toBe('AUTHORITY_STORE_CORRUPT');

      // Empty file
      fs.writeFileSync(authorityFilePath, '   ', 'utf8');
      const stateEmpty = resolveSystemDatabaseState({
        env: {},
        firebaseConfigured: true,
        authorityFilePath,
      });
      expect(stateEmpty.effectiveAuthoritativeBackend).toBeNull();
      expect(stateEmpty.configErrorCode).toBe('AUTHORITY_STORE_CORRUPT');

      // Invalid backend string
      fs.writeFileSync(
        authorityFilePath,
        JSON.stringify({ authoritativeBackend: 'sqlite_fallback' }),
        'utf8'
      );
      const stateInvalid = resolveSystemDatabaseState({
        env: {},
        firebaseConfigured: true,
        authorityFilePath,
      });
      expect(stateInvalid.effectiveAuthoritativeBackend).toBeNull();
      expect(stateInvalid.configErrorCode).toBe('AUTHORITY_STORE_CORRUPT');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('preserves locked backend across restart when underlying config disappears (never silently switches DB)', () => {
    const dir = makeTempDir();
    try {
      const authorityFilePath = path.join(dir, 'erp-authority.json');
      writePersistedBackendAuthority(
        { authoritativeBackend: 'mysql', updatedBy: 'audit_admin', source: 'setup_wizard' },
        authorityFilePath
      );

      // Simulate restart where MySQL config disappeared while Firebase IS configured
      const state = resolveSystemDatabaseState({
        env: { NODE_ENV: 'production' },
        firebaseConfigured: true,
        authorityFilePath,
      });
      expect(state.persistedAuthoritativeBackend).toBe('mysql');
      expect(state.effectiveAuthoritativeBackend).toBeNull();
      expect(state.setupRequired).toBe(false);
      expect(state.configErrorCode).toBe('MYSQL_CONFIG_MISSING');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails closed on missing key, wrong key, tampered authTag, or malformed encrypted credential store without switching to Firestore', () => {
    const dir = makeTempDir();
    try {
      const authorityFilePath = path.join(dir, 'erp-authority.json');
      const credentialStorePath = path.join(dir, 'erp-mysql-credentials.enc.json');
      const envBase = {
        NODE_ENV: 'production',
        ERP_SELF_HOSTED_DB_CONFIG: 'true',
        ERP_CREDENTIAL_ENCRYPTION_KEY: TEST_ENC_KEY,
      };

      const writeRes = writeEncryptedMysqlCredentials(
        {
          host: 'db.prod.example.com',
          port: 3306,
          user: 'erp_user',
          password: TEST_DB_PASSWORD,
          database: 'textile_pos_erp',
          sslRequested: true,
          updatedBy: 'audit_admin',
        },
        { env: envBase, credentialStorePath }
      );
      expect(writeRes.ok).toBe(true);
      const rawEnvelope = fs.readFileSync(credentialStorePath, 'utf8');
      expect(rawEnvelope).not.toContain(TEST_DB_PASSWORD);
      const mode = fs.statSync(credentialStorePath).mode & 0o777;
      expect(mode).toBe(0o600);

      writePersistedBackendAuthority(
        { authoritativeBackend: 'mysql', source: 'setup_wizard' },
        authorityFilePath
      );

      // 1. Missing encryption key
      const missingKeyState = resolveSystemDatabaseState({
        env: { NODE_ENV: 'production', ERP_SELF_HOSTED_DB_CONFIG: 'true' },
        firebaseConfigured: true,
        authorityFilePath,
        credentialStorePath,
      });
      expect(missingKeyState.effectiveAuthoritativeBackend).toBeNull();
      expect(missingKeyState.persistedAuthoritativeBackend).toBe('mysql');
      expect(missingKeyState.configErrorCode).toBe('CREDENTIAL_ENCRYPTION_KEY_MISSING');

      // 2. Wrong encryption key
      const wrongKeyState = resolveSystemDatabaseState({
        env: {
          ...envBase,
          ERP_CREDENTIAL_ENCRYPTION_KEY: 'different-valid-length-wrong-encryption-key!!',
        },
        firebaseConfigured: true,
        authorityFilePath,
        credentialStorePath,
      });
      expect(wrongKeyState.effectiveAuthoritativeBackend).toBeNull();
      expect(wrongKeyState.configErrorCode).toBe('CREDENTIAL_STORE_DECRYPT_FAILED');

      // 3. Tampered authTag
      const parsedEnv = JSON.parse(rawEnvelope);
      const tagBuf = Buffer.from(parsedEnv.authTag, 'base64');
      tagBuf[0] ^= 0xff;
      parsedEnv.authTag = tagBuf.toString('base64');
      fs.writeFileSync(credentialStorePath, JSON.stringify(parsedEnv), 'utf8');
      const tampered = readEncryptedMysqlCredentialsDetailed({ env: envBase, credentialStorePath });
      expect(tampered.status).toBe('error');
      if (tampered.status === 'error') {
        expect(tampered.code).toBe('CREDENTIAL_STORE_DECRYPT_FAILED');
      }

      // 4. Stateless secret-manager envelope via ERP_ENCRYPTED_MYSQL_CREDENTIALS_B64 (no local files!)
      const b64Envelope = Buffer.from(rawEnvelope, 'utf8').toString('base64');
      const envOnlyRead = readEncryptedMysqlCredentialsDetailed({
        env: {
          ...envBase,
          ERP_ENCRYPTED_MYSQL_CREDENTIALS_B64: b64Envelope,
        },
        credentialStorePath: path.join(dir, 'non-existent-file.enc.json'),
      });
      expect(envOnlyRead.status).toBe('ok');
      if (envOnlyRead.status === 'ok') {
        expect(envOnlyRead.source).toBe('env_encrypted');
        expect(envOnlyRead.creds.password).toBe(TEST_DB_PASSWORD);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('supports stateless FIREBASE_APPLET_CONFIG_JSON when firebase-applet-config.json is absent', () => {
    const dir = makeTempDir();
    try {
      const missingFile = path.join(dir, 'absent-firebase-config.json');
      const envCfg = {
        FIREBASE_APPLET_CONFIG_JSON: JSON.stringify({
          projectId: 'royalos-test-1234',
          apiKey: 'AIzaSyTestFakeKeyForAudit0123456789',
          authDomain: 'royalos-test-1234.firebaseapp.com',
          appId: '1:123456:web:abcdef',
          firestoreDatabaseId: '(default)',
        }),
      };
      const proj = getFirebaseProjectConfig(missingFile, envCfg);
      expect(proj.configured).toBe(true);
      expect(proj.projectId).toBe('royalos-test-1234');

      const badEnv = { FIREBASE_APPLET_CONFIG_JSON: '{bad-json' };
      expect(getFirebaseProjectConfig(missingFile, badEnv).configured).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns non-sensitive diagnostic codes for all 5 auth failure layers, sets HttpOnly/Secure/SameSite cookie on success, and rejects revoked sessionVersion', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.ERP_AUTHORITATIVE_BACKEND;

    const hashed = hashSecretScrypt(TEST_STAFF_PASSWORD);
    const staffId = 'usr_audit_admin';

    // 1. AUTH_CONFIG_UNAVAILABLE (corrupt authority/config)
    const appConfigErr = express();
    appConfigErr.use(express.json());
    registerErpServerRoutes({
      app: appConfigErr,
      signingSecret: TEST_SESSION_SECRET,
      apiRateLimiter: (_req, _res, next) => next(),
      getMysqlConfig: () => {
        throw new Error('NO_MYSQL');
      },
      resolveSystemState: () => ({
        authoritativeBackendLock: null,
        persistedAuthoritativeBackend: null,
        effectiveAuthoritativeBackend: null,
        mysqlServerConfigured: false,
        firebaseConfigured: false,
        setupRequired: false,
        conflict: false,
        configErrorCode: 'AUTHORITY_STORE_CORRUPT',
        configError: 'AUTHORITY_STORE_CORRUPT: Malformed authority store.',
      }),
      isPrivateOrRestrictedHost: () => null,
      formatMySqlError: () => 'MySQL error',
      authThrottleGuard: new AuthThrottleGuard(),
    });
    const s1 = await startTestServer(appConfigErr);
    try {
      const res = await fetch(`${s1.url}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: TEST_STAFF_PASSWORD }),
      });
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(body.diagnosticCode).toBe('AUTH_CONFIG_UNAVAILABLE');
      expect(JSON.stringify(body)).not.toContain(TEST_SESSION_SECRET);
      expect(JSON.stringify(body)).not.toContain(TEST_DB_PASSWORD);
    } finally {
      await s1.close();
    }

    // 2. AUTH_BACKEND_UNAVAILABLE (Cloudflare proxy missing API_ORIGIN & unreachable upstream)
    const missingOriginRes = await cloudflareProxyOnRequest({
      request: new Request('https://razt.example.com/api/auth/login', { method: 'POST' }),
      env: {},
    });
    expect(missingOriginRes.status).toBe(503);
    const missingOriginJson = await missingOriginRes.json();
    expect(missingOriginJson.diagnosticCode).toBe('AUTH_BACKEND_UNAVAILABLE');

    const unreachableSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('fetch failed'));
    const unreachableRes = await cloudflareProxyOnRequest({
      request: new Request('https://razt.example.com/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: 'admin', password: 'x' }),
      }),
      env: { API_ORIGIN: 'https://secret-origin.internal.example.com' },
    });
    expect(unreachableRes.status).toBe(502);
    const unreachableJson = await unreachableRes.json();
    expect(unreachableJson.diagnosticCode).toBe('AUTH_BACKEND_UNAVAILABLE');
    expect(JSON.stringify(unreachableJson)).not.toContain('secret-origin.internal.example.com');
    unreachableSpy.mockRestore();

    // 3. AUTH_DATABASE_UNAVAILABLE (MySQL connection refused)
    const appDbDown = express();
    appDbDown.use(express.json());
    registerErpServerRoutes({
      app: appDbDown,
      signingSecret: TEST_SESSION_SECRET,
      apiRateLimiter: (_req, _res, next) => next(),
      getMysqlConfig: () => ({
        host: 'db.prod.example.com',
        port: 3306,
        user: 'erp_user',
        password: TEST_DB_PASSWORD,
        database: 'textile_pos_erp',
        source: 'server_env',
      }),
      resolvePersistedBackend: () => 'mysql',
      createConnection: async () => {
        const err = new Error(`connect ECONNREFUSED 10.0.0.5:3306 password=${TEST_DB_PASSWORD}`) as any;
        err.code = 'ECONNREFUSED';
        throw err;
      },
      isPrivateOrRestrictedHost: () => null,
      formatMySqlError: () => 'Database connection refused.',
      authThrottleGuard: new AuthThrottleGuard(),
    });
    const s3 = await startTestServer(appDbDown);
    try {
      const res = await fetch(`${s3.url}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: TEST_STAFF_PASSWORD }),
      });
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(body.diagnosticCode).toBe('AUTH_DATABASE_UNAVAILABLE');
      expect(JSON.stringify(body)).not.toContain(TEST_DB_PASSWORD);
    } finally {
      await s3.close();
    }

    // 4. AUTH_CREDENTIAL_LOOKUP_FAILED (Firestore query schema/runtime error)
    const appLookupErr = express();
    appLookupErr.use(express.json());
    registerErpServerRoutes({
      app: appLookupErr,
      signingSecret: TEST_SESSION_SECRET,
      apiRateLimiter: (_req, _res, next) => next(),
      getMysqlConfig: () => {
        throw new Error('NO_MYSQL');
      },
      resolvePersistedBackend: () => 'firestore',
      firestoreAdmin: {
        db: makeMockFirestore({ throwOnGet: new Error('INTERNAL_SCHEMA_QUERY_FAILURE') }),
      },
      isPrivateOrRestrictedHost: () => null,
      formatMySqlError: () => 'err',
      authThrottleGuard: new AuthThrottleGuard(),
    });
    const s4 = await startTestServer(appLookupErr);
    try {
      const res = await fetch(`${s4.url}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: TEST_STAFF_PASSWORD }),
      });
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(body.diagnosticCode).toBe('AUTH_CREDENTIAL_LOOKUP_FAILED');
    } finally {
      await s4.close();
    }

    // 5. AUTH_SESSION_INIT_FAILED + Successful login Set-Cookie + sessionVersion revocation check
    const mockDbOk = makeMockFirestore({
      staffDocs: {
        [staffId]: {
          id: staffId,
          username: 'auditadmin',
          name: 'Audit Admin',
          role: 'super_admin',
          assignedLocationId: 'all',
          active: true,
          sessionVersion: 3,
        },
      },
      credDocs: {
        [staffId]: {
          staffId,
          passwordHash: hashed.hash,
          credentialSalt: hashed.salt,
          sessionVersion: 3,
        },
      },
    });
    const appSessionErr = express();
    appSessionErr.use(express.json());
    registerErpServerRoutes({
      app: appSessionErr,
      signingSecret: TEST_SESSION_SECRET,
      apiRateLimiter: (_req, _res, next) => next(),
      getMysqlConfig: () => {
        throw new Error('NO_MYSQL');
      },
      resolvePersistedBackend: () => 'firestore',
      firestoreAdmin: {
        db: mockDbOk,
        auth: {
          verifyIdToken: async () => {
            throw new Error('SESSION_SYNC_FAILED');
          },
        },
      },
      isPrivateOrRestrictedHost: () => null,
      formatMySqlError: () => 'err',
      authThrottleGuard: new AuthThrottleGuard(),
    });
    const s5 = await startTestServer(appSessionErr);
    try {
      // Simulate session sync error during Firestore login (AUTH_SESSION_INIT_FAILED)
      const spyHmac = vi.spyOn(crypto, 'createHmac').mockImplementationOnce(() => {
        throw new Error('HMAC_INIT_FAIL');
      });
      const failSessRes = await fetch(`${s5.url}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'auditadmin', password: TEST_STAFF_PASSWORD }),
      });
      spyHmac.mockRestore();
      expect(failSessRes.status).toBe(500);
      const failSessJson = await failSessRes.json();
      expect(failSessJson.success).toBe(false);
      expect(failSessJson.diagnosticCode).toBe('AUTH_SESSION_INIT_FAILED');

      // Successful login returns Set-Cookie with HttpOnly, Secure, SameSite
      const okRes = await fetch(`${s5.url}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'auditadmin', password: TEST_STAFF_PASSWORD }),
      });
      expect(okRes.status).toBe(200);
      const setCookie = okRes.headers.get('set-cookie') || '';
      expect(setCookie).toContain('razt_erp_session=');
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('Secure');
      expect(setCookie).toContain('SameSite=None');

      // Stale sessionVersion (2 != live 3) is rejected with 401 SESSION_REVOKED
      const staleToken = issueSessionTokenForUser(
        {
          id: staffId,
          username: 'auditadmin',
          role: 'super_admin',
          assignedLocationId: 'all',
          sessionVersion: 2,
        },
        TEST_SESSION_SECRET
      );
      const revokedRes = await fetch(`${s5.url}/api/auth/session`, {
        headers: { Authorization: `Bearer ${staleToken}` },
      });
      expect(revokedRes.status).toBe(401);
      const revokedJson = await revokedRes.json();
      expect(revokedJson.code).toBe('SESSION_REVOKED');
    } finally {
      await s5.close();
    }
  });
});
