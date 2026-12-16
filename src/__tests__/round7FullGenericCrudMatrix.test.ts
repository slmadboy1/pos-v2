import fs from 'fs';
import http from 'http';
import path from 'path';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { buildDefaultChartOfAccounts, buildDefaultFiscalPeriod } from '../erp/accountingEngine';
import { makeStockBalanceId } from '../erp/stockLedgerEngine';
import { getDefaultWarehouseId } from '../erp/warehouseEngine';
import { hashSecretScrypt } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { authorizeMySqlOperation } from '../utils/mysqlSecurityPolicy';

const SIGNING_SECRET = 'round7_mysql_generic_crud_matrix_secret_min_32_bytes!';
const BRANCH_A = 'loc_kattankudy';
const BRANCH_B = 'loc_kinniya';

const ALL_9_ROLES = [
  'cashier',
  'staff',
  'store_manager',
  'branch_admin',
  'inventory_manager',
  'accountant',
  'wholesale_manager',
  'auditor',
  'super_admin',
] as const;

type Role = (typeof ALL_9_ROLES)[number];

function makeAuth(role: Role, branchId: string = BRANCH_A) {
  return {
    authenticated: true,
    role,
    staffId: `usr_${role}`,
    assignedLocationId: role === 'super_admin' || role === 'accountant' || role === 'auditor' ? 'all' : branchId,
  };
}

