import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  readPersistedBackendAuthority,
  resolveSystemDatabaseState,
  writePersistedBackendAuthority,
} from '../server/backendAuthorityStore';
import { getFirebaseProjectConfig } from '../server/firebaseAdmin';
import { AuthThrottleGuard, isStrongSecurityPin, validateStrongAdminPassword } from '../server/authThrottle';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { registerSystemProvisioningRoutes } from '../server/systemProvisioningRoutes';
import { activateServerBackend, fetchSystemCapabilities } from '../lib/mysqlAdapter';

const TEST_SESSION_SECRET = 'fresh-install-session-secret-0123456789abcdef-key';
const STRONG_PASSWORD = 'Razt!Textile#Master2026$Vault';
const STRONG_NEW_PASSWORD = 'Razt!Updated#SuperAdmin2027$Key';
const STRONG_PIN = '482917';

function makeTempDir(prefix = 'razt-fresh-install-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function startServer(app: express.Express): Promise<{ url: string; close: () => Promise<void> }> {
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

function createInMemoryFirestore(options?: {
  throwOnRead?: Error | null;
  throwOnWrite?: Error | null;
}) {
  const store = new Map<string, Map<string, Record<string, any>>>();
  const state = {
    throwOnRead: options?.throwOnRead || null,
    throwOnWrite: options?.throwOnWrite || null,
  };

  const getCol = (name: string) => {
    let col = store.get(name);
    if (!col) {
      col = new Map();
      store.set(name, col);
    }
    return col;
  };

  const makeDocRef = (colName: string, docId: string) => ({
    id: docId,
    path: `${colName}/${docId}`,
    get: async () => {
      if (state.throwOnRead) throw state.throwOnRead;
      const val = getCol(colName).get(docId);
      return {
        exists: val !== undefined,
        id: docId,
        data: () => (val ? structuredClone(val) : undefined),
      };
    },
    set: async (data: any, opts?: { merge?: boolean }) => {
      if (state.throwOnWrite) throw state.throwOnWrite;
      const col = getCol(colName);
      if (opts?.merge && col.has(docId)) {
        col.set(docId, { ...col.get(docId), ...structuredClone(data) });
      } else {
        col.set(docId, structuredClone(data));
      }
    },
  });

  const db = {
    collection: (colName: string) => {
      const buildQuery = (filters: Array<{ field: string; value: any }>, max?: number) => ({
        where: (field: string, _op: string, value: any) =>
          buildQuery([...filters, { field, value }], max),
        limit: (n: number) => buildQuery(filters, n),
        get: async () => {
          if (state.throwOnRead) throw state.throwOnRead;
          const entries = [...getCol(colName).entries()].filter(([, doc]) =>
            filters.every((f) => doc && doc[f.field] === f.value)
          );
          const sliced = typeof max === 'number' ? entries.slice(0, max) : entries;
          const docs = sliced.map(([id, doc]) => ({
            id,
            data: () => structuredClone(doc),
            ref: makeDocRef(colName, id),
          }));
          return { empty: docs.length === 0, docs };
        },
      });
      return {
        doc: (docId: string) => makeDocRef(colName, docId),
        where: (field: string, _op: string, value: any) => buildQuery([{ field, value }]),
        limit: (n: number) => buildQuery([], n),
        get: async () => buildQuery([]).get(),
      };
    },
    runTransaction: async (fn: (tx: any) => Promise<any>) => {
      const pendingWrites: Array<{ col: string; id: string; data: any; merge?: boolean }> = [];
      const tx = {
        get: async (ref: any) => ref.get(),
        set: (ref: any, data: any, opts?: { merge?: boolean }) => {
          const [col, id] = String(ref.path).split('/');
          pendingWrites.push({ col, id, data: structuredClone(data), merge: opts?.merge });
        },
      };
      const result = await fn(tx);
      if (state.throwOnWrite) {
        throw state.throwOnWrite;
      }
      for (const w of pendingWrites) {
        const col = getCol(w.col);
        if (w.merge && col.has(w.id)) {
          col.set(w.id, { ...col.get(w.id), ...w.data });
        } else {
          col.set(w.id, w.data);
        }
      }
      return result;
    },
  };

  return {
    db: db as any,
    store,
    state,
    getDoc: (col: string, id: string) => getCol(col).get(id),
    setDoc: (col: string, id: string, data: Record<string, any>) => getCol(col).set(id, structuredClone(data)),
  };
}

function buildApp(params: {
  dir: string;
  db: any;
  env: Record<string, string | undefined>;
  firebaseConfigPath: string;
  authorityFilePath: string;
}) {
  const app = express();
  app.use(express.json());
  const passThrough: express.RequestHandler = (_req, _res, next) => next();

  registerSystemProvisioningRoutes({
    app,
    apiRateLimiter: passThrough,
    signingSecret: TEST_SESSION_SECRET,
    authorityFilePath: params.authorityFilePath,
    firebaseConfigPath: params.firebaseConfigPath,
    env: params.env,
    getFirestoreDb: () => params.db,
  });

  registerErpServerRoutes({
    app,
    apiRateLimiter: passThrough,
    signingSecret: TEST_SESSION_SECRET,
    getMysqlConfig: () => ({}),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err: any) => String(err?.message || 'MySQL error'),
    resolvePersistedBackend: () =>
      readPersistedBackendAuthority(params.authorityFilePath)?.authoritativeBackend ?? null,
    resolveSystemState: () =>
      resolveSystemDatabaseState({
        env: params.env,
        firebaseConfigured: getFirebaseProjectConfig(params.firebaseConfigPath, params.env).configured,
        authorityFilePath: params.authorityFilePath,
      }),
    firestoreAdmin: { db: params.db },
    authThrottleGuard: new AuthThrottleGuard({ requireSharedStoreInProd: false }),
  });

  return app;
}

