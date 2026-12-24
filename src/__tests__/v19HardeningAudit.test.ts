import http from 'http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { issueSessionTokenForUser } from '../server/erpAuth';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import {
  computeManagementIntelligence,
  resolveIntelligencePermissions,
  type IntelligenceDatasetInput,
} from '../server/managementIntelligenceEngine';
import type { UserRole } from '../types';

const SIGNING_SECRET = 'v19_hardening_audit_secret_32_bytes_min!';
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
      name: `Audit ${role}`,
      role,
      assignedLocationId: branchId,
      sessionVersion,
    },
    SIGNING_SECRET
  );
}

async function createV19Harness() {
  const cluster = new AcidFirestoreCluster();
  const fsDb = cluster.db;

  for (const role of ALL_11_ROLES) {
    await upsertFirestoreStaffWithCredentials({
      db: fsDb,
      staffUser: {
        id: `usr_${role}`,
        username: role,
        name: `Audit ${role}`,
        role,
        assignedLocationId: defaultBranchForRole(role),
        active: true,
        sessionVersion: 1,
      },
      password: `Pass_${role}_1`,
      pin: '482913',
    });
  }

  cluster.seedDoc('locations', BRANCH_A, { id: BRANCH_A, name: 'Main Branch' });
  cluster.seedDoc('locations', BRANCH_B, { id: BRANCH_B, name: 'Second Branch' });
  cluster.seedDoc('fabrics', 'fab_a', {
    id: 'fab_a',
    name: 'Aviana Maxi',
    code: 'AV-01',
    category: 'Dresses',
    brand: 'Haniffas',
    costPrice: 1000,
    retailPrice: 2500,
    wholesalePrice: 1800,
    stockByLocation: { [BRANCH_A]: 50, [BRANCH_B]: 20 },
    addedDate: '2026-06-01',
    variants: [
      { id: 'v_blk_m', color: 'Black', colorHex: '#000000', size: 'M', sku: 'AV-BM', stockByLocation: { [BRANCH_A]: 25, [BRANCH_B]: 10 } },
      { id: 'v_red_l', color: 'Red', colorHex: '#b91c1c', size: 'L', sku: 'AV-RL', stockByLocation: { [BRANCH_A]: 25, [BRANCH_B]: 10 } },
    ],
  });

  const app = express();
  app.use(express.json({ limit: '5mb' }));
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

  const postJson = async (urlPath: string, body: Record<string, any>, token?: string) => {
    const resp = await fetch(`${baseUrl}${urlPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ ...body, config: { activeProvider: 'firestore' } }),
    });
    const data: any = await resp.json().catch(() => ({}));
    return { status: resp.status, data };
  };

  return { cluster, fsDb, postJson };
}

describe('V19 HARDENING & FINANCIAL ACCURACY RELEASE GATE', () => {
  it('1. Aggregation completeness: >5,500 sales + >2,600 returns + >1,500 JEs return exact totals (zero silent truncation)', async () => {
    const { cluster, postJson } = await createV19Harness();

    // Seed 5,500 sales across Retail, Wholesale, and Historical UNKNOWN
    let expectedRetailGross = 0;
    let expectedWholesaleGross = 0;
    let expectedUnknownGross = 0;
    let expectedCogs = 0;

    for (let i = 0; i < 5500; i++) {
      const ch = i % 3 === 0 ? 'RETAIL' : i % 3 === 1 ? 'WHOLESALE' : undefined;
      const amt = i % 3 === 0 ? 100 : i % 3 === 1 ? 200 : 150;
      const cogs = 50;
      if (ch === 'RETAIL') expectedRetailGross += amt;
      else if (ch === 'WHOLESALE') expectedWholesaleGross += amt;
      else expectedUnknownGross += amt;
      expectedCogs += cogs;

      cluster.seedDoc('sales', `sale_${String(i).padStart(5, '0')}`, {
        id: `sale_${String(i).padStart(5, '0')}`,
        invoiceNumber: `INV-${i}`,
        locationId: BRANCH_A,
        date: `2026-12-${String((i % 28) + 1).padStart(2, '0')} 10:00:00`,
        ...(ch ? { saleChannel: ch } : {}),
        subtotal: amt,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: amt,
        costOfGoodsSold: cogs,
        payments: { cash: amt },
        items: [{ fabricId: 'fab_a', quantity: 1, unitPrice: amt, unitCost: cogs, totalPrice: amt }],
      });
    }

    // Seed 2,600 returns linked by originalSaleId to Wholesale sales (10 each)
    let expectedReturns = 0;
    for (let r = 0; r < 2600; r++) {
      expectedReturns += 10;
      cluster.seedDoc('returns', `ret_${String(r).padStart(5, '0')}`, {
        id: `ret_${String(r).padStart(5, '0')}`,
        returnNumber: `RET-${r}`,
        originalSaleId: 'sale_00001', // WHOLESALE
        locationId: BRANCH_A,
        date: `2026-12-${String((r % 28) + 1).padStart(2, '0')} 12:00:00`,
        totalRefundValue: 10,
        taxReversedTotal: 0,
        returnedItems: [{ fabricId: 'fab_a', quantity: 0, unitPrice: 10, refundAmount: 10 }],
      });
    }

    // Seed 1,500 journal entries (exceeds old 40*30=1,200 chunk cap!)
    let expectedGlRev = 0;
    for (let j = 0; j < 1500; j++) {
      expectedGlRev += 100;
      const jeId = `je_${String(j).padStart(5, '0')}`;
      cluster.seedDoc('journalEntries', jeId, {
        id: jeId,
        postingDate: '2026-12-15',
        locationId: BRANCH_A,
        status: 'posted',
        saleChannel: 'RETAIL',
      });
      cluster.seedDoc('journalLines', `${jeId}_l1`, {
        id: `${jeId}_l1`,
        journalEntryId: jeId,
        accountCode: '4000',
        debit: 0,
        credit: 100,
      });
    }

    const adminTok = tokenFor('super_admin');
    const intel = await postJson(
      '/api/erp/analytics/intelligence',
      { fromDate: '2026-12-01', toDate: '2026-12-31', channel: 'ALL' },
      adminTok
    );

    expect(intel.status).toBe(200);
    expect(intel.data.success).toBe(true);
    expect(intel.data.meta.completeness.isComplete).toBe(true);
    expect(intel.data.meta.completeness.truncatedCollections).toEqual([]);
    expect(intel.data.meta.completeness.counts.sales).toBe(5500);
    expect(intel.data.meta.completeness.counts.returns).toBe(2600);
    expect(intel.data.meta.completeness.counts.journalEntries).toBe(1500);
    expect(intel.data.meta.completeness.counts.journalLines).toBe(1500);

    const expectedTotalGross = expectedRetailGross + expectedWholesaleGross + expectedUnknownGross;
    expect(intel.data.retailVsWholesale.retail.grossSales).toBe(expectedRetailGross);
    expect(intel.data.retailVsWholesale.wholesale.grossSales).toBe(expectedWholesaleGross);
    expect(intel.data.retailVsWholesale.unknown.grossSales).toBe(expectedUnknownGross);
    expect(intel.data.retailVsWholesale.total.grossSales).toBe(expectedTotalGross);
    expect(intel.data.retailVsWholesale.wholesale.returns).toBe(expectedReturns);
    expect(intel.data.retailVsWholesale.total.transactions).toBe(5500);
    expect(intel.data.retailVsWholesale.total.cogs).toBe(expectedCogs);
    expect(intel.data.reconciliation.allEqualsChannelSum).toBe(true);
    expect(intel.data.accountingOverview.revenue).toBe(expectedGlRev); // Proves JEs past #1,200 were NOT dropped!

    // Drill-down MUST also return all 5,500 sales summary (not capped at 1,000!)
    const ddSales = await postJson(
      '/api/erp/analytics/drilldown',
      { type: 'sales', fromDate: '2026-12-01', toDate: '2026-12-31', channel: 'ALL', limit: 10, offset: 0 },
      adminTok
    );
    expect(ddSales.status).toBe(200);
    expect(ddSales.data.isComplete).toBe(true);
    expect(ddSales.data.total).toBe(5500);
    expect(ddSales.data.summary.grossSales).toBe(expectedTotalGross);
    expect(ddSales.data.summary.cogs).toBe(expectedCogs);
    expect(ddSales.data.rows.length).toBe(10);

    // Returns drill-down MUST return all 2,600 inherited WHOLESALE returns
    const ddReturns = await postJson(
      '/api/erp/analytics/drilldown',
      { type: 'returns', fromDate: '2026-12-01', toDate: '2026-12-31', channel: 'WHOLESALE', limit: 5, offset: 0 },
      adminTok
    );
    expect(ddReturns.status).toBe(200);
    expect(ddReturns.data.total).toBe(2600);
    expect(ddReturns.data.summary.totalRefundExTax).toBe(expectedReturns);
  });

  it('2. Profit reconciliation: ex-tax returns, loyalty discounts, void exclusion, and GL match to 0.00', async () => {
    const { cluster, postJson } = await createV19Harness();

    // Retail sale: 2000 gross, 100 discount, 50 loyaltyDiscount, 185 tax => 2035 grandTotal; COGS 900
    cluster.seedDoc('sales', 's_r1', {
      id: 's_r1',
      invoiceNumber: 'INV-R1',
      locationId: BRANCH_A,
      date: '2026-12-10 10:00:00',
      saleChannel: 'RETAIL',
      subtotal: 2000,
      discountTotal: 100,
      loyaltyDiscount: 50,
      taxTotal: 185,
      grandTotal: 2035,
      costOfGoodsSold: 900,
      payments: { cash: 2035 },
      items: [{ fabricId: 'fab_a', quantity: 1, unitPrice: 2000, costAtSale: 900, totalPrice: 2000 }],
    });

    // Voided sale — MUST be excluded from both dashboard AND drill-down!
    cluster.seedDoc('sales', 's_void', {
      id: 's_void',
      invoiceNumber: 'INV-VOID',
      locationId: BRANCH_A,
      date: '2026-12-11 10:00:00',
      saleChannel: 'RETAIL',
      status: 'VOIDED',
      isVoided: true,
      subtotal: 9999,
      grandTotal: 9999,
      costOfGoodsSold: 5000,
      items: [{ fabricId: 'fab_a', quantity: 1, unitPrice: 9999, costAtSale: 5000 }],
    });

    // Tax-inclusive return linked ONLY by originalInvoiceNumber ('INV-R1'): 550 refund incl 50 tax => 500 ex-tax; restockedCostTotal 200
    cluster.seedDoc('returns', 'r_inv_link', {
      id: 'r_inv_link',
      returnNumber: 'RET-INV1',
      originalInvoiceNumber: 'INV-R1', // no originalSaleId!
      locationId: BRANCH_A,
      date: '2026-12-12 10:00:00',
      saleChannel: 'WHOLESALE', // forged value MUST be overridden by original sale's RETAIL!
      totalRefundValue: 550,
      taxReversedTotal: 50,
      restockedCostTotal: 200,
      returnedItems: [{ fabricId: 'fab_a', quantity: 1, unitPrice: 500, refundAmount: 500 }],
    });

    // Authoritative matching GL entries:
    // Sale: Cr 4000 2000, Dr 4020 150 (discount), Dr 5000 900 (COGS)
    // Return: Dr 4010 500 (ex-tax), Cr 5000 200 (restocked COGS)
    cluster.seedDoc('journalEntries', 'je_1', { id: 'je_1', postingDate: '2026-12-10', locationId: BRANCH_A, status: 'posted', saleChannel: 'RETAIL' });
    cluster.seedDoc('journalLines', 'jl_1', { id: 'jl_1', journalEntryId: 'je_1', accountCode: '4000', debit: 0, credit: 2000 });
    cluster.seedDoc('journalLines', 'jl_2', { id: 'jl_2', journalEntryId: 'je_1', accountCode: '4020', debit: 150, credit: 0 });
    cluster.seedDoc('journalLines', 'jl_3', { id: 'jl_3', journalEntryId: 'je_1', accountCode: '5000', debit: 900, credit: 0 });
    cluster.seedDoc('journalEntries', 'je_2', { id: 'je_2', postingDate: '2026-12-12', locationId: BRANCH_A, status: 'posted', saleChannel: 'RETAIL' });
    cluster.seedDoc('journalLines', 'jl_4', { id: 'jl_4', journalEntryId: 'je_2', accountCode: '4010', debit: 500, credit: 0 });
    cluster.seedDoc('journalLines', 'jl_5', { id: 'jl_5', journalEntryId: 'je_2', accountCode: '5000', debit: 0, credit: 200 });

    const adminTok = tokenFor('super_admin');
    const intel = await postJson(
      '/api/erp/analytics/intelligence',
      { fromDate: '2026-12-01', toDate: '2026-12-31', channel: 'ALL' },
      adminTok
    );

    // Expected: Gross 2000 - Disc 150 - ReturnExTax 500 = Net 1350; COGS 900 - 200 = 700; Gross Profit = 650
    expect(intel.data.retailVsWholesale.retail.grossSales).toBe(2000);
    expect(intel.data.retailVsWholesale.retail.discounts).toBe(150);
    expect(intel.data.retailVsWholesale.retail.returns).toBe(500);
    expect(intel.data.retailVsWholesale.retail.netSales).toBe(1350);
    expect(intel.data.retailVsWholesale.retail.cogs).toBe(700);
    expect(intel.data.retailVsWholesale.retail.grossProfit).toBe(650);
    expect(intel.data.retailVsWholesale.wholesale.returns).toBe(0); // forged channel ignored!
    expect(intel.data.reconciliation.glDeltaRevenue).toBe(0);
    expect(intel.data.reconciliation.glDeltaCogs).toBe(0);
    expect(intel.data.reconciliation.glDeltaGrossProfit).toBe(0);

    // Drill-down excludes voided sale
    const dd = await postJson(
      '/api/erp/analytics/drilldown',
      { type: 'sales', fromDate: '2026-12-01', toDate: '2026-12-31', channel: 'RETAIL' },
      adminTok
    );
    expect(dd.data.total).toBe(1);
    expect(dd.data.rows[0].id).toBe('s_r1');
    expect(dd.data.summary.grossSales).toBe(2000);
    expect(dd.data.summary.discounts).toBe(150);
  });

  it('3. Channel tampering red team: blocks changing saleChannel on sales & returns via /operational/commit and invalid filters', async () => {
    const { cluster, postJson } = await createV19Harness();
    cluster.seedDoc('sales', 's_lock', {
      id: 's_lock',
      locationId: BRANCH_A,
      saleChannel: 'RETAIL',
      grandTotal: 1000,
      status: 'completed',
    });
    cluster.seedDoc('returns', 'r_lock', {
      id: 'r_lock',
      locationId: BRANCH_A,
      saleChannel: 'RETAIL',
      totalRefundValue: 500,
    });

    const mgrTok = tokenFor('store_manager', BRANCH_A);

    const tamperSale = await postJson(
      '/api/erp/operational/commit',
      {
        operations: [
          { op: 'set', collection: 'sales', docId: 's_lock', merge: true, data: { saleChannel: 'WHOLESALE' } },
        ],
      },
      mgrTok
    );
    expect(tamperSale.status).toBeGreaterThanOrEqual(400);
    expect(tamperSale.data.success).toBe(false);

    const tamperRet = await postJson(
      '/api/erp/operational/commit',
      {
        operations: [
          { op: 'set', collection: 'returns', docId: 'r_lock', merge: true, data: { saleChannel: 'WHOLESALE' } },
        ],
      },
      mgrTok
    );
    expect(tamperRet.status).toBeGreaterThanOrEqual(400);
    expect(tamperRet.data.success).toBe(false);

    const badChannelQuery = await postJson(
      '/api/erp/analytics/intelligence',
      { fromDate: '2026-12-01', toDate: '2026-12-31', channel: 'DROP_TABLE' },
      mgrTok
    );
    expect(badChannelQuery.status).toBe(400);
    expect(badChannelQuery.data.code).toBe('INVALID_ANALYTICS_CHANNEL');
  });

  it('4. All 11 roles RBAC matrix + branch isolation on /intelligence and /drilldown', async () => {
    const { cluster, postJson } = await createV19Harness();
    cluster.seedDoc('sales', 's_b1', {
      id: 's_b1',
      invoiceNumber: 'INV-B1',
      locationId: BRANCH_A,
      date: '2026-12-10 10:00:00',
      saleChannel: 'RETAIL',
      subtotal: 1000,
      grandTotal: 1000,
      costOfGoodsSold: 400,
      items: [{ fabricId: 'fab_a', quantity: 1, unitPrice: 1000, costAtSale: 400 }],
    });
    cluster.seedDoc('sales', 's_b2', {
      id: 's_b2',
      invoiceNumber: 'INV-B2',
      locationId: BRANCH_B,
      date: '2026-12-10 11:00:00',
      saleChannel: 'WHOLESALE',
      subtotal: 5000,
      grandTotal: 5000,
      costOfGoodsSold: 2500,
      items: [{ fabricId: 'fab_a', quantity: 2, unitPrice: 2500, costAtSale: 1250 }],
    });

    for (const role of ALL_11_ROLES) {
      const tok = tokenFor(role);
      const res = await postJson(
        '/api/erp/analytics/intelligence',
        { fromDate: '2026-12-01', toDate: '2026-12-31', channel: 'ALL' },
        tok
      );

      if (role === 'staff') {
        expect(res.status).toBe(403);
        continue;
      }

      expect(res.status).toBe(200);
      const perms = resolveIntelligencePermissions(role);

      if (!perms.canViewProfitAndCost) {
        expect(res.data.profitIntelligence).toBeNull();
        expect(res.data.kpis.find((k: any) => k.key === 'grossProfit')?.restricted).toBe(true);
      } else {
        expect(res.data.profitIntelligence).not.toBeNull();
      }

      if (!perms.canViewTreasuryAndSuppliers) {
        const ddSup = await postJson(
          '/api/erp/analytics/drilldown',
          { type: 'suppliers', fromDate: '2026-12-01', toDate: '2026-12-31' },
          tok
        );
        expect(ddSup.status).toBe(403);
      }

      if (!perms.canViewAccounting) {
        const ddJe = await postJson(
          '/api/erp/analytics/drilldown',
          { type: 'journal', fromDate: '2026-12-01', toDate: '2026-12-31' },
          tok
        );
        expect(ddJe.status).toBe(403);
      }

      // Cashier requesting Branch B explicitly MUST get 403 BRANCH_SCOPE_DENIED
      if (role === 'cashier') {
        const cross = await postJson(
          '/api/erp/analytics/intelligence',
          { fromDate: '2026-12-01', toDate: '2026-12-31', branchId: BRANCH_B, channel: 'ALL' },
          tok
        );
        expect(cross.status).toBe(403);
      }
    }
  });

  it('5. 10,000+ sales scale, rounding consistency, and stockAgeing d90plus key', () => {
    const sales = Array.from({ length: 10500 }, (_, i) => ({
      id: `s10k_${i}`,
      invoiceNumber: `INV-10K-${i}`,
      locationId: i % 2 === 0 ? BRANCH_A : BRANCH_B,
      date: `2026-12-${String((i % 28) + 1).padStart(2, '0')} 10:00:00`,
      saleChannel: i % 5 === 0 ? undefined : i % 2 === 0 ? 'RETAIL' : 'WHOLESALE',
      subtotal: 19.99,
      discountTotal: 1.11,
      taxTotal: 0,
      grandTotal: 18.88,
      costOfGoodsSold: 9.33,
      payments: { cash: 18.88 },
      items: [{ fabricId: 'fab_old', quantity: 1, unitPrice: 19.99, costAtSale: 9.33, totalPrice: 19.99 }],
    }));

    const dataset: IntelligenceDatasetInput = {
      locations: [{ id: BRANCH_A, name: 'Main' }, { id: BRANCH_B, name: 'Second' }],
      fabrics: [
        {
          id: 'fab_old',
          name: 'Aged Stock Item',
          code: 'OLD-1',
          category: 'Cotton',
          costPrice: 100,
          retailPrice: 200,
          stockByLocation: { [BRANCH_A]: 5 },
          addedDate: '2026-01-01', // > 90 days ago
        },
        {
          id: 'fab_unsold_old',
          name: 'Dead Fabric',
          code: 'DEAD-1',
          category: 'Silk',
          costPrice: 250,
          retailPrice: 500,
          stockByLocation: { [BRANCH_A]: 4 },
          addedDate: '2026-01-01',
        },
      ],
      sales,
      returns: [],
    };

    const res = computeManagementIntelligence({
      dataset,
      filters: { fromDate: '2026-12-01', toDate: '2026-12-31', branchId: '', channel: 'ALL' },
      role: 'super_admin',
      authorizedBranchId: '',
      nowIso: '2026-12-24T00:00:00.000Z',
    });

    expect(res.meta.completeness.isComplete).toBe(true);
    expect(res.retailVsWholesale.total.transactions).toBe(10500);
    expect(res.reconciliation.allEqualsChannelSum).toBe(true);
    expect(res.inventoryIntelligence.ageing.d90plus).toBe(1000); // 4 * 250 = 1000 dead stock aged 90+ days
    expect(res.meta.historicalUnknownCount).toBe(2100); // 10500 / 5
    expect(res.meta.historicalUnknownSales).toBe(res.retailVsWholesale.unknown.grossSales);
  });
});
