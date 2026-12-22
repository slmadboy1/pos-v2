import fs from 'fs';
import http from 'http';
import path from 'path';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { buildDefaultChartOfAccounts, buildDefaultFiscalPeriod } from '../erp/accountingEngine';
import { makeStockBalanceId } from '../erp/stockLedgerEngine';
import { getDefaultWarehouseId } from '../erp/warehouseEngine';
import { hashSecretScrypt, issueSessionTokenForUser } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import {
  ATOMIC_ERP_ONLY_TABLES,
  authorizeMySqlOperation,
} from '../utils/mysqlSecurityPolicy';

const SIGNING_SECRET = 'round9_trust_boundary_verification_secret_min_32_bytes!';
const BRANCH_A = 'loc_kattankudy';
const BRANCH_B = 'loc_kinniya';

async function startErpTestServer(
  sql: AcidSqlCluster,
  openConnOverride?: () => Promise<any>
) {
  const app = express();
  app.use(express.json());
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'mysql' }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: (openConnOverride || (() => sql.createConnection())) as any,
  });
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as any).port;
  const post = async (urlPath: string, body: any, token?: string) => {
    const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  return {
    post,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function seedBaseline(sql: AcidSqlCluster) {
  const whA = getDefaultWarehouseId(BRANCH_A, 'showroom');
  const pass = hashSecretScrypt('pass_123456');
  sql.seedTable('staff_users', [
    {
      id: 'usr_super',
      username: 'super',
      name: 'Super Admin',
      role: 'super_admin',
      assignedLocationId: 'all',
      active: 1,
      sessionVersion: 1,
    },
    {
      id: 'usr_mgr_a',
      username: 'mgr_a',
      name: 'Branch A Manager',
      role: 'store_manager',
      assignedLocationId: BRANCH_A,
      active: 1,
      sessionVersion: 1,
    },
    {
      id: 'usr_acc_a',
      username: 'acc_a',
      name: 'Branch A Accountant',
      role: 'accountant',
      assignedLocationId: BRANCH_A,
      active: 1,
      sessionVersion: 1,
    },
    {
      id: 'usr_cash_a',
      username: 'cash_a',
      name: 'Branch A Cashier',
      role: 'cashier',
      assignedLocationId: BRANCH_A,
      active: 1,
      sessionVersion: 1,
    },
  ]);
  sql.seedTable('staff_credentials_private', [
    {
      staffId: 'usr_cash_a',
      username: 'cash_a',
      passwordHash: pass.hash,
      credentialSalt: pass.salt,
      sessionVersion: 1,
    },
  ]);
  sql.seedTable('store_settings', [{ id: 'global_config', allowNegativeStock: 0 }]);
  sql.seedTable('locations', [
    { id: BRANCH_A, name: 'Kattankudy', active: 1 },
    { id: BRANCH_B, name: 'Kinniya', active: 1 },
  ]);
  sql.seedTable('warehouse_locations', [
    { id: whA, branchId: BRANCH_A, name: 'Showroom', type: 'showroom' },
  ]);
  sql.seedTable('chart_of_accounts', buildDefaultChartOfAccounts());
  sql.seedTable('fiscal_periods', [buildDefaultFiscalPeriod('2026-11-15')]);
  sql.seedTable('fabrics', [
    {
      id: 'fab_a1',
      name: 'Royal Silk',
      sku: 'SLK-A1',
      barcode: '8901001',
      retailPrice: 2000,
      offerPrice: 1800,
      wholesalePrice: 1500,
      costPrice: 1000,
      avgUnitCost: 1000,
      locationId: BRANCH_A,
      stockByLocation: { [BRANCH_A]: 20 },
    },
    {
      id: 'fab_b1',
      name: 'Cotton Voile',
      sku: 'CTN-B1',
      barcode: '8902001',
      retailPrice: 1200,
      costPrice: 700,
      avgUnitCost: 700,
      locationId: BRANCH_B,
      stockByLocation: { [BRANCH_B]: 10 },
    },
  ]);
  sql.seedTable('stock_balances', [
    {
      id: makeStockBalanceId('fab_a1', 'base', whA),
      fabricId: 'fab_a1',
      variantId: 'base',
      branchId: BRANCH_A,
      warehouseLocationId: whA,
      onHandQty: 20,
      reservedQty: 0,
      inTransitQty: 0,
      avgUnitCost: 1000,
      inventoryValue: 20000,
    },
  ]);
  return { whA };
}

describe('Round 9: Trust-Boundary Verification (No REPLACE INTO, Fail-Closed Audit & Schema, Pricing Audit, Financial Locks)', () => {
  it('1. eliminates REPLACE INTO / safeUpsertRow from authoritative ERP server code and preserves primary-key identity', () => {
    const erpRoutesSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/server/erpRoutes.ts'),
      'utf8'
    );
    const domainWritesSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/server/mysqlDomainWrites.ts'),
      'utf8'
    );
    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');

    expect(erpRoutesSrc).not.toMatch(/\bREPLACE\s+INTO\b/i);
    expect(erpRoutesSrc).not.toContain('function safeUpsertRow');
    expect(serverSrc).not.toMatch(/\bREPLACE\s+INTO\b/i);
    // Strip comments before checking mysqlDomainWrites.ts
    const domainWritesNoComments = domainWritesSrc
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(domainWritesNoComments).not.toMatch(/\bREPLACE\s+INTO\b/i);
    expect(domainWritesNoComments).not.toContain('safeUpsertRow');
  });

  it('2. missing audit_events causes financial sale transaction to fail closed (503 AUDIT_UNAVAILABLE) with complete rollback', async () => {
    const sql = new AcidSqlCluster();
    const { whA } = seedBaseline(sql);
    const baseOpen = sql.createConnection.bind(sql);
    const openAuditMissing = async () => {
      const conn = await baseOpen();
      const origQuery = conn.query.bind(conn);
      conn.query = async (queryText: string, params?: any[]) => {
        if (/INSERT\s+INTO\s+`?audit_events`?/i.test(queryText)) {
          const e: any = new Error("Table 'razt.audit_events' doesn't exist");
          e.code = 'ER_NO_SUCH_TABLE';
          throw e;
        }
        return origQuery(queryText, params);
      };
      return conn;
    };

    const srv = await startErpTestServer(sql, openAuditMissing);
    try {
      const cashToken = issueSessionTokenForUser(
        {
          id: 'usr_cash_a',
          username: 'cash_a',
          name: 'Branch A Cashier',
          role: 'cashier',
          assignedLocationId: BRANCH_A,
          sessionVersion: 1,
        },
        SIGNING_SECRET
      );
      const beforeSales = sql.getRows('sales').length;
      const beforeJes = sql.getRows('journal_entries').length;
      const beforeStock = Number(sql.getRows('stock_balances')[0].onHandQty);

      const res = await srv.post(
        '/api/erp/sales/post',
        {
          idempotencyKey: 'idem_r9_audit_rollback',
          sale: {
            id: 'sale_r9_rb',
            invoiceNumber: 'INV-R9-RB',
            date: '2026-11-15',
            locationId: BRANCH_A,
            items: [
              {
                fabricId: 'fab_a1',
                quantity: 2,
                unitPrice: 2000,
                subtotal: 4000,
                lineTotal: 4000,
                warehouseLocationId: whA,
              },
            ],
            payments: { cash: 4000 },
            subtotal: 4000,
            grandTotal: 4000,
          },
        },
        cashToken
      );

      expect(res.status).toBe(503);
      expect(res.body.code).toBe('AUDIT_UNAVAILABLE');
      expect(sql.getRows('sales').length).toBe(beforeSales);
      expect(sql.getRows('journal_entries').length).toBe(beforeJes);
      expect(Number(sql.getRows('stock_balances')[0].onHandQty)).toBe(beforeStock);
    } finally {
      await srv.close();
    }
  });

  it('3. missing schema/table (ER_NO_SUCH_TABLE) fails closed with 503 SCHEMA_TABLE_MISSING instead of empty []', async () => {
    const sql = new AcidSqlCluster();
    seedBaseline(sql);
    const baseOpen = sql.createConnection.bind(sql);
    const openSalesTableMissing = async () => {
      const conn = await baseOpen();
      const origQuery = conn.query.bind(conn);
      conn.query = async (queryText: string, params?: any[]) => {
        if (/SELECT\s+(?:\*|COUNT\(\*\)(?:\s+AS\s+\w+)?)\s+FROM\s+`?sales`?/i.test(queryText)) {
          const e: any = new Error("Table 'razt.sales' doesn't exist");
          e.code = 'ER_NO_SUCH_TABLE';
          throw e;
        }
        return origQuery(queryText, params);
      };
      return conn;
    };

    const srv = await startErpTestServer(sql, openSalesTableMissing);
    try {
      const mgrToken = issueSessionTokenForUser(
        {
          id: 'usr_mgr_a',
          username: 'mgr_a',
          name: 'Branch A Manager',
          role: 'store_manager',
          assignedLocationId: BRANCH_A,
          sessionVersion: 1,
        },
        SIGNING_SECRET
      );
      const qRes = await srv.post('/api/erp/query/sales', { branchId: BRANCH_A }, mgrToken);
      expect(qRes.status).toBe(503);
      expect(qRes.body.code).toBe('SCHEMA_TABLE_MISSING');

      const superToken = issueSessionTokenForUser(
        {
          id: 'usr_super',
          username: 'super',
          name: 'Super Admin',
          role: 'super_admin',
          assignedLocationId: 'all',
          sessionVersion: 1,
        },
        SIGNING_SECRET
      );
      const intRes = await srv.post('/api/erp/integrity-check', {}, superToken);
      expect(intRes.status).toBe(503);
      expect(intRes.body.code).toBe('SCHEMA_TABLE_MISSING');

      const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
      expect(serverSrc).toContain("code: 'SCHEMA_TABLE_MISSING'");
      expect(serverSrc).toContain("'branch_chats'");
      expect(serverSrc).toContain("'storefront_orders'");
      expect(serverSrc).not.toMatch(/SELECT \* FROM `\\\$\{safeTable\}` WHERE id = \? LIMIT 1[\s\S]{0,120}catch\s*\{\s*\}/);
    } finally {
      await srv.close();
    }
  });

  it('4, 5, 6. blocks manager/accountant from manufacturing customer balance, supplier payable, or bank balance via generic CRUD', () => {
    // 4. Manager -> customer financial fields
    for (const f of [
      'outstandingBalance',
      'creditLimit',
      'totalPurchases',
      'totalPaid',
      'loyaltyPoints',
      'storeCreditBalance',
    ]) {
      const res = authorizeMySqlOperation({
        table: 'customers',
        operation: 'UPDATE',
        data: { id: 'c1', [f]: 999999 },
        existingData: { id: 'c1', name: 'Amina', locationId: BRANCH_A },
        auth: {
          authenticated: true,
          role: 'store_manager',
          staffId: 'usr_mgr_a',
          assignedLocationId: BRANCH_A,
        },
      });
      expect(res.allowed, `store_manager customers.${f}`).toBe(false);
      expect(res.statusCode).toBe(403);
      expect(res.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');
    }

    // 5. Accountant -> supplier payable fields
    for (const f of ['outstandingPayable', 'paidAmount', 'totalPurchases']) {
      const res = authorizeMySqlOperation({
        table: 'suppliers',
        operation: 'UPDATE',
        data: { id: 's1', [f]: 0 },
        existingData: { id: 's1', name: 'Ceylon Mills', locationId: BRANCH_A },
        auth: {
          authenticated: true,
          role: 'accountant',
          staffId: 'usr_acc_a',
          assignedLocationId: BRANCH_A,
        },
      });
      expect(res.allowed, `accountant suppliers.${f}`).toBe(false);
      expect(res.statusCode).toBe(403);
      expect(res.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');
    }

    // 6. Manager -> bank_accounts locked in ATOMIC_ERP_ONLY_TABLES
    expect(ATOMIC_ERP_ONLY_TABLES.has('bank_accounts')).toBe(true);
    expect(ATOMIC_ERP_ONLY_TABLES.size).toBe(32);
    const bankRes = authorizeMySqlOperation({
      table: 'bank_accounts',
      operation: 'UPDATE',
      data: { id: 'bank_1', currentBalance: 5000000 },
      auth: {
        authenticated: true,
        role: 'store_manager',
        staffId: 'usr_mgr_a',
        assignedLocationId: BRANCH_A,
      },
    });
    expect(bankRes.allowed).toBe(false);
    expect(bankRes.statusCode).toBe(403);
    expect(bankRes.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');
  });

  it('7, 8, 9, 10. dedicated /api/erp/fabrics/pricing is audited, branch-scoped, idempotent, and alias fields stay locked on generic CRUD', async () => {
    // 10. Alias pricing/variant/tax/discount/barcode fields blocked on generic CRUD
    for (const f of ['variants', 'priceOptions', 'tax', 'taxRate', 'discount', 'barcode']) {
      const res = authorizeMySqlOperation({
        table: 'fabrics',
        operation: 'UPDATE',
        data: { id: 'fab_a1', [f]: f === 'barcode' ? '0000' : 1 },
        existingData: { id: 'fab_a1', name: 'Royal Silk', locationId: BRANCH_A },
        auth: {
          authenticated: true,
          role: 'store_manager',
          staffId: 'usr_mgr_a',
          assignedLocationId: BRANCH_A,
        },
      });
      expect(res.allowed, `fabrics.${f}`).toBe(false);
      expect(res.statusCode).toBe(403);
      expect(res.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');
    }

    // 9. sync_idempotency_keys locked in ATOMIC_ERP_ONLY_TABLES
    const idemLock = authorizeMySqlOperation({
      table: 'sync_idempotency_keys',
      operation: 'DELETE',
      data: { id: 'k1' },
      auth: {
        authenticated: true,
        role: 'super_admin',
        staffId: 'usr_super',
        assignedLocationId: 'all',
      },
    });
    expect(idemLock.allowed).toBe(false);
    expect(idemLock.statusCode).toBe(403);
    expect(idemLock.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

    const sql = new AcidSqlCluster();
    seedBaseline(sql);
    const srv = await startErpTestServer(sql);
    try {
      const mgrToken = issueSessionTokenForUser(
        {
          id: 'usr_mgr_a',
          username: 'mgr_a',
          name: 'Branch A Manager',
          role: 'store_manager',
          assignedLocationId: BRANCH_A,
          sessionVersion: 1,
        },
        SIGNING_SECRET
      );
      const cashToken = issueSessionTokenForUser(
        {
          id: 'usr_cash_a',
          username: 'cash_a',
          name: 'Branch A Cashier',
          role: 'cashier',
          assignedLocationId: BRANCH_A,
          sessionVersion: 1,
        },
        SIGNING_SECRET
      );

      // Cashier rejected (403 OVERRIDE_REQUIRED), zero DB writes
      const deniedCash = await srv.post(
        '/api/erp/fabrics/pricing',
        {
          idempotencyKey: 'idem_fp_cash',
          fabricId: 'fab_a1',
          branchId: BRANCH_A,
          updates: { retailPrice: 10 },
          reason: 'Unauthorized markdown',
        },
        cashToken
      );
      expect(deniedCash.status).toBe(403);
      expect(sql.getRows('fabrics').find((f) => f.id === 'fab_a1')?.retailPrice).toBe(2000);
      expect(sql.getRows('audit_events').length).toBe(0);

      // 8. Cross-branch pricing mutation denied (403 BRANCH_SCOPE_DENIED), zero DB writes
      const deniedCross = await srv.post(
        '/api/erp/fabrics/pricing',
        {
          idempotencyKey: 'idem_fp_cross',
          fabricId: 'fab_b1',
          branchId: BRANCH_A,
          updates: { retailPrice: 500 },
          reason: 'Cross-branch tampering',
        },
        mgrToken
      );
      expect(deniedCross.status).toBe(403);
      expect(deniedCross.body.code).toBe('BRANCH_SCOPE_DENIED');
      expect(sql.getRows('fabrics').find((f) => f.id === 'fab_b1')?.retailPrice).toBe(1200);
      expect(sql.getRows('audit_events').length).toBe(0);

      // 7. Legitimate manager pricing update is audited with previousValue/newValue
      const ok1 = await srv.post(
        '/api/erp/fabrics/pricing',
        {
          idempotencyKey: 'idem_fp_ok_1',
          fabricId: 'fab_a1',
          branchId: BRANCH_A,
          updates: { retailPrice: 2250, offerPrice: 1990 },
          reason: 'Seasonal silk price revision',
        },
        mgrToken
      );
      expect(ok1.status).toBe(200);
      expect(sql.getRows('fabrics').find((f) => f.id === 'fab_a1')?.retailPrice).toBe(2250);
      const audits = sql.getRows('audit_events');
      expect(audits.length).toBe(1);
      expect(audits[0].action).toBe('FABRIC_PRICING_UPDATED');
      const prevVal =
        typeof audits[0].previousValue === 'string'
          ? JSON.parse(audits[0].previousValue)
          : audits[0].previousValue;
      const newVal =
        typeof audits[0].newValue === 'string'
          ? JSON.parse(audits[0].newValue)
          : audits[0].newValue;
      expect(prevVal.retailPrice).toBe(2000);
      expect(newVal.retailPrice).toBe(2250);

      // 9a. Reusing idempotencyKey with a tampered payload returns 409 conflict (zero mutation)
      const tamperedReplay = await srv.post(
        '/api/erp/fabrics/pricing',
        {
          idempotencyKey: 'idem_fp_ok_1',
          fabricId: 'fab_a1',
          branchId: BRANCH_A,
          updates: { retailPrice: 9999 },
          reason: 'Duplicate replay attempt',
        },
        mgrToken
      );
      expect(tamperedReplay.status).toBe(409);
      expect(sql.getRows('fabrics').find((f) => f.id === 'fab_a1')?.retailPrice).toBe(2250);
      expect(sql.getRows('audit_events').length).toBe(1);

      // 9b. Exact idempotent replay returns 200 duplicate_ignored without second audit row
      const okReplay = await srv.post(
        '/api/erp/fabrics/pricing',
        {
          idempotencyKey: 'idem_fp_ok_1',
          fabricId: 'fab_a1',
          branchId: BRANCH_A,
          updates: { retailPrice: 2250, offerPrice: 1990 },
          reason: 'Seasonal silk price revision',
        },
        mgrToken
      );
      expect(okReplay.status).toBe(200);
      expect(okReplay.body.status).toBe('duplicate_ignored');
      expect(sql.getRows('fabrics').find((f) => f.id === 'fab_a1')?.retailPrice).toBe(2250);
      expect(sql.getRows('audit_events').length).toBe(1);
    } finally {
      await srv.close();
    }
  });
});
