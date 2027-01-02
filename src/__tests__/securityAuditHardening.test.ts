import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import { describe, expect, it } from 'vitest';
import {
  AuthThrottleGuard,
  isStrongSecurityPin,
} from '../server/authThrottle';
import {
  isLegacySha256Hash,
  parseCookies,
  verifyMySqlStaffCredential,
  verifySecretAgainstStoredHash,
} from '../server/erpAuth';
import { verifyFirestoreStaffCredential } from '../server/firestoreAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';

const SIGNING_SECRET = 'sec_audit_hardening_test_secret_32_bytes_minimum';

function legacySha256(secret: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${secret}`).digest('hex');
}

function createInMemoryFirestore(initial: Record<string, Record<string, any>>) {
  const store = new Map<string, Map<string, any>>();
  for (const [col, docs] of Object.entries(initial)) {
    const m = new Map<string, any>();
    for (const [id, data] of Object.entries(docs)) {
      m.set(id, structuredClone(data));
    }
    store.set(col, m);
  }

  const getCol = (col: string) => {
    if (!store.has(col)) store.set(col, new Map());
    return store.get(col)!;
  };

  const makeSnap = (id: string, data: any) => ({
    id,
    exists: data !== undefined,
    data: () => (data === undefined ? undefined : structuredClone(data)),
  });

  const makeDocRef = (col: string, id: string) => ({
    id,
    path: `${col}/${id}`,
    get: async () => makeSnap(id, getCol(col).get(id)),
    set: async (data: any, opts?: { merge?: boolean }) => {
      if (opts?.merge && getCol(col).has(id)) {
        getCol(col).set(id, { ...getCol(col).get(id), ...structuredClone(data) });
      } else {
        getCol(col).set(id, structuredClone(data));
      }
    },
    update: async (patch: any) => {
      const prev = getCol(col).get(id) || {};
      getCol(col).set(id, { ...prev, ...structuredClone(patch) });
    },
    delete: async () => {
      getCol(col).delete(id);
    },
  });

  const makeQuery = (col: string, filters: Array<{ field: string; op: string; value: any }> = []) => {
    const q: any = {
      where: (field: string, op: string, value: any) => makeQuery(col, [...filters, { field, op, value }]),
      limit: () => q,
      orderBy: () => q,
      get: async () => {
        const docs: any[] = [];
        for (const [id, data] of getCol(col).entries()) {
          const ok = filters.every((f) => {
            const v = data[f.field];
            if (f.op === '==') return v === f.value;
            if (f.op === 'in') return Array.isArray(f.value) && f.value.includes(v);
            return true;
          });
          if (ok) docs.push(makeSnap(id, data));
        }
        return { docs, empty: docs.length === 0, size: docs.length };
      },
    };
    return q;
  };

  const db: any = {
    collection: (col: string) => ({
      doc: (id: string) => makeDocRef(col, id),
      where: (field: string, op: string, value: any) => makeQuery(col, [{ field, op, value }]),
      get: async () => makeQuery(col).get(),
    }),
    runTransaction: async (fn: (tx: any) => Promise<any>) => {
      const tx = {
        get: async (ref: any) => ref.get(),
        set: (ref: any, data: any, opts?: any) => ref.set(data, opts),
        update: (ref: any, patch: any) => ref.update(patch),
        delete: (ref: any) => ref.delete(),
      };
      return fn(tx);
    },
  };

  return { db, store };
}

describe('P2 & P9: AuthThrottleGuard Brute-Force Protection & PIN Policy', () => {
  it('enforces exponential backoff, high-risk override lockout, rotating-IP defense, and success reset', () => {
    let now = 1_000_000;
    const guard = new AuthThrottleGuard({ nowFn: () => now });

    // High-risk override action ('sale_void') locks account+IP after 3 failures for 30 min
    expect(guard.check({ scope: 'override', account: 'mgr1', ip: '1.1.1.1', action: 'sale_void' }).allowed).toBe(true);
    guard.recordFailure({ scope: 'override', account: 'mgr1', ip: '1.1.1.1', action: 'sale_void' });
    const f2 = guard.recordFailure({ scope: 'override', account: 'mgr1', ip: '1.1.1.1', action: 'sale_void' });
    expect(f2.retryAfterSec).toBeGreaterThanOrEqual(1);
    expect(guard.check({ scope: 'override', account: 'mgr1', ip: '1.1.1.1', action: 'sale_void' }).reason).toBe('BACKOFF_ACTIVE');

    now += 2000;
    const f3 = guard.recordFailure({ scope: 'override', account: 'mgr1', ip: '1.1.1.1', action: 'sale_void' });
    expect(f3.allowed).toBe(false);
    expect(f3.reason).toBe('ACCOUNT_IP_LOCKED');
    expect(f3.retryAfterSec).toBeGreaterThanOrEqual(1700);
    expect(f3.highRiskAction).toBe(true);

    // Rotating-IP attack still triggers ACCOUNT_LOCKED at 5 failures for high-risk override
    const guardRot = new AuthThrottleGuard({ nowFn: () => now });
    for (let i = 0; i < 4; i++) {
      guardRot.recordFailure({ scope: 'override', account: 'mgr2', ip: `10.0.0.${i}`, action: 'period_close' });
    }
    const rot5 = guardRot.recordFailure({ scope: 'override', account: 'mgr2', ip: '10.0.0.99', action: 'period_close' });
    expect(rot5.allowed).toBe(false);
    expect(rot5.reason).toBe('ACCOUNT_LOCKED');

    // Device fingerprint locks even across rotating IPs and accounts
    const guardDev = new AuthThrottleGuard({ nowFn: () => now });
    for (let i = 0; i < 4; i++) {
      guardDev.recordFailure({
        scope: 'override',
        account: `user_${i}`,
        ip: `10.1.0.${i}`,
        deviceFingerprint: 'terminal_kiosk_abc',
        action: 'sale_void',
      });
    }
    const dev5 = guardDev.recordFailure({
      scope: 'override',
      account: 'user_5',
      ip: '10.1.0.5',
      deviceFingerprint: 'terminal_kiosk_abc',
      action: 'sale_void',
    });
    expect(dev5.allowed).toBe(false);
    expect(dev5.reason).toBe('DEVICE_LOCKED');

    // Success resets account+IP, account, and device counters
    guardDev.recordSuccess({
      scope: 'override',
      account: 'user_5',
      ip: '10.1.0.5',
      deviceFingerprint: 'terminal_kiosk_abc',
    });
    expect(
      guardDev.check({
        scope: 'override',
        account: 'user_5',
        ip: '10.1.0.5',
        deviceFingerprint: 'terminal_kiosk_abc',
        action: 'sale_void',
      }).allowed
    ).toBe(true);
  });

  it('requires 6+ non-trivial digits for security-sensitive PIN roles', () => {
    expect(isStrongSecurityPin('9999', 'super_admin')).toBe(false);
    expect(isStrongSecurityPin('123456', 'super_admin')).toBe(false);
    expect(isStrongSecurityPin('111111', 'store_manager')).toBe(false);
    expect(isStrongSecurityPin('482915', 'super_admin')).toBe(true);
    expect(isStrongSecurityPin('4829', 'store_manager')).toBe(false);
    expect(isStrongSecurityPin('4829', 'cashier')).toBe(true);
  });
});

describe('P8: Hardened Cookie Parsing', () => {
  it('handles malformed encodings, rejects control/semicolon injection, ignores prototype keys, and flags duplicate session cookies', () => {
    expect(() => parseCookies('razt_erp_session=%ZZ; bad=%E0%A4%A; raw=%')).not.toThrow();
    expect(parseCookies('a=1; __proto__=evil; constructor=bad; prototype=nope')).toEqual({ a: '1' });
    expect(({} as any).polluted).toBeUndefined();

    // Encoded semicolon or control characters must be rejected
    const injected = parseCookies('ok=hello; bad=%3Badmin%3D1; ctrl=abc%0D%0AX-Injected:1');
    expect(injected.ok).toBe('hello');
    expect(injected.bad).toBeUndefined();
    expect(injected.ctrl).toBeUndefined();

    // Duplicate razt_erp_session cookies must be invalidated so attacker cannot smuggle a second session token
    const dup = parseCookies('razt_erp_session=tok_attacker; razt_erp_session=tok_victim; theme=light');
    expect(dup.razt_erp_session).toBeUndefined();
    expect(dup.theme).toBe('light');
  });
});

describe('P10: Transparent Legacy SHA-256 -> scrypt Upgrade', () => {
  it('detects legacy SHA-256 hashes and upgrades Firestore credential vault to scrypt while stripping legacy hashes and bumping sessionVersion', async () => {
    const salt = 'legacy_salt_123456';
    const oldPwdHash = legacySha256('StrongPass!2026', salt);
    expect(isLegacySha256Hash(oldPwdHash, salt)).toBe(true);
    expect(isLegacySha256Hash(`sha256$${salt}$${oldPwdHash}`)).toBe(true);

    const { db, store } = createInMemoryFirestore({
      staffUsers: {
        usr_1: {
          id: 'usr_1',
          name: 'Legacy Admin',
          username: 'legacy_admin',
          role: 'super_admin',
          assignedLocationId: 'all',
          active: true,
          passwordHash: oldPwdHash,
          pinHash: legacySha256('739184', salt),
          sessionVersion: 1,
        },
      },
      staffCredentialsPrivate: {
        usr_1: {
          staffId: 'usr_1',
          username: 'legacy_admin',
          passwordHash: oldPwdHash,
          pinHash: legacySha256('739184', salt),
          credentialSalt: salt,
        },
      },
    });

    const verified = await verifyFirestoreStaffCredential({
      db,
      usernameOrId: 'legacy_admin',
      password: 'StrongPass!2026',
    });
    expect(verified.ok).toBe(true);
    expect(verified.upgradedFromLegacyHash).toBe(true);
    expect(verified.user?.sessionVersion).toBe(2);

    const vaultAfter = store.get('staffCredentialsPrivate')!.get('usr_1');
    expect(isLegacySha256Hash(vaultAfter.passwordHash, vaultAfter.credentialSalt)).toBe(false);
    expect(vaultAfter.passwordHash.startsWith('scrypt$')).toBe(true);
    expect(verifySecretAgainstStoredHash('StrongPass!2026', vaultAfter.passwordHash, vaultAfter.credentialSalt)).toBe(true);

    const staffAfter = store.get('staffUsers')!.get('usr_1');
    expect(staffAfter.passwordHash).toBeUndefined();
    expect(staffAfter.pinHash).toBeUndefined();
    expect(staffAfter.sessionVersion).toBe(2);
  });

  it('upgrades MySQL legacy SHA-256 hash to scrypt and bumps sessionVersion on successful login', async () => {
    const salt = 'mysql_legacy_salt_1';
    const oldHash = legacySha256('MySqlPass!99', salt);
    const executedSql: Array<{ sql: string; params: any[] }> = [];

    const mockConn: any = {
      query: async (sql: string, params: any[] = []) => {
        executedSql.push({ sql, params });
        if (sql.includes('FROM `staff_users`') && sql.includes('sessionVersion')) {
          return [
            [
              {
                id: 'usr_m1',
                name: 'MySQL Legacy',
                username: 'mlegacy',
                role: 'store_manager',
                assignedLocationId: 'loc_main',
                active: 1,
                sessionVersion: 3,
              },
            ],
          ];
        }
        if (sql.includes('FROM `staff_credentials_private`')) {
          return [
            [
              {
                passwordHash: oldHash,
                pinHash: '',
                credentialSalt: salt,
              },
            ],
          ];
        }
        return [{ affectedRows: 1 }];
      },
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
    };

    const res = await verifyMySqlStaffCredential({
      conn: mockConn,
      usernameOrId: 'mlegacy',
      password: 'MySqlPass!99',
    });
    expect(res.ok).toBe(true);
    expect(res.upgradedFromLegacyHash).toBe(true);
    expect(res.user?.sessionVersion).toBe(4);
    const upgradeCall = executedSql.find((c) => c.sql.includes('INSERT INTO `staff_credentials_private`'));
    expect(upgradeCall).toBeDefined();
    expect(String(upgradeCall!.params[2])).toMatch(/^scrypt\$/);
    const bumpCall = executedSql.find((c) => c.sql.includes('UPDATE `staff_users` SET `sessionVersion`'));
    expect(bumpCall).toBeDefined();
  });
});

describe('P3, P4 & P5: Server API Bank/Supplier Isolation, Pagination & Override Audit Trail', () => {
  it('enforces masked branch-scoped banks, strict supplier branch filter, uniform login error, and failed-override audit + lockout', async () => {
    const salt = 'srv_test_salt_12345';
    const mgrCred = verifySecretAgainstStoredHash;
    void mgrCred;
    const { hashSecretScrypt } = await import('../server/erpAuth');
    const adminCred = hashSecretScrypt('Adm!nStr0ng#1');
    const mgrPwd = hashSecretScrypt('Mgr!Str0ng#1', adminCred.salt);
    const mgrPin = hashSecretScrypt('482915', adminCred.salt);
    const cashPwd = hashSecretScrypt('Cash!Str0ng#1', adminCred.salt);
    void salt;

    const { db, store } = createInMemoryFirestore({
      staffUsers: {
        usr_admin: { id: 'usr_admin', name: 'Admin', username: 'admin', role: 'super_admin', assignedLocationId: 'all', active: true, sessionVersion: 1 },
        usr_mgr1: { id: 'usr_mgr1', name: 'Mgr 1', username: 'mgr1', role: 'branch_admin', assignedLocationId: 'loc_main', active: true, sessionVersion: 1 },
        usr_cash1: { id: 'usr_cash1', name: 'Cash 1', username: 'cash1', role: 'cashier', assignedLocationId: 'loc_main', active: true, sessionVersion: 1 },
      },
      staffCredentialsPrivate: {
        usr_admin: { staffId: 'usr_admin', username: 'admin', passwordHash: adminCred.hash, pinHash: '', credentialSalt: adminCred.salt },
        usr_mgr1: { staffId: 'usr_mgr1', username: 'mgr1', passwordHash: mgrPwd.hash, pinHash: mgrPin.hash, credentialSalt: adminCred.salt },
        usr_cash1: { staffId: 'usr_cash1', username: 'cash1', passwordHash: cashPwd.hash, pinHash: '', credentialSalt: adminCred.salt },
      },
      bankAccounts: {
        bnk_main: { id: 'bnk_main', bankName: 'Main Bank', accountNumber: '123456789012', locationId: 'loc_main', balance: 50000 },
        bnk_b2: { id: 'bnk_b2', bankName: 'Branch 2 Bank', accountNumber: '987654321098', locationId: 'loc_branch_2', balance: 99000 },
      },
      suppliers: {
        sup_main: { id: 'sup_main', name: 'Main Mill', locationId: 'loc_main', phone: '0771111111', outstandingPayable: 1000 },
        sup_b2: { id: 'sup_b2', name: 'Branch 2 Mill', locationId: 'loc_branch_2', phone: '0772222222', outstandingPayable: 2000 },
        sup_missing: { id: 'sup_missing', name: 'Legacy Mill', phone: '0773333333', outstandingPayable: 3000 },
      },
    });

    let clockNow = 10_000_000;
    const throttleGuard = new AuthThrottleGuard({ nowFn: () => clockNow });

    const app = express();
    app.use(express.json());
    registerErpServerRoutes({
      app,
      signingSecret: SIGNING_SECRET,
      apiRateLimiter: (_req, _res, next) => next(),
      getMysqlConfig: () => null,
      isPrivateOrRestrictedHost: () => null,
      formatMySqlError: (err) => err?.message || 'Error',
      firestoreAdmin: { db },
      authThrottleGuard: throttleGuard,
    });

    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const addr = server.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const post = async (p: string, body: any, headers: Record<string, string> = {}) => {
        const res = await fetch(`${baseUrl}${p}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(body),
        });
        return { status: res.status, data: await res.json() };
      };

      // Non-enumerating login errors
      const badUser = await post('/api/auth/login', {
        username: 'nonexistent',
        password: 'wrong',
        config: { activeProvider: 'firestore' },
      });
      const badPass = await post('/api/auth/login', {
        username: 'cash1',
        password: 'wrong',
        config: { activeProvider: 'firestore' },
      });
      expect(badUser.status).toBe(401);
      expect(badPass.status).toBe(401);
      expect(badUser.data.error).toBe('Invalid credentials.');
      expect(badPass.data.error).toBe('Invalid credentials.');

      // Advance past exponential backoff before legitimate logins
      clockNow += 5000;

      const mgrLogin = await post('/api/auth/login', {
        username: 'mgr1',
        password: 'Mgr!Str0ng#1',
        config: { activeProvider: 'firestore' },
      });
      const cashLogin = await post('/api/auth/login', {
        username: 'cash1',
        password: 'Cash!Str0ng#1',
        config: { activeProvider: 'firestore' },
      });
      expect(mgrLogin.status).toBe(200);
      expect(cashLogin.status).toBe(200);

      // P3: branch_admin only sees own branch bank account, masked
      const mgrCash = await post(
        '/api/erp/query/cash-treasury',
        { config: { activeProvider: 'firestore' } },
        { Authorization: `Bearer ${mgrLogin.data.token}` }
      );
      expect(mgrCash.status).toBe(200);
      expect(mgrCash.data.bankAccounts.length).toBe(1);
      expect(mgrCash.data.bankAccounts[0].id).toBe('bnk_main');
      expect(mgrCash.data.bankAccounts[0].accountNumber).toBeUndefined();
      expect(mgrCash.data.bankAccounts[0].accountNumberMasked).toBe('****9012');

      // Cashier gets zero bank accounts
      const cashierCash = await post(
        '/api/erp/query/cash-treasury',
        { config: { activeProvider: 'firestore' } },
        { Authorization: `Bearer ${cashLogin.data.token}` }
      );
      expect(cashierCash.status).toBe(200);
      expect(cashierCash.data.bankAccounts.length).toBe(0);

      // P4: branch_admin sees ONLY loc_main supplier (missing locationId & loc_branch_2 excluded)
      const mgrSup = await post(
        '/api/erp/query/suppliers',
        { config: { activeProvider: 'firestore' } },
        { Authorization: `Bearer ${mgrLogin.data.token}` }
      );
      expect(mgrSup.status).toBe(200);
      expect(mgrSup.data.suppliers.map((s: any) => s.id)).toEqual(['sup_main']);

      // Cashier is blocked from suppliers query
      const cashSup = await post(
        '/api/erp/query/suppliers',
        { config: { activeProvider: 'firestore' } },
        { Authorization: `Bearer ${cashLogin.data.token}` }
      );
      expect(cashSup.status).toBe(403);

      // P2: Failed override PIN writes auditEvents record and locks out after threshold (3 failures for high-risk 'sale_void')
      const badOverride1 = await post(
        '/api/auth/verify-override',
        {
          staffIdOrUsername: 'mgr1',
          pin: '000000',
          action: 'sale_void',
          branchId: 'loc_main',
          config: { activeProvider: 'firestore' },
        },
        { Authorization: `Bearer ${cashLogin.data.token}` }
      );
      expect([401, 403]).toContain(badOverride1.status);
      clockNow += 2000;
      const badOverride2 = await post(
        '/api/auth/verify-override',
        {
          staffIdOrUsername: 'mgr1',
          pin: '000001',
          action: 'sale_void',
          branchId: 'loc_main',
          config: { activeProvider: 'firestore' },
        },
        { Authorization: `Bearer ${cashLogin.data.token}` }
      );
      expect([401, 403]).toContain(badOverride2.status);
      clockNow += 5000;
      const badOverride3 = await post(
        '/api/auth/verify-override',
        {
          staffIdOrUsername: 'mgr1',
          pin: '000002',
          action: 'sale_void',
          branchId: 'loc_main',
          config: { activeProvider: 'firestore' },
        },
        { Authorization: `Bearer ${cashLogin.data.token}` }
      );
      expect(badOverride3.status).toBe(429);
      const audits = Array.from(store.get('auditEvents')?.values() || []);
      expect(audits.length).toBeGreaterThanOrEqual(3);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

