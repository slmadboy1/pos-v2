import http from 'http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { hashSecretScrypt, issueSessionTokenForUser } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { exportAllFirestoreAdmin, pushMigrationToFirestoreAdmin } from '../server/firestoreErpEngine';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import type { UserRole } from '../types';
import { validateBackupJsonStructure } from '../utils/securityUtils';
import {
  mapRecordForMysqlBackupRestore,
  mergePreservedStoreSettings,
  sanitizeBackupForExport,
  stripPrototypePollutionDeep,
  summarizeBackupSnapshot,
} from '../utils/systemBackupUtils';

const SIGNING_SECRET = 'system_backup_restore_test_secret_32b!!';
const activeServers: http.Server[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

function tokenFor(role: UserRole) {
  return issueSessionTokenForUser(
    {
      id: `usr_${role}`,
      username: role,
      name: `Test ${role}`,
      role,
      assignedLocationId: role === 'super_admin' || role === 'accountant' ? 'all' : 'loc_main',
      sessionVersion: 1,
    },
    SIGNING_SECRET
  );
}

const SHOW_COLS: Record<string, string[]> = {
  store_settings: ['id', 'featureModules', 'settingsJson', 'updatedAt'],
  locations: ['id', 'name', 'code', 'type', 'address', 'phone', 'taxNumber'],
  staff_users: ['id', 'name', 'username', 'role', 'assignedLocationId', 'phone', 'email', 'active', 'sessionVersion'],
  fabrics: ['id', 'code', 'name', 'retailPrice', 'costPrice', 'locationId'],
  customers: ['id', 'name', 'phone', 'email', 'loyaltyPoints', 'creditLimit', 'outstandingBalance', 'totalPurchases'],
  cheques: [
    'id', 'chequeNumber', 'type', 'partyId', 'partyName', 'partyType', 'locationId', 'amount',
    'status', 'issueDate', 'dueDate', 'bankName', 'isOwnCheque', 'isArchived',
    'reminderConfigJson', 'attachmentsJson', 'statusHistory', 'updatedAt',
  ],
  audit_events: ['id', 'eventType', 'actorId', 'actorName', 'actorRole', 'targetEntity', 'targetId', 'summary', 'createdAt'],
};

async function createBackupHarness() {
  const mysql = new AcidSqlCluster();
  const pw = hashSecretScrypt('SuperPass!123');
  for (const role of ['super_admin', 'accountant', 'cashier'] as UserRole[]) {
    mysql.seedTable('staff_users', [
      {
        id: `usr_${role}`,
        username: role,
        name: `Test ${role}`,
        role,
        assignedLocationId: role === 'super_admin' || role === 'accountant' ? 'all' : 'loc_main',
        active: 1,
        sessionVersion: 1,
      },
    ]);
    mysql.seedTable('staff_credentials_private', [
      {
        staffId: `usr_${role}`,
        username: role,
        passwordHash: pw.hash,
        pinHash: '',
        credentialSalt: pw.salt,
      },
    ]);
  }
  mysql.seedTable('store_settings', [
    {
      id: 'global_config',
      featureModules: JSON.stringify({ cheques: true }),
      settingsJson: JSON.stringify({
        storeName: 'RAZT Fabrics',
        currency: 'PKR',
        databaseConfig: {
          activeProvider: 'mysql',
          host: 'db.internal',
          port: 3306,
          password: 'LIVE_DB_SECRET_VALUE',
          connectionUri: 'mysql://admin:LIVE_URI_SECRET@db.internal:3306/razt',
        },
        dummyAdminSettings: {
          enabled: false,
          password: 'LIVE_DUMMY_SECRET',
          pin: '9876',
        },
      }),
      updatedAt: '2026-06-01T00:00:00.000Z',
    },
  ]);
  mysql.seedTable('locations', [{ id: 'loc_main', name: 'Main Branch', code: 'MAIN', type: 'showroom' }]);
  mysql.seedTable('customers', [
    { id: 'cust_1', name: 'Ayesha', phone: '03001112233', email: '', loyaltyPoints: 10, creditLimit: 50000, outstandingBalance: 1000, totalPurchases: 5000 },
  ]);
  mysql.seedTable('cheques', [
    {
      id: 'chq_b1',
      chequeNumber: 'BK-101',
      type: 'received',
      partyId: 'cust_1',
      partyName: 'Ayesha',
      partyType: 'customer',
      locationId: 'loc_main',
      amount: 7500,
      status: 'pending',
      issueDate: '2026-06-01',
      dueDate: '2026-06-20',
      bankName: 'HBL',
      isOwnCheque: 0,
      isArchived: 0,
      reminderConfigJson: JSON.stringify({ enabled: true, preset: '3d_before', repeatMode: 'daily', scheduledAt: '2026-06-17T09:00:00.000Z', history: [] }),
      attachmentsJson: JSON.stringify([{ id: 'att_1', name: 'scan.png', mimeType: 'image/png', size: 120, dataUrl: 'data:image/png;base64,AA==' }]),
    },
  ]);

  const createConn = async () => {
    const conn: any = await mysql.createConnection();
    const origQuery = conn.query.bind(conn);
    conn.query = async (sqlRaw: string, params?: any[]) => {
      const m = String(sqlRaw || '').trim().match(/^SHOW\s+COLUMNS\s+FROM\s+`?([a-zA-Z0-9_]+)`?$/i);
      if (m && SHOW_COLS[m[1]]) return [SHOW_COLS[m[1]].map((Field) => ({ Field })), []];
      return origQuery(sqlRaw, params);
    };
    conn.execute = conn.query;
    return conn;
  };

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'mysql' }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: createConn,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  activeServers.push(server);
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const post = async (route: string, body: any, role?: UserRole) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (role) headers.Authorization = `Bearer ${tokenFor(role)}`;
    const res = await fetch(`${baseUrl}${route}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  };

  return { mysql, post };
}

describe('System Backup Helpers & Validation', () => {
  it('redacts sensitive credentials, strips prototype pollution, and preserves live DB settings', () => {
    const raw = JSON.parse('{"__proto__":{"polluted":true},"storeSettings":{"storeName":"RAZT","databaseConfig":{"activeProvider":"mysql","password":"SECRET","connectionUri":"mysql://u:PW@host/db"},"dummyAdminSettings":{"password":"DPW","pin":"1234"}},"staffUsers":[{"id":"u1","username":"admin","password":"PW","pin":"9999","passwordHash":"HASH"}]}');
    const clean = stripPrototypePollutionDeep(raw);
    expect(({} as any).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(clean, '__proto__')).toBe(false);

    const exported = sanitizeBackupForExport(clean);
    expect(exported.storeSettings.databaseConfig.password).toBe('');
    expect(exported.storeSettings.databaseConfig.connectionUri).toBe('mysql://u:***@host/db');
    expect(exported.storeSettings.dummyAdminSettings.password).toBe('');
    expect(exported.staffUsers[0].password).toBeUndefined();
    expect(exported.staffUsers[0].passwordHash).toBeUndefined();

    const merged = mergePreservedStoreSettings(exported.storeSettings, {
      storeName: 'Old',
      databaseConfig: { activeProvider: 'mysql', password: 'LIVE_PW', connectionUri: 'mysql://u:LIVE@host/db' },
      dummyAdminSettings: { password: 'LIVE_DUMMY', pin: '4321' },
    } as any);
    expect(merged.storeName).toBe('RAZT');
    expect(merged.databaseConfig.password).toBe('LIVE_PW');
    expect(merged.dummyAdminSettings.pin).toBe('4321');
  });

  it('validates backup structure, summarizes sections, and maps cheque JSON fields', () => {
    const snap = {
      version: '2.7',
      exportedAt: '2026-06-15T10:00:00.000Z',
      sourceBackend: 'mysql',
      storeSettings: { storeName: 'RAZT' },
      chequeManagerSettings: { validityDays: 180 },
      inventoryCostSnapshots: [{ id: 'ics_1' }],
      cheques: [{ id: 'chq_1' }],
      customers: [{ id: 'c1' }, { id: 'c2' }],
    };
    expect(validateBackupJsonStructure(snap)).toEqual({ valid: true });
    expect(validateBackupJsonStructure({ ...snap, inventoryCostSnapshots: 'bad' }).valid).toBe(false);
    expect(validateBackupJsonStructure({ ...snap, chequeManagerSettings: [] }).valid).toBe(false);

    const summary = summarizeBackupSnapshot(snap);
    expect(summary.totalRecords).toBe(4);
    expect(summary.hasChequeManagerSettings).toBe(true);

    const mapped = mapRecordForMysqlBackupRestore('cheques', {
      id: 'chq_9',
      isOwnCheque: false,
      isArchived: true,
      reminderConfig: { enabled: true, preset: 'on_date' },
      attachments: [{ id: 'a1' }],
    });
    expect(mapped.isOwnCheque).toBe(0);
    expect(mapped.isArchived).toBe(1);
    expect(mapped.reminderConfigJson).toContain('on_date');
    expect(mapped.attachmentsJson).toContain('a1');
  });
});

describe('MySQL & Firestore System Backup, Export & Restore Endpoints', () => {
  it('enforces Super Admin RBAC and round-trips export + merge/replace restore without losing credentials', async () => {
    const { mysql, post } = await createBackupHarness();

    // Auth & RBAC enforcement
    expect((await post('/api/db/mysql/export-backup', {})).status).toBe(401);
    expect((await post('/api/db/mysql/export-backup', {}, 'cashier')).status).toBe(403);
    expect((await post('/api/db/mysql/export-backup', {}, 'accountant')).status).toBe(403);
    expect((await post('/api/db/mysql/restore-backup', { snapshot: {} }, 'accountant')).status).toBe(403);

    // Export full backup as Super Admin
    const exp = await post('/api/db/mysql/export-backup', {}, 'super_admin');
    expect(exp.status).toBe(200);
    expect(exp.data.success).toBe(true);
    const snap = exp.data.snapshot;
    expect(snap.storeSettings.databaseConfig.password).toBe('');
    expect(snap.storeSettings.databaseConfig.connectionUri).toContain('***');
    expect(snap.staff_credentials_private).toBeUndefined();
    expect(snap.cheques[0].reminderConfig.preset).toBe('3d_before');
    expect(snap.cheques[0].attachments).toHaveLength(1);
    expect(snap.cheques[0].isOwnCheque).toBe(false);

    // Merge restore adds cust_2 while preserving cust_1 and LIVE_DB_SECRET_VALUE
    const mergeSnap = {
      ...snap,
      storeSettings: { ...snap.storeSettings, storeName: 'RAZT Restored' },
      customers: [
        { id: 'cust_2', name: 'Bilal', phone: '03005556666', email: '', loyaltyPoints: 5, creditLimit: 20000, outstandingBalance: 0, totalPurchases: 2000 },
      ],
    };
    const mergeRes = await post('/api/db/mysql/restore-backup', { snapshot: mergeSnap, mode: 'merge' }, 'super_admin');
    expect(mergeRes.status).toBe(200);
    expect(mergeRes.data.success).toBe(true);
    expect(mysql.getRows('customers').map((c) => c.id).sort()).toEqual(['cust_1', 'cust_2']);
    const liveSettingsAfter = JSON.parse(mysql.getRows('store_settings')[0].settingsJson);
    expect(liveSettingsAfter.storeName).toBe('RAZT Restored');
    expect(liveSettingsAfter.databaseConfig.password).toBe('LIVE_DB_SECRET_VALUE');
    expect(mysql.getRows('audit_events').some((e) => e.eventType === 'SYSTEM_BACKUP_RESTORED')).toBe(true);

    // Replace restore replaces customers cleanly while preserving active Super Admin account
    const replaceSnap = {
      ...snap,
      customers: [
        { id: 'cust_only', name: 'Only One', phone: '03009990000', email: '', loyaltyPoints: 0, creditLimit: 0, outstandingBalance: 0, totalPurchases: 0 },
      ],
      staffUsers: [
        { id: 'usr_super_admin', username: 'super_admin', name: 'Test super_admin', role: 'cashier', active: 0 },
      ],
    };
    const repRes = await post('/api/db/mysql/restore-backup', { snapshot: replaceSnap, mode: 'replace' }, 'super_admin');
    expect(repRes.status).toBe(200);
    expect(mysql.getRows('customers').map((c) => c.id)).toEqual(['cust_only']);
    const superRow = mysql.getRows('staff_users').find((u) => u.id === 'usr_super_admin');
    expect(superRow?.role).toBe('super_admin');
    expect(Number(superRow?.active)).toBe(1);
    // Credential vault untouched
    expect(mysql.getRows('staff_credentials_private')).toHaveLength(3);
  });

  it('supports expanded Firestore collections on exportAllFirestoreAdmin and pushMigrationToFirestoreAdmin', async () => {
    const store = new Map<string, Map<string, Record<string, any>>>();
    const ensureCol = (name: string) => {
      if (!store.has(name)) store.set(name, new Map());
      return store.get(name)!;
    };
    const fakeDb: any = {
      collection: (name: string) => ({
        doc: (id: string) => ({ __col: name, __id: id }),
        get: async () => {
          const col = ensureCol(name);
          const docs = Array.from(col.entries()).map(([id, data]) => ({
            id,
            data: () => ({ ...data }),
          }));
          return {
            empty: docs.length === 0,
            docs,
            forEach: (cb: (d: any) => void) => docs.forEach(cb),
          };
        },
      }),
      runTransaction: async (fn: (tx: any) => Promise<void>) => {
        const tx = {
          set: (ref: any, data: Record<string, any>) => {
            const col = ensureCol(ref.__col);
            col.set(ref.__id, { ...(col.get(ref.__id) || {}), ...data });
          },
        };
        await fn(tx);
      },
    };

    const pushRes = await pushMigrationToFirestoreAdmin({
      db: fakeDb,
      collections: {
        supplierPaymentReminders: [{ id: 'rem_1', data: { amount: 500 } }],
        vendorReturns: [{ id: 'vr_1', data: { total: 300 } }],
        dayClosingReports: [{ id: 'dcr_1', data: { date: '2026-06-15' } }],
        systemAlerts: [{ id: 'alt_1', data: { title: 'Test Alert' } }],
        rfqs: [{ id: 'rfq_1', data: { status: 'open' } }],
        supplierQuotations: [{ id: 'sq_1', data: { total: 1000 } }],
        storefrontOrders: [{ id: 'sfo_1', data: { status: 'pending' } }],
        pricingRules: [{ id: 'pr_1', data: { name: 'Summer Sale' } }],
        storeSettings: [{ id: 'global_config', data: { storeName: 'RAZT', databaseConfig: { password: 'LEAK' } } }],
      },
    });
    expect(pushRes.errorCount).toBe(0);
    expect(pushRes.successCount).toBe(9);

    const exported = await exportAllFirestoreAdmin({ db: fakeDb });
    expect(exported.totalRecords).toBe(9);
    expect(exported.collections.supplierPaymentReminders).toHaveLength(1);
    expect(exported.collections.vendorReturns).toHaveLength(1);
    expect(exported.collections.dayClosingReports).toHaveLength(1);
    expect(exported.collections.systemAlerts).toHaveLength(1);
    expect(exported.collections.storefrontOrders).toHaveLength(1);
    expect(exported.collections.storeSettings[0].data.databaseConfig.password).toBe('');
  });
});