describe('RAZT Fresh Installation & First Super Admin Setup (E2E)', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = prevNodeEnv;
    vi.restoreAllMocks();
  });

  it('rejects weak passwords and repeated/sequential PINs in shared validation helpers', () => {
    expect(validateStrongAdminPassword('short123').valid).toBe(false);
    expect(validateStrongAdminPassword('password12345678').valid).toBe(false);
    expect(validateStrongAdminPassword('aaaaaaaaaaaaaaaa').valid).toBe(false);
    expect(validateStrongAdminPassword(STRONG_PASSWORD).valid).toBe(true);

    for (const weakPin of ['1234', '12345', '000000', '111111', '222222', '123456', '654321', '012345', '234567', '987654']) {
      expect(isStrongSecurityPin(weakPin, 'super_admin')).toBe(false);
    }
    expect(isStrongSecurityPin(STRONG_PIN, 'super_admin')).toBe(true);
  });

  it('completes full fresh-install flow from empty Firestore through restart, login, wrong-password 401, and password-change revocation', async () => {
    const dir = makeTempDir();
    const firebaseConfigPath = path.join(dir, 'firebase-applet-config.json');
    const authorityFilePath = path.join(dir, 'erp-authority.json');
    const env: Record<string, string | undefined> = {
      NODE_ENV: 'production',
      ERP_SELF_HOSTED_DB_CONFIG: 'false',
    };
    process.env.NODE_ENV = 'production';

    fs.writeFileSync(
      firebaseConfigPath,
      JSON.stringify({
        apiKey: 'AIzaSyTestFreshInstallValidKey123456',
        authDomain: 'razt-fresh-test.firebaseapp.com',
        projectId: 'razt-fresh-test',
        storageBucket: 'razt-fresh-test.firebasestorage.app',
        messagingSenderId: '123456789',
        appId: '1:123456789:web:abcdef123456',
        firestoreDatabaseId: '(default)',
      }),
      'utf8'
    );

    const mockFs = createInMemoryFirestore();
    mockFs.state.throwOnRead = new Error('Simulated Firestore network outage');

    const srv1 = await startServer(buildApp({ dir, db: mockFs.db, env, firebaseConfigPath, authorityFilePath }));
    try {
      // 1. Firestore activation MUST fail closed when server-side Admin SDK probe fails
      const failedActivate = await fetch(`${srv1.url}/api/system/activate-backend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'firestore' }),
      });
      expect(failedActivate.status).toBe(503);
      expect(readPersistedBackendAuthority(authorityFilePath)).toBeNull();

      // 2. Restore connectivity -> activate Firestore succeeds & writes authority
      mockFs.state.throwOnRead = null;
      const okActivate = await fetch(`${srv1.url}/api/system/activate-backend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'firestore' }),
      });
      expect(okActivate.status).toBe(200);
      expect((await okActivate.json()).authoritativeBackend).toBe('firestore');
      expect(readPersistedBackendAuthority(authorityFilePath)?.authoritativeBackend).toBe('firestore');

      // 3. Setup status detects genuinely EMPTY Firestore as fresh_install with all readiness flags true
      const statusRes = await fetch(`${srv1.url}/api/system/setup-status`);
      expect(statusRes.status).toBe(200);
      const statusJson = await statusRes.json();
      expect(statusJson.status).toBe('fresh_install');
      expect(statusJson.provider).toBe('firestore');
      expect(statusJson.bootstrapCompleted).toBe(false);
      expect(statusJson.readiness).toEqual({
        backendReachable: true,
        authoritativeBackendSelected: true,
        databaseReachable: true,
        databaseInitialized: true,
        authServiceAvailable: true,
        credentialWriterAvailable: true,
        sessionServiceAvailable: true,
      });

      // 3b. Before setup completes, GET /setup is allowed to pass through (not 403 SETUP_ALREADY_COMPLETED)
      const preSetupRoute = await fetch(`${srv1.url}/setup`, {
        headers: { Accept: 'application/json' },
      });
      expect(preSetupRoute.status).not.toBe(403);

      // 4. Reject weak password, mismatch, and sequential/repeated PINs
      const weakPwdRes = await fetch(`${srv1.url}/api/auth/setup-first-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Ayesha Khan',
          username: 'owner',
          email: 'owner@razt.example',
          password: 'short',
          confirmPassword: 'short',
          pin: STRONG_PIN,
          confirmPin: STRONG_PIN,
        }),
      });
      expect(weakPwdRes.status).toBe(400);
      expect((await weakPwdRes.json()).committed).toBe(false);

      const weakPinRes = await fetch(`${srv1.url}/api/auth/setup-first-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Ayesha Khan',
          username: 'owner',
          email: 'owner@razt.example',
          password: STRONG_PASSWORD,
          confirmPassword: STRONG_PASSWORD,
          pin: '123456',
          confirmPin: '123456',
        }),
      });
      expect(weakPinRes.status).toBe(400);
      expect((await weakPinRes.json()).committed).toBe(false);

      // 5. DB commit failure MUST return non-200 with committed: false and zero partial writes
      mockFs.state.throwOnWrite = new Error('Simulated Firestore write failure');
      const failCommitRes = await fetch(`${srv1.url}/api/auth/setup-first-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Ayesha Khan',
          username: 'owner',
          email: 'owner@razt.example',
          password: STRONG_PASSWORD,
          confirmPassword: STRONG_PASSWORD,
          pin: STRONG_PIN,
          confirmPin: STRONG_PIN,
        }),
      });
      expect(failCommitRes.status).toBe(503);
      const failCommitJson = await failCommitRes.json();
      expect(failCommitJson.committed).toBe(false);
      expect(failCommitJson.verified).toBe(false);
      expect(failCommitJson.setupCompleted).toBe(false);
      expect(failCommitJson.error).toBe(
        'Unable to create Super Admin. Your setup has not been completed. Please check the database connection and try again.'
      );
      expect(mockFs.getDoc('staffUsers', 'usr_superadmin')).toBeUndefined();
      expect(mockFs.getDoc('staffCredentialsPrivate', 'usr_superadmin')).toBeUndefined();
      expect(mockFs.getDoc('systemSecurity', 'bootstrapState')).toBeUndefined();

      // 6. Successful creation atomically commits profile, scrypt hashes, seal, and auto-login cookie
      mockFs.state.throwOnWrite = null;
      const createRes = await fetch(`${srv1.url}/api/auth/setup-first-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Ayesha Khan',
          username: 'owner',
          email: 'owner@razt.example',
          password: STRONG_PASSWORD,
          confirmPassword: STRONG_PASSWORD,
          pin: STRONG_PIN,
          confirmPin: STRONG_PIN,
        }),
      });
      expect(createRes.status).toBe(201);
      const setCookie = createRes.headers.get('set-cookie') || '';
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('Secure');
      expect(setCookie).toContain('SameSite=None');
      const createJson = await createRes.json();
      expect(createJson.success).toBe(true);
      expect(createJson.committed).toBe(true);
      expect(createJson.verified).toBe(true);
      expect(createJson.setupCompleted).toBe(true);
      expect(createJson.autoLogin).toBe(true);
      expect(createJson.token).toBeTruthy();

      // Verify staffUsers has ZERO secret fields
      const staffDoc = mockFs.getDoc('staffUsers', 'usr_superadmin')!;
      expect(staffDoc).toBeDefined();
      expect(staffDoc.role).toBe('super_admin');
      expect(staffDoc.assignedLocationId).toBe('all');
      expect(staffDoc.active).toBe(true);
      expect(staffDoc.password).toBeUndefined();
      expect(staffDoc.passwordHash).toBeUndefined();
      expect(staffDoc.pin).toBeUndefined();
      expect(staffDoc.pinHash).toBeUndefined();
      expect(staffDoc.credentialSalt).toBeUndefined();

      // Verify staffCredentialsPrivate stores scrypt hashes != plaintext
      const privDoc = mockFs.getDoc('staffCredentialsPrivate', 'usr_superadmin')!;
      expect(privDoc).toBeDefined();
      expect(privDoc.credentialSalt).toBeTruthy();
      expect(String(privDoc.passwordHash)).toContain('scrypt$');
      expect(privDoc.passwordHash).not.toBe(STRONG_PASSWORD);
      expect(String(privDoc.pinHash)).toContain('scrypt$');
      expect(privDoc.pinHash).not.toBe(STRONG_PIN);

      // Verify bootstrapState is sealed with setupCompleted = true
      const sealDoc = mockFs.getDoc('systemSecurity', 'bootstrapState')!;
      expect(sealDoc.completed).toBe(true);
      expect(sealDoc.setupCompleted).toBe(true);
      expect(sealDoc.bootstrapAdminId).toBe('usr_superadmin');

      // 7. Second attempt to call setup-first-admin MUST be rejected (403)
      const secondAttempt = await fetch(`${srv1.url}/api/auth/setup-first-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Attacker',
          username: 'attacker',
          password: STRONG_NEW_PASSWORD,
          confirmPassword: STRONG_NEW_PASSWORD,
          pin: '739182',
          confirmPin: '739182',
        }),
      });
      expect(secondAttempt.status).toBe(403);
      expect((await secondAttempt.json()).code).toBe('BOOTSTRAP_SEALED');

      const initialSessionToken = createJson.token as string;
      await srv1.close();

      // 8. Simulate SERVER RESTART with a fresh Express instance against same Firestore store
      const srv2 = await startServer(buildApp({ dir, db: mockFs.db, env, firebaseConfigPath, authorityFilePath }));
      try {
        const afterRestartStatus = await (await fetch(`${srv2.url}/api/system/setup-status`)).json();
        expect(afterRestartStatus.status).toBe('initialized');
        expect(afterRestartStatus.bootstrapCompleted).toBe(true);

        // First-time setup routes MUST be permanently blocked/redirected after restart
        for (const setupPath of ['/setup', '/first-run', '/bootstrap']) {
          const jsonBlocked = await fetch(`${srv2.url}${setupPath}`, {
            headers: { Accept: 'application/json' },
            redirect: 'manual',
          });
          expect(jsonBlocked.status).toBe(403);
          const jsonBlockedBody = await jsonBlocked.json();
          expect(jsonBlockedBody.code).toBe('SETUP_ALREADY_COMPLETED');
          expect(jsonBlockedBody.setupCompleted).toBe(true);

          const htmlAnonRedirect = await fetch(`${srv2.url}${setupPath}`, {
            headers: { Accept: 'text/html' },
            redirect: 'manual',
          });
          expect(htmlAnonRedirect.status).toBe(302);
          expect(htmlAnonRedirect.headers.get('location')).toBe('/login');

          const htmlAuthRedirect = await fetch(`${srv2.url}${setupPath}`, {
            headers: {
              Accept: 'text/html',
              Authorization: `Bearer ${initialSessionToken}`,
            },
            redirect: 'manual',
          });
          expect(htmlAuthRedirect.status).toBe(302);
          expect(htmlAuthRedirect.headers.get('location')).toBe('/dashboard');
        }

        // Wrong password MUST return 401 (never 200)
        const wrongLogin = await fetch(`${srv2.url}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'owner', password: 'WrongPassword123456!' }),
        });
        expect(wrongLogin.status).toBe(401);

        // Valid login succeeds after restart
        const validLogin = await fetch(`${srv2.url}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'owner', password: STRONG_PASSWORD }),
        });
        expect(validLogin.status).toBe(200);
        expect(validLogin.headers.get('set-cookie') || '').toContain('HttpOnly');

        // 9. Password change bumps sessionVersion -> old session revoked, old password fails, new password works
        const updated = await upsertFirestoreStaffWithCredentials({
          db: mockFs.db,
          staffUser: {
            id: 'usr_superadmin',
            name: 'Ayesha Khan',
            username: 'owner',
            role: 'super_admin',
            assignedLocationId: 'all',
            active: true,
          },
          password: STRONG_NEW_PASSWORD,
        });
        expect(updated.sessionVersion).toBe(2);

        const revokedCheck = await fetch(`${srv2.url}/api/auth/session`, {
          headers: { Authorization: `Bearer ${initialSessionToken}` },
        });
        expect(revokedCheck.status).toBe(401);
        expect((await revokedCheck.json()).code).toBe('SESSION_REVOKED');

        const oldPwdLogin = await fetch(`${srv2.url}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'owner', password: STRONG_PASSWORD }),
        });
        expect(oldPwdLogin.status).toBe(401);

        // Wait for auth throttle 1s failure backoff window to elapse before retrying with new password
        await new Promise((r) => setTimeout(r, 1200));

        const newPwdLogin = await fetch(`${srv2.url}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'owner', password: STRONG_NEW_PASSWORD }),
        });
        expect(newPwdLogin.status).toBe(200);
      } finally {
        await srv2.close();
      }
    } finally {
      try { await srv1.close(); } catch {}
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails closed with 503 if post-commit credential verification fails', async () => {
    const dir = makeTempDir();
    const firebaseConfigPath = path.join(dir, 'firebase-applet-config.json');
    const authorityFilePath = path.join(dir, 'erp-authority.json');
    const env: Record<string, string | undefined> = {
      NODE_ENV: 'production',
      ERP_SELF_HOSTED_DB_CONFIG: 'false',
    };
    process.env.NODE_ENV = 'production';

    fs.writeFileSync(
      firebaseConfigPath,
      JSON.stringify({
        apiKey: 'AIzaSyTestVerifyFailValidKey123456',
        authDomain: 'razt-verify-fail.firebaseapp.com',
        projectId: 'razt-verify-fail',
        storageBucket: 'razt-verify-fail.firebasestorage.app',
        messagingSenderId: '123456789',
        appId: '1:123456789:web:verifyfail123',
        firestoreDatabaseId: '(default)',
      }),
      'utf8'
    );
    writePersistedBackendAuthority({ authoritativeBackend: 'firestore' }, authorityFilePath);

    const mockFs = createInMemoryFirestore();
    const origCollection = mockFs.db.collection;
    let verificationCorrupted = false;
    mockFs.db.collection = (colName: string) => {
      const col = origCollection(colName);
      if (colName !== 'staffCredentialsPrivate') return col;
      const origDoc = col.doc;
      col.doc = (docId: string) => {
        const ref = origDoc(docId);
        const origGet = ref.get;
        ref.get = async () => {
          if (verificationCorrupted && mockFs.getDoc('staffCredentialsPrivate', docId)) {
            return {
              exists: true,
              id: docId,
              data: () => ({
                staffId: docId,
                credentialSalt: 'corrupted-salt',
                passwordHash: 'scrypt$corrupted$hash',
              }),
            };
          }
          return origGet();
        };
        return ref;
      };
      return col;
    };

    const srv = await startServer(buildApp({ dir, db: mockFs.db, env, firebaseConfigPath, authorityFilePath }));
    try {
      verificationCorrupted = true;
      const res = await fetch(`${srv.url}/api/auth/setup-first-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Ayesha Khan',
          username: 'owner',
          password: STRONG_PASSWORD,
          confirmPassword: STRONG_PASSWORD,
          pin: STRONG_PIN,
          confirmPin: STRONG_PIN,
        }),
      });
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(body.committed).toBe(false);
      expect(body.verified).toBe(false);
      expect(body.setupCompleted).toBe(false);
      expect(body.error).toBe(
        'Unable to create Super Admin. Your setup has not been completed. Please check the database connection and try again.'
      );
    } finally {
      await srv.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('treats partially initialized Firestore and corrupt authority config as fail-closed recovery states, never fresh install', async () => {
    const dir = makeTempDir();
    const firebaseConfigPath = path.join(dir, 'firebase-applet-config.json');
    const authorityFilePath = path.join(dir, 'erp-authority.json');
    const env: Record<string, string | undefined> = {
      NODE_ENV: 'production',
      ERP_SELF_HOSTED_DB_CONFIG: 'false',
    };
    process.env.NODE_ENV = 'production';

    fs.writeFileSync(
      firebaseConfigPath,
      JSON.stringify({
        apiKey: 'AIzaSyTestPartialInstallValidKey1234',
        authDomain: 'razt-partial-test.firebaseapp.com',
        projectId: 'razt-partial-test',
        appId: '1:999:web:888',
      }),
      'utf8'
    );
    writePersistedBackendAuthority({ authoritativeBackend: 'firestore' }, authorityFilePath);

    // Seed staffUsers WITHOUT staffCredentialsPrivate -> partially_initialized
    const partialFs = createInMemoryFirestore();
    partialFs.setDoc('staffUsers', 'usr_orphan', {
      id: 'usr_orphan',
      name: 'Orphan User',
      username: 'orphan',
      role: 'super_admin',
      active: true,
    });

    const srv = await startServer(buildApp({ dir, db: partialFs.db, env, firebaseConfigPath, authorityFilePath }));
    try {
      const partialStatus = await (await fetch(`${srv.url}/api/system/setup-status`)).json();
      expect(partialStatus.status).toBe('partially_initialized');

      const blockedSetup = await fetch(`${srv.url}/api/auth/setup-first-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Ayesha Khan',
          username: 'owner',
          password: STRONG_PASSWORD,
          confirmPassword: STRONG_PASSWORD,
          pin: STRONG_PIN,
          confirmPin: STRONG_PIN,
        }),
      });
      expect(blockedSetup.status).toBe(409);
      expect((await blockedSetup.json()).code).toBe('PARTIALLY_INITIALIZED');

      // Corrupt authority file -> config_error (503), never fresh_install
      fs.writeFileSync(authorityFilePath, '{corrupt-json', 'utf8');
      const corruptRes = await fetch(`${srv.url}/api/system/setup-status`);
      expect(corruptRes.status).toBe(503);
      const corruptJson = await corruptRes.json();
      expect(corruptJson.status).toBe('config_error');
    } finally {
      await srv.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('guarantees fresh-install detection and atomic rollback when NO database is recognized at all', async () => {
    const dir = makeTempDir();
    const firebaseConfigPath = path.join(dir, 'firebase-applet-config.json');
    const authorityFilePath = path.join(dir, 'erp-authority.json');
    const env: Record<string, string | undefined> = {
      NODE_ENV: 'production',
      ERP_SELF_HOSTED_DB_CONFIG: 'false',
    };
    process.env.NODE_ENV = 'production';

    const mockFs = createInMemoryFirestore();
    mockFs.state.throwOnRead = new Error('Simulated unreachable Firestore during candidate validation');

    const candidateFirebaseConfig = {
      apiKey: 'AIzaSyCandidateFreshNoDbKey1234567',
      authDomain: 'razt-nodb-fresh.firebaseapp.com',
      projectId: 'razt-nodb-fresh',
      storageBucket: 'razt-nodb-fresh.firebasestorage.app',
      messagingSenderId: '555666777',
      appId: '1:555666777:web:abc123def456',
      firestoreDatabaseId: '(default)',
    };

    const srv = await startServer(buildApp({ dir, db: mockFs.db, env, firebaseConfigPath, authorityFilePath }));
    const origFetch = globalThis.fetch;
    try {
      // 1. Completely blank deployment -> setupRequired: true, no backend, no conflict
      const caps = await (await origFetch(`${srv.url}/api/system/capabilities`)).json();
      expect(caps.setupRequired).toBe(true);
      expect(caps.effectiveAuthoritativeBackend).toBeNull();
      expect(caps.firebaseConfigured).toBe(false);
      expect(caps.mysqlServerConfigured).toBe(false);
      expect(caps.conflict).toBe(false);

      const setupRes = await (await origFetch(`${srv.url}/api/system/setup-status`)).json();
      expect(setupRes.status).toBe('setup_required');
      expect(setupRes.provider).toBeNull();
      expect(setupRes.readiness.authoritativeBackendSelected).toBe(false);

      const fbWeb = await (await origFetch(`${srv.url}/api/system/firebase-web-config`)).json();
      expect(fbWeb).toEqual({ configured: false, config: null });

      // 2. Failed candidate firebaseConfig activation MUST roll back disk file & authority
      const failAct = await origFetch(`${srv.url}/api/system/activate-backend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'firestore',
          firebaseConfig: candidateFirebaseConfig,
        }),
      });
      expect(failAct.status).toBe(503);
      expect(fs.existsSync(firebaseConfigPath)).toBe(false);
      expect(readPersistedBackendAuthority(authorityFilePath)).toBeNull();

      const capsAfterFail = await (await origFetch(`${srv.url}/api/system/capabilities`)).json();
      expect(capsAfterFail.setupRequired).toBe(true);
      expect(capsAfterFail.firebaseConfigured).toBe(false);

      // 3. Working connectivity -> saves firebase-applet-config.json AND erp-authority.json atomically
      mockFs.state.throwOnRead = null;
      const okAct = await origFetch(`${srv.url}/api/system/activate-backend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'firestore',
          firebaseConfig: candidateFirebaseConfig,
        }),
      });
      expect(okAct.status).toBe(200);
      expect(fs.existsSync(firebaseConfigPath)).toBe(true);
      expect(readPersistedBackendAuthority(authorityFilePath)?.authoritativeBackend).toBe('firestore');

      const readyStatus = await (await origFetch(`${srv.url}/api/system/setup-status`)).json();
      expect(readyStatus.status).toBe('fresh_install');
      expect(readyStatus.readiness.databaseReachable).toBe(true);
      expect(readyStatus.readiness.authoritativeBackendSelected).toBe(true);

      // 4. Static 404/405/HTML fallback MUST always return setupRequired: true and NEVER fake activation
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/system/capabilities')) {
          return new Response('Method Not Allowed', { status: 405 });
        }
        return new Response('Not Found', { status: 404 });
      }) as typeof fetch;

      const staticCaps = await fetchSystemCapabilities(true);
      expect(staticCaps?.setupRequired).toBe(true);
      expect(staticCaps?.effectiveAuthoritativeBackend).toBeNull();
      expect(staticCaps?.firebaseConfigured).toBe(false);
      expect(staticCaps?.isStaticClientDeployment).toBe(true);

      const staticActivate = await activateServerBackend({
        provider: 'firestore',
        firebaseConfig: candidateFirebaseConfig,
      });
      expect(staticActivate.success).toBe(false);
      expect(staticActivate.code).toBe('AUTH_BACKEND_UNAVAILABLE');
    } finally {
      globalThis.fetch = origFetch;
      await srv.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
