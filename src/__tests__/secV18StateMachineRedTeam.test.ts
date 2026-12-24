import fs from 'fs';
import path from 'path';
import http from 'http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { issueSessionTokenForUser } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { authorizeMySqlOperation } from '../utils/mysqlSecurityPolicy';
import { validateAndBuildAuthoritativeReturn, validateGrnAgainstAuthoritativePo } from '../server/returnAndPaymentSecurity';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import type { UserRole } from '../types';

const SIGNING_SECRET = 'sec_v18_state_machine_red_team_secret_32!';
const BRANCH_A = 'loc_main';
const BRANCH_B = 'loc_branch_2';

const activeServers: http.Server[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

function tokenFor(role: UserRole, branchId = role === 'super_admin' || role === 'accountant' ? 'all' : BRANCH_A, id?: string) {
  return issueSessionTokenForUser(
    {
      id: id || `usr_${role}`,
      username: role,
      name: `Test ${role}`,
      role,
      assignedLocationId: branchId,
      sessionVersion: 1,
    },
    SIGNING_SECRET
  );
}

async function createParityHarness(provider: 'mysql' | 'firestore') {
  const mysql = provider === 'mysql' ? new AcidSqlCluster() : undefined;
  const firestore = provider === 'firestore' ? new AcidFirestoreCluster() : undefined;

  const seedSql = (table: string, row: Record<string, any>) => mysql!.seedTable(table, [row]);
  if (mysql) {
    for (const role of ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'inventory_manager', 'staff'] as UserRole[]) {
      seedSql('staff_users', {
        id: `usr_${role}`,
        username: role,
        name: `Test ${role}`,
        role,
        assignedLocationId: role === 'super_admin' || role === 'accountant' ? 'all' : BRANCH_A,
        active: 1,
        sessionVersion: 1,
      });
    }
    seedSql('fabrics', {
      id: 'fab_1',
      name: 'Silk Royal',
      code: 'SR-01',
      costPrice: 500,
      retailPrice: 1200,
      wholesalePrice: 900,
      taxRate: 0,
      stockByLocation: JSON.stringify({ [BRANCH_A]: 50, [BRANCH_B]: 10 }),
    });
    seedSql('stock_balances', {
      id: `fab_1__base__wh_${BRANCH_A}_showroom`,
      fabricId: 'fab_1',
      variantId: 'base',
      locationId: BRANCH_A,
      warehouseLocationId: `wh_${BRANCH_A}_showroom`,
      onHandQty: 50,
      reservedQty: 0,
      inTransitQty: 0,
      avgUnitCost: 500,
      totalValuation: 25000,
    });
    seedSql('stock_balances', {
      id: `fab_1__base__wh_${BRANCH_A}_back_store`,
      fabricId: 'fab_1',
      variantId: 'base',
      locationId: BRANCH_A,
      warehouseLocationId: `wh_${BRANCH_A}_back_store`,
      onHandQty: 20,
      reservedQty: 0,
      inTransitQty: 0,
      avgUnitCost: 500,
      totalValuation: 10000,
    });
    seedSql('stock_balances', {
      id: `fab_1__base__wh_${BRANCH_B}_showroom`,
      fabricId: 'fab_1',
      variantId: 'base',
      locationId: BRANCH_B,
      warehouseLocationId: `wh_${BRANCH_B}_showroom`,
      onHandQty: 10,
      reservedQty: 0,
      inTransitQty: 0,
      avgUnitCost: 500,
      totalValuation: 5000,
    });
    seedSql('warehouse_locations', {
      id: `wh_${BRANCH_A}_showroom`,
      branchId: BRANCH_A,
      locationId: BRANCH_A,
      name: 'Main Showroom',
      type: 'showroom',
    });
    seedSql('warehouse_locations', {
      id: `wh_${BRANCH_A}_back_store`,
      branchId: BRANCH_A,
      locationId: BRANCH_A,
      name: 'Main Back Store',
      type: 'back_store',
    });
    seedSql('warehouse_locations', {
      id: `wh_${BRANCH_B}_showroom`,
      branchId: BRANCH_B,
      locationId: BRANCH_B,
      name: 'Branch B Showroom',
      type: 'showroom',
    });
    seedSql('suppliers', {
      id: 'sup_1',
      name: 'Alpha Textiles',
      locationId: BRANCH_A,
      totalPurchases: 0,
      paidAmount: 0,
      outstandingPayable: 0,
      status: 'active',
    });
    seedSql('customers', {
      id: 'cust_1',
      name: 'Loyal Buyer',
      phone: '0771234567',
      locationId: BRANCH_A,
      outstandingBalance: 1000,
      creditLimit: 5000,
      isBlocked: 0,
      status: 'active',
    });
  }

  if (firestore) {
    for (const role of ['super_admin', 'branch_admin', 'store_manager', 'cashier', 'accountant', 'inventory_manager', 'staff'] as UserRole[]) {
      await upsertFirestoreStaffWithCredentials({
        db: firestore.db,
        staffUser: {
          id: `usr_${role}`,
          username: role,
          name: `Test ${role}`,
          role,
          assignedLocationId: role === 'super_admin' || role === 'accountant' ? 'all' : BRANCH_A,
          active: true,
          sessionVersion: 1,
        },
        password: `Pass_${role}_1`,
        pin: '482913',
      });
    }
    firestore.seedDoc('fabrics', 'fab_1', {
      id: 'fab_1',
      name: 'Silk Royal',
      code: 'SR-01',
      costPrice: 500,
      retailPrice: 1200,
      wholesalePrice: 900,
      taxRate: 0,
      stockByLocation: { [BRANCH_A]: 50, [BRANCH_B]: 10 },
    });
    firestore.seedDoc('stockBalances', `fab_1__base__wh_${BRANCH_A}_showroom`, {
      id: `fab_1__base__wh_${BRANCH_A}_showroom`,
      fabricId: 'fab_1',
      variantId: 'base',
      locationId: BRANCH_A,
      warehouseLocationId: `wh_${BRANCH_A}_showroom`,
      onHandQty: 50,
      reservedQty: 0,
      inTransitQty: 0,
      avgUnitCost: 500,
      totalValuation: 25000,
    });
    firestore.seedDoc('stockBalances', `fab_1__base__wh_${BRANCH_A}_back_store`, {
      id: `fab_1__base__wh_${BRANCH_A}_back_store`,
      fabricId: 'fab_1',
      variantId: 'base',
      locationId: BRANCH_A,
      warehouseLocationId: `wh_${BRANCH_A}_back_store`,
      onHandQty: 20,
      reservedQty: 0,
      inTransitQty: 0,
      avgUnitCost: 500,
      totalValuation: 10000,
    });
    firestore.seedDoc('stockBalances', `fab_1__base__wh_${BRANCH_B}_showroom`, {
      id: `fab_1__base__wh_${BRANCH_B}_showroom`,
      fabricId: 'fab_1',
      variantId: 'base',
      locationId: BRANCH_B,
      warehouseLocationId: `wh_${BRANCH_B}_showroom`,
      onHandQty: 10,
      reservedQty: 0,
      inTransitQty: 0,
      avgUnitCost: 500,
      totalValuation: 5000,
    });
    firestore.seedDoc('warehouseLocations', `wh_${BRANCH_A}_showroom`, {
      id: `wh_${BRANCH_A}_showroom`,
      branchId: BRANCH_A,
      locationId: BRANCH_A,
      name: 'Main Showroom',
      type: 'showroom',
    });
    firestore.seedDoc('warehouseLocations', `wh_${BRANCH_A}_back_store`, {
      id: `wh_${BRANCH_A}_back_store`,
      branchId: BRANCH_A,
      locationId: BRANCH_A,
      name: 'Main Back Store',
      type: 'back_store',
    });
    firestore.seedDoc('warehouseLocations', `wh_${BRANCH_B}_showroom`, {
      id: `wh_${BRANCH_B}_showroom`,
      branchId: BRANCH_B,
      locationId: BRANCH_B,
      name: 'Branch B Showroom',
      type: 'showroom',
    });
    firestore.seedDoc('suppliers', 'sup_1', {
      id: 'sup_1',
      name: 'Alpha Textiles',
      locationId: BRANCH_A,
      totalPurchases: 0,
      paidAmount: 0,
      outstandingPayable: 0,
      status: 'active',
    });
    firestore.seedDoc('customers', 'cust_1', {
      id: 'cust_1',
      name: 'Loyal Buyer',
      phone: '0771234567',
      locationId: BRANCH_A,
      outstandingBalance: 1000,
      creditLimit: 5000,
      isBlocked: false,
      status: 'active',
    });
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
    createConnection: mysql?.createConnection,
    firestoreAdmin: firestore
      ? { db: firestore.db, auth: firestore.adminAuth }
      : undefined,
  });

  const server = http.createServer(app);
  activeServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Port bind failed');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function postJson(urlPath: string, body: any, role: UserRole = 'super_admin', branchId?: string) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenFor(role, branchId)}`,
      },
      body: JSON.stringify(body),
    });
    let data: any = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { status: res.status, data };
  }

  return { mysql, firestore, postJson };
}

