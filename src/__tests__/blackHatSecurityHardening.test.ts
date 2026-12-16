import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  reconcileSaleAgainstServerAuthority,
  buildServerSaleCashTx,
  buildServerSaleCreditTx,
  sanitizeFabricForPublicCatalog,
  sanitizeStoreSettingsForPublic,
  SaleValidationSecurityError,
} from '../server/saleSecurityEngine';
import {
  executeAdminFirestoreAuditEvent,
  executeFirestoreOperationalBatch,
} from '../server/firestoreErpEngine';
import { authorizeMySqlOperation } from '../utils/mysqlSecurityPolicy';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import type { ErpSessionUser } from '../server/erpAuth';

function makeFabricMap(override: Partial<Record<string, any>> = {}) {
  const fab = {
    id: 'fab_silk_royal',
    name: 'Royal Kanchipuram Silk',
    sku: 'SILK-001',
    barcode: '8901234567890',
    category: 'Silk',
    retailPrice: 50000,
    wholesalePrice: 40000,
    costPrice: 30000,
    avgUnitCost: 30000,
    supplierId: 'sup_secret_mill',
    supplier: 'Secret Looms Ltd',
    taxRatePercent: 10,
    stockByLocation: { loc_a: 25, loc_b: 10 },
    variants: [
      { id: 'v_red', color: 'Crimson', retailPrice: 50000, wholesalePrice: 40000, costPrice: 30000, stock: 12 },
    ],
    ...override,
  };
  return new Map<string, Record<string, any>>([[fab.id, fab]]);
}

function makeBaseSale(override: Partial<Record<string, any>> = {}) {
  return {
    id: 'sale_test_1',
    invoiceNumber: 'INV-A-0001',
    locationId: 'loc_a',
    date: '2026-12-15',
    items: [
      {
        fabricId: 'fab_silk_royal',
        variantId: 'v_red',
        quantity: 1,
        unitPrice: 50000,
        discountPercent: 0,
      },
    ],
    subtotal: 50000,
    discountTotal: 0,
    taxTotal: 5000,
    grandTotal: 55000,
    balanceGiven: 0,
    payments: { cash: 55000, card: 0, upiOnline: 0, cheque: 0, creditHandExchange: 0 },
    ...override,
  };
}

