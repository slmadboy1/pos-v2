import fs from 'fs';
import http from 'http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { issueSessionTokenForUser } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';

const SIGNING_SECRET = 'mysql_only_writes_isolation_test_secret_32b';
const activeServers: http.Server[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

type TestRole = 'super_admin' | 'store_manager' | 'cashier' | 'auditor';

function tokenFor(role: TestRole, branchId = 'loc_main') {
  return issueSessionTokenForUser(
    {
      id: `usr_${role}`,
      username: role,
      name: `Test ${role}`,
      role,
      assignedLocationId: role === 'super_admin' || role === 'auditor' ? 'all' : branchId,
      sessionVersion: 1,
    },
    SIGNING_SECRET
  );
}

async function createHarness(provider: 'mysql' | 'firestore') {
  const fsCluster = new AcidFirestoreCluster();
  const sqlCluster = new AcidSqlCluster();

  if (provider === 'mysql') {
    sqlCluster.seedTable('staff_users', [
      { id: 'usr_super_admin', name: 'Test super_admin', username: 'super_admin', role: 'super_admin', assignedLocationId: 'all', active: 1, sessionVersion: 1 },
      { id: 'usr_store_manager', name: 'Test store_manager', username: 'store_manager', role: 'store_manager', assignedLocationId: 'loc_main', active: 1, sessionVersion: 1 },
      { id: 'usr_cashier', name: 'Test cashier', username: 'cashier', role: 'cashier', assignedLocationId: 'loc_main', active: 1, sessionVersion: 1 },
      { id: 'usr_auditor', name: 'Test auditor', username: 'auditor', role: 'auditor', assignedLocationId: 'all', active: 1, sessionVersion: 1 },
    ]);
    for (const t of [
      'store_settings',
      'activity_logs',
      'audit_events',
      'sync_idempotency_keys',
      'bank_accounts',
      'cash_transactions',
      'cheques',
      'pos_shifts',
      'tailoring_orders',
      'supplier_transactions',
      'purchase_orders',
      'wholesale_orders',
      'fabric_remnants',
      'hand_exchanges',
      'system_alerts',
      'branch_chats',
      'customer_credit_accounts',
      'sales',
      'fabrics',
      'suppliers',
    ]) {
      sqlCluster.seedTable(t, []);
    }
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
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const post = async (route: string, role: TestRole, body: Record<string, any>) => {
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

  return { sqlCluster, fsCluster, post };
}

describe('MySQL-only authoritative writes & strict backend isolation', () => {
  it('persists full store settings (including vendorCategories) strictly to MySQL and scrubs secrets', async () => {
    const { sqlCluster, post } = await createHarness('mysql');

    // Non-super_admin rejected
    const forbidden = await post('/api/erp/mysql/settings/save', 'store_manager', {
      settings: { businessName: 'Unauthorized', vendorCategories: ['Hack'] },
    });
    expect(forbidden.status).toBe(403);

    // Super admin succeeds
    const saveRes = await post('/api/erp/mysql/settings/save', 'super_admin', {
      settings: {
        businessName: 'RAZT MySQL Silk House',
        invoicePrefix: 'RMX-',
        vendorCategories: ['Silk Mills', 'Cotton Looms', 'Dye House'],
        featureModules: { negativeStockAllowed: false, gstEnabled: true },
        databaseConfig: { activeProvider: 'mysql', host: 'db.example.com', password: 'SUPER_SECRET_PASSWORD' },
      },
    });
    expect(saveRes.status).toBe(200);
    expect(saveRes.data.success).toBe(true);

    // Stored row must NOT contain password
    const savedRows = Array.from((sqlCluster.tables.get('store_settings') || new Map()).values());
    expect(savedRows.length).toBe(1);
    const rawSaved = JSON.stringify(savedRows[0]);
    expect(rawSaved).not.toContain('SUPER_SECRET_PASSWORD');

    // Reloading via /api/erp/query/settings returns full settingsJson merged cleanly
    const readRes = await post('/api/erp/query/settings', 'super_admin', {});
    expect(readRes.status).toBe(200);
    expect(readRes.data.settings.businessName).toBe('RAZT MySQL Silk House');
    expect(readRes.data.settings.invoicePrefix).toBe('RMX-');
    expect(readRes.data.settings.vendorCategories).toEqual(['Silk Mills', 'Cotton Looms', 'Dye House']);
    expect(readRes.data.settings.databaseConfig.password).toBe('');
  });

  it('persists operational records and activity logs strictly to MySQL while enforcing RBAC & immutability', async () => {
    const { sqlCluster, post } = await createHarness('mysql');

    // Operational batch commit writes multiple MySQL tables atomically
    const opRes = await post('/api/erp/mysql/operational/commit', 'super_admin', {
      operations: [
        { op: 'set', collection: 'bankAccounts', docId: 'bank_1', data: { bankName: 'HDFC', accountName: 'Main', accountNumber: '1234', locationId: 'loc_main', balance: 5000 } },
        { op: 'set', collection: 'cheques', docId: 'chq_1', data: { chequeNumber: 'CHQ-100', type: 'outgoing', partyId: 'sup_1', locationId: 'loc_main', amount: 1200, status: 'pending' } },
        { op: 'set', collection: 'fabricRemnants', docId: 'rem_1', data: { fabricId: 'fab_1', locationId: 'loc_main', lengthMeters: 2.5, totalDiscountedPrice: 400 } },
        { op: 'set', collection: 'wholesaleOrders', docId: 'wo_1', data: { orderNumber: 'WO-001', customerId: 'cust_1', locationId: 'loc_main', totalAmount: 9500, status: 'open' } },
        { op: 'set', collection: 'branchChats', docId: 'chat_1', data: { locationId: 'loc_main', customerName: 'Asha', message: 'Hello!' } },
        { op: 'set', collection: 'systemAlerts', docId: 'alert_1', data: { sourceType: 'operational', category: 'stock', severity: 'info', status: 'active', title: 'Low stock', summary: 'Check silk', locationId: 'loc_main' } },
      ],
    });
    expect(opRes.status).toBe(200);
    expect(opRes.data.appliedCount).toBe(6);
    expect(sqlCluster.tables.get('bank_accounts')?.size).toBe(1);
    expect(sqlCluster.tables.get('cheques')?.size).toBe(1);
    expect(sqlCluster.tables.get('fabric_remnants')?.size).toBe(1);
    expect(sqlCluster.tables.get('wholesale_orders')?.size).toBe(1);
    expect(sqlCluster.tables.get('branch_chats')?.size).toBe(1);
    expect(sqlCluster.tables.get('system_alerts')?.size).toBe(1);

    // Cheque status tampering blocked
    const chqTamper = await post('/api/erp/mysql/operational/commit', 'super_admin', {
      operations: [{ op: 'set', collection: 'cheques', docId: 'chq_1', data: { status: 'cleared' } }],
    });
    expect(chqTamper.status).toBe(403);

    // Cashier blocked from financial table mutation & staff_users credential tampering
    const cashierBank = await post('/api/erp/mysql/operational/commit', 'cashier', {
      operations: [{ op: 'set', collection: 'bankAccounts', docId: 'bank_2', data: { bankName: 'Evil', locationId: 'loc_main' } }],
    });
    expect(cashierBank.status).toBe(403);

    // Cross-branch denied for store_manager assigned to loc_main
    const crossBranch = await post('/api/erp/mysql/operational/commit', 'store_manager', {
      operations: [{ op: 'set', collection: 'handExchanges', docId: 'hx_1', data: { locationId: 'loc_other', amount: 100 } }],
    });
    expect(crossBranch.status).toBe(403);

    // Firestore operational/commit stays strictly blocked on MySQL (409)
    const fsCommitOnMysql = await post('/api/erp/operational/commit', 'super_admin', { operations: [] });
    expect(fsCommitOnMysql.status).toBe(409);

    // MySQL activity log save works strictly append-only
    const actRes = await post('/api/erp/mysql/activity-logs/save', 'cashier', {
      log: { id: 'act_mysql_1', actionType: 'inventory_added', summary: 'Added silk roll', locationId: 'loc_main' },
    });
    expect(actRes.status).toBe(200);
    expect(sqlCluster.tables.get('activity_logs')?.size).toBe(1);
  });

  it('blocks MySQL-only endpoints when Firestore is active (409)', async () => {
    const { post } = await createHarness('firestore');
    const r1 = await post('/api/erp/mysql/settings/save', 'super_admin', { settings: { businessName: 'X' } });
    const r2 = await post('/api/erp/mysql/operational/commit', 'super_admin', { operations: [{ op: 'set', collection: 'branchChats', docId: 'c1', data: { message: 'hi' } }] });
    const r3 = await post('/api/erp/mysql/activity-logs/save', 'super_admin', { log: { id: 'a1', summary: 'hi' } });
    expect(r1.status).toBe(409);
    expect(r2.status).toBe(409);
    expect(r3.status).toBe(409);
  });

  it('ships migration_007 and settingsJson in database/razt_mysql_schema.sql', () => {
    const sql = fs.readFileSync('database/razt_mysql_schema.sql', 'utf8');
    expect(sql).toContain('`settingsJson` JSON');
    expect(sql).toContain('migration_007');
  });

  it('coerces MySQL DECIMAL string fields to finite JS numbers in /api/erp/query/customers', async () => {
    const { post, sqlCluster } = await createHarness('mysql');
    sqlCluster.tables.get('customers')!.set('cust_dec_1', {
      id: 'cust_dec_1',
      name: 'Nimal Perera',
      phone: '0771234567',
      email: 'nimal@example.com',
      loyaltyPoints: '42',
      creditLimit: '5000.00',
      outstandingBalance: '125.50',
      totalPurchases: '9999.99',
      totalPaid: '9874.49',
    });
    sqlCluster.tables.get('customer_credit_accounts')!.set('cust_dec_1', {
      customerId: 'cust_dec_1',
      customerName: 'Nimal Perera',
      customerPhone: '0771234567',
      creditLimit: '5000.00',
      creditPeriodDays: '30',
      totalCreditSales: '1000.00',
      totalPaymentsReceived: '874.50',
      outstandingBalance: '125.50',
      lastPaymentAmount: '250.00',
      isBlocked: 0,
    });

    const cashierRes = await post('/api/erp/query/customers', 'cashier', { limit: 50 });
    expect(cashierRes.status).toBe(200);
    const cashierCust = cashierRes.data.rows.find((r: any) => r.id === 'cust_dec_1');
    expect(cashierCust).toBeTruthy();
    expect(typeof cashierCust.creditLimit).toBe('number');
    expect(cashierCust.creditLimit.toFixed(2)).toBe('5000.00');
    expect(typeof cashierCust.outstandingBalance).toBe('number');
    expect(cashierCust.outstandingBalance.toFixed(2)).toBe('125.50');
    expect(cashierCust.loyaltyPoints).toBe(42);
    expect(cashierCust.phone).toBe('0771234567');

    const adminRes = await post('/api/erp/query/customers', 'super_admin', { limit: 50 });
    expect(adminRes.status).toBe(200);
    const adminCust = adminRes.data.rows.find((r: any) => r.id === 'cust_dec_1');
    expect(adminCust.totalPurchases).toBe(9999.99);
    expect(adminCust.totalPaid).toBe(9874.49);
    const adminAcc = adminRes.data.creditAccounts.find((a: any) => a.customerId === 'cust_dec_1');
    expect(adminAcc.creditLimit).toBe(5000);
    expect(adminAcc.outstandingBalance).toBe(125.5);
    expect(adminAcc.lastPaymentAmount).toBe(250);
    expect(adminAcc.isBlocked).toBe(false);
  });

  it('passes decimalNumbers: true and 5000ms default connectTimeout to mysql2', async () => {
    const { openPinnedMySqlConnection } = await import('../server/mysqlSecurityTransport.js');
    let capturedOpts: any = null;
    await openPinnedMySqlConnection(
      {
        host: '93.184.216.34',
        port: 3306,
        user: 'erp',
        password: 'pw',
        database: 'razt',
        connectTimeout: 0,
        source: 'server_env',
      },
      {
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        connectFn: async (opts) => {
          capturedOpts = opts;
          return {} as any;
        },
      }
    );
    expect(capturedOpts.decimalNumbers).toBe(true);
    expect(capturedOpts.connectTimeout).toBe(5000);
  });
});
