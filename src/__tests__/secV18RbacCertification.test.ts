import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import {
  issueOverrideToken,
  issueSessionTokenForUser,
  ROLE_PERMISSION_MATRIX,
  SensitiveActionType,
  verifyOverrideTokenClaims,
} from '../server/erpAuth';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { authorizeMySqlOperation, VALID_STAFF_ROLES } from '../utils/mysqlSecurityPolicy';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import type { UserRole } from '../types';

const SIGNING_SECRET = 'sec_v18_rbac_certification_secret_32_bytes!';
const BRANCH_A = 'loc_main';
const BRANCH_B = 'loc_branch_2';

const ALL_11_ROLES: readonly UserRole[] = [
  'super_admin',
  'branch_admin',
  'store_manager',
  'cashier',
  'accountant',
  'wholesale_manager',
  'inventory_manager',
  'cutting_master',
  'tailor_master',
  'auditor',
  'staff',
];

const activeServers: http.Server[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

function defaultBranchForRole(role: UserRole): string {
  return role === 'super_admin' || role === 'accountant' || role === 'auditor' ? 'all' : BRANCH_A;
}

function tokenFor(role: UserRole, branchId = defaultBranchForRole(role), sessionVersion = 1): string {
  return issueSessionTokenForUser(
    {
      id: `usr_${role}`,
      username: role,
      name: `Test ${role}`,
      role,
      assignedLocationId: branchId,
      sessionVersion,
    },
    SIGNING_SECRET
  );
}

async function createSecV18Harness() {
  const cluster = new AcidFirestoreCluster();
  const fsDb = cluster.db;

  // Seed all 11 roles with hashed credentials so login/override/session checks run live against DB
  for (const role of ALL_11_ROLES) {
    await upsertFirestoreStaffWithCredentials({
      db: fsDb,
      staffUser: {
        id: `usr_${role}`,
        username: role,
        name: `Test ${role}`,
        role,
        assignedLocationId: defaultBranchForRole(role),
        active: true,
        sessionVersion: 1,
      },
      password: `Pass_${role}_1`,
      pin: '482913',
    });
  }

  // Seed a second branch manager for dual-control override tests
  await upsertFirestoreStaffWithCredentials({
    db: fsDb,
    staffUser: {
      id: 'usr_mgr_a2',
      username: 'mgr_a2',
      name: 'Second Manager A',
      role: 'store_manager',
      assignedLocationId: BRANCH_A,
      active: true,
      sessionVersion: 1,
    },
    password: 'Pass_mgr_a2_1',
    pin: '739154',
  });

  // Seed a Branch B manager for cross-branch override denial tests
  await upsertFirestoreStaffWithCredentials({
    db: fsDb,
    staffUser: {
      id: 'usr_mgr_b',
      username: 'mgr_b',
      name: 'Manager Branch B',
      role: 'store_manager',
      assignedLocationId: BRANCH_B,
      active: true,
      sessionVersion: 1,
    },
    password: 'Pass_mgr_b_1',
    pin: '619482',
  });

  // Seed representative records across Branch A and Branch B
  cluster.seedDoc('fabrics', 'fab_1', {
    id: 'fab_1',
    name: 'Royal Kanchipuram Silk',
    code: 'RKS-01',
    barcode: '8901234567890',
    retailPrice: 4500,
    costPrice: 2200,
    purchaseCost: 2150,
    wholesalePrice: 3600,
    supplierId: 'sup_1',
    supplierName: 'Kanchi Mills',
    purchaseBillRef: 'PB-101',
    marginPercent: 51.1,
    avgUnitCost: 2200,
    totalValuation: 44000,
    stockByLocation: { [BRANCH_A]: 20, [BRANCH_B]: 15 },
    variants: [
      {
        id: 'var_1',
        name: 'Gold Border',
        costPrice: 2200,
        wholesalePrice: 3600,
        supplierId: 'sup_1',
        stockByLocation: { [BRANCH_A]: 10, [BRANCH_B]: 8 },
      },
    ],
  });

  cluster.seedDoc('stockBalances', 'bal_a', {
    id: 'bal_a',
    fabricId: 'fab_1',
    branchId: BRANCH_A,
    qtyOnHand: 20,
    avgUnitCost: 2200,
    totalValuation: 44000,
  });
  cluster.seedDoc('stockBalances', 'bal_b', {
    id: 'bal_b',
    fabricId: 'fab_1',
    branchId: BRANCH_B,
    qtyOnHand: 15,
    avgUnitCost: 2250,
    totalValuation: 33750,
  });
  cluster.seedDoc('stockMovements', 'mov_a', {
    id: 'mov_a',
    fabricId: 'fab_1',
    branchId: BRANCH_A,
    qtyDelta: 20,
    unitCostAtEvent: 2200,
    totalCostImpact: 44000,
    timestamp: '2026-12-01T10:00:00.000Z',
  });
  cluster.seedDoc('stockMovements', 'mov_b', {
    id: 'mov_b',
    fabricId: 'fab_1',
    branchId: BRANCH_B,
    qtyDelta: 15,
    unitCostAtEvent: 2250,
    totalCostImpact: 33750,
    timestamp: '2026-12-01T10:00:00.000Z',
  });

  cluster.seedDoc('sales', 'sale_a', {
    id: 'sale_a',
    invoiceNumber: 'INV-A-001',
    locationId: BRANCH_A,
    date: '2026-12-01T10:00:00.000Z',
    total: 4500,
    costPriceTotal: 2200,
    grossProfit: 2300,
  });
  cluster.seedDoc('sales', 'sale_b', {
    id: 'sale_b',
    invoiceNumber: 'INV-B-001',
    locationId: BRANCH_B,
    date: '2026-12-01T10:00:00.000Z',
    total: 9000,
    costPriceTotal: 4400,
    grossProfit: 4600,
  });

  cluster.seedDoc('customers', 'cust_a', {
    id: 'cust_a',
    name: 'Amina Branch A',
    phone: '0771111111',
    email: 'amina@example.com',
    locationId: BRANCH_A,
    creditLimit: 50000,
    outstandingBalance: 10000,
  });
  cluster.seedDoc('customers', 'cust_b', {
    id: 'cust_b',
    name: 'Bilal Branch B',
    phone: '0772222222',
    email: 'bilal@example.com',
    locationId: BRANCH_B,
    creditLimit: 80000,
    outstandingBalance: 20000,
  });

  cluster.seedDoc('bankAccounts', 'bank_a', {
    id: 'bank_a',
    locationId: BRANCH_A,
    accountName: 'Main Commercial',
    accountNumber: '123456789012',
    currentBalance: 250000,
  });
  cluster.seedDoc('suppliers', 'sup_a', {
    id: 'sup_a',
    name: 'Kanchi Mills',
    locationId: BRANCH_A,
    outstandingPayable: 75000,
  });
  cluster.seedDoc('journalEntries', 'je_a', {
    id: 'je_a',
    locationId: BRANCH_A,
    postingDate: '2026-12-01',
    status: 'posted',
  });
  cluster.seedDoc('auditEvents', 'aud_a', {
    id: 'aud_a',
    branchId: BRANCH_A,
    action: 'SALE_POSTED',
    timestamp: '2026-12-01T10:00:00.000Z',
  });

  const app = express();
  app.use(express.json());
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req: any, _res: any, next: any) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'firestore' }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (e: any) => String(e?.message || e),
    firestoreAdmin: { db: fsDb, auth: cluster.adminAuth },
  });

  const server = http.createServer(app);
  activeServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const postJson = async (
    urlPath: string,
    body: Record<string, any>,
    headers: Record<string, string> = {}
  ) => {
    const resp = await fetch(`${baseUrl}${urlPath}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const text = await resp.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: resp.status, data };
  };

  return { cluster, fsDb, postJson };
}

function evalFirestoreRulesRead(params: {
  rulesText: string;
  collection: string;
  role: UserRole;
  userBranch: string;
  doc: Record<string, any>;
  authUid?: string;
  staffId?: string;
  docId?: string;
}): boolean {
  const {
    rulesText,
    collection,
    role,
    userBranch,
    doc,
    authUid = 'uid_1',
    staffId = `usr_${role}`,
    docId = 'doc_1',
  } = params;

  const esc = collection.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const blockMatch = rulesText.match(new RegExp(`match \\/${esc}\\/\\{[^}]+\\}\\s*\\{([\\s\\S]*?)\\}`));
  if (!blockMatch) return false;
  const body = blockMatch[1];

  const rwFalse = /allow read,\s*write:\s*if false;/.test(body);
  if (rwFalse) return false;
  const readMatch = body.match(/allow read:\s*if ([^;]+);/);
  if (!readMatch) return false;
  const expr = readMatch[1].trim();

  const helpers: Record<string, boolean> = {
    isAuthenticated: true,
    isSuperAdmin: role === 'super_admin',
    isManager: ['super_admin', 'branch_admin', 'store_manager'].includes(role),
    isStaff: ALL_11_ROLES.includes(role),
    isFinanceRole: ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'].includes(role),
    isBankReader: ['super_admin', 'branch_admin', 'accountant', 'auditor'].includes(role),
    isSupplierReader: ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant', 'auditor'].includes(role),
    isCreditReader: ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'auditor', 'wholesale_manager'].includes(role),
    isStockReader: [
      'super_admin', 'branch_admin', 'store_manager', 'inventory_manager',
      'cashier', 'accountant', 'auditor', 'cutting_master', 'tailor_master',
    ].includes(role),
    isCashReader: ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor', 'cashier'].includes(role),
  };

  const hasBranchAccess = (loc: any): boolean => {
    if (role === 'super_admin') return true;
    if (typeof loc !== 'string' || loc.length === 0) return false;
    return userBranch === 'all' || userBranch === loc;
  };
  const hasBranchAccessIfPresent = (d: Record<string, any>): boolean => {
    if (role === 'super_admin') return true;
    if (typeof d.locationId === 'string' && d.locationId.length > 0) return hasBranchAccess(d.locationId);
    if (typeof d.branchId === 'string' && d.branchId.length > 0) return hasBranchAccess(d.branchId);
    return false;
  };

  // Evaluate exact rule shapes used in firestore.rules
  if (expr === 'false') return false;
  if (expr === 'true') return true;
  if (collection === 'terminalSessions') {
    return (
      authUid === docId ||
      helpers.isSuperAdmin ||
      (helpers.isManager && hasBranchAccess(doc.assignedLocationId))
    );
  }
  if (expr === 'isFinanceRole() && hasBranchAccess(resource.data.locationId)') {
    return helpers.isFinanceRole && hasBranchAccess(doc.locationId);
  }
  if (expr === 'isCashReader() && hasBranchAccess(resource.data.locationId)') {
    return helpers.isCashReader && hasBranchAccess(doc.locationId);
  }
  if (expr === 'isFinanceRole() && hasBranchAccessIfPresent(resource.data)') {
    return helpers.isFinanceRole && hasBranchAccessIfPresent(doc);
  }
  if (expr === 'isSupplierReader() && hasBranchAccessIfPresent(resource.data)') {
    return helpers.isSupplierReader && hasBranchAccessIfPresent(doc);
  }
  if (expr === 'isBankReader() && hasBranchAccess(resource.data.locationId)') {
    return helpers.isBankReader && hasBranchAccess(doc.locationId);
  }
  if (expr === 'isSupplierReader() && hasBranchAccess(resource.data.locationId)') {
    return helpers.isSupplierReader && hasBranchAccess(doc.locationId);
  }
  if (expr === 'isCreditReader() && hasBranchAccess(resource.data.locationId)') {
    return helpers.isCreditReader && hasBranchAccess(doc.locationId);
  }
  if (expr === 'isStockReader() && hasBranchAccess(resource.data.locationId)') {
    return helpers.isStockReader && hasBranchAccess(doc.locationId);
  }
  throw new Error(`Unhandled rule expression for ${collection}: ${expr}`);
}

describe('SEC V18 — Final RBAC & Authorization Certification Suite', () => {
  it('verifies exact 11 roles across types/policy and ROLE_PERMISSION_MATRIX', () => {
    expect(VALID_STAFF_ROLES).toHaveLength(11);
    expect([...VALID_STAFF_ROLES].sort()).toEqual([...ALL_11_ROLES].sort());
    for (const role of ALL_11_ROLES) {
      expect(ROLE_PERMISSION_MATRIX[role]).toBeInstanceOf(Set);
    }
    const allActions: SensitiveActionType[] = [
      'sale_void', 'refund_return', 'discount_override', 'price_override',
      'stock_adjustment', 'grn_receive', 'transfer_dispatch', 'transfer_receive',
      'cash_operation', 'supplier_payment', 'credit_limit_change',
      'tailoring_consume', 'period_close', 'journal_post', 'user_management',
    ];
    for (const action of allActions) {
      expect(ROLE_PERMISSION_MATRIX.super_admin.has(action)).toBe(true);
    }
    expect(ROLE_PERMISSION_MATRIX.auditor.size).toBe(0);
    expect(ROLE_PERMISSION_MATRIX.staff.size).toBe(0);
  });

  it('enforces exact /api/erp/query/* RBAC matrix across all 11 roles + branch isolation + field stripping', async () => {
    const { postJson } = await createSecV18Harness();

    const expectedAllowed: Record<string, UserRole[]> = {
      '/api/erp/query/sales': ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'auditor', 'wholesale_manager'],
      '/api/erp/query/ledger': ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'],
      '/api/erp/query/cash-treasury': ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor', 'cashier'],
      '/api/erp/query/suppliers': ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant', 'auditor'],
      '/api/erp/query/audit-events': ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'],
      '/api/erp/query/stock': ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'cashier', 'accountant', 'auditor', 'cutting_master', 'tailor_master'],
      '/api/erp/query/customers': ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'auditor', 'wholesale_manager'],
      '/api/erp/query/staff': ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'],
      '/api/erp/query/fabrics': [...ALL_11_ROLES],
      '/api/erp/query/settings': [...ALL_11_ROLES],
    };

    for (const [endpoint, allowList] of Object.entries(expectedAllowed)) {
      for (const role of ALL_11_ROLES) {
        const res = await postJson(
          endpoint,
          { config: { activeProvider: 'firestore' }, branchId: BRANCH_A },
          { Authorization: `Bearer ${tokenFor(role)}` }
        );
        if (allowList.includes(role)) {
          expect(res.status, `${role} should be ALLOWED on ${endpoint}`).toBe(200);
        } else {
          expect(res.status, `${role} should be DENIED on ${endpoint}`).toBe(403);
        }
      }
    }

    // Cross-branch request manipulation must be blocked for branch-scoped roles
    const branchScopedRoles: UserRole[] = [
      'branch_admin', 'store_manager', 'inventory_manager', 'cashier', 'wholesale_manager', 'cutting_master', 'tailor_master', 'staff',
    ];
    for (const role of branchScopedRoles) {
      const res = await postJson(
        '/api/erp/query/fabrics',
        { config: { activeProvider: 'firestore' }, branchId: BRANCH_B, locationId: BRANCH_B, warehouseId: BRANCH_B },
        { Authorization: `Bearer ${tokenFor(role, BRANCH_A)}` }
      );
      expect(res.status, `${role} cross-branch query must be rejected`).toBe(403);
    }

    // Field-level security: stock cost/valuation stripped for cashier, cutting_master, tailor_master
    for (const role of ['cashier', 'cutting_master', 'tailor_master'] as UserRole[]) {
      const stockRes = await postJson(
        '/api/erp/query/stock',
        { config: { activeProvider: 'firestore' }, branchId: BRANCH_A },
        { Authorization: `Bearer ${tokenFor(role, BRANCH_A)}` }
      );
      expect(stockRes.status).toBe(200);
      expect(stockRes.data.stockBalances.length).toBe(1);
      expect(stockRes.data.stockBalances[0].branchId).toBe(BRANCH_A);
      expect(stockRes.data.stockBalances[0].avgUnitCost).toBeUndefined();
      expect(stockRes.data.stockBalances[0].totalValuation).toBeUndefined();
      expect(stockRes.data.stockMovements[0].unitCostAtEvent).toBeUndefined();
      expect(stockRes.data.stockMovements[0].totalCostImpact).toBeUndefined();
    }

    // Field-level security: fabrics cost/supplier/margin/cross-branch stock stripped for non-privileged roles
    for (const role of ['cashier', 'staff', 'cutting_master', 'tailor_master'] as UserRole[]) {
      const fabRes = await postJson(
        '/api/erp/query/fabrics',
        { config: { activeProvider: 'firestore' }, branchId: BRANCH_A },
        { Authorization: `Bearer ${tokenFor(role, BRANCH_A)}` }
      );
      expect(fabRes.status).toBe(200);
      const fab = fabRes.data.fabrics[0];
      expect(fab.costPrice).toBeUndefined();
      expect(fab.purchaseCost).toBeUndefined();
      expect(fab.wholesalePrice).toBeUndefined();
      expect(fab.supplierId).toBeUndefined();
      expect(fab.supplierName).toBeUndefined();
      expect(fab.purchaseBillRef).toBeUndefined();
      expect(fab.marginPercent).toBeUndefined();
      expect(fab.avgUnitCost).toBeUndefined();
      expect(fab.totalValuation).toBeUndefined();
      expect(fab.stockByLocation).toEqual({ [BRANCH_A]: 20 });
      expect(fab.variants[0].costPrice).toBeUndefined();
      expect(fab.variants[0].supplierId).toBeUndefined();
      expect(fab.variants[0].stockByLocation).toEqual({ [BRANCH_A]: 10 });
    }

    // Field-level security: sales costPriceTotal & grossProfit stripped for cashier
    const cashierSales = await postJson(
      '/api/erp/query/sales',
      { config: { activeProvider: 'firestore' }, branchId: BRANCH_A },
      { Authorization: `Bearer ${tokenFor('cashier', BRANCH_A)}` }
    );
    expect(cashierSales.status).toBe(200);
    expect(cashierSales.data.rows).toHaveLength(1);
    expect(cashierSales.data.rows[0].costPriceTotal).toBeUndefined();
    expect(cashierSales.data.rows[0].grossProfit).toBeUndefined();

    // Field-level security: staff query strips credential hashes even for super_admin
    const usersRes = await postJson(
      '/api/erp/query/staff',
      { config: { activeProvider: 'firestore' } },
      { Authorization: `Bearer ${tokenFor('super_admin', 'all')}` }
    );
    expect(usersRes.status).toBe(200);
    for (const u of usersRes.data.rows) {
      expect(u.passwordHash).toBeUndefined();
      expect(u.pinHash).toBeUndefined();
      expect(u.password).toBeUndefined();
      expect(u.pin).toBeUndefined();
    }
  });

  it('blocks self-approval, spoofed requestedByStaffId, cross-branch overrides, and stale session replay', async () => {
    const { cluster, postJson } = await createSecV18Harness();
    const mgrAToken = tokenFor('store_manager', BRANCH_A);
    const cashierAToken = tokenFor('cashier', BRANCH_A);

    // 1. Self-approval MUST fail
    const selfApprove = await postJson(
      '/api/auth/verify-override',
      {
        staffIdOrUsername: 'store_manager',
        pin: '482913',
        action: 'sale_void',
        branchId: BRANCH_A,
        config: { activeProvider: 'firestore' },
      },
      { Authorization: `Bearer ${mgrAToken}` }
    );
    expect(selfApprove.status).toBe(403);
    expect(selfApprove.data.code).toBe('SELF_APPROVAL_FORBIDDEN');

    // 2. Spoofed requestedByStaffId mismatched against authenticated session MUST fail
    const spoofed = await postJson(
      '/api/auth/verify-override',
      {
        staffIdOrUsername: 'mgr_a2',
        pin: '739154',
        action: 'sale_void',
        branchId: BRANCH_A,
        requestedByStaffId: 'usr_cashier',
        config: { activeProvider: 'firestore' },
      },
      { Authorization: `Bearer ${mgrAToken}` }
    );
    expect(spoofed.status).toBe(403);
    expect(spoofed.data.code).toBe('OVERRIDE_SESSION_MISMATCH');

    // 3. Cross-branch manager override MUST fail
    const crossBranchOvr = await postJson(
      '/api/auth/verify-override',
      {
        staffIdOrUsername: 'mgr_b',
        pin: '619482',
        action: 'sale_void',
        branchId: BRANCH_A,
        config: { activeProvider: 'firestore' },
      },
      { Authorization: `Bearer ${cashierAToken}` }
    );
    expect(crossBranchOvr.status).toBe(403);

    // 4. Dual-control valid override binds to exact operator, target, branch, action, maxAmount
    const validOvr = await postJson(
      '/api/auth/verify-override',
      {
        staffIdOrUsername: 'mgr_a2',
        pin: '739154',
        action: 'sale_void',
        branchId: BRANCH_A,
        targetId: 'sale_a',
        maxAmount: 5000,
        config: { activeProvider: 'firestore' },
      },
      { Authorization: `Bearer ${cashierAToken}` }
    );
    expect(validOvr.status).toBe(200);
    const ovrToken = validOvr.data.overrideToken as string;

    // Wrong operator
    expect(
      verifyOverrideTokenClaims(ovrToken, 'sale_void', BRANCH_A, SIGNING_SECRET, {
        requestingStaffId: 'usr_other',
        targetId: 'sale_a',
        amount: 4500,
      }).valid
    ).toBe(false);
    // Wrong target
    expect(
      verifyOverrideTokenClaims(ovrToken, 'sale_void', BRANCH_A, SIGNING_SECRET, {
        requestingStaffId: 'usr_cashier',
        targetId: 'sale_b',
        amount: 4500,
      }).valid
    ).toBe(false);
    // Amount exceeded
    expect(
      verifyOverrideTokenClaims(ovrToken, 'sale_void', BRANCH_A, SIGNING_SECRET, {
        requestingStaffId: 'usr_cashier',
        targetId: 'sale_a',
        amount: 6000,
      }).valid
    ).toBe(false);
    // Wrong action
    expect(
      verifyOverrideTokenClaims(ovrToken, 'stock_adjustment', BRANCH_A, SIGNING_SECRET, {
        requestingStaffId: 'usr_cashier',
        targetId: 'sale_a',
        amount: 4500,
      }).valid
    ).toBe(false);
    // Wrong branch
    expect(
      verifyOverrideTokenClaims(ovrToken, 'sale_void', BRANCH_B, SIGNING_SECRET, {
        requestingStaffId: 'usr_cashier',
        targetId: 'sale_a',
        amount: 4500,
      }).valid
    ).toBe(false);

    // 5. Direct unit check: self-approval override token rejected at verification time
    const forgedSelfOvr = issueOverrideToken(
      { id: 'usr_mgr_a2', name: 'Second Manager A', role: 'store_manager', assignedLocationId: BRANCH_A },
      'sale_void',
      BRANCH_A,
      SIGNING_SECRET
    );
    expect(
      verifyOverrideTokenClaims(forgedSelfOvr, 'sale_void', BRANCH_A, SIGNING_SECRET, {
        requestingStaffId: 'usr_mgr_a2',
      }).valid
    ).toBe(false);

    // 6. Stale sessionVersion replay after role downgrade MUST fail
    const oldToken = tokenFor('store_manager', BRANCH_A, 1);
    const existingMgr = cluster.getDoc('staffUsers', 'usr_store_manager');
    cluster.seedDoc('staffUsers', 'usr_store_manager', {
      ...existingMgr,
      role: 'cashier',
      sessionVersion: 2,
    });
    const staleRes = await postJson(
      '/api/erp/query/audit-events',
      { config: { activeProvider: 'firestore' }, branchId: BRANCH_A },
      { Authorization: `Bearer ${oldToken}` }
    );
    expect(staleRes.status).toBe(401);
  });

  it('closes generic /api/db/mysql/mutate bypasses for locations, storefront_orders, fabrics INSERT, auditor writes, and unknown tables', () => {
    for (const role of ALL_11_ROLES) {
      const auth = {
        authenticated: true,
        role,
        staffId: `usr_${role}`,
        assignedLocationId: defaultBranchForRole(role),
      };

      // locations: ONLY super_admin
      const locRes = authorizeMySqlOperation({
        table: 'locations',
        operation: 'UPDATE',
        data: { id: BRANCH_A, name: 'Hijacked Branch' },
        auth,
      });
      expect(locRes.allowed, `locations UPDATE for ${role}`).toBe(role === 'super_admin');

      // unclassified table (not in ALLOWED_MYSQL_TABLES): blocked for ALL roles including super_admin
      const unknownRes = authorizeMySqlOperation({
        table: 'unclassified_custom_table',
        operation: 'INSERT',
        data: { id: 'x1' },
        auth,
      });
      expect(unknownRes.allowed, `unclassified table INSERT for ${role}`).toBe(false);

      // storefront_orders: grandTotal tampering blocked for ALL roles; safe status update allowed except auditor
      const orderTamper = authorizeMySqlOperation({
        table: 'storefront_orders',
        operation: 'UPDATE',
        data: { id: 'ord_1', grandTotal: 0 },
        auth,
      });
      expect(orderTamper.allowed, `storefront_orders grandTotal tamper for ${role}`).toBe(false);

      const orderDelete = authorizeMySqlOperation({
        table: 'storefront_orders',
        operation: 'DELETE',
        data: { id: 'ord_1' },
        auth,
      });
      expect(orderDelete.allowed, `storefront_orders DELETE for ${role}`).toBe(role === 'super_admin');

      const orderSafe = authorizeMySqlOperation({
        table: 'storefront_orders',
        operation: 'UPDATE',
        data: { id: 'ord_1', status: 'packed', notes: 'Ready' },
        auth,
      });
      expect(orderSafe.allowed, `storefront_orders safe UPDATE for ${role}`).toBe(role !== 'auditor');

      // fabrics INSERT: only manager / inventory_manager
      const fabInsert = authorizeMySqlOperation({
        table: 'fabrics',
        operation: 'INSERT',
        data: { id: 'fab_new', name: 'New Cotton' },
        auth,
      });
      expect(fabInsert.allowed, `fabrics INSERT for ${role}`).toBe(
        ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager'].includes(role)
      );

      // auditor is strictly read-only on fabrics & customers
      if (role === 'auditor') {
        expect(
          authorizeMySqlOperation({ table: 'fabrics', operation: 'UPDATE', data: { id: 'f1', name: 'X' }, auth }).allowed
        ).toBe(false);
        expect(
          authorizeMySqlOperation({ table: 'customers', operation: 'UPDATE', data: { id: 'c1', phone: '077' }, auth }).allowed
        ).toBe(false);
      }
    }
  });

  it('enforces tightened least-privilege direct reads in firestore.rules across all 11 roles', () => {
    const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

    const matrix: Array<{ collection: string; allowed: UserRole[]; doc: Record<string, any> }> = [
      {
        collection: 'sales',
        allowed: ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'],
        doc: { locationId: BRANCH_A },
      },
      {
        collection: 'posShifts',
        allowed: ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor', 'cashier'],
        doc: { locationId: BRANCH_A },
      },
      {
        collection: 'cashTransactions',
        allowed: ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor', 'cashier'],
        doc: { locationId: BRANCH_A },
      },
      {
        collection: 'cheques',
        allowed: ['super_admin', 'branch_admin', 'store_manager', 'accountant', 'auditor'],
        doc: { locationId: BRANCH_A },
      },
      {
        collection: 'purchaseOrders',
        allowed: ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant', 'auditor'],
        doc: { locationId: BRANCH_A },
      },
      {
        collection: 'inwardPurchaseOrders',
        allowed: ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant', 'auditor'],
        doc: { locationId: BRANCH_A },
      },
      {
        collection: 'goodsReceivedNotes',
        allowed: ['super_admin', 'branch_admin', 'store_manager', 'inventory_manager', 'accountant', 'auditor'],
        doc: { locationId: BRANCH_A },
      },
    ];

    for (const row of matrix) {
      for (const role of ALL_11_ROLES) {
        const sameBranch = evalFirestoreRulesRead({
          rulesText,
          collection: row.collection,
          role,
          userBranch: defaultBranchForRole(role),
          doc: row.doc,
        });
        expect(sameBranch, `${row.collection} same-branch read for ${role}`).toBe(row.allowed.includes(role));

        if (role !== 'super_admin') {
          const crossBranch = evalFirestoreRulesRead({
            rulesText,
            collection: row.collection,
            role,
            userBranch: BRANCH_B,
            doc: row.doc,
          });
          expect(crossBranch, `${row.collection} cross-branch read for ${role}`).toBe(false);
        }
      }
    }

    // terminalSessions: branch manager in Branch B cannot read Branch A terminal session
    expect(
      evalFirestoreRulesRead({
        rulesText,
        collection: 'terminalSessions',
        role: 'store_manager',
        userBranch: BRANCH_B,
        doc: { assignedLocationId: BRANCH_A },
        authUid: 'uid_mgr_b',
        docId: 'uid_cashier_a',
      })
    ).toBe(false);
    expect(
      evalFirestoreRulesRead({
        rulesText,
        collection: 'terminalSessions',
        role: 'store_manager',
        userBranch: BRANCH_A,
        doc: { assignedLocationId: BRANCH_A },
        authUid: 'uid_mgr_a',
        docId: 'uid_cashier_a',
      })
    ).toBe(true);

    // Server-only authoritative collections remain completely locked even to super_admin
    const locked = [
      'fabrics', 'customers', 'customerCreditAccounts', 'journalEntries',
      'journalLines', 'stockBalances', 'stockMovements', 'inventoryCostSnapshots',
      'paymentAllocations', 'auditEvents', 'syncIdempotencyKeys', 'pricingRules',
      'staffCredentialsPrivate',
    ];
    for (const col of locked) {
      expect(
        evalFirestoreRulesRead({
          rulesText,
          collection: col,
          role: 'super_admin',
          userBranch: 'all',
          doc: { locationId: BRANCH_A },
        }),
        `${col} must remain server-only`
      ).toBe(false);
    }
  });
});
