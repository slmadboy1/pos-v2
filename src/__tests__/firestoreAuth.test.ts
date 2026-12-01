import fs from 'fs';
import http from 'http';
import path from 'path';
import express from 'express';
import { afterAll, describe, expect, it } from 'vitest';
import { hashSecretScrypt } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import {
  syncFirestoreTerminalSessionDoc,
  upsertFirestoreStaffWithCredentials,
  verifyFirestoreStaffCredential,
} from '../server/firestoreAuth';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';

const SIGNING_SECRET = 'firestore_auth_test_signing_secret_32_bytes_ok';

async function createFirestoreHttpHarness(cluster: AcidFirestoreCluster) {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({ activeProvider: 'firestore' }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'Error',
    firestoreAdmin: { db: cluster.db, auth: cluster.adminAuth },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral HTTP server');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function postJson(routePath: string, body: any, headers: Record<string, string> = {}) {
    const res = await fetch(`${baseUrl}${routePath}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  return {
    postJson,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('Firestore Backend Auth, Terminal Sessions & Credential Isolation Tests', () => {
  const closers: Array<() => Promise<void>> = [];

  afterAll(async () => {
    while (closers.length > 0) {
      await closers.pop()!();
    }
  });

  it('1. upsertFirestoreStaffWithCredentials strips secrets from staffUsers and isolates scrypt hashes in staffCredentialsPrivate', async () => {
    const cluster = new AcidFirestoreCluster();
    const cleaned = await upsertFirestoreStaffWithCredentials({
      db: cluster.db,
      staffUser: {
        id: 'usr_cashier_fs',
        username: 'cashier_fs',
        name: 'Kasun',
        role: 'cashier',
        assignedLocationId: 'loc_main',
        active: true,
        password: 'plain_leak_should_strip',
        pin: '9999',
      },
      password: 'CashierSecret!23',
      pin: '4321',
    });

    expect(cleaned.password).toBeUndefined();
    expect(cleaned.pin).toBeUndefined();

    const pubDoc = cluster.getDoc('staffUsers', 'usr_cashier_fs');
    expect(pubDoc?.username).toBe('cashier_fs');
    expect(pubDoc?.password).toBeUndefined();
    expect(pubDoc?.passwordHash).toBeUndefined();
    expect(pubDoc?.credentialSalt).toBeUndefined();

    const privDoc = cluster.getDoc('staffCredentialsPrivate', 'usr_cashier_fs');
    expect(privDoc?.passwordHash).toMatch(/^scrypt\$/);
    expect(privDoc?.pinHash).toMatch(/^scrypt\$/);

    const okPwd = await verifyFirestoreStaffCredential({
      db: cluster.db,
      usernameOrId: 'cashier_fs',
      password: 'CashierSecret!23',
    });
    expect(okPwd.ok).toBe(true);
    expect(okPwd.user?.role).toBe('cashier');
    expect(okPwd.user?.assignedLocationId).toBe('loc_main');

    const okPin = await verifyFirestoreStaffCredential({
      db: cluster.db,
      usernameOrId: 'usr_cashier_fs',
      pin: '4321',
    });
    expect(okPin.ok).toBe(true);

    const badCred = await verifyFirestoreStaffCredential({
      db: cluster.db,
      usernameOrId: 'cashier_fs',
      password: 'WrongPassword',
    });
    expect(badCred.ok).toBe(false);
  });

  it('2. Rejects plaintext stored hash and rejects deactivated staff accounts', async () => {
    const cluster = new AcidFirestoreCluster();
    cluster.seedDoc('staffUsers', 'usr_legacy', {
      id: 'usr_legacy',
      username: 'legacy',
      name: 'Legacy User',
      role: 'cashier',
      assignedLocationId: 'loc_main',
      active: true,
    });
    cluster.seedDoc('staffCredentialsPrivate', 'usr_legacy', {
      staffId: 'usr_legacy',
      username: 'legacy',
      passwordHash: 'plaintext123',
      pinHash: '1234',
      credentialSalt: 'static_salt_123456',
    });

    const plainAttempt = await verifyFirestoreStaffCredential({
      db: cluster.db,
      usernameOrId: 'legacy',
      password: 'plaintext123',
    });
    expect(plainAttempt.ok).toBe(false);

    const realCred = hashSecretScrypt('StrongPass#1');
    cluster.seedDoc('staffUsers', 'usr_disabled', {
      id: 'usr_disabled',
      username: 'disabled_user',
      name: 'Suspended',
      role: 'store_manager',
      assignedLocationId: 'loc_main',
      active: false,
    });
    cluster.seedDoc('staffCredentialsPrivate', 'usr_disabled', {
      staffId: 'usr_disabled',
      username: 'disabled_user',
      passwordHash: realCred.hash,
      credentialSalt: realCred.salt,
    });

    const suspendedAttempt = await verifyFirestoreStaffCredential({
      db: cluster.db,
      usernameOrId: 'disabled_user',
      password: 'StrongPass#1',
    });
    expect(suspendedAttempt.ok).toBe(false);
  });

  it('3. Server-minted /api/auth/login ignores client-supplied role/branch and verifies firebaseIdToken before writing terminalSessions', async () => {
    const cluster = new AcidFirestoreCluster();
    await upsertFirestoreStaffWithCredentials({
      db: cluster.db,
      staffUser: {
        id: 'usr_cashier_1',
        username: 'cashier1',
        name: 'Saman',
        role: 'cashier',
        assignedLocationId: 'loc_branch_a',
        active: true,
      },
      password: 'Pass_Cashier_1',
    });
    cluster.setTokenUid('valid_fb_id_token_1', 'fb_uid_terminal_1');

    const harness = await createFirestoreHttpHarness(cluster);
    closers.push(harness.close);

    // Spoofed role/branch fields sent in request body must be completely ignored
    const loginRes = await harness.postJson('/api/auth/login', {
      username: 'cashier1',
      password: 'Pass_Cashier_1',
      role: 'super_admin',
      assignedLocationId: 'all',
      firebaseIdToken: 'valid_fb_id_token_1',
      config: { activeProvider: 'firestore' },
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.data.user.role).toBe('cashier');
    expect(loginRes.data.user.assignedLocationId).toBe('loc_branch_a');
    expect(loginRes.data.terminalSessionSynced).toBe(true);

    const sessionDoc = cluster.getDoc('terminalSessions', 'fb_uid_terminal_1');
    expect(sessionDoc?.role).toBe('cashier');
    expect(sessionDoc?.assignedLocationId).toBe('loc_branch_a');
    expect(sessionDoc?.serverIssued).toBe(true);

    // Invalid firebaseIdToken must NOT mint terminalSessions
    const badSync = await syncFirestoreTerminalSessionDoc({
      db: cluster.db,
      adminAuth: cluster.adminAuth,
      firebaseIdToken: 'forged_fb_token',
      user: { id: 'usr_cashier_1', username: 'cashier1', role: 'cashier', assignedLocationId: 'loc_branch_a' },
    });
    expect(badSync.synced).toBe(false);
    expect(cluster.getDocs('terminalSessions').length).toBe(1);

    // Cross-branch request using cashier1 token with spoofed x-staff-role header must be 403 BRANCH_SCOPE_DENIED
    const crossBranchRes = await harness.postJson(
      '/api/erp/cash/expense',
      {
        config: { activeProvider: 'firestore' },
        idempotencyKey: 'idem_cash_spoof_1',
        cashTx: {
          id: 'ctx_spoof_1',
          locationId: 'loc_branch_b',
          date: '2026-11-15',
          type: 'cash_out',
          category: 'expense',
          amount: 500,
          description: 'Spoof attempt',
          handledBy: 'Saman',
        },
      },
      {
        Authorization: `Bearer ${loginRes.data.token}`,
        'x-staff-role': 'super_admin',
      }
    );
    expect(crossBranchRes.status).toBe(403);
    expect(crossBranchRes.data.code).toBe('BRANCH_SCOPE_DENIED');
  });

  it('4. Single-use manager override token fails closed if Firestore is unavailable and rejects replays', async () => {
    const cluster = new AcidFirestoreCluster();
    await upsertFirestoreStaffWithCredentials({
      db: cluster.db,
      staffUser: {
        id: 'usr_mgr_1',
        username: 'mgr1',
        name: 'Nimali',
        role: 'store_manager',
        assignedLocationId: 'loc_main',
        active: true,
      },
      password: 'Mgr_Pass_1',
      pin: '7788',
    });
    await upsertFirestoreStaffWithCredentials({
      db: cluster.db,
      staffUser: {
        id: 'usr_cashier_2',
        username: 'cashier2',
        name: 'Ruwan',
        role: 'cashier',
        assignedLocationId: 'loc_main',
        active: true,
      },
      password: 'Cash_Pass_2',
    });
    cluster.seedDoc('fabrics', 'fab_1', {
      id: 'fab_1',
      code: 'F-01',
      name: 'Cotton Voile',
      costPrice: 400,
      retailPrice: 800,
      stockByLocation: { loc_main: 10 },
    });
    cluster.seedDoc('stockBalances', 'fab_1__base__wh_loc_main_showroom', {
      id: 'fab_1__base__wh_loc_main_showroom',
      fabricId: 'fab_1',
      variantId: 'base',
      branchId: 'loc_main',
      warehouseLocationId: 'wh_loc_main_showroom',
      onHandQty: 10,
      reservedQty: 0,
      inTransitQty: 0,
      availableQty: 10,
      avgUnitCost: 400,
      totalValuation: 4000,
      updatedAt: '2026-11-15T08:00:00.000Z',
    });
    cluster.seedDoc('fiscalPeriods', 'fp_2026-11', {
      id: 'fp_2026-11',
      name: 'Nov 2026',
      status: 'open',
      startDate: '2026-11-01',
      endDate: '2026-11-30',
    });

    const harness = await createFirestoreHttpHarness(cluster);
    closers.push(harness.close);

    const cashLogin = await harness.postJson('/api/auth/login', {
      username: 'cashier2',
      password: 'Cash_Pass_2',
      config: { activeProvider: 'firestore' },
    });
    const ovrRes = await harness.postJson('/api/auth/verify-override', {
      staffIdOrUsername: 'mgr1',
      pin: '7788',
      action: 'stock_adjustment',
      branchId: 'loc_main',
      config: { activeProvider: 'firestore' },
    });
    expect(ovrRes.status).toBe(200);
    const overrideToken = ovrRes.data.overrideToken as string;

    // Outage during override consumption MUST FAIL CLOSED (never succeed without durable replay protection)
    cluster.setUnavailable(true);
    const outageAttempt = await harness.postJson(
      '/api/erp/stock/adjust',
      {
        config: { activeProvider: 'firestore' },
        fabricId: 'fab_1',
        branchId: 'loc_main',
        deltaQty: -1,
        movementType: 'manual_adjustment',
        reason: 'Damaged bolt check',
        idempotencyKey: 'idem_ovr_outage_1',
        overrideToken,
      },
      { Authorization: `Bearer ${cashLogin.data.token}` }
    );
    expect(outageAttempt.status).toBe(503);
    expect(outageAttempt.data.success).toBe(false);
    cluster.setUnavailable(false);

    // Valid first use succeeds and atomically records ovr_<id> in syncIdempotencyKeys
    const firstUse = await harness.postJson(
      '/api/erp/stock/adjust',
      {
        config: { activeProvider: 'firestore' },
        fabricId: 'fab_1',
        branchId: 'loc_main',
        deltaQty: -1,
        movementType: 'manual_adjustment',
        reason: 'Damaged bolt trim',
        idempotencyKey: 'idem_ovr_first_1',
        overrideToken,
      },
      { Authorization: `Bearer ${cashLogin.data.token}` }
    );
    expect(firstUse.status).toBe(200);
    expect(
      cluster.getDocs('syncIdempotencyKeys').some((k) => String(k.idempotencyKey).startsWith('ovr_'))
    ).toBe(true);

    // Replay of the same single-use override token on a new transaction MUST FAIL CLOSED (403)
    const replayUse = await harness.postJson(
      '/api/erp/stock/adjust',
      {
        config: { activeProvider: 'firestore' },
        fabricId: 'fab_1',
        branchId: 'loc_main',
        deltaQty: -1,
        movementType: 'manual_adjustment',
        reason: 'Replay attempt',
        idempotencyKey: 'idem_ovr_replay_2',
        overrideToken,
      },
      { Authorization: `Bearer ${cashLogin.data.token}` }
    );
    expect(replayUse.status).toBe(403);
    expect(replayUse.data.code).toBe('INVALID_OVERRIDE');
  });

  it('5. Client modules never query staffCredentialsPrivate or fallback to client credential verification in cloud mode', () => {
    const firebaseClientSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/firebase.ts'), 'utf8');
    const authServiceSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/authSessionService.ts'),
      'utf8'
    );
    const appCtxSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/context/AppContext.tsx'), 'utf8');

    expect(firebaseClientSrc).not.toContain('getDoc(doc(db, STAFF_PRIVATE_CREDS_COLLECTION');
    expect(firebaseClientSrc).not.toContain('getDocs(collection(db, STAFF_PRIVATE_CREDS_COLLECTION');
    expect(authServiceSrc).toContain('purgeCachedCloudCredentials');
    expect(appCtxSrc).not.toContain('verifySecretAgainstPrivateRecord');
    expect(appCtxSrc).not.toContain('fetchStaffPrivateCredentialByIdFromFirestore');
  });
});