describe('P12: Setup Guide Placeholder Hygiene', () => {
  it('contains no reusable example passwords or weak example PINs', () => {
    const setupDoc = fs.readFileSync(
      path.resolve(process.cwd(), 'FIRST_TIME_FIRESTORE_SUPERADMIN_SETUP.txt'),
      'utf8'
    );
    expect(setupDoc).not.toContain('StrongAdminPassword!2026');
    expect(setupDoc).not.toMatch(/"pin"\s*:\s*"9999"/);
    expect(setupDoc).toContain('<REPLACE_WITH_UNIQUE_16_PLUS_CHAR_PASSWORD>');
    expect(setupDoc).toContain('<REPLACE_WITH_6_PLUS_DIGIT_SECURITY_PIN>');
  });
});

describe('Blockers 1–3: Least-Privilege Server Projections for /fabrics, /customers & /settings', () => {
  it('strips sensitive catalog, customer PII/AR, and settings fields per role and enforces branch isolation', async () => {
    const { hashSecretScrypt } = await import('../server/erpAuth');
    const adminCred = hashSecretScrypt('Adm!nProj#2026');
    const mgrPwd = hashSecretScrypt('Mgr!Proj#2026', adminCred.salt);
    const cashPwd = hashSecretScrypt('Cash!Proj#2026', adminCred.salt);

    const { db } = createInMemoryFirestore({
      staffUsers: {
        usr_admin: { id: 'usr_admin', name: 'Admin', username: 'admin', role: 'super_admin', assignedLocationId: 'all', active: true, sessionVersion: 1 },
        usr_mgr_a: { id: 'usr_mgr_a', name: 'Mgr A', username: 'mgra', role: 'branch_admin', assignedLocationId: 'loc_a', active: true, sessionVersion: 1 },
        usr_cash_a: { id: 'usr_cash_a', name: 'Cash A', username: 'casha', role: 'cashier', assignedLocationId: 'loc_a', active: true, sessionVersion: 1 },
      },
      staffCredentialsPrivate: {
        usr_admin: { staffId: 'usr_admin', username: 'admin', passwordHash: adminCred.hash, pinHash: '', credentialSalt: adminCred.salt },
        usr_mgr_a: { staffId: 'usr_mgr_a', username: 'mgra', passwordHash: mgrPwd.hash, pinHash: '', credentialSalt: adminCred.salt },
        usr_cash_a: { staffId: 'usr_cash_a', username: 'casha', passwordHash: cashPwd.hash, pinHash: '', credentialSalt: adminCred.salt },
      },
      fabrics: {
        fab_silk_1: {
          id: 'fab_silk_1',
          code: 'SLK-001',
          name: 'Kanchipuram Silk',
          barcode: '8901001',
          retailPrice: 4500,
          wholesalePrice: 3600,
          costPrice: 2200,
          purchaseCost: 2150,
          lastPurchasePrice: 2180,
          landedCost: 2240,
          unitCost: 2200,
          purchasePrice: 2150,
          supplierId: 'sup_secret_mill',
          supplierName: 'Secret Weavers Pvt Ltd',
          vendorCode: 'VND-99',
          millContact: '9999990000',
          purchaseBillRef: 'PB-2026-88',
          sourcingNotes: 'Direct loom negotiation',
          marginPercent: 51,
          avgUnitCost: 2200,
          totalValuation: 110000,
          stockByLocation: { loc_a: 20, loc_b: 30 },
          variants: [
            {
              color: 'Crimson',
              size: 'M',
              costPrice: 2200,
              wholesalePrice: 3600,
              supplierId: 'sup_secret_mill',
              stockByLocation: { loc_a: 10, loc_b: 15 },
            },
          ],
          barcodePriceVariants: [
            {
              barcode: '8901001-L',
              retailPrice: 4900,
              costPrice: 2400,
              wholesalePrice: 3900,
              supplierName: 'Secret Weavers Pvt Ltd',
              stockByLocation: { loc_a: 5, loc_b: 8 },
            },
          ],
        },
      },
      customers: {
        cust_a: {
          id: 'cust_a',
          name: 'Branch A VIP',
          phone: '0771000001',
          email: 'vip.a@example.com',
          address: '12 Galle Rd, Branch A',
          taxId: 'TIN-AAA',
          notes: 'Internal VIP note',
          totalPurchases: 250000,
          totalPaid: 200000,
          creditLimit: 50000,
          outstandingBalance: 12000,
          loyaltyPoints: 450,
          locationId: 'loc_a',
        },
        cust_b: {
          id: 'cust_b',
          name: 'Branch B VIP',
          phone: '0772000002',
          email: 'vip.b@example.com',
          address: '99 Kandy Rd, Branch B',
          taxId: 'TIN-BBB',
          notes: 'Branch B confidential',
          totalPurchases: 500000,
          totalPaid: 450000,
          creditLimit: 100000,
          outstandingBalance: 25000,
          loyaltyPoints: 900,
          locationId: 'loc_b',
        },
      },
      customerCreditAccounts: {
        cust_a: { id: 'cust_a', customerId: 'cust_a', creditLimit: 50000, outstandingBalance: 12000 },
        cust_b: { id: 'cust_b', customerId: 'cust_b', creditLimit: 100000, outstandingBalance: 25000 },
      },
      storeSettings: {
        global_config: {
          businessName: "HANIFFA'S",
          currencySymbol: 'Rs.',
          currencyCode: 'LKR',
          invoicePrefix: 'HNF-',
          allowNegativeStockSale: false,
          dummyAdminSettings: { internalToken: 'should_never_leak' },
          databaseConfig: {
            host: 'mysql.internal.local',
            user: 'erp_user',
            password: 'SUPER_SECRET_DB_PASSWORD',
            connectionUri: 'mysql://erp_user:URI_SECRET_PASS@mysql.internal.local:3306/razt',
          },
        },
      },
    });

    const app = express();
    app.use(express.json());
    registerErpServerRoutes({
      app,
      signingSecret: SIGNING_SECRET,
      apiRateLimiter: (_req, _res, next) => next(),
      getMysqlConfig: () => null,
      isPrivateOrRestrictedHost: () => null,
      formatMySqlError: (err) => err?.message || 'Error',
      firestoreAdmin: { db },
      authThrottleGuard: new AuthThrottleGuard(),
    });

    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const baseUrl = `http://127.0.0.1:${(server.address() as any).port}`;

    try {
      const post = async (p: string, body: any, token?: string) => {
        const res = await fetch(`${baseUrl}${p}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(body),
        });
        return { status: res.status, data: await res.json() };
      };

      const adminTok = (await post('/api/auth/login', { username: 'admin', password: 'Adm!nProj#2026', config: { activeProvider: 'firestore' } })).data.token;
      const mgrTok = (await post('/api/auth/login', { username: 'mgra', password: 'Mgr!Proj#2026', config: { activeProvider: 'firestore' } })).data.token;
      const cashTok = (await post('/api/auth/login', { username: 'casha', password: 'Cash!Proj#2026', config: { activeProvider: 'firestore' } })).data.token;

      // Blocker 1: /api/erp/query/fabrics
      const cashFab = await post('/api/erp/query/fabrics', { config: { activeProvider: 'firestore' } }, cashTok);
      expect(cashFab.status).toBe(200);
      const cf = cashFab.data.rows[0];
      expect(cf.retailPrice).toBe(4500);
      for (const secretField of [
        'costPrice', 'purchaseCost', 'purchasePrice', 'lastPurchasePrice', 'landedCost', 'unitCost',
        'wholesalePrice', 'supplierId', 'supplierName', 'vendorCode', 'millContact',
        'purchaseBillRef', 'sourcingNotes', 'marginPercent', 'avgUnitCost', 'totalValuation',
      ]) {
        expect(cf[secretField], `Cashier must NOT receive fabric.${secretField}`).toBeUndefined();
      }
      expect(cf.stockByLocation).toEqual({ loc_a: 20 });
      expect(cf.variants[0].costPrice).toBeUndefined();
      expect(cf.variants[0].stockByLocation).toEqual({ loc_a: 10 });
      expect(cf.barcodePriceVariants[0].costPrice).toBeUndefined();
      expect(cf.barcodePriceVariants[0].supplierName).toBeUndefined();
      expect(cf.barcodePriceVariants[0].stockByLocation).toEqual({ loc_a: 5 });

      const mgrFab = await post('/api/erp/query/fabrics', { config: { activeProvider: 'firestore' } }, mgrTok);
      expect(mgrFab.status).toBe(200);
      expect(mgrFab.data.rows[0].stockByLocation).toEqual({ loc_a: 20 });

      const adminFab = await post('/api/erp/query/fabrics', { config: { activeProvider: 'firestore' } }, adminTok);
      expect(adminFab.status).toBe(200);
      expect(adminFab.data.rows[0].costPrice).toBe(2200);
      expect(adminFab.data.rows[0].stockByLocation).toEqual({ loc_a: 20, loc_b: 30 });

      // Blocker 2: /api/erp/query/customers
      const cashCust = await post('/api/erp/query/customers', { config: { activeProvider: 'firestore' } }, cashTok);
      expect(cashCust.status).toBe(200);
      expect(cashCust.data.rows.map((c: any) => c.id)).toEqual(['cust_a']);
      const cc = cashCust.data.rows[0];
      expect(cc.name).toBe('Branch A VIP');
      expect(cc.email).toBeUndefined();
      expect(cc.address).toBeUndefined();
      expect(cc.taxId).toBeUndefined();
      expect(cc.notes).toBeUndefined();
      expect(cc.totalPurchases).toBeUndefined();
      expect(cc.totalPaid).toBeUndefined();

      const mgrCust = await post('/api/erp/query/customers', { config: { activeProvider: 'firestore' } }, mgrTok);
      expect(mgrCust.status).toBe(200);
      expect(mgrCust.data.rows.map((c: any) => c.id)).toEqual(['cust_a']);
      expect(mgrCust.data.rows[0].email).toBe('vip.a@example.com');

      // Blocker 3: /api/erp/query/settings
      const cashSet = await post('/api/erp/query/settings', { config: { activeProvider: 'firestore' } }, cashTok);
      expect(cashSet.status).toBe(200);
      expect(cashSet.data.projection).toBe('pos_operational');
      expect(cashSet.data.settings.databaseConfig).toBeUndefined();
      expect(cashSet.data.settings.dummyAdminSettings).toBeUndefined();
      expect(cashSet.data.settings.allowNegativeStockSale).toBeUndefined();

      const mgrSet = await post('/api/erp/query/settings', { config: { activeProvider: 'firestore' } }, mgrTok);
      expect(mgrSet.status).toBe(200);
      expect(mgrSet.data.projection).toBe('manager_operational');
      expect(mgrSet.data.settings.databaseConfig).toBeUndefined();
      expect(mgrSet.data.settings.dummyAdminSettings).toBeUndefined();

      const adminSet = await post('/api/erp/query/settings', { config: { activeProvider: 'firestore' } }, adminTok);
      expect(adminSet.status).toBe(200);
      expect(adminSet.data.projection).toBe('super_admin');
      expect(adminSet.data.settings.dummyAdminSettings?.internalToken).toBeUndefined();
      expect(adminSet.data.settings.dummyAdminSettings?.password).toBe('');
      expect(adminSet.data.settings.dummyAdminSettings?.pin).toBe('');
      expect(adminSet.data.settings.databaseConfig.password).toBe('');
      expect(adminSet.data.settings.databaseConfig.connectionUri).toContain(':***@');
      expect(adminSet.data.settings.databaseConfig.connectionUri).not.toContain('URI_SECRET_PASS');
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

describe('Blockers 4–5: Multi-Instance Shared Redis Auth Throttling & Fail-Closed Production Mode', () => {
  it('shares login & high-risk override lockouts across 2 API instances over TCP RESP Redis and fails closed (503) when Redis is down or missing', async () => {
    const net = await import('net');
    const { createAuthThrottleGuard } = await import('../server/authThrottle');
    const { createApiRateLimiter } = await import('../server/rateLimiter');
    const { hashSecretScrypt } = await import('../server/erpAuth');

    // Minimal real TCP RESP protocol Redis server supporting GET, DEL, and atomic EVAL for auth throttle & rate limit Lua scripts
    const kv = new Map<string, string>();
    const parseRespArray = (buf: Buffer): { args: string[]; rest: Buffer } | null => {
      if (buf.length === 0 || buf[0] !== 0x2a) return null; // '*'
      const firstEnd = buf.indexOf('\r\n');
      if (firstEnd === -1) return null;
      const count = Number(buf.slice(1, firstEnd).toString('utf8'));
      let offset = firstEnd + 2;
      const args: string[] = [];
      for (let i = 0; i < count; i++) {
        if (offset >= buf.length || buf[offset] !== 0x24) return null; // '$'
        const lenEnd = buf.indexOf('\r\n', offset);
        if (lenEnd === -1) return null;
        const len = Number(buf.slice(offset + 1, lenEnd).toString('utf8'));
        const start = lenEnd + 2;
        const end = start + len;
        if (buf.length < end + 2) return null;
        args.push(buf.slice(start, end).toString('utf8'));
        offset = end + 2;
      }
      return { args, rest: buf.slice(offset) };
    };
    const encodeBulk = (val: string | null) =>
      val === null ? '$-1\r\n' : `$${Buffer.byteLength(val, 'utf8')}\r\n${val}\r\n`;

    const redisServer = net.createServer((socket) => {
      let recv = Buffer.alloc(0);
      socket.on('data', (chunk) => {
        recv = Buffer.concat([recv, chunk]);
        while (true) {
          const parsed = parseRespArray(recv);
          if (!parsed) break;
          recv = parsed.rest;
          const cmd = String(parsed.args[0] || '').toUpperCase();
          if (cmd === 'GET') {
            socket.write(encodeBulk(kv.has(parsed.args[1]) ? kv.get(parsed.args[1])! : null));
          } else if (cmd === 'DEL') {
            let deleted = 0;
            for (const k of parsed.args.slice(1)) {
              if (kv.delete(k)) deleted += 1;
            }
            socket.write(`:${deleted}\r\n`);
          } else if (cmd === 'EVAL') {
            const lua = parsed.args[1] || '';
            const key = parsed.args[3] || '';
            if (lua.includes('INCR')) {
              // Rate limiter Lua script
              const prev = Number(kv.get(key) || '0') + 1;
              kv.set(key, String(prev));
              socket.write(`*2\r\n:${prev}\r\n:${Number(parsed.args[4] || 60000)}\r\n`);
            } else {
              // Auth throttle Lua script
              const now = Number(parsed.args[4]);
              const windowMs = Number(parsed.args[5]);
              const maxThreshold = Number(parsed.args[6]);
              const lockoutMs = Number(parsed.args[7]);
              const baseBackoff = Number(parsed.args[8]);
              const maxBackoff = Number(parsed.args[9]);
              let count = 0;
              let firstFailedAt = now;
              let lockedUntil = 0;
              const raw = kv.get(key);
              if (raw) {
                const obj = JSON.parse(raw);
                const prevLocked = Number(obj.lockedUntil || 0);
                const prevFirst = Number(obj.firstFailedAt || now);
                if (now < prevLocked || now - prevFirst <= windowMs) {
                  count = Number(obj.count || 0);
                  firstFailedAt = prevFirst;
                  lockedUntil = prevLocked;
                }
              }
              count += 1;
              const backoff = count >= 2 ? Math.min(maxBackoff, baseBackoff * Math.pow(2, count - 2)) : 0;
              if (count >= maxThreshold) {
                lockedUntil = Math.max(lockedUntil, now + lockoutMs);
              }
              const payload = JSON.stringify({
                count,
                firstFailedAt,
                lastFailedAt: now,
                nextAllowedAt: now + backoff,
                lockedUntil,
              });
              kv.set(key, payload);
              socket.write(encodeBulk(payload));
            }
          } else {
            socket.write('+OK\r\n');
          }
        }
      });
    });

    await new Promise<void>((r) => redisServer.listen(0, '127.0.0.1', () => r()));
    const redisPort = (redisServer.address() as any).port;
    const redisUrl = `redis://127.0.0.1:${redisPort}`;

    const cred = hashSecretScrypt('Mgr!Redis#2026');
    const pinCred = hashSecretScrypt('739184', cred.salt);
    const { db } = createInMemoryFirestore({
      staffUsers: {
        usr_mgr: { id: 'usr_mgr', name: 'Mgr', username: 'mgr', role: 'branch_admin', assignedLocationId: 'loc_a', active: true, sessionVersion: 1 },
        usr_cash: { id: 'usr_cash', name: 'Cash', username: 'cash', role: 'cashier', assignedLocationId: 'loc_a', active: true, sessionVersion: 1 },
      },
      staffCredentialsPrivate: {
        usr_mgr: { staffId: 'usr_mgr', username: 'mgr', passwordHash: cred.hash, pinHash: pinCred.hash, credentialSalt: cred.salt },
        usr_cash: { staffId: 'usr_cash', username: 'cash', passwordHash: cred.hash, pinHash: '', credentialSalt: cred.salt },
      },
    });

    let sharedClock = 50_000_000;
    const makeInstance = () => {
      const app = express();
      app.use(express.json());
      const guard = createAuthThrottleGuard({
        redisUrl,
        requireSharedStoreInProd: true,
        isProd: true,
        nowFn: () => sharedClock,
      });
      const limiter = createApiRateLimiter({
        redisUrl,
        requireSharedStoreInProd: true,
        maxRequests: 200,
        windowMs: 60_000,
      });
      registerErpServerRoutes({
        app,
        signingSecret: SIGNING_SECRET,
        apiRateLimiter: limiter,
        getMysqlConfig: () => null,
        isPrivateOrRestrictedHost: () => null,
        formatMySqlError: (err) => err?.message || 'Error',
        firestoreAdmin: { db },
        authThrottleGuard: guard,
      });
      return http.createServer(app);
    };

    const srvA = makeInstance();
    const srvB = makeInstance();
    await new Promise<void>((r) => srvA.listen(0, '127.0.0.1', () => r()));
    await new Promise<void>((r) => srvB.listen(0, '127.0.0.1', () => r()));
    const urlA = `http://127.0.0.1:${(srvA.address() as any).port}`;
    const urlB = `http://127.0.0.1:${(srvB.address() as any).port}`;

    try {
      const postTo = async (base: string, p: string, body: any, token?: string) => {
        const res = await fetch(`${base}${p}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(body),
        });
        return { status: res.status, data: await res.json() };
      };

      // 1. Alternate 5 failed logins across Instance A and Instance B -> shared Redis locks on 5th attempt
      for (let i = 0; i < 4; i++) {
        const target = i % 2 === 0 ? urlA : urlB;
        const r = await postTo(target, '/api/auth/login', {
          username: 'mgr',
          password: 'wrong',
          config: { activeProvider: 'firestore' },
        });
        expect(r.status).toBe(401);
        sharedClock += 10_000;
      }
      const lockHit = await postTo(urlB, '/api/auth/login', {
        username: 'mgr',
        password: 'wrong',
        config: { activeProvider: 'firestore' },
      });
      expect(lockHit.status).toBe(429);
      expect(lockHit.data.code).toBe('ACCOUNT_IP_LOCKED');

      // Instance A immediately rejects even with valid password because lockout is shared in Redis
      const crossInstanceCheck = await postTo(urlA, '/api/auth/login', {
        username: 'mgr',
        password: 'Mgr!Redis#2026',
        config: { activeProvider: 'firestore' },
      });
      expect(crossInstanceCheck.status).toBe(429);

      // 2. Alternate 3 failed high-risk override ('sale_void') attempts across Instance A & Instance B -> shared 429
      const cashTok = (await postTo(urlA, '/api/auth/login', {
        username: 'cash',
        password: 'Mgr!Redis#2026',
        config: { activeProvider: 'firestore' },
      })).data.token;

      sharedClock += 20 * 60_000; // Wait out login lockout window
      const ov1 = await postTo(urlA, '/api/auth/verify-override', { staffIdOrUsername: 'mgr', pin: '000001', action: 'sale_void', branchId: 'loc_a', config: { activeProvider: 'firestore' } }, cashTok);
      expect(ov1.status).toBe(401);
      sharedClock += 5000;
      const ov2 = await postTo(urlB, '/api/auth/verify-override', { staffIdOrUsername: 'mgr', pin: '000002', action: 'sale_void', branchId: 'loc_a', config: { activeProvider: 'firestore' } }, cashTok);
      expect(ov2.status).toBe(401);
      sharedClock += 10_000;
      const ov3 = await postTo(urlA, '/api/auth/verify-override', { staffIdOrUsername: 'mgr', pin: '000003', action: 'sale_void', branchId: 'loc_a', config: { activeProvider: 'firestore' } }, cashTok);
      expect(ov3.status).toBe(429);
      expect(ov3.data.code).toBe('ACCOUNT_IP_LOCKED');
      const ov4 = await postTo(urlB, '/api/auth/verify-override', { staffIdOrUsername: 'mgr', pin: '739184', action: 'sale_void', branchId: 'loc_a', config: { activeProvider: 'firestore' } }, cashTok);
      expect(ov4.status).toBe(429);

      // 3. Kill Redis -> BOTH instances fail closed with HTTP 503 (zero memory fallback!)
      await new Promise<void>((r) => redisServer.close(() => r()));
      const downA = await postTo(urlA, '/api/auth/login', {
        username: 'cash',
        password: 'Mgr!Redis#2026',
        config: { activeProvider: 'firestore' },
      });
      const downB = await postTo(urlB, '/api/auth/verify-override', {
        staffIdOrUsername: 'mgr',
        pin: '739184',
        action: 'sale_void',
        branchId: 'loc_a',
        config: { activeProvider: 'firestore' },
      }, cashTok);
      expect(downA.status).toBe(503);
      expect(downB.status).toBe(503);

      // 4. Missing REDIS_URL in production + requireSharedStoreInProd=true -> fails closed with 503 AUTH_THROTTLE_SHARED_STORE_REQUIRED
      const noRedisGuard = createAuthThrottleGuard({
        redisUrl: '',
        requireSharedStoreInProd: true,
        isProd: true,
      });
      await expect(
        noRedisGuard.checkAsync({ scope: 'login', account: 'mgr', ip: '1.2.3.4' })
      ).rejects.toMatchObject({ code: 'AUTH_THROTTLE_SHARED_STORE_REQUIRED', statusCode: 503 });
    } finally {
      await new Promise<void>((r) => srvA.close(() => r()));
      await new Promise<void>((r) => srvB.close(() => r()));
      try { redisServer.close(); } catch {}
    }
  });
});
