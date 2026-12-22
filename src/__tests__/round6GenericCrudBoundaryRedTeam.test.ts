import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { authorizeMySqlOperation } from '../utils/mysqlSecurityPolicy';
import { executeFirestoreOperationalBatch } from '../server/firestoreErpEngine';
import { ErpSessionUser } from '../server/erpAuth';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';

const BRANCH_A = 'loc_kattankudy';
const BRANCH_B = 'loc_kinniya';

const ROLES = [
  'cashier',
  'staff',
  'store_manager',
  'accountant',
  'inventory_manager',
  'branch_admin',
] as const;

function makeAuth(role: (typeof ROLES)[number], branchId: string = BRANCH_A) {
  return {
    authenticated: true,
    role,
    staffId: `usr_${role}`,
    assignedLocationId: role === 'accountant' ? 'all' : branchId,
  };
}

function makeSession(role: (typeof ROLES)[number], branchId: string = BRANCH_A): ErpSessionUser {
  const now = Math.floor(Date.now() / 1000);
  return {
    staffId: `usr_${role}`,
    username: role,
    name: `Test ${role}`,
    role,
    assignedLocationId: role === 'accountant' ? 'all' : branchId,
    sessionVersion: 1,
    iat: now,
    exp: now + 3600,
  };
}

