import http from 'http';
import express from 'express';
import { afterAll, describe, expect, it } from 'vitest';
import { buildDefaultFiscalPeriod } from '../erp/accountingEngine';
import { hashSecretScrypt } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { upsertFirestoreStaffWithCredentials } from '../server/firestoreAuth';
import { AcidFirestoreCluster } from '../test-utils/acidFirestoreCluster';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { FabricItem } from '../types';

const SIGNING_SECRET = 'sec_v10_concurrency_signing_secret_32_bytes_ok';
const TEST_DATE = '2026-11-15';

const round2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function makeFabric(overrides: Partial<FabricItem> = {}): FabricItem {
  return {
    id: 'fab_v10_main',
    code: 'V10-01',
    barcode: '8901234560001',
    name: 'SEC V10 Merino Wool',
    category: 'Wool',
    weave: 'Twill',
    color: 'Navy',
    colorHex: '#1e3a8a',
    widthInches: 58,
    gsm: 260,
    rollId: 'R-10',
    batchNumber: 'B-10',
    unit: 'meters',
    stockByLocation: { loc_main: 0, loc_branch_2: 0 },
    costPrice: 100,
    retailPrice: 200,
    wholesalePrice: 180,
    minWholesaleQty: 20,
    taxRatePercent: 0,
    hsnCode: '5111',
    featuredImage: '',
    description: 'Concurrency test SKU',
    ...overrides,
  };
}

function makeBalanceRow(params: {
  fabricId: string;
  variantId?: string;
  branchId: string;
  warehouseLocationId?: string;
  qty: number;
  avgCost: number;
  inTransitQty?: number;
}) {
  const variantId = params.variantId || 'base';
  const whId = params.warehouseLocationId || `wh_${params.branchId}_showroom`;
  return {
    id: `${params.fabricId}__${variantId}__${whId}`,
    fabricId: params.fabricId,
    variantId,
    branchId: params.branchId,
    warehouseLocationId: whId,
    onHandQty: params.qty,
    reservedQty: 0,
    inTransitQty: params.inTransitQty || 0,
    availableQty: params.qty,
    avgUnitCost: params.avgCost,
    totalValuation: round2(params.qty * params.avgCost),
    updatedAt: `${TEST_DATE}T09:00:00.000Z`,
  };
}

/**
 * Direct database-level accounting, inventory, idempotency, and transfer invariants.
 * Never trusts HTTP response status alone — inspects raw committed DB state.
 */
function assertMySqlDbInvariants(cluster: AcidSqlCluster, label: string) {
  // 1. GL double-entry invariant: every journal entry & global ledger must balance DR == CR
  const jes = cluster.getRows('journal_entries');
  const jls = cluster.getRows('journal_lines');
  let totalDr = 0;
  let totalCr = 0;
  for (const je of jes) {
    const lines = jls.filter((l) => l.journalEntryId === je.id);
    const jeDr = round2(lines.reduce((s, l) => s + Number(l.debit || 0), 0));
    const jeCr = round2(lines.reduce((s, l) => s + Number(l.credit || 0), 0));
    expect(jeDr, `[${label}] JE ${je.id} unbalanced`).toBeCloseTo(jeCr, 2);
    expect(round2(Number(je.totalDebit || 0)), `[${label}] JE ${je.id} header DR mismatch`).toBeCloseTo(jeDr, 2);
    expect(round2(Number(je.totalCredit || 0)), `[${label}] JE ${je.id} header CR mismatch`).toBeCloseTo(jeCr, 2);
    totalDr = round2(totalDr + jeDr);
    totalCr = round2(totalCr + jeCr);
  }
  expect(totalDr, `[${label}] Global GL DR != CR`).toBeCloseTo(totalCr, 2);

  // 2. Inventory invariant: no negative onHandQty or inTransitQty without explicit override
  const bals = cluster.getRows('stock_balances');
  for (const b of bals) {
    expect(Number(b.onHandQty), `[${label}] negative onHand on ${b.id}`).toBeGreaterThanOrEqual(-0.0001);
    expect(Number(b.inTransitQty || 0), `[${label}] negative inTransit on ${b.id}`).toBeGreaterThanOrEqual(-0.0001);
    expect(Number(b.availableQty), `[${label}] negative available on ${b.id}`).toBeGreaterThanOrEqual(-0.0001);
  }

  // 3. Idempotency invariant: no duplicate keys stuck in non-unique state
  const idemRows = cluster.getRows('sync_idempotency_keys');
  const seenKeys = new Set<string>();
  for (const row of idemRows) {
    expect(seenKeys.has(row.idempotencyKey), `[${label}] duplicate idempotencyKey ${row.idempotencyKey}`).toBe(false);
    seenKeys.add(row.idempotencyKey);
  }

  // 4. Transfer invariant: every confirmed_received transfer has zero leftover in-transit
  const stns = cluster.getRows('stock_transfer_notes');
  for (const stn of stns) {
    if (stn.status === 'confirmed_received' || stn.status === 'received') {
      expect(Number(stn.inTransitQty || 0), `[${label}] received STN ${stn.id} still has inTransitQty`).toBe(0);
    }
  }
}

function assertFirestoreDbInvariants(cluster: AcidFirestoreCluster, label: string) {
  const jes = cluster.getDocs('journalEntries');
  const jls = cluster.getDocs('journalLines');
  let totalDr = 0;
  let totalCr = 0;
  for (const je of jes) {
    const lines = jls.filter((l) => l.journalEntryId === je.id);
    const jeDr = round2(lines.reduce((s, l) => s + Number(l.debit || 0), 0));
    const jeCr = round2(lines.reduce((s, l) => s + Number(l.credit || 0), 0));
    expect(jeDr, `[${label}] FS JE ${je.id} unbalanced`).toBeCloseTo(jeCr, 2);
    totalDr = round2(totalDr + jeDr);
    totalCr = round2(totalCr + jeCr);
  }
  expect(totalDr, `[${label}] FS global GL DR != CR`).toBeCloseTo(totalCr, 2);

  for (const b of cluster.getDocs('stockBalances')) {
    expect(Number(b.onHandQty), `[${label}] FS negative onHand on ${b.id}`).toBeGreaterThanOrEqual(-0.0001);
    expect(Number(b.inTransitQty || 0), `[${label}] FS negative inTransit on ${b.id}`).toBeGreaterThanOrEqual(-0.0001);
  }
}

async function createHarness(opts: {
  mysql?: AcidSqlCluster;
  firestore?: AcidFirestoreCluster;
  provider: 'mysql' | 'firestore';
}) {
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: opts.provider }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: opts.mysql?.createConnection,
    firestoreAdmin: opts.firestore
      ? { db: opts.firestore.db, auth: opts.firestore.adminAuth }
      : undefined,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind ephemeral port');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function postJson(path: string, body: any, headers: Record<string, string> = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  return {
    postJson,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function seedMySqlStaff(cluster: AcidSqlCluster) {
  const adminCred = hashSecretScrypt('admin_pass_123');
  const acctCred = hashSecretScrypt('acct_pass_123', adminCred.salt);
  const mgrACred = hashSecretScrypt('mgr_a_123', adminCred.salt);
  const cashierCred = hashSecretScrypt('cash_pass_123', adminCred.salt);

  cluster.seedTable('staff_users', [
    { id: 'usr_admin', name: 'Super Admin', username: 'admin', role: 'super_admin', assignedLocationId: 'all', active: 1 },
    { id: 'usr_acct_all', name: 'Global Accountant', username: 'acct_all', role: 'accountant', assignedLocationId: 'all', active: 1 },
    { id: 'usr_mgr_a', name: 'Manager A', username: 'mgr_a', role: 'store_manager', assignedLocationId: 'loc_main', active: 1 },
    { id: 'usr_cash_a', name: 'Cashier A', username: 'cash_a', role: 'cashier', assignedLocationId: 'loc_main', active: 1 },
  ]);
  cluster.seedTable('staff_credentials_private', [
    { staffId: 'usr_admin', username: 'admin', passwordHash: adminCred.hash, pinHash: '', credentialSalt: adminCred.salt },
    { staffId: 'usr_acct_all', username: 'acct_all', passwordHash: acctCred.hash, pinHash: '', credentialSalt: adminCred.salt },
    { staffId: 'usr_mgr_a', username: 'mgr_a', passwordHash: mgrACred.hash, pinHash: '', credentialSalt: adminCred.salt },
    { staffId: 'usr_cash_a', username: 'cash_a', passwordHash: cashierCred.hash, pinHash: '', credentialSalt: adminCred.salt },
  ]);
  cluster.seedTable('store_settings', [
    { id: 'store_main', featureModules: JSON.stringify({ negativeStockAllowed: false }) },
  ]);
  cluster.seedTable('fiscal_periods', [buildDefaultFiscalPeriod(TEST_DATE)]);
}