describe('SEC V18 — State-Machine & Business Status Tampering Red-Team', () => {
  describe.each(['mysql', 'firestore'] as const)('Provider: %s', (provider) => {
    it('enforces cheque state machine, fails closed on unknown DB state, rejects non-string/invalid targets, and supports cancelled parity', async () => {
      const h = await createParityHarness(provider);
      const seedCheque = (id: string, status: string, locationId = BRANCH_A, amount = 1500) => {
        const doc = {
          id,
          chequeNumber: `CHQ-${id}`,
          type: 'received',
          status,
          amount,
          locationId,
          partyId: 'cust_1',
          partyName: 'Loyal Buyer',
        };
        if (h.mysql) h.mysql.seedTable('cheques', [doc]);
        if (h.firestore) h.firestore.seedDoc('cheques', id, doc);
      };
      const getCheque = (id: string) =>
        h.mysql ? h.mysql.getRows('cheques').find((r) => r.id === id) : h.firestore!.getDoc('cheques', id);
      const countJe = () =>
        h.mysql ? h.mysql.getRows('journal_entries').length : h.firestore!.getDocs('journalEntries').length;

      seedCheque('c_cleared', 'cleared');
      seedCheque('c_bounced', 'bounced');
      seedCheque('c_deposited', 'deposited');
      seedCheque('c_unknown', 'corrupted_mystery_state');
      seedCheque('c_pending_cancel', 'pending');
      seedCheque('c_branch_b', 'pending', BRANCH_B);
      seedCheque('c_race', 'pending', BRANCH_A, 2000);

      // Illegal reverse transitions from finalized states
      for (const target of ['pending', 'deposited', 'bounced', 'cancelled']) {
        const r = await h.postJson('/api/erp/cheques/status', { cheque: { id: 'c_cleared' }, newStatus: target }, 'accountant');
        expect(r.status).toBeGreaterThanOrEqual(400);
        expect(getCheque('c_cleared')?.status).toBe('cleared');
      }
      const bounceToClear = await h.postJson('/api/erp/cheques/status', { cheque: { id: 'c_bounced' }, newStatus: 'cleared' }, 'accountant');
      expect(bounceToClear.status).toBeGreaterThanOrEqual(400);
      expect(getCheque('c_bounced')?.status).toBe('bounced');

      // Deposited cannot revert to pending or cancelled
      const depToPend = await h.postJson('/api/erp/cheques/status', { cheque: { id: 'c_deposited' }, newStatus: 'pending' }, 'accountant');
      expect(depToPend.status).toBeGreaterThanOrEqual(400);
      const depToCancel = await h.postJson('/api/erp/cheques/status', { cheque: { id: 'c_deposited' }, newStatus: 'cancelled' }, 'accountant');
      expect(depToCancel.status).toBe(409);
      expect(getCheque('c_deposited')?.status).toBe('deposited');

      // Unknown corrupted DB state MUST fail closed (never bypass transition table)
      const unk = await h.postJson('/api/erp/cheques/status', { cheque: { id: 'c_unknown' }, newStatus: 'cleared' }, 'accountant');
      expect(unk.status).toBe(409);
      expect(getCheque('c_unknown')?.status).toBe('corrupted_mystery_state');

      // Malformed / non-string / arbitrary newStatus payloads
      for (const badStatus of ['', null, 123, { status: 'cleared' }, 'approved', 'paid', 'voided']) {
        const r = await h.postJson('/api/erp/cheques/status', { cheque: { id: 'c_pending_cancel' }, newStatus: badStatus }, 'accountant');
        expect(r.status).toBeGreaterThanOrEqual(400);
      }

      // Cross-branch denial leaves DB unchanged
      const xBranch = await h.postJson('/api/erp/cheques/status', { cheque: { id: 'c_branch_b' }, newStatus: 'cleared' }, 'store_manager', BRANCH_A);
      expect(xBranch.status).toBe(403);
      expect(getCheque('c_branch_b')?.status).toBe('pending');

      // Pending -> cancelled parity works on BOTH MySQL and Firestore with 0 GL entries
      const jeBeforeCancel = countJe();
      const cancelOk = await h.postJson('/api/erp/cheques/status', { cheque: { id: 'c_pending_cancel' }, newStatus: 'cancelled' }, 'accountant');
      expect(cancelOk.status).toBe(200);
      expect(getCheque('c_pending_cancel')?.status).toBe('cancelled');
      expect(countJe()).toBe(jeBeforeCancel);

      // Concurrent clear vs bounce race: exactly ONE succeeds and exactly ONE GL entry is created
      const jeBeforeRace = countJe();
      const [raceClear, raceBounce] = await Promise.all([
        h.postJson('/api/erp/cheques/status', { cheque: { id: 'c_race' }, newStatus: 'cleared', idempotencyKey: 'race_clear' }, 'accountant'),
        h.postJson('/api/erp/cheques/status', { cheque: { id: 'c_race' }, newStatus: 'bounced', idempotencyKey: 'race_bounce' }, 'accountant'),
      ]);
      const statuses = [raceClear.status, raceBounce.status].sort();
      expect(statuses[0]).toBe(200);
      expect(statuses[1]).toBeGreaterThanOrEqual(400);
      expect(['cleared', 'bounced']).toContain(getCheque('c_race')?.status);
      expect(countJe()).toBe(jeBeforeRace + 1);
    });

    it('ignores client-supplied GRN status, supplier invoice status/paidAmount, and mass-assigned fields', async () => {
      const h = await createParityHarness(provider);
      const po = {
        id: 'po_1',
        poNumber: 'PO-001',
        supplierId: 'sup_1',
        supplierName: 'Alpha Textiles',
        locationId: BRANCH_A,
        status: 'sent',
        items: [{ id: 'poi_1', fabricId: 'fab_1', fabricName: 'Silk Royal', orderedMeters: 10, receivedMeters: 0, unitCostRate: 500 }],
      };
      if (h.mysql) h.mysql.seedTable('inward_purchase_orders', [{ ...po, items: JSON.stringify(po.items) }]);
      if (h.firestore) h.firestore.seedDoc('inwardPurchaseOrders', 'po_1', po);

      // Attack: supply status='cancelled' on GRN
      const grnRes = await h.postJson('/api/erp/purchasing/grn', {
        grn: {
          id: 'grn_1',
          grnNumber: 'GRN-001',
          purchaseOrderId: 'po_1',
          supplierId: 'sup_1',
          supplierName: 'Alpha Textiles',
          locationId: BRANCH_A,
          date: '2026-12-20',
          status: 'cancelled',
          items: [{ poItemId: 'poi_1', fabricId: 'fab_1', fabricName: 'Silk Royal', acceptedMeters: 10, unitCostRate: 500 }],
        },
        idempotencyKey: 'idem_grn_1',
      }, 'inventory_manager');
      expect(grnRes.status).toBe(200);
      const savedGrn = h.mysql
        ? h.mysql.getRows('goods_received_notes').find((r) => r.id === 'grn_1')
        : h.firestore!.getDoc('goodsReceivedNotes', 'grn_1');
      expect(savedGrn?.status).toBe(provider === 'mysql' ? 'completed' : 'verified_stocked');

      // Attack: second GRN against now fully_received PO is blocked
      const grn2 = await h.postJson('/api/erp/purchasing/grn', {
        grn: {
          id: 'grn_2',
          grnNumber: 'GRN-002',
          purchaseOrderId: 'po_1',
          supplierId: 'sup_1',
          supplierName: 'Alpha Textiles',
          locationId: BRANCH_A,
          date: '2026-12-20',
          items: [{ poItemId: 'poi_1', fabricId: 'fab_1', fabricName: 'Silk Royal', acceptedMeters: 1, unitCostRate: 500 }],
        },
        idempotencyKey: 'idem_grn_2',
      }, 'inventory_manager');
      expect(grn2.status).toBe(409);

      // Attack: supplier invoice attempts status='paid', paidAmount=5000, role='super_admin', approvedById='hacker'
      const invRes = await h.postJson('/api/erp/purchasing/invoice', {
        invoice: {
          id: 'sinv_1',
          invoiceNumber: 'SINV-001',
          supplierBillNumber: 'BILL-001',
          supplierId: 'sup_1',
          supplierName: 'Alpha Textiles',
          locationId: BRANCH_A,
          purchaseOrderId: 'po_1',
          grnId: 'grn_1',
          invoiceDate: '2026-12-20',
          dueDate: '2027-01-20',
          status: 'paid',
          paidAmount: 5000,
          balanceDue: 0,
          role: 'super_admin',
          approvedById: 'attacker_id',
          lines: [{ id: 'il_1', fabricId: 'fab_1', fabricName: 'Silk Royal', billedQty: 10, billedUnitCost: 500, taxPercent: 0, taxAmount: 0, lineTotal: 5000 }],
        },
        idempotencyKey: 'idem_sinv_1',
      }, 'accountant');
      expect(invRes.status, JSON.stringify(invRes.data)).toBe(200);
      const savedInv = invRes.data?.invoice || invRes.data?.data?.invoice;
      expect(savedInv.status).toBe('posted');
      expect(Number(savedInv.paidAmount)).toBe(0);
      expect(Number(savedInv.balanceDue)).toBe(5000);
      expect(savedInv.role).toBeUndefined();
      expect(savedInv.approvedById).toBeUndefined();
    });

    it('blocks transfer receipt before dispatch, strips mass-assigned STN fields, and handles concurrent receive race', async () => {
      const h = await createParityHarness(provider);
      const pendingStn = {
        id: 'stn_pending',
        stnNumber: 'STN-P',
        fromLocationId: BRANCH_A,
        sourceLocationId: BRANCH_A,
        toLocationId: BRANCH_B,
        destinationLocationId: BRANCH_B,
        status: 'pending',
        inTransitDispatched: false,
        items: [{ fabricId: 'fab_1', fabricName: 'Silk Royal', metersToTransfer: 5, unitCostPrice: 500 }],
      };
      if (h.mysql) {
        h.mysql.seedTable('stock_transfer_notes', [{
          ...pendingStn,
          inTransitDispatched: 0,
          items: JSON.stringify(pendingStn.items),
        }]);
      }
      if (h.firestore) {
        h.firestore.seedDoc('stockTransferNotes', 'stn_pending', pendingStn);
      }

      // Cannot receive pending undispatched transfer
      const recvEarly = await h.postJson('/api/erp/transfers/receive', {
        stn: pendingStn,
        idempotencyKey: 'tr_recv_early',
      }, 'super_admin');
      expect(recvEarly.status).toBe(409);

      // Spoofed origin branch MUST be rejected (403)
      const spoofOrigin = await h.postJson('/api/erp/transfers/dispatch', {
        stn: {
          ...pendingStn,
          fromLocationId: BRANCH_B,
          sourceLocationId: BRANCH_B,
        },
        idempotencyKey: 'tr_disp_spoof',
      }, 'super_admin');
      expect(spoofOrigin.status, JSON.stringify(spoofOrigin.data)).toBe(403);

      // Legitimate origin with mass-assigned spoofed status/role fields (ignored by server)
      const disp = await h.postJson('/api/erp/transfers/dispatch', {
        stn: {
          ...pendingStn,
          status: 'confirmed_received',
          role: 'super_admin',
        },
        idempotencyKey: 'tr_disp_1',
      }, 'super_admin');
      expect(disp.status, JSON.stringify(disp.data)).toBe(200);

      // Concurrent double receive: exactly ONE succeeds
      const [r1, r2] = await Promise.all([
        h.postJson('/api/erp/transfers/receive', { stn: { ...pendingStn, spoofed: 'bad' }, idempotencyKey: 'tr_recv_r1' }, 'super_admin'),
        h.postJson('/api/erp/transfers/receive', { stn: { ...pendingStn, spoofed: 'bad' }, idempotencyKey: 'tr_recv_r2' }, 'super_admin'),
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses[0]).toBe(200);
      expect(statuses[1]).toBeGreaterThanOrEqual(400);

      const savedStn = h.mysql
        ? h.mysql.getRows('stock_transfer_notes').find((r) => r.id === 'stn_pending')
        : h.firestore!.getDoc('stockTransferNotes', 'stn_pending');
      expect(savedStn?.status).toBe('confirmed_received');
      expect((savedStn as any)?.spoofed).toBeUndefined();
    });

    it('blocks voiding a sale marked fully_returned or full_return and strips status/block mass assignment on customers/suppliers', async () => {
      const h = await createParityHarness(provider);
      const sale = {
        id: 'sale_ret',
        invoiceNumber: 'INV-RET-1',
        locationId: BRANCH_A,
        status: 'COMPLETED',
        paymentStatus: 'PAID',
        returnStatus: 'fully_returned',
        grandTotal: 1200,
        items: JSON.stringify([{ fabricId: 'fab_1', quantity: 1, unitPrice: 1200, lineTotal: 1200 }]),
        payments: JSON.stringify([{ method: 'cash', amount: 1200 }]),
      };
      if (h.mysql) h.mysql.seedTable('sales', [sale]);
      if (h.firestore) {
        h.firestore.seedDoc('sales', 'sale_ret', {
          ...sale,
          items: [{ fabricId: 'fab_1', quantity: 1, unitPrice: 1200, lineTotal: 1200 }],
          payments: [{ method: 'cash', amount: 1200 }],
        });
      }

      const voidRes = await h.postJson('/api/erp/sales/void', {
        saleId: 'sale_ret',
        locationId: BRANCH_A,
        reason: 'Red-team void after fully_returned',
        idempotencyKey: 'void_ret_1',
      }, 'store_manager');
      expect(voidRes.status, JSON.stringify(voidRes.data)).toBe(409);

      // Cashier attempts to unblock customer, raise creditLimit, inject role & status
      const custRes = await h.postJson('/api/erp/customers/save', {
        customer: {
          id: 'cust_1',
          name: 'Loyal Buyer Updated',
          locationId: BRANCH_A,
          isBlocked: true,
          status: 'blocked',
          creditApproved: true,
          creditLimit: 999999,
          outstandingBalance: 0,
          role: 'super_admin',
          approvedById: 'attacker',
        },
      }, 'cashier');
      expect(custRes.status).toBe(200);
      const cust = h.mysql
        ? h.mysql.getRows('customers').find((r) => r.id === 'cust_1')
        : h.firestore!.getDoc('customers', 'cust_1');
      expect(Number(cust?.outstandingBalance)).toBe(1000);
      expect(Number(cust?.creditLimit)).toBe(5000);
      expect(cust?.status).toBe('active');
      expect(Boolean(cust?.isBlocked)).toBe(false);
      expect((cust as any)?.role).toBeUndefined();
      expect((cust as any)?.approvedById).toBeUndefined();

      // Invalid supplier status rejected
      const supBad = await h.postJson('/api/erp/suppliers/save', {
        supplier: {
          id: 'sup_1',
          name: 'Alpha Textiles',
          locationId: BRANCH_A,
          status: 'super_approved_magic',
        },
      }, 'store_manager');
      expect(supBad.status).toBe(400);
    });
  });

  it('blocks operational/commit state-machine bypasses on fiscalPeriods, cheques, POs, transfers, and GRNs', async () => {
    const h = await createParityHarness('firestore');
    const fs = h.firestore!;

    fs.seedDoc('fiscalPeriods', '2026-11', { id: '2026-11', status: 'closed', name: 'Nov 2026' });
    fs.seedDoc('fiscalPeriods', '2026-12', { id: '2026-12', status: 'open', name: 'Dec 2026' });
    fs.seedDoc('cheques', 'chq_op', { id: 'chq_op', chequeNumber: 'C1', status: 'pending', amount: 1000, locationId: BRANCH_A, type: 'received' });
    fs.seedDoc('inwardPurchaseOrders', 'po_op', { id: 'po_op', poNumber: 'PO1', status: 'sent', locationId: BRANCH_A, items: [] });
    fs.seedDoc('stockTransferNotes', 'stn_op', { id: 'stn_op', stnNumber: 'STN1', status: 'pending', fromLocationId: BRANCH_A, toLocationId: BRANCH_B, items: [] });
    fs.seedDoc('goodsReceivedNotes', 'grn_op', { id: 'grn_op', grnNumber: 'GRN1', status: 'completed', locationId: BRANCH_A, items: [] });

    // Reopen closed fiscal period blocked
    const reopen = await h.postJson('/api/erp/operational/commit', {
      operations: [{ op: 'set', collection: 'fiscalPeriods', docId: '2026-11', data: { status: 'open' }, merge: true }],
    }, 'super_admin');
    expect(reopen.status).toBeGreaterThanOrEqual(400);
    expect(fs.getDoc('fiscalPeriods', '2026-11')?.status).toBe('closed');

    // Close open fiscal period via operational/commit blocked
    const closeViaOp = await h.postJson('/api/erp/operational/commit', {
      operations: [{ op: 'set', collection: 'fiscalPeriods', docId: '2026-12', data: { status: 'closed' }, merge: true }],
    }, 'accountant');
    expect(closeViaOp.status).toBeGreaterThanOrEqual(400);
    expect(fs.getDoc('fiscalPeriods', '2026-12')?.status).toBe('open');

    // Mutate cheque status directly blocked
    const chqOp = await h.postJson('/api/erp/operational/commit', {
      operations: [{ op: 'set', collection: 'cheques', docId: 'chq_op', data: { status: 'cleared' }, merge: true }],
    }, 'accountant');
    expect(chqOp.status).toBeGreaterThanOrEqual(400);
    expect(fs.getDoc('cheques', 'chq_op')?.status).toBe('pending');

    // Jump PO status to fully_received blocked
    const poOp = await h.postJson('/api/erp/operational/commit', {
      operations: [{ op: 'set', collection: 'inwardPurchaseOrders', docId: 'po_op', data: { status: 'fully_received' }, merge: true }],
    }, 'super_admin');
    expect(poOp.status).toBeGreaterThanOrEqual(400);
    expect(fs.getDoc('inwardPurchaseOrders', 'po_op')?.status).toBe('sent');

    // Jump pending STN status to confirmed_received blocked
    const stnOp = await h.postJson('/api/erp/operational/commit', {
      operations: [{ op: 'set', collection: 'stockTransferNotes', docId: 'stn_op', data: { status: 'confirmed_received' }, merge: true }],
    }, 'super_admin');
    expect(stnOp.status).toBeGreaterThanOrEqual(400);
    expect(fs.getDoc('stockTransferNotes', 'stn_op')?.status).toBe('pending');

    // Alter GRN status blocked
    const grnOp = await h.postJson('/api/erp/operational/commit', {
      operations: [{ op: 'set', collection: 'goodsReceivedNotes', docId: 'grn_op', data: { status: 'cancelled' }, merge: true }],
    }, 'super_admin');
    expect(grnOp.status).toBeGreaterThanOrEqual(400);
    expect(fs.getDoc('goodsReceivedNotes', 'grn_op')?.status).toBe('completed');
  });

  it('enforces mysqlSecurityPolicy on fiscal_periods and tailoring_orders state transitions', () => {
    const adminAuth = { authenticated: true, role: 'super_admin' as UserRole, branchId: 'all', staffId: 'u1' };
    const staffAuth = { authenticated: true, role: 'staff' as UserRole, branchId: BRANCH_A, staffId: 'u2' };

    // Fiscal period reopen/close blocked via generic CRUD
    expect(authorizeMySqlOperation({
      auth: adminAuth,
      table: 'fiscal_periods',
      operation: 'UPDATE',
      data: { id: '2026-11', status: 'open' },
      existingData: { id: '2026-11', status: 'closed' },
    }).allowed).toBe(false);

    expect(authorizeMySqlOperation({
      auth: adminAuth,
      table: 'fiscal_periods',
      operation: 'UPDATE',
      data: { id: '2026-12', status: 'closed' },
      existingData: { id: '2026-12', status: 'open' },
    }).allowed).toBe(false);

    // Tailoring order arbitrary status blocked
    expect(authorizeMySqlOperation({
      auth: adminAuth,
      table: 'tailoring_orders',
      operation: 'UPDATE',
      data: { id: 'to_1', status: 'hacked_state' },
      existingData: { id: 'to_1', status: 'pending', locationId: BRANCH_A },
    }).allowed).toBe(false);

    // Tailoring order staff cannot jump to completed
    expect(authorizeMySqlOperation({
      auth: staffAuth,
      table: 'tailoring_orders',
      operation: 'UPDATE',
      data: { id: 'to_1', status: 'completed' },
      existingData: { id: 'to_1', status: 'pending', locationId: BRANCH_A },
    }).allowed).toBe(false);

    // Finalized tailoring order cannot transition back to pending
    expect(authorizeMySqlOperation({
      auth: adminAuth,
      table: 'tailoring_orders',
      operation: 'UPDATE',
      data: { id: 'to_1', status: 'pending' },
      existingData: { id: 'to_1', status: 'completed', locationId: BRANCH_A },
    }).allowed).toBe(false);
  });

  it('rejects returns on fully_returned sales and GRN on fully_received POs at validator layer', () => {
    expect(() =>
      validateAndBuildAuthoritativeReturn({
        rawReturn: { id: 'ret_x', locationId: BRANCH_A, returnedItems: [{ fabricId: 'fab_1', metersReturned: 1 }] },
        origSale: { id: 'sale_x', locationId: BRANCH_A, returnStatus: 'fully_returned', items: [] },
        priorReturns: [],
        actorId: 'usr_1',
        actorName: 'Tester',
      })
    ).toThrow(/SALE_ALREADY_FULLY_RETURNED|already been fully returned/i);

    expect(() =>
      validateGrnAgainstAuthoritativePo({
        grn: { id: 'g_x', supplierId: 'sup_1', locationId: BRANCH_A, items: [] },
        po: { id: 'p_x', poNumber: 'PO-X', supplierId: 'sup_1', locationId: BRANCH_A, status: 'fully_received', items: [] },
      })
    ).toThrow(/already fully received/i);
  });

  it('surfaces server errors on password/credential updates instead of faking success', () => {
    const appCtx = fs.readFileSync(path.resolve('src/context/AppContext.tsx'), 'utf8');
    const accessTab = fs.readFileSync(path.resolve('src/components/settings/AccessControlTab.tsx'), 'utf8');
    expect(appCtx).toContain('if (!res.success) {\n      return { success: false, error: res.error ||');
    expect(accessTab).toContain('if (!result.success) {\n      setPasswordModalError(');
  });
});