describe('Round 7: Complete 9-Role Generic MySQL CRUD Matrix (INSERT / UPDATE / DELETE), Relationship Guards, Read Asymmetry & Fail-Closed Audit Rollback', () => {
  it('blocks INSERT, UPDATE, and DELETE on authoritative financial/pricing/material/bank fields for ALL 9 roles (including super_admin)', () => {
    const custExisting = {
      id: 'c1',
      name: 'Nizam',
      locationId: BRANCH_A,
      outstandingBalance: 15000,
      creditLimit: 50000,
      totalPurchases: 80000,
      totalPaid: 65000,
      loyaltyPoints: 120,
      storeCreditBalance: 500,
    };
    const supExisting = {
      id: 's1',
      name: 'Ceylon Mills',
      locationId: BRANCH_A,
      outstandingPayable: 25000,
      paidAmount: 10000,
      totalPurchases: 35000,
    };
    const fabExisting = {
      id: 'f1',
      name: 'Royal Silk',
      retailPrice: 2500,
      offerPrice: 2200,
      wholesalePrice: 1900,
      costPrice: 1200,
      avgUnitCost: 1200,
      taxRatePercent: 5,
      supplierId: 's1',
      locationId: BRANCH_A,
    };
    const tlrExisting = {
      id: 't1',
      customerName: 'Amina',
      locationId: BRANCH_A,
      totalAmount: 10000,
      advancePaid: 2000,
      balanceDue: 8000,
      actualMaterialCost: 3000,
      paymentStatus: 'partial',
      linkedFabricId: 'f1',
      fabricMetersConsumed: 3,
      materialConsumedMovementId: 'mov_1',
    };

    for (const role of ALL_9_ROLES) {
      const auth = makeAuth(role);

      // 1. Customer INSERT with fabricated financial fields -> 403 for EVERY role
      for (const [f, v] of [
        ['outstandingBalance', 5000],
        ['creditLimit', 999999],
        ['totalPurchases', 50000],
        ['totalPaid', 50000],
        ['loyaltyPoints', 10000],
        ['storeCreditBalance', 25000],
      ] as const) {
        const ins = authorizeMySqlOperation({
          table: 'customers',
          operation: 'INSERT',
          data: { id: 'c_new', name: 'Fake', locationId: BRANCH_A, [f]: v },
          auth,
        });
        expect(ins.allowed, `${role} INSERT customers.${f}`).toBe(false);
        expect(ins.statusCode).toBe(403);
        expect(ins.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

        const upd = authorizeMySqlOperation({
          table: 'customers',
          operation: 'UPDATE',
          data: { id: 'c1', [f]: v },
          existingData: custExisting,
          auth,
        });
        expect(upd.allowed, `${role} UPDATE customers.${f}`).toBe(false);
        expect(upd.statusCode).toBe(403);
        expect(upd.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');
      }

      // 2. Supplier INSERT/UPDATE with fabricated AP fields -> 403 for EVERY role
      for (const [f, v] of [
        ['outstandingPayable', 50000],
        ['paidAmount', 999999],
        ['totalPurchases', 100000],
      ] as const) {
        const ins = authorizeMySqlOperation({
          table: 'suppliers',
          operation: 'INSERT',
          data: { id: 's_new', name: 'Fake Mill', locationId: BRANCH_A, [f]: v },
          auth,
        });
        expect(ins.allowed, `${role} INSERT suppliers.${f}`).toBe(false);
        expect(ins.statusCode).toBe(403);

        const upd = authorizeMySqlOperation({
          table: 'suppliers',
          operation: 'UPDATE',
          data: { id: 's1', [f]: v },
          existingData: supExisting,
          auth,
        });
        expect(upd.allowed, `${role} UPDATE suppliers.${f}`).toBe(false);
        expect(upd.statusCode).toBe(403);
      }

      // 3. Fabric INSERT/UPDATE with pricing/cost/tax/discount/variant/supplier -> 403 for EVERY role
      for (const [f, v] of [
        ['retailPrice', 1],
        ['offerPrice', 1],
        ['wholesalePrice', 1],
        ['costPrice', 1],
        ['avgUnitCost', 1],
        ['taxRatePercent', 0],
        ['discountValue', 99],
        ['barcodePriceVariants', []],
        ['colorSizeVariants', []],
        ['supplierId', 's_other'],
      ] as const) {
        const ins = authorizeMySqlOperation({
          table: 'fabrics',
          operation: 'INSERT',
          data: { id: 'f_new', name: 'Silk', [f]: v },
          auth,
        });
        expect(ins.allowed, `${role} INSERT fabrics.${f}`).toBe(false);
        expect(ins.statusCode).toBe(403);
        expect(ins.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

        const upd = authorizeMySqlOperation({
          table: 'fabrics',
          operation: 'UPDATE',
          data: { id: 'f1', [f]: v },
          existingData: fabExisting,
          auth,
        });
        expect(upd.allowed, `${role} UPDATE fabrics.${f}`).toBe(false);
        expect(upd.statusCode).toBe(403);
        expect(upd.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');
      }

      // 4. Tailoring INSERT/UPDATE with financial/material fields -> 403 for EVERY role
      for (const [f, v] of [
        ['totalAmount', 1],
        ['advancePaid', 10000],
        ['balanceDue', 0],
        ['actualMaterialCost', 0],
        ['paymentStatus', 'paid'],
        ['linkedFabricId', 'f_other'],
        ['fabricMetersConsumed', 1],
        ['materialConsumedMovementId', 'fake'],
      ] as const) {
        const ins = authorizeMySqlOperation({
          table: 'tailoring_orders',
          operation: 'INSERT',
          data: { id: 't_new', customerName: 'Amina', locationId: BRANCH_A, [f]: v },
          auth,
        });
        expect(ins.allowed, `${role} INSERT tailoring_orders.${f}`).toBe(false);
        expect(ins.statusCode).toBe(403);

        const upd = authorizeMySqlOperation({
          table: 'tailoring_orders',
          operation: 'UPDATE',
          data: { id: 't1', [f]: v },
          existingData: tlrExisting,
          auth,
        });
        expect(upd.allowed, `${role} UPDATE tailoring_orders.${f}`).toBe(false);
        expect(upd.statusCode).toBe(403);
      }

      // 5. Bank accounts & pricing_rules fully locked on INSERT / UPDATE / DELETE for EVERY role
      for (const tbl of ['bank_accounts', 'pricing_rules'] as const) {
        for (const op of ['INSERT', 'UPDATE', 'DELETE'] as const) {
          const res = authorizeMySqlOperation({
            table: tbl,
            operation: op,
            data: { id: 'doc_1', balance: 999, openingBalance: 999, locationId: BRANCH_A, glAccountId: 'gl_1' },
            auth,
          });
          expect(res.allowed, `${role} ${op} ${tbl}`).toBe(false);
          expect(res.statusCode).toBe(403);
          expect(res.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');
        }
      }
    }
  });

  it('enforces branch isolation on INSERT, UPDATE, and DELETE across incoming and existing rows (including rfqs/supplier_quotations)', () => {
    const ktyManager = makeAuth('store_manager', BRANCH_A);

    // Kattankudy manager INSERT customer into Kinniya -> 403 BRANCH_SCOPE_DENIED
    const insCross = authorizeMySqlOperation({
      table: 'customers',
      operation: 'INSERT',
      data: { id: 'c_cross', name: 'Spy', locationId: BRANCH_B },
      auth: ktyManager,
    });
    expect(insCross.allowed).toBe(false);
    expect(insCross.statusCode).toBe(403);
    expect(insCross.code).toBe('BRANCH_SCOPE_DENIED');

    // Existing Kinniya row updated with Kattankudy locationId -> 403 BRANCH_SCOPE_DENIED
    const updCrossExisting = authorizeMySqlOperation({
      table: 'customers',
      operation: 'UPDATE',
      data: { id: 'c_kin', phone: '0770001111', locationId: BRANCH_A },
      existingData: { id: 'c_kin', name: 'Kinniya Buyer', locationId: BRANCH_B },
      auth: ktyManager,
    });
    expect(updCrossExisting.allowed).toBe(false);
    expect(updCrossExisting.statusCode).toBe(403);
    expect(updCrossExisting.code).toBe('BRANCH_SCOPE_DENIED');

    // DELETE existing Kinniya row without locationId in request body -> 403 BRANCH_SCOPE_DENIED
    const delCross = authorizeMySqlOperation({
      table: 'customers',
      operation: 'DELETE',
      data: { id: 'c_kin' },
      existingData: { id: 'c_kin', name: 'Kinniya Buyer', locationId: BRANCH_B },
      auth: ktyManager,
    });
    expect(delCross.allowed).toBe(false);
    expect(delCross.statusCode).toBe(403);
    expect(delCross.code).toBe('BRANCH_SCOPE_DENIED');

    // rfqs & supplier_quotations: cashier blocked, cross-branch manager blocked, branch reassignment blocked
    const cashierRfq = authorizeMySqlOperation({
      table: 'rfqs',
      operation: 'INSERT',
      data: { id: 'rfq_1', branchId: BRANCH_A },
      auth: makeAuth('cashier', BRANCH_A),
    });
    expect(cashierRfq.allowed).toBe(false);
    expect(cashierRfq.statusCode).toBe(403);

    const mgrReassignQuote = authorizeMySqlOperation({
      table: 'supplier_quotations',
      operation: 'UPDATE',
      data: { id: 'sq_1', branchId: BRANCH_B },
      existingData: { id: 'sq_1', branchId: BRANCH_A },
      auth: ktyManager,
    });
    expect(mgrReassignQuote.allowed).toBe(false);
    expect(mgrReassignQuote.statusCode).toBe(403);
    expect(mgrReassignQuote.code).toBe('BRANCH_SCOPE_DENIED');
  });

  it('blocks broad reads of sensitive ERP tables and strips cost/supplier fields from fabrics on fetch-table', () => {
    for (const tbl of [
      'customers',
      'suppliers',
      'bank_accounts',
      'staff_users',
      'supplier_transactions',
      'pricing_rules',
      'audit_events',
      'activity_logs',
    ]) {
      const readRes = authorizeMySqlOperation({
        table: tbl,
        operation: 'READ',
        auth: makeAuth('store_manager', BRANCH_A),
      });
      expect(readRes.allowed, `broad READ on ${tbl} must be blocked`).toBe(false);
      expect(readRes.statusCode).toBe(403);
      expect(readRes.code).toBe('BROAD_TABLE_READ_DISABLED');
    }

    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
    // Verify activity_logs stamps actorName from live DB name and branchId strictly from assignedLocationId
    expect(serverSrc).toContain('actorName: resolvedAuth.name || resolvedAuth.staffId || \'unknown\'');
    expect(serverSrc).toContain(
      "branchId: resolvedAuth.assignedLocationId || (resolvedAuth.role === 'super_admin' ? 'all' : 'unassigned')"
    );
    // Verify DELETE is included in pre-read for branch ownership check
    expect(serverSrc).toContain("(normalizedOp === 'UPDATE' || normalizedOp === 'INSERT' || normalizedOp === 'DELETE')");
    // Verify fetch-table strips fabric cost/wholesale/supplier fields for non-privileged roles
    expect(serverSrc).toContain('delete copy.costPrice;');
    expect(serverSrc).toContain('delete copy.avgUnitCost;');
    expect(serverSrc).toContain('delete copy.wholesalePrice;');
    expect(serverSrc).toContain('delete copy.supplierId;');
    // Verify rfqs/supplier_quotations validate referenced supplier existence & branch ownership
    expect(serverSrc).toContain("code: 'INVALID_SUPPLIER_REFERENCE'");

    // Verify firestore.rules hardens activityLogs against actorRole/branchId/approvedByName/previousValue forgery
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rulesSrc).toContain("(!('actorRole' in request.resource.data) || request.resource.data.actorRole == getTerminalRole())");
    expect(rulesSrc).toContain("!('approvedByName' in request.resource.data)");
    expect(rulesSrc).toContain("!('previousValue' in request.resource.data)");
    expect(rulesSrc).toContain("!('newValue' in request.resource.data)");
  });

  it('proves fail-closed 503 AUDIT_UNAVAILABLE rolls back sale, stock, GL, and cash when audit_events table is missing', async () => {
    const sql = new AcidSqlCluster();
    const whA = getDefaultWarehouseId(BRANCH_A, 'showroom');

    const passHash = hashSecretScrypt('pass_123456');
    sql.seedTable('staff_users', [{
      id: 'usr_cash',
      username: 'cash_kty',
      name: 'Kattankudy Cashier',
      role: 'cashier',
      assignedLocationId: BRANCH_A,
      active: 1,
      sessionVersion: 1,
    }]);
    sql.seedTable('staff_credentials_private', [{
      staffId: 'usr_cash',
      username: 'cash_kty',
      passwordHash: passHash.hash,
      credentialSalt: passHash.salt,
      sessionVersion: 1,
    }]);
    sql.seedTable('store_settings', [{ id: 'global_config', allowNegativeStock: 0 }]);
    sql.seedTable('locations', [{ id: BRANCH_A, name: 'Kattankudy', active: 1 }]);
    sql.seedTable('warehouse_locations', [{ id: whA, branchId: BRANCH_A, name: 'Showroom', type: 'showroom' }]);
    sql.seedTable('chart_of_accounts', buildDefaultChartOfAccounts());
    sql.seedTable('fiscal_periods', [buildDefaultFiscalPeriod('2026-11-15')]);
    sql.seedTable('fabrics', [{
      id: 'fab_a1',
      name: 'Silk',
      sku: 'SLK-1',
      barcode: '1001',
      retailPrice: 2000,
      costPrice: 1000,
      avgUnitCost: 1000,
      stockByLocation: { [BRANCH_A]: 20 },
    }]);
    sql.seedTable('stock_balances', [{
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
    }]);

    // Drop audit_events table so INSERT INTO audit_events throws ER_NO_SUCH_TABLE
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

    const app = express();
    app.use(express.json());
    registerErpServerRoutes({
      app,
      signingSecret: SIGNING_SECRET,
      apiRateLimiter: (_req, _res, next) => next(),
      getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'mysql' }),
      isPrivateOrRestrictedHost: () => null,
      formatMySqlError: (err) => err?.message || 'MySQL Error',
      createConnection: openAuditMissing as any,
    });

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as any).port;
    const postJson = async (urlPath: string, body: any, token?: string) => {
      const res = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: await res.json() };
    };

    try {
      const loginRes = await postJson('/api/auth/login', {
        username: 'cash_kty',
        password: 'pass_123456',
        config: { activeProvider: 'mysql' },
      });
      expect(loginRes.status).toBe(200);
      const token = loginRes.body.token;

      const beforeSales = sql.getRows('sales').length;
      const beforeJes = sql.getRows('journal_entries').length;
      const beforeStock = Number(sql.getRows('stock_balances')[0].onHandQty);

      const saleRes = await postJson(
        '/api/erp/sales/post',
        {
          idempotencyKey: 'idem_audit_fail_closed_1',
          sale: {
            id: 'sale_should_rollback',
            invoiceNumber: 'INV-RB-1',
            date: '2026-11-15',
            locationId: BRANCH_A,
            items: [{ fabricId: 'fab_a1', quantity: 2, unitPrice: 2000, subtotal: 4000, lineTotal: 4000, warehouseLocationId: whA }],
            payments: { cash: 4000 },
            subtotal: 4000,
            grandTotal: 4000,
          },
        },
        token
      );

      expect(saleRes.status).toBe(503);
      expect(saleRes.body.code).toBe('AUDIT_UNAVAILABLE');

      // Prove complete transaction rollback: zero sale, zero GL, zero stock deduction
      expect(sql.getRows('sales').length).toBe(beforeSales);
      expect(sql.getRows('journal_entries').length).toBe(beforeJes);
      expect(Number(sql.getRows('stock_balances')[0].onHandQty)).toBe(beforeStock);
    } finally {
      server.close();
    }
  });
});