describe('Black-Hat Security Hardening Pass', () => {
  describe('1. P0 Sale Price, Discount, Tax, Payment & Voucher Tampering', () => {
    it('REJECTS Rs. 50,000 product tampered to unitPrice=1, grandTotal=1, cash=1', () => {
      const attackSale = makeBaseSale({
        items: [{ fabricId: 'fab_silk_royal', quantity: 1, unitPrice: 1, discountPercent: 0 }],
        subtotal: 1,
        taxTotal: 0,
        grandTotal: 1,
        payments: { cash: 1 },
      });

      expect(() =>
        reconcileSaleAgainstServerAuthority(attackSale, {
          fabricsById: makeFabricMap(),
          hasDiscountOverride: false,
          actorId: 'usr_cashier',
          actorName: 'Rogue Cashier',
          branchId: 'loc_a',
        })
      ).toThrowError(SaleValidationSecurityError);

      try {
        reconcileSaleAgainstServerAuthority(attackSale, {
          fabricsById: makeFabricMap(),
          hasDiscountOverride: false,
          actorId: 'usr_cashier',
          actorName: 'Rogue Cashier',
          branchId: 'loc_a',
        });
      } catch (err: any) {
        expect(err.code).toBe('PRICE_TAMPERING_DETECTED');
        expect(err.statusCode).toBe(403);
      }
    });

    it('REJECTS negative and zero quantities', () => {
      for (const badQty of [0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
        const sale = makeBaseSale({
          items: [{ fabricId: 'fab_silk_royal', quantity: badQty, unitPrice: 50000 }],
        });
        expect(() =>
          reconcileSaleAgainstServerAuthority(sale, {
            fabricsById: makeFabricMap(),
            hasDiscountOverride: false,
            actorId: 'usr_cashier',
            actorName: 'Cashier',
            branchId: 'loc_a',
          })
        ).toThrow(/INVALID_QUANTITY/);
      }
    });

    it('REJECTS unauthorized line discount even when header discountTotal is spoofed to 0', () => {
      const sale = makeBaseSale({
        items: [{ fabricId: 'fab_silk_royal', quantity: 1, unitPrice: 50000, discountPercent: 50 }],
        discountTotal: 0,
        taxTotal: 2500,
        grandTotal: 27500,
        payments: { cash: 27500 },
      });
      expect(() =>
        reconcileSaleAgainstServerAuthority(sale, {
          fabricsById: makeFabricMap(),
          hasDiscountOverride: false,
          actorId: 'usr_cashier',
          actorName: 'Cashier',
          branchId: 'loc_a',
        })
      ).toThrow(/DISCOUNT_OVERRIDE_REQUIRED/);
    });

    it('REJECTS manipulated taxTotal and grandTotal', () => {
      const taxAttack = makeBaseSale({ taxTotal: 0, grandTotal: 50000, payments: { cash: 50000 } });
      expect(() =>
        reconcileSaleAgainstServerAuthority(taxAttack, {
          fabricsById: makeFabricMap(),
          hasDiscountOverride: false,
          actorId: 'usr_cashier',
          actorName: 'Cashier',
          branchId: 'loc_a',
        })
      ).toThrow(/TAX_TAMPERING_DETECTED/);

      const totalAttack = makeBaseSale({ grandTotal: 100, payments: { cash: 100 } });
      expect(() =>
        reconcileSaleAgainstServerAuthority(totalAttack, {
          fabricsById: makeFabricMap(),
          hasDiscountOverride: false,
          actorId: 'usr_cashier',
          actorName: 'Cashier',
          branchId: 'loc_a',
        })
      ).toThrow(/SALE_TOTAL_MISMATCH/);
    });

    it('REJECTS payment shortfall and excessive change given', () => {
      const underpaid = makeBaseSale({ payments: { cash: 1000 } });
      expect(() =>
        reconcileSaleAgainstServerAuthority(underpaid, {
          fabricsById: makeFabricMap(),
          hasDiscountOverride: false,
          actorId: 'usr_cashier',
          actorName: 'Cashier',
          branchId: 'loc_a',
        })
      ).toThrow(/PAYMENT_SHORTFALL/);

      const fakeChange = makeBaseSale({ payments: { cash: 55000 }, balanceGiven: 60000 });
      expect(() =>
        reconcileSaleAgainstServerAuthority(fakeChange, {
          fabricsById: makeFabricMap(),
          hasDiscountOverride: false,
          actorId: 'usr_cashier',
          actorName: 'Cashier',
          branchId: 'loc_a',
        })
      ).toThrow(/PAYMENT_INVALID/);
    });

    it('strips client-supplied costAtSale/costOfGoodsSold/cashierName and derives server math', () => {
      const legitimate = makeBaseSale({
        costOfGoodsSold: 1,
        journalEntryId: 'fake_je',
        cashierName: 'Fake Admin',
        items: [{ fabricId: 'fab_silk_royal', variantId: 'v_red', quantity: 1, unitPrice: 50000, costAtSale: 1 }],
      });
      const out = reconcileSaleAgainstServerAuthority(legitimate, {
        fabricsById: makeFabricMap(),
        hasDiscountOverride: false,
        actorId: 'usr_cashier_1',
        actorName: 'Real Cashier',
        branchId: 'loc_a',
      });
      expect(out.serverSubtotal).toBe(50000);
      expect(out.serverTaxTotal).toBe(5000);
      expect(out.serverGrandTotal).toBe(55000);
      expect(out.sale.cashierName).toBe('Real Cashier');
      expect((out.sale as any).costOfGoodsSold).toBeUndefined();
      expect((out.sale as any).journalEntryId).toBeUndefined();
      expect((out.sale.items[0] as any).costAtSale).toBeUndefined();

      const derivedCash = buildServerSaleCashTx({
        sale: out.sale,
        netCashAmount: out.serverNetCashReceived,
        actorId: 'usr_cashier_1',
        actorName: 'Real Cashier',
      });
      expect(derivedCash?.amount).toBe(55000);
      expect(derivedCash?.type).toBe('cash_in');
    });

    it('REJECTS return voucher over-redemption or unknown voucher', () => {
      const vouchers = new Map<string, Record<string, any>>([
        ['vch_1', { id: 'vch_1', voucherNumber: 'VCH-001', status: 'active', remainingBalance: 1000 }],
      ]);
      const attack = makeBaseSale({
        appliedReturnVouchers: [{ voucherId: 'vch_1', redeemedAmount: 55000 }],
        payments: { cash: 0 },
      });
      expect(() =>
        reconcileSaleAgainstServerAuthority(attack, {
          fabricsById: makeFabricMap(),
          vouchersById: vouchers,
          hasDiscountOverride: false,
          actorId: 'usr_c',
          actorName: 'Cashier',
          branchId: 'loc_a',
        })
      ).toThrow(/VOUCHER_INSUFFICIENT_BALANCE/);
    });

    it('ALLOWS legitimate authorized wholesale tier and manager-approved discount', () => {
      const sale = makeBaseSale({
        saleType: 'wholesale',
        items: [{ fabricId: 'fab_silk_royal', variantId: 'v_red', quantity: 2, unitPrice: 40000, discountPercent: 10 }],
        subtotal: 80000,
        discountTotal: 8000,
        taxTotal: 7200,
        grandTotal: 79200,
        payments: { card: 79200 },
      });
      const out = reconcileSaleAgainstServerAuthority(sale, {
        fabricsById: makeFabricMap(),
        hasDiscountOverride: true,
        actorId: 'usr_mgr',
        actorName: 'Branch Manager',
        branchId: 'loc_a',
      });
      expect(out.serverGrandTotal).toBe(79200);
      expect(out.requiresDiscountOverride).toBe(true);
    });

    it('derives authoritative credit tx only from reconciled credit tender', () => {
      const out = reconcileSaleAgainstServerAuthority(
        makeBaseSale({
          customerId: 'cust_1',
          payments: { cash: 5000, creditHandExchange: 50000 },
        }),
        {
          fabricsById: makeFabricMap(),
          hasDiscountOverride: false,
          actorId: 'usr_c',
          actorName: 'Real Cashier',
          branchId: 'loc_a',
        }
      );
      const crTx = buildServerSaleCreditTx({
        sale: out.sale,
        creditAmount: out.serverCreditTotal,
        balanceAfter: 75000,
        actorName: 'Real Cashier',
      });
      expect(crTx?.amount).toBe(50000);
      expect(crTx?.balanceAfter).toBe(75000);
    });
  });

  describe('2. P0 operational/commit Privilege Escalation & Branch Isolation', () => {
    let cluster: AcidFirestoreCluster;
    let branchAdmin: ErpSessionUser;
    let cashier: ErpSessionUser;

    beforeEach(() => {
      cluster = new AcidFirestoreCluster();
      cluster.seedDoc('staffUsers', 'usr_ba_a', {
        id: 'usr_ba_a',
        username: 'branchadmin_a',
        name: 'Branch Admin A',
        role: 'branch_admin',
        assignedLocationId: 'loc_a',
        active: true,
        sessionVersion: 1,
      });
      cluster.seedDoc('wholesaleOrders', 'wo_branch_b', {
        id: 'wo_branch_b',
        orderNumber: 'WO-B-1',
        locationId: 'loc_b',
        totalAmount: 10000,
      });
      cluster.seedDoc('posShifts', 'shift_branch_b', {
        id: 'shift_branch_b',
        locationId: 'loc_b',
        status: 'open',
      });
      const now = Math.floor(Date.now() / 1000);
      branchAdmin = {
        staffId: 'usr_ba_a',
        username: 'branchadmin_a',
        name: 'Branch Admin A',
        role: 'branch_admin',
        assignedLocationId: 'loc_a',
        sessionVersion: 1,
        iat: now,
        exp: now + 3600,
      };
      cashier = {
        staffId: 'usr_cash_a',
        username: 'cashier_a',
        name: 'Cashier A',
        role: 'cashier',
        assignedLocationId: 'loc_a',
        sessionVersion: 1,
        iat: now,
        exp: now + 3600,
      };
    });

    it('BLOCKS branch_admin self-escalation to super_admin, all-branch, customPermissions=*, active, sessionVersion', async () => {
      const payloads = [
        { role: 'super_admin' },
        { role: 'admin' },
        { assignedLocationId: 'all' },
        { assignedLocationId: 'loc_b' },
        { customPermissions: { '*': true } },
        { active: true },
        { sessionVersion: 99 },
      ];
      for (const data of payloads) {
        await expect(
          executeFirestoreOperationalBatch({
            db: cluster.db as any,
            session: branchAdmin,
            operations: [{ op: 'set', collection: 'staffUsers', docId: 'usr_ba_a', data }],
          })
        ).rejects.toThrow(/RBAC_FORBIDDEN/);
      }
      // Verify role remained branch_admin
      const doc = cluster.getDoc('staffUsers', 'usr_ba_a');
      expect(doc?.role).toBe('branch_admin');
      expect(doc?.assignedLocationId).toBe('loc_a');
    });

    it('ALLOWS self lastLogin timestamp only and stamps it server-side with immutable audit event', async () => {
      const out = await executeFirestoreOperationalBatch({
        db: cluster.db as any,
        session: branchAdmin,
        operations: [
          {
            op: 'set',
            collection: 'staffUsers',
            docId: 'usr_ba_a',
            data: { id: 'usr_ba_a', lastLogin: '1999-01-01T00:00:00.000Z' },
          },
        ],
      });
      expect(out.appliedCount).toBe(1);
      const doc = cluster.getDoc('staffUsers', 'usr_ba_a');
      expect(doc?.lastLogin).not.toBe('1999-01-01T00:00:00.000Z');
      const audits = cluster.getDocs('auditEvents');
      expect(audits.length).toBeGreaterThanOrEqual(1);
    });

    it('BLOCKS branch A admin from mutating branch B existing doc even when locationId is omitted', async () => {
      await expect(
        executeFirestoreOperationalBatch({
          db: cluster.db as any,
          session: branchAdmin,
          operations: [
            {
              op: 'set',
              collection: 'posShifts',
              docId: 'shift_branch_b',
              data: { status: 'closed' },
            },
          ],
        })
      ).rejects.toThrow(/BRANCH_SCOPE_DENIED/);

      await expect(
        executeFirestoreOperationalBatch({
          db: cluster.db as any,
          session: branchAdmin,
          operations: [
            {
              op: 'set',
              collection: 'wholesaleOrders',
              docId: 'wo_branch_b',
              data: { orderNumber: 'WO-B-1', totalAmount: 1 },
            },
          ],
        })
      ).rejects.toThrow(/FORBIDDEN_COLLECTION/);
    });

    it('BLOCKS cashier from directly mutating cashTransactions, sales, returnVouchers, or fabric costPrice', async () => {
      for (const col of ['cashTransactions', 'sales', 'returnVouchers', 'interBranchSettlements']) {
        await expect(
          executeFirestoreOperationalBatch({
            db: cluster.db as any,
            session: cashier,
            operations: [{ op: 'set', collection: col, docId: 'fake_1', data: { amount: 99999 } }],
          })
        ).rejects.toThrow(/RBAC_FORBIDDEN/);
      }
      await expect(
        executeFirestoreOperationalBatch({
          db: cluster.db as any,
          session: cashier,
          operations: [{ op: 'set', collection: 'fabrics', docId: 'fab_1', data: { costPrice: 1 } }],
        })
      ).rejects.toThrow(/MUTATION_VIA_ATOMIC_ERP_ONLY|RBAC_FORBIDDEN/);
    });
  });

  describe('3. P0/P1 Audit Log Server-Stamping & Append-Only Enforcement', () => {
    it('overwrites forged actor, role, timestamp, branchId, and strips fake approvedById', async () => {
      const cluster = new AcidFirestoreCluster();
      const now = Math.floor(Date.now() / 1000);
      const cashier: ErpSessionUser = {
        staffId: 'usr_cash_7',
        username: 'c7',
        name: 'Cashier Seven',
        role: 'cashier',
        assignedLocationId: 'loc_a',
        sessionVersion: 1,
        iat: now,
        exp: now + 3600,
      };
      const out = await executeAdminFirestoreAuditEvent({
        db: cluster.db as any,
        session: cashier,
        auditEvent: {
          id: 'aud_forge_1',
          actorId: 'usr_superadmin',
          actorName: 'Super Admin',
          actorRole: 'super_admin',
          branchId: 'all',
          timestamp: '2020-01-01T00:00:00.000Z',
          approvedById: 'usr_superadmin',
          approvedByName: 'Super Admin',
          action: 'SALE_POSTED',
          targetEntity: 'sales',
          targetId: 'sale_1',
          immutable: false,
        } as any,
      });
      expect(out.auditEvent.actorId).toBe('usr_cash_7');
      expect(out.auditEvent.actorRole).toBe('cashier');
      expect(out.auditEvent.branchId).toBe('loc_a');
      expect(out.auditEvent.timestamp).not.toBe('2020-01-01T00:00:00.000Z');
      expect(out.auditEvent.approvedById).toBeUndefined();
      expect(out.auditEvent.immutable).toBe(true);

      // Re-writing the same audit ID must fail
      await expect(
        executeAdminFirestoreAuditEvent({
          db: cluster.db as any,
          session: cashier,
          auditEvent: {
            id: 'aud_forge_1',
            action: 'TAMPERED',
            targetEntity: 'sales',
            targetId: 'sale_1',
          } as any,
        })
      ).rejects.toThrow(/IMMUTABLE_AUDIT_LOG/);
    });
  });

  describe('4. P1 Public Data Exposure & MySQL Policy Guards', () => {
    it('strips costPrice, wholesalePrice, supplierId, margins, and branch stock from public catalog', () => {
      const fab = makeFabricMap().get('fab_silk_royal')!;
      const pub = sanitizeFabricForPublicCatalog(fab);
      expect(pub.retailPrice).toBe(50000);
      expect(pub.inStock).toBe(true);
      expect((pub as any).costPrice).toBeUndefined();
      expect((pub as any).wholesalePrice).toBeUndefined();
      expect((pub as any).supplierId).toBeUndefined();
      expect((pub as any).supplier).toBeUndefined();
      expect((pub as any).stockByLocation).toBeUndefined();
      expect((pub.variants[0] as any).costPrice).toBeUndefined();
      expect((pub.variants[0] as any).wholesalePrice).toBeUndefined();
    });

    it('strips internal ERP settings from public storeSettings projection', () => {
      const pub = sanitizeStoreSettingsForPublic({
        storeName: 'RAZT Textiles',
        currency: 'LKR',
        databaseConfig: { password: 'secret', host: 'db.internal' },
        dummyAdminSettings: { password: 'secret' },
        allowNegativeStock: true,
        taxRatePercent: 18,
      });
      expect(pub.storeName).toBe('RAZT Textiles');
      expect((pub as any).databaseConfig).toBeUndefined();
      expect((pub as any).dummyAdminSettings).toBeUndefined();
      expect((pub as any).allowNegativeStock).toBeUndefined();
    });

    it('blocks anonymous/guest MySQL reads of fabrics, branch_chats, pricing_rules, staff_users', () => {
      for (const tbl of ['fabrics', 'branch_chats', 'pricing_rules', 'staff_users', 'activity_logs', 'sales']) {
        const res = authorizeMySqlOperation({
          table: tbl,
          operation: 'READ',
          auth: { authenticated: false, role: 'guest' },
        });
        expect(res.allowed).toBe(false);
      }
    });

    it('blocks cashier from modifying fabric costPrice/wholesalePrice/supplierId and blocks activity_logs UPDATE/DELETE', () => {
      const costRes = authorizeMySqlOperation({
        table: 'fabrics',
        operation: 'UPDATE',
        data: { name: 'Silk', retailPrice: 50000, costPrice: 1 },
        auth: { authenticated: true, role: 'cashier', staffId: 'usr_c', assignedLocationId: 'loc_main' },
      });
      expect(costRes.allowed).toBe(false);
      expect(costRes.code).toBe('MUTATION_VIA_ATOMIC_ERP_ONLY');

      const logUpd = authorizeMySqlOperation({
        table: 'activity_logs',
        operation: 'UPDATE',
        data: { id: 'act_1', summary: 'rewritten' },
        auth: { authenticated: true, role: 'super_admin', staffId: 'usr_sa' },
      });
      expect(logUpd.allowed).toBe(false);

      const logDel = authorizeMySqlOperation({
        table: 'activity_logs',
        operation: 'DELETE',
        data: { id: 'act_1' },
        auth: { authenticated: true, role: 'cashier', staffId: 'usr_c' },
      });
      expect(logDel.allowed).toBe(false);
    });
  });

  describe('5. P1 Hardcoded Fallback Credential Removal & Firestore Rules Audit', () => {
    it('contains zero occurrences of TempAdmin@2026 in source files', () => {
      const authSrc = fs.readFileSync(path.resolve('src/services/authSessionService.ts'), 'utf8');
      expect(authSrc).not.toContain('TempAdmin@2026');
      expect(authSrc).toContain('LOGIN UNAVAILABLE');
    });

    it('hardens firestore.rules against anonymous staffUsers, fabrics, branchChats, and pricingRules reads', () => {
      const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
      expect(rules).not.toMatch(/match \/staffUsers\/\{userId\}\s*\{[^}]*allow read:\s*if isAuthenticated\(\);/);
      expect(rules).not.toMatch(/match \/fabrics\/\{fabricId\}\s*\{[^}]*allow read:\s*if true;/);
      expect(rules).not.toMatch(/match \/branchChats\/\{inquiryId\}\s*\{[^}]*allow read:\s*if true;/);
      expect(rules).not.toMatch(/match \/pricingRules\/\{ruleId\}\s*\{[^}]*allow read:\s*if true;/);
      expect(rules).toContain('match /publicCatalog/{itemId}');
      expect(rules).toContain('customerAuthUid == request.auth.uid');
      expect(rules).toContain('request.resource.data.actorId == getTerminalStaffId()');
    });
  });
});