describe('Round 6: Generic CRUD Domain Boundary Hardening & Parity Red-Team Matrix', () => {
  it('blocks ALL roles (including manager, accountant, branch_admin, inventory_manager) from mutating Customer financial/branch fields via generic MySQL CRUD', () => {
    const existingCustomer = {
      id: 'cust_1',
      name: 'Nizam',
      phone: '0771112222',
      locationId: BRANCH_A,
      outstandingBalance: 15000,
      creditLimit: 50000,
      totalPurchases: 80000,
      totalPaid: 65000,
      loyaltyPoints: 120,
      storeCreditBalance: 500,
    };

    const protectedMutations: Array<[string, any]> = [
      ['outstandingBalance', 0],
      ['creditLimit', 999999],
      ['totalPurchases', 1],
      ['totalPaid', 999999],
      ['loyaltyPoints', 99999],
      ['storeCreditBalance', 50000],
      ['locationId', BRANCH_B],
    ];

    for (const role of ROLES) {
      const auth = makeAuth(role);
      for (const [field, value] of protectedMutations) {
        const res = authorizeMySqlOperation({
          table: 'customers',
          operation: 'UPDATE',
          data: { id: 'cust_1', name: 'Nizam', [field]: value },
          existingData: existingCustomer,
          auth,
        });
        expect(res.allowed, `${role} -> customers.${field} should be blocked`).toBe(false);
        expect(res.statusCode).toBe(403);
        expect(
          res.code === 'MUTATION_VIA_ATOMIC_ERP_ONLY' || res.code === 'BRANCH_SCOPE_DENIED'
        ).toBe(true);
      }

      // Safe profile-only edit still succeeds
      const safe = authorizeMySqlOperation({
        table: 'customers',
        operation: 'UPDATE',
        data: { id: 'cust_1', phone: '0779990000' },
        existingData: existingCustomer,
        auth,
      });
      expect(safe.allowed, `${role} -> customers.phone should be allowed`).toBe(true);
    }
  });

  it('blocks ALL roles from mutating Supplier AP/financial/branch fields via generic MySQL CRUD', () => {
    const existingSupplier = {
      id: 'sup_1',
      name: 'Ceylon Mills',
      locationId: BRANCH_A,
      outstandingPayable: 25000,
      paidAmount: 10000,
      totalPurchases: 35000,
      lastPaymentRef: 'PAY-001',
      supplierTransactionRefs: ['tx_1'],
      balance: 25000,
      apBalance: 25000,
    };

    const protectedMutations: Array<[string, any]> = [
      ['outstandingPayable', 0],
      ['paidAmount', 35000],
      ['totalPurchases', 1],
      ['lastPaymentRef', 'FAKE'],
      ['supplierTransactionRefs', []],
      ['balance', 0],
      ['apBalance', 0],
      ['locationId', BRANCH_B],
    ];

    for (const role of ROLES) {
      const auth = makeAuth(role);
      for (const [field, value] of protectedMutations) {
        const res = authorizeMySqlOperation({
          table: 'suppliers',
          operation: 'UPDATE',
          data: { id: 'sup_1', name: 'Ceylon Mills', [field]: value },
          existingData: existingSupplier,
          auth,
        });
        expect(res.allowed, `${role} -> suppliers.${field} should be blocked`).toBe(false);
        expect(res.statusCode).toBe(403);
      }
    }

    // Safe profile-only edit still allowed for manager/inventory_manager/accountant
    for (const role of ['store_manager', 'inventory_manager', 'accountant'] as const) {
      const safe = authorizeMySqlOperation({
        table: 'suppliers',
        operation: 'UPDATE',
        data: { id: 'sup_1', contactPerson: 'Mr. Kamal' },
        existingData: existingSupplier,
        auth: makeAuth(role),
      });
      expect(safe.allowed, `${role} -> suppliers.contactPerson should be allowed`).toBe(true);
    }
  });

  it('blocks ALL roles from mutating Fabric authoritative pricing/cost/tax/variant/supplier/stock fields via generic MySQL CRUD', () => {
    const existingFabric = {
      id: 'fab_1',
      name: 'Royal Silk',
      retailPrice: 2500,
      offerPrice: 2200,
      wholesalePrice: 1900,
      costPrice: 1200,
      avgUnitCost: 1200,
      taxRatePercent: 5,
      supplierId: 'sup_1',
      locationId: BRANCH_A,
    };

    const protectedMutations: Array<[string, any]> = [
      ['retailPrice', 1],
      ['offerPrice', 1],
      ['wholesalePrice', 1],
      ['costPrice', 1],
      ['avgUnitCost', 1],
      ['taxRatePercent', 0],
      ['discountType', 'percentage'],
      ['discountValue', 99],
      ['sameBarcodeMultiPrice', true],
      ['barcodePriceVariants', []],
      ['colorSizeVariants', []],
      ['supplierId', 'sup_evil'],
      ['supplier', 'Evil Mill'],
      ['stockByLocation', { [BRANCH_A]: 9999 }],
      ['locationId', BRANCH_B],
    ];

    for (const role of ROLES) {
      const auth = makeAuth(role);
      for (const [field, value] of protectedMutations) {
        const res = authorizeMySqlOperation({
          table: 'fabrics',
          operation: 'UPDATE',
          data: { id: 'fab_1', name: 'Royal Silk', [field]: value },
          existingData: existingFabric,
          auth,
        });
        expect(res.allowed, `${role} -> fabrics.${field} should be blocked`).toBe(false);
        expect(res.statusCode).toBe(403);
        expect(
          res.code === 'MUTATION_VIA_ATOMIC_ERP_ONLY' ||
            (field === 'locationId' && res.code === 'BRANCH_SCOPE_DENIED')
        ).toBe(true);
      }

      // Safe metadata-only edit works
      const safe = authorizeMySqlOperation({
        table: 'fabrics',
        operation: 'UPDATE',
        data: { id: 'fab_1', name: 'Royal Silk Heritage' },
        existingData: existingFabric,
        auth,
      });
      expect(safe.allowed, `${role} -> fabrics.name metadata should be allowed`).toBe(true);
    }
  });

  it('blocks ALL roles from mutating Tailoring financial/branch/material fields and ALL Bank Account generic CRUD writes', () => {
    const existingTailoring = {
      id: 'to_1',
      customerName: 'Amina',
      locationId: BRANCH_A,
      totalAmount: 10000,
      advancePaid: 2000,
      balanceDue: 8000,
      stitchingCharge: 4000,
      materialCharge: 6000,
      actualMaterialCost: 3000,
      materialUnitCostAtConsumption: 1000,
      paymentStatus: 'partial',
      linkedFabricId: 'fab_1',
      fabricMetersConsumed: 3,
      metersConsumed: 3,
      materialConsumedMovementId: 'mov_1',
      materialConsumedAt: '2026-01-01T00:00:00Z',
    };

    const tailoringProtected: Array<[string, any]> = [
      ['totalAmount', 0],
      ['advancePaid', 10000],
      ['balanceDue', 0],
      ['stitchingCharge', 0],
      ['materialCharge', 0],
      ['actualMaterialCost', 0],
      ['materialUnitCostAtConsumption', 0],
      ['paymentStatus', 'paid'],
      ['locationId', BRANCH_B],
      ['linkedFabricId', 'fab_other'],
      ['fabricMetersConsumed', 0],
      ['metersConsumed', 0],
      ['materialConsumedMovementId', ''],
      ['materialConsumedAt', ''],
    ];

    const bankProtected: Array<[string, any]> = [
      ['balance', 9999999],
      ['currentBalance', 9999999],
      ['openingBalance', 9999999],
      ['locationId', BRANCH_B],
      ['glAccountId', 'acc_fake'],
      ['accountNumber', '0000-EVIL'],
    ];

    for (const role of ROLES) {
      const auth = makeAuth(role);
      for (const [field, value] of tailoringProtected) {
        const res = authorizeMySqlOperation({
          table: 'tailoring_orders',
          operation: 'UPDATE',
          data: { id: 'to_1', [field]: value },
          existingData: existingTailoring,
          auth,
        });
        expect(res.allowed, `${role} -> tailoring_orders.${field} should be blocked`).toBe(false);
        expect(res.statusCode).toBe(403);
        expect(
          res.code === 'MUTATION_VIA_ATOMIC_ERP_ONLY' ||
            (field === 'locationId' && res.code === 'BRANCH_SCOPE_DENIED')
        ).toBe(true);
      }

      // Safe notes update still allowed
      const safe = authorizeMySqlOperation({
        table: 'tailoring_orders',
        operation: 'UPDATE',
        data: { id: 'to_1', notes: 'Customer requested Friday pickup' },
        existingData: existingTailoring,
        auth,
      });
      expect(safe.allowed, `${role} -> tailoring_orders.notes should be allowed`).toBe(true);

      // Bank accounts fully locked from generic CRUD across all roles
      for (const [field, value] of bankProtected) {
        const bankRes = authorizeMySqlOperation({
          table: 'bank_accounts',
          operation: 'UPDATE',
          data: { id: 'bank_1', [field]: value },
          existingData: { id: 'bank_1', balance: 50000, locationId: BRANCH_A, accountNumber: '12345' },
          auth,
        });
        expect(bankRes.allowed, `${role} -> bank_accounts.${field} should be blocked`).toBe(false);
        expect(bankRes.statusCode).toBe(403);
        expect(bankRes.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');
      }
    }
  });

  it('proves before→attack→rejection→after DB state immutability on Firestore operational/commit even for compromised manager & accountant sessions', async () => {
    const fsDb = new AcidFirestoreCluster();
    fsDb.seedDoc('customers', 'cust_1', {
      id: 'cust_1',
      name: 'Nizam',
      phone: '0771112222',
      locationId: BRANCH_A,
      outstandingBalance: 15000,
      creditLimit: 50000,
    });
    fsDb.seedDoc('suppliers', 'sup_1', {
      id: 'sup_1',
      name: 'Ceylon Mills',
      locationId: BRANCH_A,
      outstandingPayable: 25000,
      paidAmount: 10000,
    });
    fsDb.seedDoc('fabrics', 'fab_1', {
      id: 'fab_1',
      name: 'Royal Silk',
      retailPrice: 2500,
      costPrice: 1200,
      wholesalePrice: 1900,
      stockByLocation: { [BRANCH_A]: 50 },
    });
    fsDb.seedDoc('bankAccounts', 'bank_1', {
      id: 'bank_1',
      currentBalance: 100000,
      locationId: BRANCH_A,
      accountNumber: '123456',
    });
    fsDb.seedDoc('tailoringOrders', 'to_1', {
      id: 'to_1',
      locationId: BRANCH_A,
      balanceDue: 8000,
      totalAmount: 10000,
    });

    const beforeAuditCount = fsDb.getDocs('auditEvents').length;
    const beforeJeCount = fsDb.getDocs('journalEntries').length;

    const attacks: Array<{ role: (typeof ROLES)[number]; collection: string; docId: string; data: any }> = [
      { role: 'store_manager', collection: 'customers', docId: 'cust_1', data: { outstandingBalance: 0 } },
      { role: 'accountant', collection: 'customers', docId: 'cust_1', data: { creditLimit: 999999 } },
      { role: 'store_manager', collection: 'suppliers', docId: 'sup_1', data: { outstandingPayable: 0 } },
      { role: 'accountant', collection: 'suppliers', docId: 'sup_1', data: { paidAmount: 25000 } },
      { role: 'store_manager', collection: 'fabrics', docId: 'fab_1', data: { retailPrice: 1 } },
      { role: 'store_manager', collection: 'fabrics', docId: 'fab_1', data: { costPrice: 1 } },
      { role: 'accountant', collection: 'fabrics', docId: 'fab_1', data: { retailPrice: 1 } },
      { role: 'inventory_manager', collection: 'fabrics', docId: 'fab_1', data: { wholesalePrice: 1 } },
      { role: 'store_manager', collection: 'bankAccounts', docId: 'bank_1', data: { currentBalance: 9999999 } },
      { role: 'store_manager', collection: 'tailoringOrders', docId: 'to_1', data: { balanceDue: 0 } },
    ];

    for (const atk of attacks) {
      await expect(
        executeFirestoreOperationalBatch({
          db: fsDb.db as any,
          session: makeSession(atk.role),
          operations: [{ collection: atk.collection, docId: atk.docId, op: 'set', data: atk.data, merge: true }],
        }),
        `${atk.role} -> ${atk.collection}.${Object.keys(atk.data)[0]} must be rejected`
      ).rejects.toThrow(/MUTATION_VIA_ATOMIC_ERP_ONLY|FORBIDDEN_COLLECTION|RBAC_FORBIDDEN/);
    }

    // Prove ZERO state change across AR/AP, pricing, stock, bank, tailoring, GL, and audit
    expect(fsDb.getDoc('customers', 'cust_1')?.outstandingBalance).toBe(15000);
    expect(fsDb.getDoc('customers', 'cust_1')?.creditLimit).toBe(50000);
    expect(fsDb.getDoc('suppliers', 'sup_1')?.outstandingPayable).toBe(25000);
    expect(fsDb.getDoc('suppliers', 'sup_1')?.paidAmount).toBe(10000);
    expect(fsDb.getDoc('fabrics', 'fab_1')?.retailPrice).toBe(2500);
    expect(fsDb.getDoc('fabrics', 'fab_1')?.costPrice).toBe(1200);
    expect(fsDb.getDoc('fabrics', 'fab_1')?.wholesalePrice).toBe(1900);
    expect(fsDb.getDoc('fabrics', 'fab_1')?.stockByLocation?.[BRANCH_A]).toBe(50);
    expect(fsDb.getDoc('bankAccounts', 'bank_1')?.currentBalance).toBe(100000);
    expect(fsDb.getDoc('tailoringOrders', 'to_1')?.balanceDue).toBe(8000);
    expect(fsDb.getDocs('auditEvents').length).toBe(beforeAuditCount);
    expect(fsDb.getDocs('journalEntries').length).toBe(beforeJeCount);
  });

  it('verifies audit logging fails closed (503 AUDIT_UNAVAILABLE) and firestore.rules closes rfqs/supplierQuotations branchId gaps & documents customer read rule', () => {
    const erpRoutesSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/server/erpRoutes.ts'), 'utf8');
    expect(erpRoutesSrc).toContain("AUDIT_UNAVAILABLE");
    expect(erpRoutesSrc).not.toContain("if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;\n  }\n  return event;");

    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rulesSrc).toContain('function hasBranchFieldAccess(data)');
    expect(rulesSrc).toContain('match /rfqs/{rfqId}');
    expect(rulesSrc).toContain('hasBranchFieldAccess(resource.data)');
    expect(rulesSrc).toContain("(!('branchId' in request.resource.data) || request.resource.data.branchId == resource.data.branchId)");
    expect(rulesSrc).toMatch(/match \/customers\/\{customerId\}[\s\S]*?allow read, write: if false;/);
    expect(rulesSrc).toMatch(/match \/bankAccounts\/\{bankId\}[\s\S]*?allow create, update, delete: if false;/);
  });
});
