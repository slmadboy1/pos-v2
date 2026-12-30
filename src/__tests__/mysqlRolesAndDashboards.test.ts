import http from 'http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { issueSessionTokenForUser } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { VALID_STAFF_ROLES } from '../utils/mysqlSecurityPolicy';
import { isItemVisibleToDummyAdmin } from '../utils/dummyAdminUtils';

const SIGNING_SECRET = 'mysql_roles_dashboards_test_secret_min_32_bytes_ok!';
const TODAY = new Date().toISOString().slice(0, 10);

function makeToken(staff: { id: string; username: string; role: string; assignedLocationId: string }) {
  return issueSessionTokenForUser(
    {
      id: staff.id,
      username: staff.username,
      name: staff.username,
      role: staff.role,
      assignedLocationId: staff.assignedLocationId,
      sessionVersion: 1,
    },
    SIGNING_SECRET
  );
}

describe('MySQL Roles & Dashboards Parity', () => {
  const staffMap = new Map<string, any>([
    ['u_super', { id: 'u_super', username: 'super', name: 'Super Admin', role: 'super_admin', assignedLocationId: 'all', active: 1, sessionVersion: 1 }],
    ['u_branch', { id: 'u_branch', username: 'badmin', name: 'Branch Admin', role: 'branch_admin', assignedLocationId: 'loc_a', active: 1, sessionVersion: 1 }],
    ['u_store', { id: 'u_store', username: 'smgr', name: 'Store Manager', role: 'store_manager', assignedLocationId: 'loc_a', active: 1, sessionVersion: 1 }],
    ['u_inv_all', { id: 'u_inv_all', username: 'invmgr', name: 'Inventory Manager', role: 'inventory_manager', assignedLocationId: 'all', active: 1, sessionVersion: 1 }],
    ['u_cashier', { id: 'u_cashier', username: 'cashier', name: 'Cashier', role: 'cashier', assignedLocationId: 'loc_a', active: 1, sessionVersion: 1 }],
    ['u_acct_all', { id: 'u_acct_all', username: 'acct', name: 'Accountant', role: 'accountant', assignedLocationId: 'all', active: 1, sessionVersion: 1 }],
    ['u_ws_all', { id: 'u_ws_all', username: 'wsmgr', name: 'Wholesale Manager', role: 'wholesale_manager', assignedLocationId: 'all', active: 1, sessionVersion: 1 }],
    ['u_cut', { id: 'u_cut', username: 'cutter', name: 'Cutting Master', role: 'cutting_master', assignedLocationId: 'loc_a', active: 1, sessionVersion: 1 }],
    ['u_tailor', { id: 'u_tailor', username: 'tailor', name: 'Tailor Master', role: 'tailor_master', assignedLocationId: 'loc_a', active: 1, sessionVersion: 1 }],
    ['u_audit', { id: 'u_audit', username: 'auditor', name: 'Auditor', role: 'auditor', assignedLocationId: 'all', active: 1, sessionVersion: 1 }],
    ['u_staff', { id: 'u_staff', username: 'staff1', name: 'General Staff', role: 'staff', assignedLocationId: 'loc_a', active: 1, sessionVersion: 1 }],
    [
      'u_dummy',
      {
        id: 'u_dummy',
        username: 'dummy_admin',
        name: 'Audit Manager',
        role: 'branch_admin',
        assignedLocationId: 'all',
        active: 1,
        sessionVersion: 1,
        customPermissions: JSON.stringify({ isDummyAdmin: true }),
      },
    ],
  ]);

  const tables: Record<string, any[]> = {
    locations: [
      { id: 'loc_a', name: 'Branch A', code: 'A' },
      { id: 'loc_b', name: 'Branch B', code: 'B' },
    ],
    store_settings: [
      {
        id: 'global_config',
        featureModules: JSON.stringify({ enablePos: true }),
        settingsJson: JSON.stringify({
          defaultLowStockThreshold: 12,
          intelligenceAlertThresholds: { lowStockUnits: 12, lowMarginPct: 22 },
        }),
        updatedAt: `${TODAY}T08:00:00Z`,
      },
    ],
    fabrics: [
      {
        id: 'fab_1',
        name: 'Cotton Poplin',
        code: 'CP-1',
        category: 'Cotton',
        costPrice: 500,
        retailPrice: 1200,
        stockByLocation: JSON.stringify({ loc_a: 3, loc_b: 10 }),
        variants: JSON.stringify([{ id: 'v1', color: 'Blue', size: 'L', stockByLocation: JSON.stringify({ loc_a: 3, loc_b: 10 }) }]),
      },
    ],
    sales: [
      {
        id: 'sale_1',
        invoiceNumber: 'INV-A1',
        date: `${TODAY}T09:00:00Z`,
        locationId: 'loc_a',
        saleChannel: 'WHOLESALE',
        subtotal: 5000,
        grandTotal: 5000,
        discountTotal: 0,
        costOfGoodsSold: 2500,
        items: JSON.stringify([{ fabricId: 'fab_1', name: 'Cotton Poplin', quantity: 5, unitPrice: 1000, costPrice: 500 }]),
        payments: JSON.stringify({ cash: 5000 }),
        status: 'completed',
      },
      {
        id: 'sale_2',
        invoiceNumber: 'INV-B1',
        date: `${TODAY}T10:00:00Z`,
        locationId: 'loc_b',
        saleChannel: 'RETAIL',
        subtotal: 2400,
        grandTotal: 2400,
        discountTotal: 0,
        costOfGoodsSold: 1000,
        items: JSON.stringify([{ fabricId: 'fab_1', name: 'Cotton Poplin', quantity: 2, unitPrice: 1200, costPrice: 500 }]),
        payments: JSON.stringify({ cash: 2400 }),
        status: 'completed',
      },
    ],
    returns: [
      { id: 'ret_1', locationId: 'loc_a', date: `${TODAY}T11:00:00Z`, totalRefundValue: 500, taxReversedTotal: 0, costReversedTotal: 250, type: 'refund' },
      { id: 'ret_2', locationId: 'loc_b', date: `${TODAY}T11:30:00Z`, totalRefundValue: 300, taxReversedTotal: 0, costReversedTotal: 150, type: 'refund' },
    ],
    cheques: [
      { id: 'chq_1', locationId: 'loc_a', chequeNumber: 'CHQ-100', amount: 15000, status: 'pending' },
      { id: 'chq_2', locationId: 'loc_b', chequeNumber: 'CHQ-200', amount: 22000, status: 'pending' },
    ],
    wholesale_orders: [
      { id: 'ws_1', locationId: 'loc_a', orderNumber: 'WS-1', totalAmount: 9000, status: 'pending' },
      { id: 'ws_2', locationId: 'loc_b', orderNumber: 'WS-2', totalAmount: 14000, status: 'pending' },
    ],
    tailoring_orders: [
      { id: 'tail_1', locationId: 'loc_a', orderNumber: 'TL-1', status: 'cutting', actualMaterialCost: 800, materialUnitCostAtConsumption: 400 },
      { id: 'tail_2', locationId: 'loc_b', orderNumber: 'TL-2', status: 'stitching', actualMaterialCost: 900, materialUnitCostAtConsumption: 450 },
    ],
    stock_transfers: [
      { id: 'tr_1', fromLocationId: 'loc_a', toLocationId: 'loc_b', status: 'in_transit', items: JSON.stringify([]) },
      { id: 'tr_2', fromLocationId: 'loc_b', toLocationId: 'loc_c', status: 'completed', items: JSON.stringify([]) },
    ],
    float_discrepancy_alerts: [
      { id: 'fa_1', locationId: 'loc_a', amount: 400, status: 'open' },
      { id: 'fa_2', locationId: 'loc_b', amount: 900, status: 'open' },
    ],
    activity_logs: [
      { id: 'log_1', locationId: 'loc_a', timestamp: `${TODAY}T08:30:00Z`, action: 'LOGIN', amount: 0 },
      { id: 'log_2', locationId: 'loc_b', timestamp: `${TODAY}T08:35:00Z`, action: 'LOGIN', amount: 0 },
    ],
    suppliers: [
      { id: 'sup_a', name: 'Local Mill A', locationId: 'loc_a', outstandingPayable: 1000 },
      { id: 'sup_shared', name: 'National Shared Mill', locationId: 'all', outstandingPayable: 5000 },
      { id: 'sup_b', name: 'Branch B Mill', locationId: 'loc_b', outstandingPayable: 2000 },
    ],
    bank_accounts: [
      { id: 'bank_shared', bankName: 'Central Bank', locationId: '', balance: 50000 },
    ],
    supplier_invoices: [],
    customers: [],
    customer_credit_accounts: [],
    pos_shifts: [],
    cash_transactions: [
      { id: 'ct_ts_only', locationId: 'loc_a', date: '', timestamp: `${TODAY}T12:00:00Z`, type: 'cash_in', category: 'deposit', amount: 750, description: 'Timestamp only row' },
    ],
    journal_entries: [
      { id: 'je_today_iso', entryNumber: 'JE-001', postingDate: `${TODAY}T14:25:00.000Z`, locationId: 'loc_a', sourceModule: 'POS', totalDebit: 5000, totalCredit: 5000, status: 'posted' },
    ],
    journal_lines: [],
  };

  const idempotencyRecords = new Map<string, any>();

  function createMockMysqlConn() {
    return {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      query: async (sql: string, params: any[] = []) => {
        const s = sql.trim();

        // Schema introspection for store_settings save
        if (/SHOW\s+COLUMNS\s+FROM\s+`store_settings`/i.test(s)) {
          return [[{ Field: 'id' }, { Field: 'featureModules' }, { Field: 'settingsJson' }, { Field: 'updatedAt' }], []];
        }
        if (/^CREATE\s+TABLE/i.test(s)) {
          return [{ affectedRows: 0 }, []];
        }
        if (/FROM\s+`erp_idempotency_keys`/i.test(s)) {
          const key = String(params[0] || '');
          const hit = idempotencyRecords.get(key);
          return [hit ? [hit] : [], []];
        }
        if (/INSERT\s+INTO\s+`erp_idempotency_keys`/i.test(s)) {
          idempotencyRecords.set(String(params[0] || ''), {
            idempotencyKey: params[0],
            operationType: params[1],
            actorId: params[2],
            locationId: params[3],
            payloadHash: params[4],
            responseJson: params[5],
          });
          return [{ affectedRows: 1 }, []];
        }
        if (/^UPDATE\s+`store_settings`/i.test(s) && params.length >= 2) {
          const row = tables.store_settings.find((r) => r.id === 'global_config');
          if (row) {
            const setPart = s.slice(s.indexOf('SET') + 3, s.indexOf('WHERE')).trim();
            const cols = setPart.split(',').map((p) => p.split('=')[0].replace(/`/g, '').trim());
            cols.forEach((col, i) => {
              (row as any)[col] = params[i];
            });
          }
          return [{ affectedRows: 1 }, []];
        }

        // Live staff lookup or list on `staff_users`
        if (/FROM\s+`staff_users`/i.test(s)) {
          if (/SELECT\s+COUNT\(\*\)/i.test(s)) {
            return [[{ cnt: staffMap.size }], []];
          }
          if (/WHERE\s+id\s*=\s*\?/i.test(s)) {
            const id = String(params[0] || '');
            const staff = staffMap.get(id);
            return [staff ? [staff] : [], []];
          }
          return [Array.from(staffMap.values()), []];
        }

        const tblMatch = s.match(/FROM\s+`([a-z_]+)`/i);
        if (!tblMatch) return [[], []];
        const tbl = tblMatch[1];
        let rows = [...(tables[tbl] || [])];

        let pIdx = 0;
        // Handle store_settings id IN (...)
        if (tbl === 'store_settings' && /IN\s*\('global_config',\s*'store_main'\)/i.test(s)) {
          rows = rows.filter((r) => r.id === 'global_config' || r.id === 'store_main');
        }
        // Handle LEFT(COALESCE(NULLIF(`date`, ''), `timestamp`), 10) >= / <=
        if (/LEFT\(COALESCE\(NULLIF\(`date`,\s*''\),\s*`timestamp`\),\s*10\)\s*>=\s*\?/i.test(s)) {
          const from = String(params[pIdx++]);
          rows = rows.filter((r) => String(r.date || r.timestamp || '').slice(0, 10) >= from);
        }
        if (/LEFT\(COALESCE\(NULLIF\(`date`,\s*''\),\s*`timestamp`\),\s*10\)\s*<=\s*\?/i.test(s)) {
          const to = String(params[pIdx++]);
          rows = rows.filter((r) => String(r.date || r.timestamp || '').slice(0, 10) <= to);
        }
        // Handle LEFT(`date`, 10) >= / <=
        if (/LEFT\(`date`,\s*10\)\s*>=\s*\?/i.test(s)) {
          const from = String(params[pIdx++]);
          rows = rows.filter((r) => String(r.date || '').slice(0, 10) >= from);
        }
        if (/LEFT\(`date`,\s*10\)\s*<=\s*\?/i.test(s)) {
          const to = String(params[pIdx++]);
          rows = rows.filter((r) => String(r.date || '').slice(0, 10) <= to);
        }
        // Handle LEFT(`postingDate`, 10) >= / <=
        if (/LEFT\(`postingDate`,\s*10\)\s*>=\s*\?/i.test(s)) {
          const from = String(params[pIdx++]);
          rows = rows.filter((r) => String(r.postingDate || '').slice(0, 10) >= from);
        }
        if (/LEFT\(`postingDate`,\s*10\)\s*<=\s*\?/i.test(s)) {
          const to = String(params[pIdx++]);
          rows = rows.filter((r) => String(r.postingDate || '').slice(0, 10) <= to);
        }
        // Handle shared locationId OR NULL/empty/'all'
        if (/\(`locationId`\s*=\s*\?\s*OR\s*`locationId`\s*IS\s*NULL/i.test(s)) {
          const loc = String(params[pIdx++]);
          rows = rows.filter((r) => !r.locationId || r.locationId === 'all' || r.locationId === loc);
        } else if (/`locationId`\s*=\s*\?/i.test(s)) {
          const loc = String(params[pIdx++]);
          rows = rows.filter((r) => r.locationId === loc);
        }
        // Handle stock_transfers fromLocationId OR toLocationId
        if (/`fromLocationId`\s*=\s*\?\s*OR\s*`toLocationId`\s*=\s*\?/i.test(s)) {
          const fromLoc = String(params[pIdx++]);
          const toLoc = String(params[pIdx++]);
          rows = rows.filter((r) => r.fromLocationId === fromLoc || r.toLocationId === toLoc);
        }

        // Apply OFFSET / LIMIT if present
        const hasLimitOffset = /LIMIT\s+\?\s+OFFSET\s+\?/i.test(s);
        const hasLimitOnly = !hasLimitOffset && /LIMIT\s+\?/i.test(s);
        if (hasLimitOffset) {
          const take = Number(params[pIdx++] || 200);
          const off = Number(params[pIdx++] || 0);
          rows = rows.slice(off, off + take);
        } else if (hasLimitOnly) {
          const take = Number(params[pIdx++] || 200);
          rows = rows.slice(0, take);
        }

        return [rows, []];
      },
      end: async () => {},
    };
  }

  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    registerErpServerRoutes({
      app,
      signingSecret: SIGNING_SECRET,
      apiRateLimiter: (_req, _res, next) => next(),
      getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'mysql' }),
      isPrivateOrRestrictedHost: () => null,
      formatMySqlError: (err) => err?.message || 'MySQL Error',
      createConnection: async () => createMockMysqlConn() as any,
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  async function postAs(staffId: string, route: string, body: Record<string, any> = {}) {
    const staff = staffMap.get(staffId)!;
    const token = makeToken(staff);
    const res = await fetch(`${baseUrl}${route}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  }

  it('allows all 11 defined roles to hydrate /api/erp/query/operations with strict RBAC & branch isolation', async () => {
    expect(VALID_STAFF_ROLES.length).toBe(11);
    for (const [id] of staffMap) {
      if (id === 'u_dummy') continue;
      const res = await postAs(id, '/api/erp/query/operations', { limit: 100 });
      expect(res.status, `Role ${id} failed`).toBe(200);
      expect(res.data.success).toBe(true);
    }

    // Super admin sees both branches & all collections
    const sup = await postAs('u_super', '/api/erp/query/operations');
    expect(sup.data.returns.length).toBe(2);
    expect(sup.data.cheques.length).toBe(2);
    expect(sup.data.wholesaleOrders.length).toBe(2);
    expect(sup.data.tailoringOrders.length).toBe(2);
    expect(sup.data.stockTransfers.length).toBe(2);
    expect(sup.data.floatDiscrepancyAlerts.length).toBe(2);
    expect(sup.data.activityLogs.length).toBe(2);

    // Tailor master sees branch A tailoring orders ONLY, with material costs stripped
    const tailor = await postAs('u_tailor', '/api/erp/query/operations');
    expect(tailor.data.tailoringOrders.length).toBe(1);
    expect(tailor.data.tailoringOrders[0].id).toBe('tail_1');
    expect(tailor.data.tailoringOrders[0].actualMaterialCost).toBeUndefined();
    expect(tailor.data.cheques.length).toBe(0);
    expect(tailor.data.activityLogs.length).toBe(0);
    expect(tailor.data.floatDiscrepancyAlerts.length).toBe(0);

    // Cashier sees branch A returns without costReversedTotal, NOT cheques/logs
    const cashier = await postAs('u_cashier', '/api/erp/query/operations');
    expect(cashier.data.returns.length).toBe(1);
    expect(cashier.data.returns[0].id).toBe('ret_1');
    expect(cashier.data.returns[0].costReversedTotal).toBeUndefined();
    expect(cashier.data.cheques.length).toBe(0);
    expect(cashier.data.activityLogs.length).toBe(0);

    // Branch admin sees branch A + transfers touching branch A
    const badmin = await postAs('u_branch', '/api/erp/query/operations');
    expect(badmin.data.stockTransfers.length).toBe(1);
    expect(badmin.data.stockTransfers[0].id).toBe('tr_1');
    expect(badmin.data.cheques.length).toBe(1);
    expect(badmin.data.cheques[0].locationId).toBe('loc_a');
  });

  it('lets global wholesale_manager and inventory_manager read all branches without WHERE locationId = "all"', async () => {
    const ws = await postAs('u_ws_all', '/api/erp/analytics/intelligence', {
      fromDate: TODAY,
      toDate: TODAY,
      branchId: 'all',
      channel: 'ALL',
    });
    expect(ws.status).toBe(200);
    expect(ws.data.success).toBe(true);
    // Both sales (5000 + 2400) should be included!
    const totalSalesCard = ws.data.kpis.find((k: any) => k.key === 'totalSales');
    expect(totalSalesCard?.value).toBe(7400);

    // Global wholesale_manager can also filter down to a specific branch
    const wsBranchA = await postAs('u_ws_all', '/api/erp/analytics/intelligence', {
      fromDate: TODAY,
      toDate: TODAY,
      branchId: 'loc_a',
      channel: 'ALL',
    });
    expect(wsBranchA.status).toBe(200);
    expect(wsBranchA.data.kpis.find((k: any) => k.key === 'totalSales')?.value).toBe(5000);

    // Global inventory_manager receives parsed JSON stockByLocation & variants
    const inv = await postAs('u_inv_all', '/api/erp/analytics/intelligence', {
      fromDate: TODAY,
      toDate: TODAY,
      branchId: 'all',
      channel: 'ALL',
    });
    expect(inv.status).toBe(200);
    expect(inv.data.success).toBe(true);
    expect(inv.data.meta.completeness.counts.fabrics).toBe(1);
    expect(inv.data.textileAnalytics.products.length).toBeGreaterThan(0);
    // Verify store_settings.settingsJson unwrapping applied custom alert thresholds
    expect(inv.data.meta.thresholds.lowStockUnits).toBe(12);
    expect(inv.data.meta.thresholds.lowMarginPct).toBe(22);
  });

  it('includes same-day ISO postingDate journal entries, timestamp-only cash rows, and shared suppliers in MySQL drilldown', async () => {
    const je = await postAs('u_acct_all', '/api/erp/analytics/drilldown', {
      type: 'journal',
      fromDate: TODAY,
      toDate: TODAY,
      branchId: 'all',
    });
    expect(je.status).toBe(200);
    expect(je.data.rows.length).toBe(1);
    expect(je.data.rows[0].entryNumber).toBe('JE-001');

    const cash = await postAs('u_super', '/api/erp/analytics/drilldown', {
      type: 'cash',
      fromDate: TODAY,
      toDate: TODAY,
      branchId: 'loc_a',
    });
    expect(cash.status).toBe(200);
    expect(cash.data.rows.length).toBe(1);
    expect(cash.data.rows[0].id).toBe('ct_ts_only');

    const sup = await postAs('u_branch', '/api/erp/analytics/drilldown', {
      type: 'suppliers',
      fromDate: TODAY,
      toDate: TODAY,
      branchId: 'loc_a',
    });
    expect(sup.status).toBe(200);
    const ids = sup.data.rows.map((r: any) => r.id).sort();
    expect(ids).toEqual(['sup_a', 'sup_shared']);
  });

  it('persists sanitized dummyAdminSettings (no password/PIN), projects isDummyAdmin, and enforces server-side masking', async () => {
    // 1. Super Admin saves dummyAdminSettings including plaintext password & PIN -> server MUST strip both
    const saveRes = await postAs('u_super', '/api/erp/mysql/settings/save', {
      idempotencyKey: 'dummy_settings_save_test_1',
      settings: {
        defaultLowStockThreshold: 12,
        intelligenceAlertThresholds: { lowStockUnits: 12, lowMarginPct: 22 },
        dummyAdminSettings: {
          enabled: true,
          username: 'dummy_admin',
          name: 'Audit Manager',
          salesVisibilityPercentage: 50,
          maskReportsRevenue: true,
          assignedLocationId: 'all',
          password: 'SECRET_PASSWORD_123',
          pin: '9988',
        },
      },
    });
    expect(saveRes.status).toBe(200);
    const persistedRaw = JSON.parse(tables.store_settings[0].settingsJson);
    expect(persistedRaw.dummyAdminSettings).toBeDefined();
    expect(persistedRaw.dummyAdminSettings.enabled).toBe(true);
    expect(persistedRaw.dummyAdminSettings.username).toBe('dummy_admin');
    expect(persistedRaw.dummyAdminSettings.salesVisibilityPercentage).toBe(50);
    expect(persistedRaw.dummyAdminSettings.password).toBe('');
    expect(persistedRaw.dummyAdminSettings.pin).toBe('');

    // 2. Super Admin receives sanitized dummyAdminSettings (empty password/pin)
    const superSet = await postAs('u_super', '/api/erp/query/settings');
    expect(superSet.status).toBe(200);
    expect(superSet.data.settings.dummyAdminSettings.username).toBe('dummy_admin');
    expect(superSet.data.settings.dummyAdminSettings.password).toBe('');
    expect(superSet.data.settings.dummyAdminSettings.pin).toBe('');

    // 3. Matching Dummy Admin receives minimal sanitized dummyAdminSettings
    const dummySet = await postAs('u_dummy', '/api/erp/query/settings');
    expect(dummySet.status).toBe(200);
    expect(dummySet.data.settings.dummyAdminSettings.enabled).toBe(true);
    expect(dummySet.data.settings.dummyAdminSettings.password).toBe('');
    expect(dummySet.data.settings.dummyAdminSettings.pin).toBe('');

    // 4. Normal cashier & branch_admin must NOT receive dummyAdminSettings
    const cashierSet = await postAs('u_cashier', '/api/erp/query/settings');
    expect(cashierSet.status).toBe(200);
    expect(cashierSet.data.settings.dummyAdminSettings).toBeUndefined();

    const branchSet = await postAs('u_branch', '/api/erp/query/settings');
    expect(branchSet.status).toBe(200);
    expect(branchSet.data.settings.dummyAdminSettings).toBeUndefined();

    // 5. /api/erp/query/staff projects isDummyAdmin: true from customPermissions JSON
    const staffRes = await postAs('u_super', '/api/erp/query/staff', { limit: 100 });
    expect(staffRes.status).toBe(200);
    const dummyRow = staffRes.data.rows.find((r: any) => r.id === 'u_dummy');
    const superRow = staffRes.data.rows.find((r: any) => r.id === 'u_super');
    expect(dummyRow?.isDummyAdmin).toBe(true);
    expect(superRow?.isDummyAdmin).toBe(false);

    // 6. Add deterministic visible + hidden invoices across both branches
    const visInvoices = tables.sales.filter((s) => isItemVisibleToDummyAdmin(s.invoiceNumber || s.id, 50));
    const expectedDummyTotal = visInvoices.reduce((acc, s) => acc + Number(s.grandTotal || 0), 0);

    // Real Super Admin always sees 100% unmasked revenue (7400)
    const superIntel = await postAs('u_super', '/api/erp/analytics/intelligence', {
      fromDate: TODAY,
      toDate: TODAY,
      branchId: 'all',
      channel: 'ALL',
    });
    expect(superIntel.status).toBe(200);
    expect(superIntel.data.kpis.find((k: any) => k.key === 'totalSales')?.value).toBe(7400);
    expect(superIntel.data.meta.isDummyMasked).toBeUndefined();

    // Dummy Admin gets server-masked totals matching isItemVisibleToDummyAdmin + isDummyMasked flag
    const dummyIntel = await postAs('u_dummy', '/api/erp/analytics/intelligence', {
      fromDate: TODAY,
      toDate: TODAY,
      branchId: 'all',
      channel: 'ALL',
    });
    expect(dummyIntel.status).toBe(200);
    expect(dummyIntel.data.meta.isDummyMasked).toBe(true);
    expect(dummyIntel.data.kpis.find((k: any) => k.key === 'totalSales')?.value).toBe(expectedDummyTotal);

    // Drilldown sales matches the exact same masked set & journal drilldown is suppressed
    const dummySalesDrill = await postAs('u_dummy', '/api/erp/analytics/drilldown', {
      type: 'sales',
      fromDate: TODAY,
      toDate: TODAY,
      branchId: 'all',
    });
    expect(dummySalesDrill.status).toBe(200);
    expect(dummySalesDrill.data.isDummyMasked).toBe(true);
    expect(dummySalesDrill.data.rows.length).toBe(visInvoices.length);

    const dummyJournalDrill = await postAs('u_dummy', '/api/erp/analytics/drilldown', {
      type: 'journal',
      fromDate: TODAY,
      toDate: TODAY,
      branchId: 'all',
    });
    expect(dummyJournalDrill.status).toBe(200);
    expect(dummyJournalDrill.data.isDummyMasked).toBe(true);
    expect(dummyJournalDrill.data.rows.length).toBe(0);
  });
});