async function seedFirestoreStaff(cluster: AcidFirestoreCluster) {
  await upsertFirestoreStaffWithCredentials({
    db: cluster.db,
    staffUser: { id: 'usr_admin', name: 'Super Admin', username: 'admin', role: 'super_admin', assignedLocationId: 'all', active: true },
    password: 'admin_pass_123',
  });
  await upsertFirestoreStaffWithCredentials({
    db: cluster.db,
    staffUser: { id: 'usr_acct_all', name: 'Global Accountant', username: 'acct_all', role: 'accountant', assignedLocationId: 'all', active: true },
    password: 'acct_pass_123',
  });
  await upsertFirestoreStaffWithCredentials({
    db: cluster.db,
    staffUser: { id: 'usr_mgr_a', name: 'Manager A', username: 'mgr_a', role: 'store_manager', assignedLocationId: 'loc_main', active: true },
    password: 'mgr_a_123',
  });
  await upsertFirestoreStaffWithCredentials({
    db: cluster.db,
    staffUser: { id: 'usr_cash_a', name: 'Cashier A', username: 'cash_a', role: 'cashier', assignedLocationId: 'loc_main', active: true },
    password: 'cash_pass_123',
  });
  cluster.seedDoc('storeSettings', 'store_main', {
    id: 'store_main',
    featureModules: { negativeStockAllowed: false },
  });
  const fp = buildDefaultFiscalPeriod(TEST_DATE);
  cluster.seedDoc('fiscalPeriods', fp.id, fp);
}

