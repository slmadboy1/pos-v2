import http from 'http';
import express from 'express';
import mysql from 'mysql2/promise';
import { afterEach, describe, expect, it } from 'vitest';
import { issueSessionTokenForUser, upsertMySqlStaffWithCredentials } from '../server/erpAuth';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { applyServerMysqlMigrations } from '../server/mysqlMigrations';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import {
  parseRealMysqlTestConfig,
  resetAndSeedRealMysqlTestDb,
} from '../test-utils/mysqlRealInnoDbSchema';
import {
  computeManagementIntelligence,
  type IntelligenceDatasetInput,
} from '../server/managementIntelligenceEngine';

const SIGNING_SECRET = 'v19_mysql_parity_cert_secret_32_bytes_min!';
const BRANCH_A = 'loc_main';
const BRANCH_B = 'loc_branch_2';
const FROM_DATE = '2026-12-01';
const TO_DATE = '2026-12-31';

const activeServers: http.Server[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
});

function makeAdminToken(branchId = 'all'): string {
  return issueSessionTokenForUser(
    {
      id: 'usr_super_admin',
      username: 'super_admin',
      name: 'Cert Super Admin',
      role: 'super_admin',
      assignedLocationId: branchId,
      sessionVersion: 1,
    },
    SIGNING_SECRET
  );
}

async function postJson(baseUrl: string, path: string, token: string, body: Record<string, any>) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  return { status: res.status, body: json };
}