describe('SEC V10 — Concurrency, Race-Condition, Idempotency & Invariant Red-Team Suite', () => {
  const closers: Array<() => Promise<void>> = [];

  afterAll(async () => {
    while (closers.length > 0) {
      await closers.pop()!();
    }
  });

  async function login(
    postJson: (p: string, b: any) => Promise<{ status: number; data: any }>,
    username: string,
    password: string
  ) {
    const res = await postJson('/api/auth/login', { username, password });
    expect(res.status).toBe(200);
    return { Authorization: `Bearer ${res.data.token as string}` };
  }

  // ---------------------------------------------------------------------------
  // 1. LAST-UNIT STOCK RACE (MySQL)
  // ---------------------------------------------------------------------------
  it('V10-01 [MySQL]: last-unit concurrent sale (diff keys) sells strictly 1 unit with consistent ledger/COGS/GL/audit/cash/branch stock', async () => {
    const cluster = new AcidSqlCluster();
    seedMySqlStaff(cluster);
    const fab = makeFabric({ stockByLocation: { loc_main: 1 } });
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('stock_balances', [
      makeBalanceRow({ fabricId: fab.id, branchId: 'loc_main', qty: 1, avgCost: 100 }),
    ]);
    const h = await createHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const auth = await login(h.postJson, 'cash_a', 'cash_pass_123');

    const payload = (suffix: string) => ({
      idempotencyKey: `v10_last_${suffix}`,
      sale: {
        id: `sale_v10_last_${suffix}`,
        invoiceNumber: `INV-V10-${suffix}`,
        locationId: 'loc_main',
        customerName: 'Walk-in',
        customerPhone: '',
        date: TEST_DATE,
        items: [{ fabric: fab, quantity: 1, unitPrice: 200, discountPercent: 0, taxRatePercent: 0 }],
        subtotal: 200,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 200,
        payments: { cash: 200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
        paymentStatus: 'paid',
        cashierName: 'Cashier A',
      },
    });

    const [a, b] = await Promise.all([
      h.postJson('/api/erp/sales/post', payload('A'), auth),
      h.postJson('/api/erp/sales/post', payload('B'), auth),
    ]);
    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 409]);
    expect(cluster.getRows('sales')).toHaveLength(1);
    expect(cluster.getRows('stock_movements')).toHaveLength(1);
    expect(cluster.getRows('audit_events')).toHaveLength(1);
    expect(cluster.getRows('cash_transactions')).toHaveLength(1);
    expect(cluster.getRows('stock_balances')[0].onHandQty).toBe(0);
    const fabStockRaw = cluster.getRows('fabrics')[0].stockByLocation;
    const fabStock = typeof fabStockRaw === 'string' ? JSON.parse(fabStockRaw) : fabStockRaw;
    expect(fabStock.loc_main).toBe(0);
    const cogsLine = cluster.getRows('journal_lines').find((l) => l.accountCode === '5010');
    expect(Number(cogsLine?.debit || 0)).toBe(100);
    assertMySqlDbInvariants(cluster, 'V10-01');
  });

  // ---------------------------------------------------------------------------
  // 2. 10-WAY DUPLICATE IDEMPOTENCY RACE (MySQL)
  // ---------------------------------------------------------------------------
  it('V10-02 [MySQL]: 10 simultaneous identical-key sale requests commit strictly 1 tx (1 applied, 9 duplicate_ignored)', async () => {
    const cluster = new AcidSqlCluster();
    seedMySqlStaff(cluster);
    const fab = makeFabric({ stockByLocation: { loc_main: 20 } });
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('stock_balances', [
      makeBalanceRow({ fabricId: fab.id, branchId: 'loc_main', qty: 20, avgCost: 100 }),
    ]);
    const h = await createHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const auth = await login(h.postJson, 'cash_a', 'cash_pass_123');

    const body = {
      idempotencyKey: 'v10_10way_same_key',
      sale: {
        id: 'sale_v10_10way',
        invoiceNumber: 'INV-V10-10WAY',
        locationId: 'loc_main',
        customerName: 'Walk-in',
        customerPhone: '',
        date: TEST_DATE,
        items: [{ fabric: fab, quantity: 2, unitPrice: 200, discountPercent: 0, taxRatePercent: 0 }],
        subtotal: 400,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 400,
        payments: { cash: 400, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
        paymentStatus: 'paid',
        cashierName: 'Cashier A',
      },
    };

    const results = await Promise.all(
      Array.from({ length: 10 }, () => h.postJson('/api/erp/sales/post', body, auth))
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(results.filter((r) => r.data.status === 'applied')).toHaveLength(1);
    expect(results.filter((r) => r.data.status === 'duplicate_ignored')).toHaveLength(9);
    expect(cluster.getRows('sales')).toHaveLength(1);
    expect(cluster.getRows('stock_movements')).toHaveLength(1);
    expect(cluster.getRows('journal_entries')).toHaveLength(1);
    expect(cluster.getRows('cash_transactions')).toHaveLength(1);
    expect(cluster.getRows('audit_events')).toHaveLength(1);
    expect(cluster.getRows('stock_balances')[0].onHandQty).toBe(18);
    assertMySqlDbInvariants(cluster, 'V10-02');
  });

  // ---------------------------------------------------------------------------
  // 3. RETURN vs SALE RACE (MySQL)
  // ---------------------------------------------------------------------------
  it('V10-03 [MySQL]: concurrent return (restocking 1) vs new sale (consuming 1) preserves opening + movements = balance', async () => {
    const cluster = new AcidSqlCluster();
    seedMySqlStaff(cluster);
    const fab = makeFabric({ stockByLocation: { loc_main: 1 } });
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('stock_balances', [
      makeBalanceRow({ fabricId: fab.id, branchId: 'loc_main', qty: 1, avgCost: 100 }),
    ]);
    cluster.seedTable('sales', [
      {
        id: 'sale_orig_v10_3',
        invoiceNumber: 'INV-ORIG-3',
        locationId: 'loc_main',
        date: TEST_DATE,
        items: [{ fabric: fab, quantity: 1, unitPrice: 200, unitCost: 100, taxRatePercent: 0, discountPercent: 0 }],
        subtotal: 200,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 200,
        payments: { cash: 200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
        paymentStatus: 'paid',
        status: 'completed',
      },
    ]);
    const h = await createHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const mgrAuth = await login(h.postJson, 'mgr_a', 'mgr_a_123');

    const [retRes, saleRes] = await Promise.all([
      h.postJson(
        '/api/erp/returns/post',
        {
          idempotencyKey: 'v10_ret_vs_sale_ret',
          returnRecord: {
            id: 'ret_v10_3',
            returnNumber: 'RET-V10-3',
            originalSaleId: 'sale_orig_v10_3',
            originalInvoiceNumber: 'INV-ORIG-3',
            locationId: 'loc_main',
            date: TEST_DATE,
            type: 'cash_refund',
            returnedItems: [{ fabricId: fab.id, fabricName: fab.name, fabricCode: fab.code, quantity: 1, unitPrice: 200, refundAmount: 200 }],
            taxReversedTotal: 0,
            totalRefundValue: 200,
            differenceAmount: -200,
            settlementMethod: 'cash',
          },
        },
        mgrAuth
      ),
      h.postJson(
        '/api/erp/sales/post',
        {
          idempotencyKey: 'v10_ret_vs_sale_sale',
          sale: {
            id: 'sale_new_v10_3',
            invoiceNumber: 'INV-NEW-3',
            locationId: 'loc_main',
            customerName: 'Walk-in',
            customerPhone: '',
            date: TEST_DATE,
            items: [{ fabric: fab, quantity: 1, unitPrice: 200, discountPercent: 0, taxRatePercent: 0 }],
            subtotal: 200,
            discountTotal: 0,
            taxTotal: 0,
            grandTotal: 200,
            payments: { cash: 200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
            paymentStatus: 'paid',
            cashierName: 'Manager A',
          },
        },
        mgrAuth
      ),
    ]);

    expect(retRes.status).toBe(200);
    expect(saleRes.status).toBe(200);
    const movSum = cluster.getRows('stock_movements').reduce((s, m) => s + Number(m.deltaQty || 0), 0);
    const totalOnHandAcrossWarehouses = cluster
      .getRows('stock_balances')
      .filter((b) => b.fabricId === fab.id)
      .reduce((s, b) => s + Number(b.onHandQty || 0), 0);
    expect(1 + movSum).toBe(totalOnHandAcrossWarehouses);
    expect(totalOnHandAcrossWarehouses).toBe(1);
    assertMySqlDbInvariants(cluster, 'V10-03');
  });

  // ---------------------------------------------------------------------------
  // 4. SALE vs VOID RACE + VOID AFTER RETURN (MySQL)
  // ---------------------------------------------------------------------------
  it('V10-04 [MySQL]: concurrent double-void succeeds strictly once and void is blocked after a return', async () => {
    const cluster = new AcidSqlCluster();
    seedMySqlStaff(cluster);
    const fab = makeFabric({ stockByLocation: { loc_main: 5 } });
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('stock_balances', [
      makeBalanceRow({ fabricId: fab.id, branchId: 'loc_main', qty: 5, avgCost: 100 }),
    ]);
    const h = await createHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const mgrAuth = await login(h.postJson, 'mgr_a', 'mgr_a_123');

    // Sale 1: concurrent double void
    const s1 = await h.postJson(
      '/api/erp/sales/post',
      {
        idempotencyKey: 'v10_void_s1',
        sale: {
          id: 'sale_v10_void_1',
          invoiceNumber: 'INV-VOID-1',
          locationId: 'loc_main',
          customerName: 'Walk-in',
          customerPhone: '',
          date: TEST_DATE,
          items: [{ fabric: fab, quantity: 2, unitPrice: 200, discountPercent: 0, taxRatePercent: 0 }],
          subtotal: 400,
          discountTotal: 0,
          taxTotal: 0,
          grandTotal: 400,
          payments: { cash: 400, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
          paymentStatus: 'paid',
          cashierName: 'Manager A',
        },
      },
      mgrAuth
    );
    expect(s1.status).toBe(200);

    const [v1, v2] = await Promise.all([
      h.postJson('/api/erp/sales/void', { saleId: 'sale_v10_void_1', locationId: 'loc_main', reason: 'Double void A', idempotencyKey: 'v10_vA' }, mgrAuth),
      h.postJson('/api/erp/sales/void', { saleId: 'sale_v10_void_1', locationId: 'loc_main', reason: 'Double void B', idempotencyKey: 'v10_vB' }, mgrAuth),
    ]);
    expect([v1.status, v2.status].sort((x, y) => x - y)).toEqual([200, 409]);
    expect(cluster.getRows('sales').find((s) => s.id === 'sale_v10_void_1')?.status).toBe('VOIDED');
    expect(cluster.getRows('stock_balances')[0].onHandQty).toBe(5);

    // Sale 2: return first, then void must be blocked (409 SALE_HAS_RETURNS)
    const s2 = await h.postJson(
      '/api/erp/sales/post',
      {
        idempotencyKey: 'v10_void_s2',
        sale: {
          id: 'sale_v10_void_2',
          invoiceNumber: 'INV-VOID-2',
          locationId: 'loc_main',
          customerName: 'Walk-in',
          customerPhone: '',
          date: TEST_DATE,
          items: [{ fabric: fab, quantity: 2, unitPrice: 200, discountPercent: 0, taxRatePercent: 0 }],
          subtotal: 400,
          discountTotal: 0,
          taxTotal: 0,
          grandTotal: 400,
          payments: { cash: 400, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
          paymentStatus: 'paid',
          cashierName: 'Manager A',
        },
      },
      mgrAuth
    );
    expect(s2.status).toBe(200);

    const ret = await h.postJson(
      '/api/erp/returns/post',
      {
        idempotencyKey: 'v10_void_s2_ret',
        returnRecord: {
          id: 'ret_v10_s2',
          returnNumber: 'RET-V10-S2',
          originalSaleId: 'sale_v10_void_2',
          originalInvoiceNumber: 'INV-VOID-2',
          locationId: 'loc_main',
          date: TEST_DATE,
          type: 'cash_refund',
          returnedItems: [{ fabricId: fab.id, fabricName: fab.name, fabricCode: fab.code, quantity: 1, unitPrice: 200, refundAmount: 200 }],
          taxReversedTotal: 0,
          totalRefundValue: 200,
          differenceAmount: -200,
          settlementMethod: 'cash',
        },
      },
      mgrAuth
    );
    expect(ret.status).toBe(200);

    const blockedVoid = await h.postJson(
      '/api/erp/sales/void',
      { saleId: 'sale_v10_void_2', locationId: 'loc_main', reason: 'Void after return', idempotencyKey: 'v10_v_after_ret' },
      mgrAuth
    );
    expect(blockedVoid.status).toBe(409);
    expect(String(blockedVoid.data.error)).toContain('SALE_HAS_RETURNS');
    assertMySqlDbInvariants(cluster, 'V10-04');
  });

  // ---------------------------------------------------------------------------
  // 5. GRN / PO OVER-RECEIPT RACE (MySQL)
  // ---------------------------------------------------------------------------
  it('V10-05 [MySQL]: two concurrent GRNs attempting to receive remaining 10m on same PO allow strictly 1 (no over-receipt)', async () => {
    const cluster = new AcidSqlCluster();
    seedMySqlStaff(cluster);
    const fab = makeFabric();
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('suppliers', [{ id: 'sup_v10', name: 'Mill V10', totalPurchases: 0, paidAmount: 0, outstandingPayable: 0 }]);
    cluster.seedTable('inward_purchase_orders', [
      {
        id: 'po_v10',
        poNumber: 'PO-V10-1',
        supplierId: 'sup_v10',
        supplierName: 'Mill V10',
        locationId: 'loc_main',
        status: 'approved',
        items: [{ id: 'poi_1', fabricId: fab.id, orderedMeters: 10, receivedMeters: 0, unitCostRate: 100 }],
      },
    ]);
    const h = await createHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const mgrAuth = await login(h.postJson, 'mgr_a', 'mgr_a_123');

    const grnPayload = (suffix: string) => ({
      idempotencyKey: `v10_grn_${suffix}`,
      grn: {
        id: `grn_v10_${suffix}`,
        grnNumber: `GRN-V10-${suffix}`,
        purchaseOrderId: 'po_v10',
        poNumber: 'PO-V10-1',
        supplierId: 'sup_v10',
        supplierName: 'Mill V10',
        locationId: 'loc_main',
        date: TEST_DATE,
        items: [{ id: `gi_${suffix}`, poItemId: 'poi_1', fabricId: fab.id, fabricIdTarget: fab.id, fabricName: fab.name, acceptedMeters: 10, unitCostRate: 100 }],
        totalAcceptedAmount: 1000,
      },
    });

    const [g1, g2] = await Promise.all([
      h.postJson('/api/erp/purchasing/grn', grnPayload('A'), mgrAuth),
      h.postJson('/api/erp/purchasing/grn', grnPayload('B'), mgrAuth),
    ]);
    expect([g1.status, g2.status].sort((x, y) => x - y)).toEqual([200, 409]);
    expect(cluster.getRows('goods_received_notes')).toHaveLength(1);
    const bal = cluster.getRows('stock_balances')[0];
    expect(bal.onHandQty).toBe(10);
    expect(bal.totalValuation).toBe(1000);
    assertMySqlDbInvariants(cluster, 'V10-05');
  });

  // ---------------------------------------------------------------------------
  // 6 & 7. SUPPLIER AP & CUSTOMER AR PAYMENT RACES (MySQL)
  // ---------------------------------------------------------------------------
  it('V10-06 & 07 [MySQL]: concurrent AP supplier payments and concurrent AR customer payments maintain exact balances without stale overwrite', async () => {
    const cluster = new AcidSqlCluster();
    seedMySqlStaff(cluster);
    cluster.seedTable('suppliers', [{ id: 'sup_pay', name: 'Mill Pay', outstandingPayable: 1000, paidAmount: 0, totalPurchases: 1000 }]);
    cluster.seedTable('supplier_invoices', [
      { id: 'sinv_pay', invoiceNumber: 'SINV-PAY', supplierId: 'sup_pay', supplierName: 'Mill Pay', locationId: 'loc_main', grandTotal: 1000, paidAmount: 0, balanceDue: 1000, status: 'posted', lines: [] },
    ]);
    cluster.seedTable('customers', [{ id: 'cust_pay', name: 'Aarav', outstandingBalance: 1000, totalPurchases: 1000, loyaltyPoints: 0 }]);
    cluster.seedTable('customer_credit_accounts', [
      { customerId: 'cust_pay', customerName: 'Aarav', creditLimit: 5000, totalCreditSales: 1000, totalPaymentsReceived: 0, outstandingBalance: 1000, isBlocked: 0 },
    ]);
    const h = await createHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const mgrAuth = await login(h.postJson, 'mgr_a', 'mgr_a_123');

    // Concurrent supplier payments of 400 + 300 against 1000 payable
    const [sp1, sp2] = await Promise.all([
      h.postJson('/api/erp/purchasing/payment', { idempotencyKey: 'sp_1', paymentId: 'spay_1', supplierId: 'sup_pay', supplierName: 'Mill Pay', locationId: 'loc_main', date: TEST_DATE, amount: 400, paymentMethod: 'bank_transfer', referenceNumber: 'UTR-1' }, mgrAuth),
      h.postJson('/api/erp/purchasing/payment', { idempotencyKey: 'sp_2', paymentId: 'spay_2', supplierId: 'sup_pay', supplierName: 'Mill Pay', locationId: 'loc_main', date: TEST_DATE, amount: 300, paymentMethod: 'bank_transfer', referenceNumber: 'UTR-2' }, mgrAuth),
    ]);
    expect(sp1.status).toBe(200);
    expect(sp2.status).toBe(200);
    expect(cluster.getRows('suppliers')[0].outstandingPayable).toBe(300);
    expect(cluster.getRows('supplier_invoices')[0].balanceDue).toBe(300);

    // Concurrent customer AR payments of 350 + 250 against 1000 balance (ignoring stale client balanceAfter)
    const [cp1, cp2] = await Promise.all([
      h.postJson('/api/erp/credit/payment', { idempotencyKey: 'cp_1', txId: 'cctx_1', customerId: 'cust_pay', customerName: 'Aarav', locationId: 'loc_main', amount: 350, paymentMode: 'cash', balanceAfter: 999999 }, mgrAuth),
      h.postJson('/api/erp/credit/payment', { idempotencyKey: 'cp_2', txId: 'cctx_2', customerId: 'cust_pay', customerName: 'Aarav', locationId: 'loc_main', amount: 250, paymentMode: 'cash', balanceAfter: 0 }, mgrAuth),
    ]);
    expect(cp1.status).toBe(200);
    expect(cp2.status).toBe(200);
    expect(cluster.getRows('customer_credit_accounts')[0].outstandingBalance).toBe(400);
    expect(cluster.getRows('customers')[0].outstandingBalance).toBe(400);
    const balancesAfter = cluster.getRows('customer_credit_txs').map((t) => Number(t.balanceAfter)).sort((a, b) => a - b);
    expect(balancesAfter[0]).toBe(400);
    assertMySqlDbInvariants(cluster, 'V10-06-07');
  });

  // ---------------------------------------------------------------------------
  // 8. TRANSFER 1-UNIT CONCURRENT RECEIPT RACE (MySQL)
  // ---------------------------------------------------------------------------
  it('V10-08 [MySQL]: two concurrent receipts of a 1-unit in-transit transfer allow strictly 1 (no double receipt)', async () => {
    const cluster = new AcidSqlCluster();
    seedMySqlStaff(cluster);
    const fab = makeFabric({ stockByLocation: { loc_main: 0, loc_branch_2: 0 } });
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('stock_balances', [
      makeBalanceRow({ fabricId: fab.id, branchId: 'loc_main', qty: 0, avgCost: 100, inTransitQty: 1 }),
    ]);
    cluster.seedTable('stock_transfer_notes', [
      {
        id: 'stn_1u',
        stnNumber: 'STN-1U',
        sourceLocationId: 'loc_main',
        destinationLocationId: 'loc_branch_2',
        status: 'in_transit',
        inTransitDispatched: 1,
        items: [{ fabricId: fab.id, fabricName: fab.name, metersToTransfer: 1, unitCostPrice: 100 }],
      },
    ]);
    const h = await createHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const adminAuth = await login(h.postJson, 'admin', 'admin_pass_123');

    const body = (k: string) => ({
      idempotencyKey: `v10_rcv_${k}`,
      transferId: 'stn_1u',
      stnNumber: 'STN-1U',
      fromBranchId: 'loc_main',
      toBranchId: 'loc_branch_2',
      items: [{ fabricId: fab.id, fabricName: fab.name, metersToTransfer: 1, unitCostPrice: 100 }],
    });
    const [r1, r2] = await Promise.all([
      h.postJson('/api/erp/transfers/receive', body('A'), adminAuth),
      h.postJson('/api/erp/transfers/receive', body('B'), adminAuth),
    ]);
    expect([r1.status, r2.status].sort((x, y) => x - y)).toEqual([200, 409]);
    const orig = cluster.getRows('stock_balances').find((b) => b.branchId === 'loc_main');
    const dest = cluster.getRows('stock_balances').find((b) => b.branchId === 'loc_branch_2');
    expect(orig?.inTransitQty).toBe(0);
    expect(dest?.onHandQty).toBe(1);
    assertMySqlDbInvariants(cluster, 'V10-08');
  });

  // ---------------------------------------------------------------------------
  // 9. CASH SHIFT & FISCAL PERIOD CLOSING RACE (MySQL)
  // ---------------------------------------------------------------------------
  it('V10-09 [MySQL]: rejects posting into a closed shift and serializes concurrent journal post vs fiscal period close', async () => {
    const cluster = new AcidSqlCluster();
    seedMySqlStaff(cluster);
    const fab = makeFabric({ stockByLocation: { loc_main: 5 } });
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('stock_balances', [
      makeBalanceRow({ fabricId: fab.id, branchId: 'loc_main', qty: 5, avgCost: 100 }),
    ]);
    cluster.seedTable('pos_shifts', [
      { id: 'shift_closed_1', locationId: 'loc_main', status: 'closed', cashSales: 0, totalSalesAmount: 0 },
    ]);
    const h = await createHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const adminAuth = await login(h.postJson, 'admin', 'admin_pass_123');

    // Sale targeting closed shift MUST fail with 409 SHIFT_CLOSED
    const closedShiftSale = await h.postJson(
      '/api/erp/sales/post',
      {
        idempotencyKey: 'v10_closed_shift_sale',
        activeShift: { id: 'shift_closed_1', locationId: 'loc_main', status: 'open' }, // spoofed client status
        sale: {
          id: 'sale_closed_shift',
          invoiceNumber: 'INV-CLSH-1',
          locationId: 'loc_main',
          customerName: 'Walk-in',
          customerPhone: '',
          date: TEST_DATE,
          items: [{ fabric: fab, quantity: 1, unitPrice: 200, discountPercent: 0, taxRatePercent: 0 }],
          subtotal: 200,
          discountTotal: 0,
          taxTotal: 0,
          grandTotal: 200,
          payments: { cash: 200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
          paymentStatus: 'paid',
          cashierName: 'Super Admin',
        },
      },
      adminAuth
    );
    expect(closedShiftSale.status).toBe(409);
    expect(String(closedShiftSale.data.error)).toContain('SHIFT_CLOSED');
    expect(cluster.getRows('sales')).toHaveLength(0);

    // Concurrent manual journal post vs fiscal period close on same period
    const fp = buildDefaultFiscalPeriod(TEST_DATE);
    const [closeRes, postRes] = await Promise.all([
      h.postJson('/api/erp/accounting/close-period', { fiscalPeriod: fp, locationId: 'loc_main', idempotencyKey: 'v10_fp_close' }, adminAuth),
      h.postJson(
        '/api/erp/accounting/journal',
        {
          idempotencyKey: 'v10_fp_race_je',
          entry: {
            locationId: 'loc_main',
            postingDate: TEST_DATE,
            sourceModule: 'manual',
            sourceDocumentId: 'doc_fp_race',
            description: 'Race against period close',
            lines: [
              { controlType: 'cash', debit: 100, credit: 0, locationId: 'loc_main' },
              { controlType: 'sales_revenue', debit: 0, credit: 100, locationId: 'loc_main' },
            ],
          },
        },
        adminAuth
      ),
    ]);
    expect(closeRes.status).toBe(200);
    // Because fiscal_periods is locked FOR UPDATE before close reads entries and before JE insert:
    // Either post committed BEFORE close (200) OR post ran AFTER close and got 409 FISCAL_PERIOD_CLOSED.
    expect([200, 409]).toContain(postRes.status);
    if (postRes.status === 409) {
      expect(String(postRes.data.error)).toContain('FISCAL_PERIOD_CLOSED');
    }

    // Any subsequent post after close is strictly rejected 409 FISCAL_PERIOD_CLOSED
    const afterClose = await h.postJson(
      '/api/erp/accounting/journal',
      {
        idempotencyKey: 'v10_fp_after_je',
        entry: {
          locationId: 'loc_main',
          postingDate: TEST_DATE,
          sourceModule: 'manual',
          sourceDocumentId: 'doc_fp_after',
          description: 'After close',
          lines: [
            { controlType: 'cash', debit: 50, credit: 0, locationId: 'loc_main' },
            { controlType: 'sales_revenue', debit: 0, credit: 50, locationId: 'loc_main' },
          ],
        },
      },
      adminAuth
    );
    expect(afterClose.status).toBe(409);
    expect(String(afterClose.data.error)).toContain('FISCAL_PERIOD_CLOSED');
    assertMySqlDbInvariants(cluster, 'V10-09');
  });

  // ---------------------------------------------------------------------------
  // 10. MANUAL JOURNAL BRANCH INTEGRITY (MySQL)
  // ---------------------------------------------------------------------------
  it('V10-10 [MySQL]: manual journal rejects mixed-branch lines (even for super_admin/global accountant), null/blank line branch, and unauthorized branch', async () => {
    const cluster = new AcidSqlCluster();
    seedMySqlStaff(cluster);
    const h = await createHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const adminAuth = await login(h.postJson, 'admin', 'admin_pass_123');
    const acctAuth = await login(h.postJson, 'acct_all', 'acct_pass_123');

    const baseEntry = (lines: any[], loc = 'loc_main') => ({
      idempotencyKey: `v10_mj_${Math.random().toString(36).slice(2, 8)}`,
      entry: {
        locationId: loc,
        postingDate: TEST_DATE,
        sourceModule: 'manual',
        sourceDocumentId: 'doc_mj',
        description: 'Branch integrity check',
        lines,
      },
    });

    // super_admin mixed branch: header=loc_main, line=loc_branch_2 -> 403 MIXED_BRANCH_JOURNAL_DENIED
    const rAdminMix = await h.postJson(
      '/api/erp/accounting/journal',
      baseEntry([
        { controlType: 'cash', debit: 100, credit: 0, locationId: 'loc_main' },
        { controlType: 'sales_revenue', debit: 0, credit: 100, locationId: 'loc_branch_2' },
      ]),
      adminAuth
    );
    expect(rAdminMix.status).toBe(403);
    expect(rAdminMix.data.code).toBe('MIXED_BRANCH_JOURNAL_DENIED');

    // global accountant mixed branch -> 403 MIXED_BRANCH_JOURNAL_DENIED
    const rAcctMix = await h.postJson(
      '/api/erp/accounting/journal',
      baseEntry([
        { controlType: 'cash', debit: 100, credit: 0, locationId: 'loc_main' },
        { controlType: 'sales_revenue', debit: 0, credit: 100, locationId: 'loc_branch_2' },
      ]),
      acctAuth
    );
    expect(rAcctMix.status).toBe(403);
    expect(rAcctMix.data.code).toBe('MIXED_BRANCH_JOURNAL_DENIED');

    // explicit null line locationId -> 400 JOURNAL_BRANCH_DENIED
    const rNull = await h.postJson(
      '/api/erp/accounting/journal',
      baseEntry([
        { controlType: 'cash', debit: 100, credit: 0, locationId: null },
        { controlType: 'sales_revenue', debit: 0, credit: 100, locationId: 'loc_main' },
      ]),
      adminAuth
    );
    expect(rNull.status).toBe(400);
    expect(rNull.data.code).toBe('JOURNAL_BRANCH_DENIED');

    // explicit blank line locationId -> 400 JOURNAL_BRANCH_DENIED
    const rBlank = await h.postJson(
      '/api/erp/accounting/journal',
      baseEntry([
        { controlType: 'cash', debit: 100, credit: 0, locationId: '   ' },
        { controlType: 'sales_revenue', debit: 0, credit: 100, locationId: 'loc_main' },
      ]),
      adminAuth
    );
    expect(rBlank.status).toBe(400);
    expect(rBlank.data.code).toBe('JOURNAL_BRANCH_DENIED');

    // valid matching single-branch journal -> 200
    const rOk = await h.postJson(
      '/api/erp/accounting/journal',
      baseEntry([
        { controlType: 'cash', debit: 100, credit: 0, locationId: 'loc_main' },
        { controlType: 'sales_revenue', debit: 0, credit: 100 }, // omitted undefined inherits header cleanly
      ]),
      adminAuth
    );
    expect(rOk.status).toBe(200);
    expect(cluster.getRows('journal_entries')).toHaveLength(1);
    assertMySqlDbInvariants(cluster, 'V10-10');
  });

  // ---------------------------------------------------------------------------
  // 11. AVCO COSTING RACE (MySQL)
  // ---------------------------------------------------------------------------
  it('V10-11 [MySQL]: concurrent receipts of 10 @ 100 and 10 @ 200 yield exact AVCO = 150 and valuation = 3000', async () => {
    const cluster = new AcidSqlCluster();
    seedMySqlStaff(cluster);
    const fab = makeFabric();
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('suppliers', [{ id: 'sup_avco', name: 'Mill AVCO', totalPurchases: 0, paidAmount: 0, outstandingPayable: 0 }]);
    cluster.seedTable('inward_purchase_orders', [
      { id: 'po_avco_1', poNumber: 'PO-AVCO-1', supplierId: 'sup_avco', supplierName: 'Mill AVCO', locationId: 'loc_main', status: 'approved', items: [{ id: 'p1', fabricId: fab.id, orderedMeters: 10, receivedMeters: 0, unitCostRate: 100 }] },
      { id: 'po_avco_2', poNumber: 'PO-AVCO-2', supplierId: 'sup_avco', supplierName: 'Mill AVCO', locationId: 'loc_main', status: 'approved', items: [{ id: 'p2', fabricId: fab.id, orderedMeters: 10, receivedMeters: 0, unitCostRate: 200 }] },
    ]);
    const h = await createHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const mgrAuth = await login(h.postJson, 'mgr_a', 'mgr_a_123');

    const [r1, r2] = await Promise.all([
      h.postJson('/api/erp/purchasing/grn', {
        idempotencyKey: 'avco_1',
        grn: { id: 'grn_avco_1', grnNumber: 'GRN-A1', purchaseOrderId: 'po_avco_1', poNumber: 'PO-AVCO-1', supplierId: 'sup_avco', supplierName: 'Mill AVCO', locationId: 'loc_main', date: TEST_DATE, items: [{ id: 'ga1', poItemId: 'p1', fabricId: fab.id, fabricName: fab.name, acceptedMeters: 10, unitCostRate: 100 }], totalAcceptedAmount: 1000 },
      }, mgrAuth),
      h.postJson('/api/erp/purchasing/grn', {
        idempotencyKey: 'avco_2',
        grn: { id: 'grn_avco_2', grnNumber: 'GRN-A2', purchaseOrderId: 'po_avco_2', poNumber: 'PO-AVCO-2', supplierId: 'sup_avco', supplierName: 'Mill AVCO', locationId: 'loc_main', date: TEST_DATE, items: [{ id: 'ga2', poItemId: 'p2', fabricId: fab.id, fabricName: fab.name, acceptedMeters: 10, unitCostRate: 200 }], totalAcceptedAmount: 2000 },
      }, mgrAuth),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const bal = cluster.getRows('stock_balances')[0];
    expect(bal.onHandQty).toBe(20);
    expect(bal.avgUnitCost).toBeCloseTo(150, 2);
    expect(bal.totalValuation).toBeCloseTo(3000, 2);
    assertMySqlDbInvariants(cluster, 'V10-11');
  });

  // ---------------------------------------------------------------------------
  // 12. MULTI-VARIANT SHARED BARCODE RACE (MySQL)
  // ---------------------------------------------------------------------------
  it('V10-12 [MySQL]: shared barcode isolates Red/M from Red/L and Blue/M and serializes concurrent same-variant sales', async () => {
    const cluster = new AcidSqlCluster();
    seedMySqlStaff(cluster);
    const fab = makeFabric({
      id: 'fab_tshirt',
      code: 'TS-01',
      barcode: 'TSHIRT001',
      name: 'Cotton Tee',
      stockByLocation: { loc_main: 3 },
      variants: [
        { id: 'var_red_m', color: 'Red', size: 'M', barcode: 'TSHIRT001', stockByLocation: { loc_main: 1 } },
        { id: 'var_red_l', color: 'Red', size: 'L', barcode: 'TSHIRT001', stockByLocation: { loc_main: 1 } },
        { id: 'var_blue_m', color: 'Blue', size: 'M', barcode: 'TSHIRT001', stockByLocation: { loc_main: 1 } },
      ] as any,
    });
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('stock_balances', [
      makeBalanceRow({ fabricId: fab.id, variantId: 'var_red_m', branchId: 'loc_main', qty: 1, avgCost: 100 }),
      makeBalanceRow({ fabricId: fab.id, variantId: 'var_red_l', branchId: 'loc_main', qty: 1, avgCost: 100 }),
      makeBalanceRow({ fabricId: fab.id, variantId: 'var_blue_m', branchId: 'loc_main', qty: 1, avgCost: 100 }),
    ]);
    const h = await createHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const auth = await login(h.postJson, 'cash_a', 'cash_pass_123');

    const buyRedM = (k: string) => ({
      idempotencyKey: `v10_var_${k}`,
      sale: {
        id: `sale_var_${k}`,
        invoiceNumber: `INV-VAR-${k}`,
        locationId: 'loc_main',
        customerName: 'Walk-in',
        customerPhone: '',
        date: TEST_DATE,
        items: [{ fabric: fab, variantId: 'var_red_m', quantity: 1, unitPrice: 200, discountPercent: 0, taxRatePercent: 0 }],
        subtotal: 200,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 200,
        payments: { cash: 200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
        paymentStatus: 'paid',
        cashierName: 'Cashier A',
      },
    });
    const [a, b] = await Promise.all([
      h.postJson('/api/erp/sales/post', buyRedM('1'), auth),
      h.postJson('/api/erp/sales/post', buyRedM('2'), auth),
    ]);
    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 409]);
    const bals = cluster.getRows('stock_balances');
    expect(bals.find((x) => x.variantId === 'var_red_m')?.onHandQty).toBe(0);
    expect(bals.find((x) => x.variantId === 'var_red_l')?.onHandQty).toBe(1);
    expect(bals.find((x) => x.variantId === 'var_blue_m')?.onHandQty).toBe(1);
    assertMySqlDbInvariants(cluster, 'V10-12');
  });

  // ---------------------------------------------------------------------------
  // 13. OFFLINE QUEUE TAMPER & RETRY ATTACK (MySQL)
  // ---------------------------------------------------------------------------
  it('V10-13 [MySQL]: offline retry rejects tampered payload reuse (409) and tampered price (403), while clean retry replays safely', async () => {
    const cluster = new AcidSqlCluster();
    seedMySqlStaff(cluster);
    const fab = makeFabric({ stockByLocation: { loc_main: 10 }, retailPrice: 200 });
    cluster.seedTable('fabrics', [fab]);
    cluster.seedTable('stock_balances', [
      makeBalanceRow({ fabricId: fab.id, branchId: 'loc_main', qty: 10, avgCost: 100 }),
    ]);
    const h = await createHarness({ mysql: cluster, provider: 'mysql' });
    closers.push(h.close);
    const auth = await login(h.postJson, 'cash_a', 'cash_pass_123');

    const cleanBody = {
      idempotencyKey: 'v10_offline_key_1',
      sale: {
        id: 'sale_off_1',
        invoiceNumber: 'INV-OFF-1',
        locationId: 'loc_main',
        customerName: 'Walk-in',
        customerPhone: '',
        date: TEST_DATE,
        items: [{ fabric: fab, quantity: 1, unitPrice: 200, discountPercent: 0, taxRatePercent: 0 }],
        subtotal: 200,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 200,
        payments: { cash: 200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
        paymentStatus: 'paid',
        cashierName: 'Cashier A',
      },
    };
    const first = await h.postJson('/api/erp/sales/post', cleanBody, auth);
    expect(first.status).toBe(200);

    // Same key, tampered qty/price -> 409 IDEMPOTENCY_PAYLOAD_MISMATCH
    const tamperedReplay = await h.postJson(
      '/api/erp/sales/post',
      {
        ...cleanBody,
        sale: { ...cleanBody.sale, items: [{ fabric: fab, quantity: 5, unitPrice: 1, discountPercent: 0, taxRatePercent: 0 }], subtotal: 5, grandTotal: 5, payments: { cash: 5, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 } },
      },
      auth
    );
    expect(tamperedReplay.status).toBe(409);
    expect(tamperedReplay.data.code).toBe('IDEMPOTENCY_PAYLOAD_MISMATCH');

    // Fresh key, tampered price -> 403 PRICE_TAMPERING_DETECTED
    const tamperedPrice = await h.postJson(
      '/api/erp/sales/post',
      {
        idempotencyKey: 'v10_offline_tamper_price',
        sale: { ...cleanBody.sale, id: 'sale_off_bad', invoiceNumber: 'INV-OFF-BAD', items: [{ fabric: fab, quantity: 1, unitPrice: 10, discountPercent: 0, taxRatePercent: 0 }], subtotal: 10, grandTotal: 10, payments: { cash: 10, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 } },
      },
      auth
    );
    expect(tamperedPrice.status).toBe(403);
    expect(String(tamperedPrice.data.error)).toContain('PRICE_TAMPERING');

    // Clean replay -> 200 duplicate_ignored
    const replay = await h.postJson('/api/erp/sales/post', cleanBody, auth);
    expect(replay.status).toBe(200);
    expect(replay.data.status).toBe('duplicate_ignored');
    expect(cluster.getRows('sales')).toHaveLength(1);
    assertMySqlDbInvariants(cluster, 'V10-13');
  });

  // ---------------------------------------------------------------------------
  // 14. TRANSACTION FAILURE INJECTION MATRIX (MySQL)
  // ---------------------------------------------------------------------------
  it('V10-14 [MySQL]: injected mid-tx failures across stock_movements, journal_lines, sales, and audit_events roll back 100% cleanly', async () => {
    for (const failTable of ['stock_movements', 'journal_lines', 'sales', 'audit_events']) {
      const cluster = new AcidSqlCluster();
      seedMySqlStaff(cluster);
      const fab = makeFabric({ stockByLocation: { loc_main: 5 } });
      cluster.seedTable('fabrics', [fab]);
      cluster.seedTable('stock_balances', [
        makeBalanceRow({ fabricId: fab.id, branchId: 'loc_main', qty: 5, avgCost: 100 }),
      ]);
      cluster.addFault({
        id: `fault_${failTable}`,
        table: failTable,
        op: 'INSERT',
        errorCode: 'ER_DISK_FULL',
        errorMessage: `Injected crash on ${failTable}`,
        once: true,
      });
      const h = await createHarness({ mysql: cluster, provider: 'mysql' });
      closers.push(h.close);
      const auth = await login(h.postJson, 'cash_a', 'cash_pass_123');

      const res = await h.postJson(
        '/api/erp/sales/post',
        {
          idempotencyKey: `v10_fail_${failTable}`,
          sale: {
            id: `sale_fail_${failTable}`,
            invoiceNumber: `INV-FAIL-${failTable}`,
            locationId: 'loc_main',
            customerName: 'Walk-in',
            customerPhone: '',
            date: TEST_DATE,
            items: [{ fabric: fab, quantity: 2, unitPrice: 200, discountPercent: 0, taxRatePercent: 0 }],
            subtotal: 400,
            discountTotal: 0,
            taxTotal: 0,
            grandTotal: 400,
            payments: { cash: 400, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
            paymentStatus: 'paid',
            cashierName: 'Cashier A',
          },
        },
        auth
      );
      expect(res.status, `fault on ${failTable}`).toBeGreaterThanOrEqual(400);
      expect(cluster.getRows('stock_balances')[0].onHandQty, `rollback stock on ${failTable}`).toBe(5);
      expect(cluster.getRows('sales'), `rollback sales on ${failTable}`).toHaveLength(0);
      expect(cluster.getRows('stock_movements'), `rollback movements on ${failTable}`).toHaveLength(0);
      expect(cluster.getRows('journal_entries'), `rollback JE on ${failTable}`).toHaveLength(0);
      expect(cluster.getRows('journal_lines'), `rollback JL on ${failTable}`).toHaveLength(0);
      expect(cluster.getRows('audit_events'), `rollback audit on ${failTable}`).toHaveLength(0);
      expect(cluster.getRows('sync_idempotency_keys'), `rollback idem on ${failTable}`).toHaveLength(0);
      assertMySqlDbInvariants(cluster, `V10-14-${failTable}`);
    }
  });

  // ---------------------------------------------------------------------------
  // 15. FIRESTORE TRANSACTIONAL CONCURRENCY & PARITY SUITE
  // ---------------------------------------------------------------------------
  it('V10-FS-01 [Firestore]: last-unit sale race, 10-way idempotency race, and variant isolation maintain invariants under optimistic retries', async () => {
    const fs = new AcidFirestoreCluster();
    await seedFirestoreStaff(fs);
    const fab = makeFabric({
      id: 'fab_fs_1',
      barcode: 'FSBAR001',
      stockByLocation: { loc_main: 10 },
      variants: [
        { id: 'v_rm', color: 'Red', size: 'M', barcode: 'FSBAR001', stockByLocation: { loc_main: 1 } },
        { id: 'v_bl', color: 'Blue', size: 'L', barcode: 'FSBAR001', stockByLocation: { loc_main: 1 } },
      ] as any,
    });
    fs.seedDoc('fabrics', fab.id, fab);
    fs.seedDoc('stockBalances', 'fab_fs_1__v_rm__wh_loc_main_showroom', makeBalanceRow({ fabricId: fab.id, variantId: 'v_rm', branchId: 'loc_main', qty: 1, avgCost: 100 }));
    fs.seedDoc('stockBalances', 'fab_fs_1__v_bl__wh_loc_main_showroom', makeBalanceRow({ fabricId: fab.id, variantId: 'v_bl', branchId: 'loc_main', qty: 1, avgCost: 100 }));
    fs.seedDoc('stockBalances', 'fab_fs_1__base__wh_loc_main_showroom', makeBalanceRow({ fabricId: fab.id, branchId: 'loc_main', qty: 10, avgCost: 100 }));

    const h = await createHarness({ firestore: fs, provider: 'firestore' });
    closers.push(h.close);
    const auth = await login(h.postJson, 'cash_a', 'cash_pass_123');

    // Last-unit shared-barcode variant race (v_rm only)
    const buyVar = (k: string) => ({
      idempotencyKey: `fs_v10_var_${k}`,
      sale: {
        id: `fs_sale_var_${k}`,
        invoiceNumber: `FS-INV-${k}`,
        locationId: 'loc_main',
        customerName: 'Walk-in',
        customerPhone: '',
        date: TEST_DATE,
        items: [{ fabric: fab, variantId: 'v_rm', quantity: 1, unitPrice: 200, discountPercent: 0, taxRatePercent: 0 }],
        subtotal: 200,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 200,
        payments: { cash: 200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
        paymentStatus: 'paid',
        cashierName: 'Cashier A',
      },
    });
    const [va, vb] = await Promise.all([
      h.postJson('/api/erp/sales/post', buyVar('A'), auth),
      h.postJson('/api/erp/sales/post', buyVar('B'), auth),
    ]);
    expect([va.status, vb.status].sort((x, y) => x - y)).toEqual([200, 409]);
    expect(fs.getDoc('stockBalances', 'fab_fs_1__v_rm__wh_loc_main_showroom')?.onHandQty).toBe(0);
    expect(fs.getDoc('stockBalances', 'fab_fs_1__v_bl__wh_loc_main_showroom')?.onHandQty).toBe(1);

    // 10-way identical idempotency race
    const dupBody = {
      idempotencyKey: 'fs_v10_10way',
      sale: {
        id: 'fs_sale_10way',
        invoiceNumber: 'FS-INV-10WAY',
        locationId: 'loc_main',
        customerName: 'Walk-in',
        customerPhone: '',
        date: TEST_DATE,
        items: [{ fabric: fab, quantity: 1, unitPrice: 200, discountPercent: 0, taxRatePercent: 0 }],
        subtotal: 200,
        discountTotal: 0,
        taxTotal: 0,
        grandTotal: 200,
        payments: { cash: 200, card: 0, cheque: 0, creditHandExchange: 0, upiOnline: 0 },
        paymentStatus: 'paid',
        cashierName: 'Cashier A',
      },
    };
    const ten = await Promise.all(Array.from({ length: 10 }, () => h.postJson('/api/erp/sales/post', dupBody, auth)));
    expect(ten.every((r) => r.status === 200)).toBe(true);
    expect(ten.filter((r) => r.data.status === 'applied')).toHaveLength(1);
    expect(ten.filter((r) => r.data.status === 'duplicate_ignored')).toHaveLength(9);
    expect(fs.getDoc('stockBalances', 'fab_fs_1__base__wh_loc_main_showroom')?.onHandQty).toBe(9);
    expect(fs.transactionAttemptCount).toBeGreaterThanOrEqual(10);
    assertFirestoreDbInvariants(fs, 'V10-FS-01');
  });

  it('V10-FS-02 [Firestore]: transfer 1-unit double-receipt race, AVCO 10@100+10@200, and manual journal mixed-branch rejection', async () => {
    const fs = new AcidFirestoreCluster();
    await seedFirestoreStaff(fs);
    const fab = makeFabric({ id: 'fab_fs_2', stockByLocation: { loc_main: 0, loc_branch_2: 0 } });
    fs.seedDoc('fabrics', fab.id, fab);
    fs.seedDoc('stockBalances', 'fab_fs_2__base__wh_loc_main_showroom', makeBalanceRow({ fabricId: fab.id, branchId: 'loc_main', qty: 0, avgCost: 100, inTransitQty: 1 }));
    fs.seedDoc('stockTransferNotes', 'stn_fs_1u', {
      id: 'stn_fs_1u',
      stnNumber: 'STN-FS-1U',
      sourceLocationId: 'loc_main',
      destinationLocationId: 'loc_branch_2',
      status: 'in_transit',
      inTransitDispatched: true,
      items: [{ fabricId: fab.id, fabricName: fab.name, metersToTransfer: 1, unitCostPrice: 100 }],
    });
    fs.seedDoc('suppliers', 'sup_fs', { id: 'sup_fs', name: 'FS Mill', totalPurchases: 0, paidAmount: 0, outstandingPayable: 0 });
    fs.seedDoc('inwardPurchaseOrders', 'po_fs_1', { id: 'po_fs_1', poNumber: 'PO-FS-1', supplierId: 'sup_fs', supplierName: 'FS Mill', locationId: 'loc_main', status: 'approved', items: [{ id: 'p1', fabricId: fab.id, orderedMeters: 10, receivedMeters: 0, unitCostRate: 100 }] });
    fs.seedDoc('inwardPurchaseOrders', 'po_fs_2', { id: 'po_fs_2', poNumber: 'PO-FS-2', supplierId: 'sup_fs', supplierName: 'FS Mill', locationId: 'loc_main', status: 'approved', items: [{ id: 'p2', fabricId: fab.id, orderedMeters: 10, receivedMeters: 0, unitCostRate: 200 }] });

    const h = await createHarness({ firestore: fs, provider: 'firestore' });
    closers.push(h.close);
    const adminAuth = await login(h.postJson, 'admin', 'admin_pass_123');

    // Concurrent 1-unit transfer receipt
    const rcv = (k: string) => ({
      idempotencyKey: `fs_rcv_${k}`,
      transferId: 'stn_fs_1u',
      stnNumber: 'STN-FS-1U',
      fromBranchId: 'loc_main',
      toBranchId: 'loc_branch_2',
      items: [{ fabricId: fab.id, fabricName: fab.name, metersToTransfer: 1, unitCostPrice: 100 }],
    });
    const [tr1, tr2] = await Promise.all([
      h.postJson('/api/erp/transfers/receive', rcv('A'), adminAuth),
      h.postJson('/api/erp/transfers/receive', rcv('B'), adminAuth),
    ]);
    expect([tr1.status, tr2.status].sort((x, y) => x - y)).toEqual([200, 409]);
    expect(fs.getDoc('stockBalances', 'fab_fs_2__base__wh_loc_main_showroom')?.inTransitQty).toBe(0);
    expect(fs.getDoc('stockBalances', 'fab_fs_2__base__wh_loc_branch_2_showroom')?.onHandQty).toBe(1);

    // Concurrent GRNs -> AVCO = 150 on fresh SKU
    const fabAvco = makeFabric({ id: 'fab_fs_avco', stockByLocation: { loc_main: 0 } });
    fs.seedDoc('fabrics', fabAvco.id, fabAvco);
    fs.seedDoc('inwardPurchaseOrders', 'po_fs_a1', { id: 'po_fs_a1', poNumber: 'PO-FSA1', supplierId: 'sup_fs', supplierName: 'FS Mill', locationId: 'loc_main', status: 'approved', items: [{ id: 'pa1', fabricId: fabAvco.id, orderedMeters: 10, receivedMeters: 0, unitCostRate: 100 }] });
    fs.seedDoc('inwardPurchaseOrders', 'po_fs_a2', { id: 'po_fs_a2', poNumber: 'PO-FSA2', supplierId: 'sup_fs', supplierName: 'FS Mill', locationId: 'loc_main', status: 'approved', items: [{ id: 'pa2', fabricId: fabAvco.id, orderedMeters: 10, receivedMeters: 0, unitCostRate: 200 }] });
    const [g1, g2] = await Promise.all([
      h.postJson('/api/erp/purchasing/grn', { idempotencyKey: 'fs_avco_1', grn: { id: 'grn_fs_a1', grnNumber: 'G-A1', purchaseOrderId: 'po_fs_a1', poNumber: 'PO-FSA1', supplierId: 'sup_fs', supplierName: 'FS Mill', locationId: 'loc_main', date: TEST_DATE, items: [{ id: 'ga1', poItemId: 'pa1', fabricId: fabAvco.id, fabricName: fabAvco.name, acceptedMeters: 10, unitCostRate: 100 }], totalAcceptedAmount: 1000 } }, adminAuth),
      h.postJson('/api/erp/purchasing/grn', { idempotencyKey: 'fs_avco_2', grn: { id: 'grn_fs_a2', grnNumber: 'G-A2', purchaseOrderId: 'po_fs_a2', poNumber: 'PO-FSA2', supplierId: 'sup_fs', supplierName: 'FS Mill', locationId: 'loc_main', date: TEST_DATE, items: [{ id: 'ga2', poItemId: 'pa2', fabricId: fabAvco.id, fabricName: fabAvco.name, acceptedMeters: 10, unitCostRate: 200 }], totalAcceptedAmount: 2000 } }, adminAuth),
    ]);
    expect(g1.status).toBe(200);
    expect(g2.status).toBe(200);
    const avcoBal = fs.getDoc('stockBalances', 'fab_fs_avco__base__wh_loc_main_back_store');
    expect(avcoBal?.onHandQty).toBe(20);
    expect(avcoBal?.avgUnitCost).toBeCloseTo(150, 2);

    // Mixed-branch & null/blank manual journal rejection on Firestore
    const mixRes = await h.postJson(
      '/api/erp/accounting/journal',
      {
        idempotencyKey: 'fs_mj_mix',
        entry: {
          locationId: 'loc_main',
          postingDate: TEST_DATE,
          sourceModule: 'manual',
          sourceDocumentId: 'doc_fs_mix',
          description: 'Mixed branch attempt',
          lines: [
            { controlType: 'cash', debit: 100, credit: 0, locationId: 'loc_main' },
            { controlType: 'sales_revenue', debit: 0, credit: 100, locationId: 'loc_branch_2' },
          ],
        },
      },
      adminAuth
    );
    expect(mixRes.status).toBe(403);
    expect(mixRes.data.code).toBe('MIXED_BRANCH_JOURNAL_DENIED');

    const nullRes = await h.postJson(
      '/api/erp/accounting/journal',
      {
        idempotencyKey: 'fs_mj_null',
        entry: {
          locationId: 'loc_main',
          postingDate: TEST_DATE,
          sourceModule: 'manual',
          sourceDocumentId: 'doc_fs_null',
          description: 'Null line branch attempt',
          lines: [
            { controlType: 'cash', debit: 100, credit: 0, locationId: null },
            { controlType: 'sales_revenue', debit: 0, credit: 100, locationId: 'loc_main' },
          ],
        },
      },
      adminAuth
    );
    expect(nullRes.status).toBe(400);
    expect(nullRes.data.code).toBe('JOURNAL_BRANCH_DENIED');
    assertFirestoreDbInvariants(fs, 'V10-FS-02');
  });
});