function startHarness(opts: {
  provider: 'mysql' | 'firestore';
  fsCluster?: AcidFirestoreCluster;
  createMysqlConnection?: () => Promise<mysql.Connection>;
}): Promise<{ baseUrl: string }> {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req: any, _res: any, next: any) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: opts.provider }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (e: any) => String(e?.message || e),
    ...(opts.createMysqlConnection ? { createConnection: opts.createMysqlConnection } : {}),
    ...(opts.fsCluster
      ? { firestoreAdmin: { db: opts.fsCluster.db, auth: opts.fsCluster.adminAuth } }
      : {}),
  });
  const server = http.createServer(app);
  activeServers.push(server);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({ baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function assertExactParity(
  mysqlRes: any,
  fsRes: any,
  label: string,
  tolerance = 0.01
) {
  const check = (a: number | null | undefined, b: number | null | undefined, metric: string, tol = tolerance) => {
    const na = Number(a ?? 0);
    const nb = Number(b ?? 0);
    expect(Math.abs(na - nb), `[${label}] ${metric}: mysql=${na} vs firestore=${nb}`).toBeLessThanOrEqual(tol);
  };

  check(mysqlRes.retailVsWholesale.total.grossSales, fsRes.retailVsWholesale.total.grossSales, 'total.grossSales');
  check(mysqlRes.retailVsWholesale.total.netSales, fsRes.retailVsWholesale.total.netSales, 'total.netSales');
  check(mysqlRes.retailVsWholesale.total.discounts, fsRes.retailVsWholesale.total.discounts, 'total.discounts');
  check(mysqlRes.retailVsWholesale.total.returns, fsRes.retailVsWholesale.total.returns, 'total.returns');
  check(mysqlRes.retailVsWholesale.total.cogs, fsRes.retailVsWholesale.total.cogs, 'total.cogs');
  check(mysqlRes.retailVsWholesale.total.grossProfit, fsRes.retailVsWholesale.total.grossProfit, 'total.grossProfit');
  check(mysqlRes.retailVsWholesale.total.marginPercent, fsRes.retailVsWholesale.total.marginPercent, 'total.marginPercent');
  check(mysqlRes.retailVsWholesale.total.transactions, fsRes.retailVsWholesale.total.transactions, 'total.transactions', 0);

  for (const ch of ['retail', 'wholesale', 'unknown'] as const) {
    check(mysqlRes.retailVsWholesale[ch].grossSales, fsRes.retailVsWholesale[ch].grossSales, `${ch}.grossSales`);
    check(mysqlRes.retailVsWholesale[ch].netSales, fsRes.retailVsWholesale[ch].netSales, `${ch}.netSales`);
    check(mysqlRes.retailVsWholesale[ch].cogs, fsRes.retailVsWholesale[ch].cogs, `${ch}.cogs`);
    check(mysqlRes.retailVsWholesale[ch].grossProfit, fsRes.retailVsWholesale[ch].grossProfit, `${ch}.grossProfit`);
    check(mysqlRes.retailVsWholesale[ch].returns, fsRes.retailVsWholesale[ch].returns, `${ch}.returns`);
    check(mysqlRes.retailVsWholesale[ch].transactions, fsRes.retailVsWholesale[ch].transactions, `${ch}.transactions`, 0);
  }

  check(mysqlRes.inventoryIntelligence.totalValue, fsRes.inventoryIntelligence.totalValue, 'inventory.totalValue');
  check(mysqlRes.inventoryIntelligence.ageing.d90plus, fsRes.inventoryIntelligence.ageing.d90plus, 'inventory.ageing.d90plus');
  check(
    mysqlRes.customerIntelligence?.wholesale?.outstandingBalance,
    fsRes.customerIntelligence?.wholesale?.outstandingBalance,
    'customerIntelligence.wholesale.outstandingBalance'
  );
  check(mysqlRes.reconciliation.glDeltaRevenue, fsRes.reconciliation.glDeltaRevenue, 'reconciliation.glDeltaRevenue');
  check(mysqlRes.reconciliation.glDeltaCogs, fsRes.reconciliation.glDeltaCogs, 'reconciliation.glDeltaCogs');
  check(mysqlRes.reconciliation.glDeltaGrossProfit, fsRes.reconciliation.glDeltaGrossProfit, 'reconciliation.glDeltaGrossProfit');
  expect(mysqlRes.reconciliation.allEqualsChannelSum).toBe(true);
  expect(fsRes.reconciliation.allEqualsChannelSum).toBe(true);
  expect(mysqlRes.branchPerformance.length).toBe(fsRes.branchPerformance.length);
  for (const mb of mysqlRes.branchPerformance) {
    const fb = fsRes.branchPerformance.find((x: any) => x.branchId === mb.branchId);
    expect(fb).toBeTruthy();
    check(mb.netSales, fb.netSales, `branch[${mb.branchId}].netSales`);
    check(mb.grossProfit, fb.grossProfit, `branch[${mb.branchId}].grossProfit`);
  }
}

describe('V19 MYSQL PARITY & SERIALIZATION EDGE-CASE SUITE', () => {
  it('1. Identical logical dataset produces 0.00 parity across MySQL JSON/DECIMAL string rows vs native Firestore docs (incl. NULLs, malformed JSON, duplicate IDs, boundary dates, variants, GL)', () => {
    const baseLocations = [
      { id: BRANCH_A, name: 'Main Branch', code: 'MAIN' },
      { id: BRANCH_B, name: 'Second Branch', code: 'BR2' },
    ];
    const baseCustomers = [
      { id: 'c_ret', name: 'Retail Walkin', type: 'RETAIL', outstandingBalance: 0 },
      { id: 'c_ws', name: 'Wholesale Partner', type: 'WHOLESALE', outstandingBalance: 4500.5 },
    ];
    const baseCredits = [
      { customerId: 'c_ws', customerName: 'Wholesale Partner', creditLimit: 50000, outstandingBalance: 4500.5 },
    ];
    const baseFabrics = [
      {
        id: 'fab_dress',
        name: 'Aviana Maxi',
        code: 'AV-01',
        category: 'Dresses',
        brand: null,
        costPrice: 33.3333,
        retailPrice: 99.99,
        wholesalePrice: 70.01,
        stockByLocation: { [BRANCH_A]: 20, [BRANCH_B]: 10 },
        variants: [
          { id: 'v_blk_m', color: 'Black', colorHex: '#000000', size: 'M', sku: 'AV-BM', stockByLocation: { [BRANCH_A]: 12, [BRANCH_B]: 5 } },
          { id: 'v_red_xl', color: 'Red', colorHex: '#dc2626', size: 'XL', sku: 'AV-RX', stockByLocation: { [BRANCH_A]: 8, [BRANCH_B]: 5 } },
        ],
      },
      {
        id: 'fab_dead',
        name: 'Legacy Silk',
        code: 'OLD-99',
        category: 'Silk',
        brand: null,
        costPrice: 250.25,
        retailPrice: 500,
        stockByLocation: { [BRANCH_A]: 4 },
        addedDate: '2026-01-15',
        variants: [],
      },
    ];

    const salesLogical = [
      // Boundary IN: exact start of window (RETAIL)
      {
        id: 's_in_start',
        invoiceNumber: 'INV-START',
        locationId: BRANCH_A,
        customerId: 'c_ret',
        date: '2026-12-01T00:00:00.000Z',
        saleChannel: 'RETAIL',
        subtotal: 199.98,
        discountTotal: 10.0,
        taxTotal: 0,
        grandTotal: 189.98,
        costOfGoodsSold: 66.67,
        status: 'completed',
        items: [{ fabricId: 'fab_dress', selectedVariantId: 'v_blk_m', quantity: 2, unitPrice: 99.99, total: 199.98, costAtSale: 33.335 }],
        payments: { cash: 189.98 },
      },
      // Boundary IN: exact end of window (WHOLESALE)
      {
        id: 's_in_end',
        invoiceNumber: 'INV-END',
        locationId: BRANCH_B,
        customerId: 'c_ws',
        date: '2026-12-31T23:59:59.999Z',
        saleChannel: 'WHOLESALE',
        subtotal: 350.05,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 350.05,
        costOfGoodsSold: 166.67,
        status: 'completed',
        items: [{ fabricId: 'fab_dress', selectedVariantId: 'v_red_xl', quantity: 5, unitPrice: 70.01, total: 350.05, costAtSale: 33.334 }],
        payments: { creditHandExchange: 350.05 },
      },
      // Historical UNKNOWN (NULL saleChannel)
      {
        id: 's_unknown',
        invoiceNumber: 'INV-HIST',
        locationId: BRANCH_A,
        customerId: null,
        date: '2026-12-10T10:15:00.000Z',
        saleChannel: null,
        subtotal: 100,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 100,
        costOfGoodsSold: 40,
        status: 'completed',
        items: [{ fabricId: 'fab_dress', quantity: 1, unitPrice: 100, total: 100, costAtSale: 40 }],
        payments: { cash: 100 },
      },
      // Pre-window parent sale (OUT of window, used by return channel inheritance)
      {
        id: 's_pre_win',
        invoiceNumber: 'INV-PRE-001',
        locationId: BRANCH_A,
        customerId: 'c_ws',
        date: '2026-10-15T09:00:00.000Z',
        saleChannel: 'WHOLESALE',
        subtotal: 200,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 200,
        costOfGoodsSold: 80,
        status: 'completed',
        items: [{ fabricId: 'fab_dress', quantity: 2, unitPrice: 100, total: 200, costAtSale: 40 }],
        payments: { card: 200 },
      },
      // Boundary OUT: 1ms before start (should NOT appear in current totals)
      {
        id: 's_out_before',
        invoiceNumber: 'INV-OUT-B',
        locationId: BRANCH_A,
        date: '2026-11-30T23:59:59.999Z',
        saleChannel: 'RETAIL',
        subtotal: 50,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 50,
        costOfGoodsSold: 20,
        status: 'completed',
        items: [],
        payments: {},
      },
      // Boundary OUT: 1ms after end
      {
        id: 's_out_after',
        invoiceNumber: 'INV-OUT-A',
        locationId: BRANCH_A,
        date: '2027-01-01T00:00:00.000Z',
        saleChannel: 'RETAIL',
        subtotal: 999,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 999,
        costOfGoodsSold: 500,
        status: 'completed',
        items: [],
        payments: {},
      },
      // Voided sale (must be excluded)
      {
        id: 's_void',
        invoiceNumber: 'INV-VOID',
        locationId: BRANCH_A,
        date: '2026-12-12T12:00:00.000Z',
        saleChannel: 'RETAIL',
        subtotal: 888,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 888,
        costOfGoodsSold: 444,
        status: 'voided',
        items: [],
        payments: {},
      },
      // NULL date sale (must be excluded)
      {
        id: 's_null_date',
        invoiceNumber: 'INV-NULLDATE',
        locationId: BRANCH_A,
        date: null,
        saleChannel: 'RETAIL',
        subtotal: 777,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 777,
        costOfGoodsSold: 300,
        status: 'completed',
        items: [],
        payments: {},
      },
    ];

    const returnsLogical = [
      // Partial return on pre-window WHOLESALE sale with NULL ret.saleChannel -> MUST inherit WHOLESALE!
      {
        id: 'r_pre_ws',
        returnNumber: 'RET-1',
        originalSaleId: 's_pre_win',
        originalInvoiceNumber: 'INV-PRE-001',
        locationId: BRANCH_A,
        date: '2026-12-15T11:00:00.000Z',
        type: 'partial_return',
        saleChannel: null,
        totalRefundValue: 59.0,
        taxReversedTotal: 9.0, // ex-tax refund = 50.00
        restockedCostTotal: 20.0,
        returnedItems: [{ fabricId: 'fab_dress', quantity: 1, refundAmount: 50.0, costAtSale: 20.0 }],
      },
    ];

    // Expected net revenue = (189.98 + 350.05 + 100.00) - 50.00 = 590.03
    // Expected COGS = (66.67 + 166.67 + 40.00) - 20.00 = 253.34
    const jeLogical = [
      { id: 'je_sales', postingDate: '2026-12-15', locationId: BRANCH_A, status: 'posted', saleChannel: 'RETAIL', totalDebit: 189.98, totalCredit: 189.98 },
      { id: 'je_null_pd', postingDate: null, locationId: BRANCH_A, status: 'posted', saleChannel: 'RETAIL', totalDebit: 999, totalCredit: 999 },
    ];
    const jlLogical = [
      { id: 'jl_rev_ret', journalEntryId: 'je_sales', accountCode: '4010', debit: 0, credit: 590.03 },
      { id: 'jl_cogs', journalEntryId: 'je_sales', accountCode: '5010', debit: 253.34, credit: 0 },
      { id: 'jl_null', journalEntryId: 'je_null_pd', accountCode: '4010', debit: 0, credit: 999 },
    ];

    // Firestore-shaped native objects
    const fsDataset: IntelligenceDatasetInput = {
      locations: baseLocations,
      customers: baseCustomers,
      customerCreditAccounts: baseCredits,
      fabrics: baseFabrics,
      sales: salesLogical,
      returns: returnsLogical,
      journalEntries: jeLogical,
      journalLines: jlLogical,
    };

    // MySQL-shaped rows: DECIMAL strings, JSON string columns, duplicate IDs, malformed legacy JSON variant
    const mysqlDataset: IntelligenceDatasetInput = {
      locations: baseLocations,
      customers: baseCustomers.map((c) => ({ ...c, outstandingBalance: c.outstandingBalance.toFixed(2) })),
      customerCreditAccounts: baseCredits.map((c) => ({
        ...c,
        creditLimit: c.creditLimit.toFixed(2),
        outstandingBalance: c.outstandingBalance.toFixed(2),
      })),
      fabrics: baseFabrics.map((f, i) => ({
        ...f,
        costPrice: f.costPrice.toFixed(4),
        retailPrice: f.retailPrice.toFixed(2),
        stockByLocation: JSON.stringify(f.stockByLocation),
        variants: i === 1 ? '{malformed_legacy_json' : JSON.stringify(f.variants),
      })),
      sales: [
        ...salesLogical.map((s) => ({
          ...s,
          subtotal: s.subtotal.toFixed(2),
          discountTotal: s.discountTotal.toFixed(2),
          taxTotal: s.taxTotal.toFixed(2),
          grandTotal: s.grandTotal.toFixed(2),
          costOfGoodsSold: s.costOfGoodsSold.toFixed(2),
          items: JSON.stringify(s.items),
          payments: JSON.stringify(s.payments),
        })),
        // Duplicate sale ID row (simulates overlapping OFFSET page read) — MUST be deduped!
        {
          ...salesLogical[0],
          subtotal: salesLogical[0].subtotal.toFixed(2),
          discountTotal: salesLogical[0].discountTotal.toFixed(2),
          grandTotal: salesLogical[0].grandTotal.toFixed(2),
          costOfGoodsSold: salesLogical[0].costOfGoodsSold.toFixed(2),
          items: JSON.stringify(salesLogical[0].items),
          payments: JSON.stringify(salesLogical[0].payments),
        },
      ],
      returns: [
        ...returnsLogical.map((r) => ({
          ...r,
          totalRefundValue: r.totalRefundValue.toFixed(2),
          taxReversedTotal: r.taxReversedTotal.toFixed(2),
          restockedCostTotal: r.restockedCostTotal.toFixed(2),
          returnedItems: JSON.stringify(r.returnedItems),
        })),
        // Duplicate return ID row — MUST be deduped!
        returnsLogical[0],
      ],
      journalEntries: jeLogical,
      journalLines: [
        ...jlLogical.map((l) => ({ ...l, debit: l.debit.toFixed(2), credit: l.credit.toFixed(2) })),
        // Duplicate journal line ID row — MUST be deduped!
        jlLogical[0],
      ],
    };

    const filters = { fromDate: FROM_DATE, toDate: TO_DATE, branchId: '', channel: 'ALL' as const };
    const mysqlRes = computeManagementIntelligence({
      dataset: mysqlDataset,
      filters,
      role: 'super_admin',
      authorizedBranchId: '',
      nowIso: '2026-12-31T00:00:00.000Z',
    });
    const fsRes = computeManagementIntelligence({
      dataset: fsDataset,
      filters,
      role: 'super_admin',
      authorizedBranchId: '',
      nowIso: '2026-12-31T00:00:00.000Z',
    });

    assertExactParity(mysqlRes, fsRes, 'full-edge-case', 0);

    // Explicitly verify GL reconciliation = 0.00 and pre-window return inherited WHOLESALE
    expect(mysqlRes.retailVsWholesale.total.netSales).toBe(590.03);
    expect(mysqlRes.retailVsWholesale.total.cogs).toBe(253.34);
    expect(mysqlRes.retailVsWholesale.wholesale.returns).toBe(50.0);
    expect(mysqlRes.retailVsWholesale.unknown.transactions).toBe(1);
    expect(mysqlRes.reconciliation.glDeltaRevenue).toBe(0);
    expect(mysqlRes.reconciliation.glDeltaCogs).toBe(0);
    expect(mysqlRes.reconciliation.glDeltaGrossProfit).toBe(0);
    // Verify JSON-string variants resolved Black/M and Red/XL identically to Firestore!
    expect(mysqlRes.textileAnalytics.bestColors.map((c: any) => c.color).sort()).toEqual(
      fsRes.textileAnalytics.bestColors.map((c: any) => c.color).sort()
    );
    expect(mysqlRes.textileAnalytics.bestColors.map((c: any) => c.color)).toEqual(
      expect.arrayContaining(['Black', 'Red'])
    );
    expect(mysqlRes.textileAnalytics.bestSizes.map((s: any) => s.size).sort()).toEqual(
      fsRes.textileAnalytics.bestSizes.map((s: any) => s.size).sort()
    );
    expect(mysqlRes.textileAnalytics.bestSizes.map((s: any) => s.size)).toEqual(
      expect.arrayContaining(['M', 'XL'])
    );
    // Verify NULL brand normalized cleanly
    expect(mysqlRes.profitIntelligence.byBrand[0].brand).toBeTruthy();
  });

  it('2. 250k safety ceiling triggers isComplete=false on API when >250,000 rows exist (never silently truncates)', async () => {
    const fakeConn = {
      query: async (sql: string, params: any[] = []) => {
        if (sql.includes('FROM `staff_users`')) {
          return [[{
            id: 'usr_super_admin',
            username: 'super_admin',
            name: 'Cert Super Admin',
            role: 'super_admin',
            assignedLocationId: 'all',
            active: 1,
            sessionVersion: 1,
          }]];
        }
        if (sql.includes('SELECT 1 AS moreFlag FROM `sales`')) {
          // Simulate 250,001st row existing beyond ceiling!
          return [[{ moreFlag: 1 }]];
        }
        if (sql.includes('FROM `sales`') && sql.includes('LIMIT ? OFFSET ?')) {
          const take = Number(params[params.length - 2] || 2000);
          const offset = Number(params[params.length - 1] || 0);
          const rows = Array.from({ length: take }, (_, i) => ({
            id: `s_${offset + i}`,
            invoiceNumber: `INV-${offset + i}`,
            locationId: BRANCH_A,
            date: '2026-12-15T10:00:00.000Z',
            saleChannel: 'RETAIL',
            subtotal: '10.00',
            discountTotal: '0.00',
            grandTotal: '10.00',
            costOfGoodsSold: '5.00',
            status: 'completed',
            items: '[]',
            payments: '{}',
          }));
          return [rows];
        }
        if (sql.includes('FROM `locations`')) {
          return [[{ id: BRANCH_A, name: 'Main Branch', code: 'MAIN' }]];
        }
        return [[]];
      },
      end: async () => {},
    } as unknown as mysql.Connection;

    const { baseUrl } = await startHarness({
      provider: 'mysql',
      createMysqlConnection: async () => fakeConn,
    });
    const token = makeAdminToken();

    const resp = await postJson(baseUrl, '/api/erp/analytics/intelligence', token, {
      fromDate: FROM_DATE,
      toDate: TO_DATE,
    });

    expect(resp.status).toBe(200);
    expect(resp.body.meta.completeness.isComplete).toBe(false);
    expect(resp.body.meta.completeness.truncatedCollections).toContain('sales');
    expect(resp.body.retailVsWholesale.total.transactions).toBe(250000);

    const ddResp = await postJson(baseUrl, '/api/erp/analytics/drilldown', token, {
      type: 'sales',
      fromDate: FROM_DATE,
      toDate: TO_DATE,
      limit: 5,
    });
    expect(ddResp.status).toBe(200);
    expect(ddResp.body.isComplete).toBe(false);
    expect(ddResp.body.total).toBe(250000);
  }, 20000);

  it('3. Pre-window return channel inheritance via MySQL route lookup matches Firestore (no silent UNKNOWN fallback)', async () => {
    const preSale = {
      id: 's_oct_ws',
      invoiceNumber: 'INV-OCT-900',
      locationId: BRANCH_A,
      date: '2026-10-01T10:00:00.000Z',
      saleChannel: 'WHOLESALE',
      subtotal: '500.00',
      discountTotal: '0.00',
      taxTotal: '0.00',
      grandTotal: '500.00',
      costOfGoodsSold: '200.00',
      status: 'completed',
      items: '[]',
      payments: '{}',
    };
    const decSale = {
      id: 's_dec_ret',
      invoiceNumber: 'INV-DEC-100',
      locationId: BRANCH_A,
      date: '2026-12-10T10:00:00.000Z',
      saleChannel: 'RETAIL',
      subtotal: '300.00',
      discountTotal: '0.00',
      taxTotal: '0.00',
      grandTotal: '300.00',
      costOfGoodsSold: '120.00',
      status: 'completed',
      items: '[]',
      payments: '{}',
    };
    const decReturn = {
      id: 'r_dec_pre',
      returnNumber: 'RET-OCT-1',
      originalSaleId: 's_oct_ws',
      originalInvoiceNumber: 'INV-OCT-900',
      locationId: BRANCH_A,
      date: '2026-12-12T10:00:00.000Z',
      type: 'partial_return',
      saleChannel: null,
      totalRefundValue: '100.00',
      taxReversedTotal: '0.00',
      returnedItems: '[]',
    };

    const fsCluster = new AcidFirestoreCluster();
    await upsertFirestoreStaffWithCredentials({
      db: fsCluster.db,
      staffUser: { id: 'usr_super_admin', username: 'super_admin', name: 'Cert Super Admin', role: 'super_admin', assignedLocationId: 'all', active: true, sessionVersion: 1 },
      password: 'CertPassword1!',
      pin: '482913',
    });
    fsCluster.seedDoc('locations', BRANCH_A, { id: BRANCH_A, name: 'Main Branch' });
    fsCluster.seedDoc('sales', preSale.id, { ...preSale, subtotal: 500, discountTotal: 0, taxTotal: 0, grandTotal: 500, costOfGoodsSold: 200, items: [], payments: {} });
    fsCluster.seedDoc('sales', decSale.id, { ...decSale, subtotal: 300, discountTotal: 0, taxTotal: 0, grandTotal: 300, costOfGoodsSold: 120, items: [], payments: {} });
    fsCluster.seedDoc('returns', decReturn.id, { ...decReturn, totalRefundValue: 100, taxReversedTotal: 0, returnedItems: [] });

    const fakeMysqlConn = {
      query: async (sql: string, params: any[] = []) => {
        if (sql.includes('FROM `staff_users`')) {
          return [[{ id: 'usr_super_admin', username: 'super_admin', name: 'Cert Super Admin', role: 'super_admin', assignedLocationId: 'all', active: 1, sessionVersion: 1 }]];
        }
        if (sql.includes('FROM `locations`')) return [[{ id: BRANCH_A, name: 'Main Branch' }]];
        if (sql.includes('FROM `sales`') && sql.includes('WHERE `id` IN')) {
          return [params.includes('s_oct_ws') ? [preSale] : []];
        }
        if (sql.includes('FROM `sales`') && sql.includes('LEFT(`date`, 10) >= ?')) {
          return [[decSale]];
        }
        if (sql.includes('FROM `returns`')) {
          return [[decReturn]];
        }
        return [[]];
      },
      end: async () => {},
    } as unknown as mysql.Connection;

    const fsSrv = await startHarness({ provider: 'firestore', fsCluster });
    const mySrv = await startHarness({ provider: 'mysql', createMysqlConnection: async () => fakeMysqlConn });
    const token = makeAdminToken();

    const fsResp = await postJson(fsSrv.baseUrl, '/api/erp/analytics/intelligence', token, { fromDate: FROM_DATE, toDate: TO_DATE });
    const myResp = await postJson(mySrv.baseUrl, '/api/erp/analytics/intelligence', token, { fromDate: FROM_DATE, toDate: TO_DATE });

    expect(fsResp.status).toBe(200);
    expect(myResp.status).toBe(200);
    expect(myResp.body.retailVsWholesale.wholesale.returns).toBe(100);
    expect(myResp.body.retailVsWholesale.unknown.returns).toBe(0);
    assertExactParity(myResp.body, fsResp.body, 'pre-window-return', 0);
  });
});

// Real MySQL 8.x/InnoDB certification suite — runs ONLY when MYSQL_TEST_URL or MYSQL_TEST_HOST is provided.
const realMysqlCfg = parseRealMysqlTestConfig(process.env);
describe.skipIf(!realMysqlCfg)('V19 REAL MYSQL 8.x/InnoDB vs FIRESTORE FULL CERTIFICATION', () => {
  it('runs >5,500 sales + >2,600 returns + >1,500 JEs through real MySQL 8.x/InnoDB and asserts 0.00 parity vs Firestore', async () => {
    const { mysqlVersion } = await resetAndSeedRealMysqlTestDb(realMysqlCfg!, '2026-12-15');
    const conn = await mysql.createConnection({
      host: realMysqlCfg!.host,
      port: realMysqlCfg!.port,
      user: realMysqlCfg!.user,
      password: realMysqlCfg!.password,
      database: realMysqlCfg!.database,
      ssl: realMysqlCfg!.ssl,
    });

    try {
      await applyServerMysqlMigrations({ conn, requestedVersion: 'latest', actorId: 'v19_cert' });
      await upsertMySqlStaffWithCredentials({
        conn,
        staffUser: {
          id: 'usr_super_admin',
          username: 'super_admin',
          name: 'Cert Super Admin',
          role: 'super_admin',
          assignedLocationId: 'all',
          active: true,
        },
        password: 'CertPassword1!',
        pin: '482913',
      });

      const fsCluster = new AcidFirestoreCluster();
      await upsertFirestoreStaffWithCredentials({
        db: fsCluster.db,
        staffUser: { id: 'usr_super_admin', username: 'super_admin', name: 'Cert Super Admin', role: 'super_admin', assignedLocationId: 'all', active: true, sessionVersion: 1 },
        password: 'CertPassword1!',
        pin: '482913',
      });

      await conn.query('INSERT INTO `locations` (`id`, `name`, `code`) VALUES (?, ?, ?), (?, ?, ?)', [
        BRANCH_A, 'Main Branch', 'MAIN', BRANCH_B, 'Second Branch', 'BR2',
      ]);
      fsCluster.seedDoc('locations', BRANCH_A, { id: BRANCH_A, name: 'Main Branch', code: 'MAIN' });
      fsCluster.seedDoc('locations', BRANCH_B, { id: BRANCH_B, name: 'Second Branch', code: 'BR2' });

      const SALES_COUNT = 5600;
      const RETURNS_COUNT = 2650;
      const JE_COUNT = 1550;

      const saleBatch: any[] = [];
      for (let i = 1; i <= SALES_COUNT; i++) {
        const ch = i % 5 === 0 ? null : i % 2 === 0 ? 'WHOLESALE' : 'RETAIL';
        const loc = i % 3 === 0 ? BRANCH_B : BRANCH_A;
        const day = String((i % 28) + 1).padStart(2, '0');
        const date = `2026-12-${day}T10:00:00.000Z`;
        const id = `sale_${i}`;
        const inv = `INV-${i}`;
        saleBatch.push([id, inv, loc, null, null, null, date, 100, 0, 0, 100, 40, 'completed', 'paid', 'none', ch, '[]', '{}']);
        fsCluster.seedDoc('sales', id, {
          id, invoiceNumber: inv, locationId: loc, date, subtotal: 100, discountTotal: 0, taxTotal: 0, grandTotal: 100, costOfGoodsSold: 40, status: 'completed', paymentStatus: 'paid', saleChannel: ch, items: [], payments: {},
        });
      }
      for (let i = 0; i < saleBatch.length; i += 500) {
        const chunk = saleBatch.slice(i, i + 500);
        await conn.query(
          'INSERT INTO `sales` (`id`, `invoiceNumber`, `locationId`, `customerId`, `customerName`, `customerPhone`, `date`, `subtotal`, `discountTotal`, `taxTotal`, `grandTotal`, `costOfGoodsSold`, `status`, `paymentStatus`, `returnStatus`, `saleChannel`, `items`, `payments`) VALUES ?',
          [chunk]
        );
      }

      const retBatch: any[] = [];
      for (let i = 1; i <= RETURNS_COUNT; i++) {
        const id = `ret_${i}`;
        const num = `RET-${i}`;
        const date = `2026-12-15T12:00:00.000Z`;
        retBatch.push([id, num, `sale_${i}`, `INV-${i}`, i % 3 === 0 ? BRANCH_B : BRANCH_A, date, 'partial_return', 0, 10, 0, 'cash', null, '[]']);
        fsCluster.seedDoc('returns', id, {
          id, returnNumber: num, originalSaleId: `sale_${i}`, originalInvoiceNumber: `INV-${i}`, locationId: i % 3 === 0 ? BRANCH_B : BRANCH_A, date, type: 'partial_return', taxReversedTotal: 0, totalRefundValue: 10, settlementMethod: 'cash', saleChannel: null, returnedItems: [],
        });
      }
      for (let i = 0; i < retBatch.length; i += 500) {
        const chunk = retBatch.slice(i, i + 500);
        await conn.query(
          'INSERT INTO `returns` (`id`, `returnNumber`, `originalSaleId`, `originalInvoiceNumber`, `locationId`, `date`, `type`, `taxReversedTotal`, `totalRefundValue`, `differenceAmount`, `settlementMethod`, `saleChannel`, `returnedItems`) VALUES ?',
          [chunk]
        );
      }

      const [fpRows]: any = await conn.query('SELECT id FROM `fiscal_periods` LIMIT 1');
      const fpId = String(fpRows[0].id);
      const jeBatch: any[] = [];
      for (let i = 1; i <= JE_COUNT; i++) {
        const id = `je_${i}`;
        jeBatch.push([id, `JE-${i}`, '2026-12-15', fpId, BRANCH_A, 'sales', `sale_${i}`, `INV-${i}`, 'test', 'posted', null, `idem_je_${i}`, 'cert', '2026-12-15T10:00:00.000Z', 100, 100, 0, 'RETAIL']);
        fsCluster.seedDoc('journalEntries', id, {
          id, entryNumber: `JE-${i}`, postingDate: '2026-12-15', fiscalPeriodId: fpId, locationId: BRANCH_A, sourceModule: 'sales', sourceDocumentId: `sale_${i}`, status: 'posted', totalDebit: 100, totalCredit: 100, saleChannel: 'RETAIL',
        });
      }
      for (let i = 0; i < jeBatch.length; i += 500) {
        const chunk = jeBatch.slice(i, i + 500);
        await conn.query(
          'INSERT INTO `journal_entries` (`id`, `entryNumber`, `postingDate`, `fiscalPeriodId`, `locationId`, `sourceModule`, `sourceDocumentId`, `sourceReference`, `description`, `status`, `reversedEntryId`, `idempotencyKey`, `createdBy`, `createdAt`, `totalDebit`, `totalCredit`, `linesCount`, `saleChannel`) VALUES ?',
          [chunk]
        );
      }

      const mySrv = await startHarness({
        provider: 'mysql',
        createMysqlConnection: () =>
          mysql.createConnection({
            host: realMysqlCfg!.host,
            port: realMysqlCfg!.port,
            user: realMysqlCfg!.user,
            password: realMysqlCfg!.password,
            database: realMysqlCfg!.database,
            ssl: realMysqlCfg!.ssl,
          }),
      });
      const fsSrv = await startHarness({ provider: 'firestore', fsCluster });
      const token = makeAdminToken();

      const t0 = Date.now();
      const myResp = await postJson(mySrv.baseUrl, '/api/erp/analytics/intelligence', token, { fromDate: FROM_DATE, toDate: TO_DATE });
      const myMs = Date.now() - t0;

      const t1 = Date.now();
      const fsResp = await postJson(fsSrv.baseUrl, '/api/erp/analytics/intelligence', token, { fromDate: FROM_DATE, toDate: TO_DATE });
      const fsMs = Date.now() - t1;

      console.log(`[V19 Real MySQL ${mysqlVersion}] mysql=${myMs}ms vs firestore=${fsMs}ms`);

      expect(myResp.status).toBe(200);
      expect(fsResp.status).toBe(200);
      expect(myResp.body.meta.completeness.isComplete).toBe(true);
      expect(fsResp.body.meta.completeness.isComplete).toBe(true);
      assertExactParity(myResp.body, fsResp.body, `real-mysql-${mysqlVersion}`, 0.01);
    } finally {
      await conn.end();
    }
  }, 120000);
});
