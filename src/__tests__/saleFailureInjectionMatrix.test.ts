import http from 'http';
import express from 'express';
import { afterAll, describe, expect, it } from 'vitest';
import { buildDefaultFiscalPeriod } from '../erp/accountingEngine';
import { hashSecretScrypt } from '../server/erpAuth';
import { registerErpServerRoutes } from '../server/erpRoutes';
import { AcidSqlCluster } from '../test-utils/acidSqlCluster';
import { FabricItem } from '../types';

const SIGNING_SECRET = 'failure_injection_matrix_secret_32_bytes_min';

function makeFabric(id: string, code: string, name: string, costPrice = 1000): FabricItem {
  return {
    id,
    code,
    barcode: `890000${code}`,
    name,
    category: 'Wool',
    weave: 'Twill',
    color: 'Navy',
    colorHex: '#1e3a8a',
    widthInches: 58,
    gsm: 260,
    rollId: 'R-10',
    batchNumber: 'B-10',
    unit: 'meters',
    stockByLocation: { loc_main: 10 },
    costPrice,
    retailPrice: 2000,
    wholesalePrice: 1600,
    minWholesaleQty: 20,
    taxRatePercent: 5,
    hsnCode: '5111',
    featuredImage: '',
    description: name,
  };
}

interface ConnectionHookState {
  failBeforeTransactionOnce: boolean;
  failBeforeCommitOnce: boolean;
  failAfterCommitBeforeResponseOnce: boolean;
}

async function createMatrixHarness(cluster: AcidSqlCluster, hookState: ConnectionHookState) {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  registerErpServerRoutes({
    app,
    signingSecret: SIGNING_SECRET,
    apiRateLimiter: (_req, _res, next) => next(),
    getMysqlConfig: () => ({ host: '127.0.0.1', port: 3306, activeProvider: 'mysql' }),
    isPrivateOrRestrictedHost: () => null,
    formatMySqlError: (err) => err?.message || 'MySQL Error',
    createConnection: async () => {
      if (hookState.failBeforeTransactionOnce) {
        hookState.failBeforeTransactionOnce = false;
        const err = new Error('PRE_TX_FAILURE: Simulated connection failure before BEGIN') as Error & { code: string };
        err.code = 'ECONNRESET';
        throw err;
      }
      const conn = await cluster.createConnection();
      const origCommit = conn.commit.bind(conn);
      conn.commit = async () => {
        if (hookState.failBeforeCommitOnce) {
          hookState.failBeforeCommitOnce = false;
          const err = new Error('PRE_COMMIT_FAILURE: Simulated crash immediately before COMMIT') as Error & { code: string };
          err.code = 'ER_LOCK_WAIT_TIMEOUT';
          throw err;
        }
        await origCommit();
        if (hookState.failAfterCommitBeforeResponseOnce) {
          hookState.failAfterCommitBeforeResponseOnce = false;
          const err = new Error('POST_COMMIT_BEFORE_HTTP_RESPONSE: Simulated gateway drop after COMMIT') as Error & { code: string };
          err.code = 'PROTOCOL_CONNECTION_LOST';
          throw err;
        }
      };
      return conn;
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind ephemeral HTTP port');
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
    baseUrl,
    postJson,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function seedFixtureCluster() {
  const cluster = new AcidSqlCluster();
  const cashierCred = hashSecretScrypt('cash_pass_123');
  cluster.seedTable('staff_users', [
    { id: 'usr_cashier', name: 'Cashier Amara', username: 'cashier1', role: 'cashier', assignedLocationId: 'loc_main', active: 1 },
  ]);
  cluster.seedTable('staff_credentials_private', [
    { staffId: 'usr_cashier', username: 'cashier1', passwordHash: cashierCred.hash, credentialSalt: cashierCred.salt },
  ]);
  cluster.seedTable('store_settings', [
    { id: 'store_main', featureModules: JSON.stringify({ negativeStockAllowed: false }) },
  ]);
  cluster.seedTable('fiscal_periods', [buildDefaultFiscalPeriod('2026-11-15')]);

  const fabSale = makeFabric('fab_sale_1', 'FS-01', 'Merino Suiting', 1000);
  const fabExch: FabricItem = {
    ...makeFabric('fab_exch_1', 'FE-01', 'Linen Exch', 1000),
    retailPrice: 1500,
    taxRatePercent: 0,
  };
  cluster.seedTable('fabrics', [fabSale, fabExch]);
  cluster.seedTable('stock_balances', [
    {
      id: 'fab_sale_1__base__wh_loc_main_showroom',
      fabricId: 'fab_sale_1',
      variantId: 'base',
      branchId: 'loc_main',
      warehouseLocationId: 'wh_loc_main_showroom',
      onHandQty: 10,
      reservedQty: 0,
      inTransitQty: 0,
      availableQty: 10,
      avgUnitCost: 1000,
      totalValuation: 10000,
      updatedAt: '2026-11-15T09:00:00.000Z',
    },
    {
      id: 'fab_exch_1__base__wh_loc_main_returns',
      fabricId: 'fab_exch_1',
      variantId: 'base',
      branchId: 'loc_main',
      warehouseLocationId: 'wh_loc_main_returns',
      onHandQty: 1,
      reservedQty: 0,
      inTransitQty: 0,
      availableQty: 1,
      avgUnitCost: 1000,
      totalValuation: 1000,
      updatedAt: '2026-11-15T09:00:00.000Z',
    },
  ]);

  cluster.seedTable('customers', [
    {
      id: 'cust_matrix_1',
      name: 'Arjun Menon',
      phone: '0779990001',
      creditLimit: 50000,
      outstandingBalance: 1000,
      totalPurchases: 5000,
      loyaltyPoints: 10,
    },
  ]);
  cluster.seedTable('customer_credit_accounts', [
    {
      customerId: 'cust_matrix_1',
      customerName: 'Arjun Menon',
      customerPhone: '0779990001',
      creditLimit: 50000,
      creditPeriodDays: 30,
      totalCreditSales: 1000,
      totalPaymentsReceived: 0,
      outstandingBalance: 1000,
      isBlocked: 0,
    },
  ]);

  const salePayload = {
    idempotencyKey: 'idem_matrix_sale_1',
    sale: {
      id: 'sale_matrix_1',
      invoiceNumber: 'INV-MAT-001',
      locationId: 'loc_main',
      customerId: 'cust_matrix_1',
      customerName: 'Arjun Menon',
      customerPhone: '0779990001',
      date: '2026-11-15',
      items: [
        // Normal outgoing sale line (reduces showroom stock 10 -> 8, COGS +2000)
        { fabric: fabSale, quantity: 2, unitPrice: 2000, discountPercent: 0, taxRatePercent: 5 },
        // Returned item at different costAtSale (1400 != 1000) triggers inventory_cost_snapshots INSERT!
        {
          fabric: fabExch,
          quantity: 1,
          unitPrice: 1500,
          discountPercent: 0,
          taxRatePercent: 0,
          isReturn: true,
          costAtSale: 1400,
        },
      ],
      subtotal: 2500,
      discountTotal: 0,
      taxTotal: 200,
      grandTotal: 2700,
      payments: { cash: 1200, card: 0, cheque: 0, creditHandExchange: 1500, upiOnline: 0 },
      paymentStatus: 'partial',
      cashierName: 'Cashier Amara',
    },
    cashTx: {
      id: 'ctx_matrix_1',
      locationId: 'loc_main',
      date: '2026-11-15',
      type: 'cash_in',
      category: 'sale',
      amount: 1200,
      description: 'Cash tender INV-MAT-001',
      handledBy: 'Cashier Amara',
    },
    customerCreditTx: {
      id: 'cctx_matrix_1',
      customerId: 'cust_matrix_1',
      saleId: 'sale_matrix_1',
      invoiceNumber: 'INV-MAT-001',
      date: '2026-11-15',
      type: 'credit_sale',
      amount: 1500,
      balanceAfter: 0,
    },
  };

  return { cluster, salePayload };
}

function assertCleanPreCommitBaseline(cluster: AcidSqlCluster) {
  const showroomBal = cluster
    .getRows('stock_balances')
    .find((b) => b.id === 'fab_sale_1__base__wh_loc_main_showroom');
  const returnsBal = cluster
    .getRows('stock_balances')
    .find((b) => b.id === 'fab_exch_1__base__wh_loc_main_returns');
  expect(showroomBal?.onHandQty).toBe(10);
  expect(returnsBal?.onHandQty).toBe(1);
  expect(returnsBal?.avgUnitCost).toBe(1000);
  expect(cluster.getRows('stock_movements').length).toBe(0);
  expect(cluster.getRows('inventory_cost_snapshots').length).toBe(0);
  expect(cluster.getRows('journal_entries').length).toBe(0);
  expect(cluster.getRows('journal_lines').length).toBe(0);
  expect(cluster.getRows('sales').length).toBe(0);
  expect(cluster.getRows('cash_transactions').length).toBe(0);
  expect(cluster.getRows('customer_credit_txs').length).toBe(0);
  expect(cluster.getRows('customers')[0].outstandingBalance).toBe(1000);
  expect(cluster.getRows('customer_credit_accounts')[0].outstandingBalance).toBe(1000);
  expect(cluster.getRows('audit_events').length).toBe(0);
  expect(cluster.getRows('sync_idempotency_keys').length).toBe(0);
}

function assertCleanCommittedPostSaleState(cluster: AcidSqlCluster) {
  const showroomBal = cluster
    .getRows('stock_balances')
    .find((b) => b.id === 'fab_sale_1__base__wh_loc_main_showroom');
  const returnsBal = cluster
    .getRows('stock_balances')
    .find((b) => b.id === 'fab_exch_1__base__wh_loc_main_returns');
  expect(showroomBal?.onHandQty).toBe(8);
  expect(returnsBal?.onHandQty).toBe(2);
  // Client-supplied costAtSale (1400) MUST be ignored; server uses authoritative DB avgUnitCost (1000)
  expect(returnsBal?.avgUnitCost).toBe(1000);
  expect(cluster.getRows('stock_movements').length).toBe(2);
  expect(cluster.getRows('inventory_cost_snapshots').length).toBe(0);
  expect(cluster.getRows('journal_entries').length).toBe(1);
  expect(cluster.getRows('journal_lines').length).toBeGreaterThanOrEqual(4);
  expect(cluster.getRows('sales').length).toBe(1);
  expect(cluster.getRows('cash_transactions').length).toBe(1);
  expect(cluster.getRows('customer_credit_txs').length).toBe(1);
  expect(cluster.getRows('customers')[0].outstandingBalance).toBe(2500);
  expect(cluster.getRows('customer_credit_accounts')[0].outstandingBalance).toBe(2500);
  expect(cluster.getRows('audit_events').length).toBe(1);
  const idems = cluster.getRows('sync_idempotency_keys');
  expect(idems.length).toBe(1);
  expect(idems[0].status).toBe('applied');
}

describe('Complete 12-Stage Sale Failure-Injection Matrix (Pre-Commit Rollback & Post-Commit Idempotent Replay)', () => {
  const openClosers: Array<() => Promise<void>> = [];

  afterAll(async () => {
    while (openClosers.length > 0) {
      await openClosers.pop()!();
    }
  });

  const preCommitCases: Array<{
    name: string;
    setupFault: (cluster: AcidSqlCluster, hookState: ConnectionHookState) => void;
  }> = [
    {
      name: 'Stage 01: failure BEFORE transaction begins',
      setupFault: (_cluster, hookState) => {
        hookState.failBeforeTransactionOnce = true;
      },
    },
    {
      name: 'Stage 02: failure at IDEMPOTENCY LOCK (sync_idempotency_keys INSERT)',
      setupFault: (cluster) => {
        cluster.addFault({
          id: 'inj_idem_lock',
          table: 'sync_idempotency_keys',
          op: 'INSERT',
          errorCode: 'ER_LOCK_WAIT_TIMEOUT',
          once: true,
        });
      },
    },
    {
      name: 'Stage 03a: failure at STOCK BALANCE write (stock_balances UPDATE)',
      setupFault: (cluster) => {
        cluster.addFault({
          id: 'inj_stock_bal',
          table: 'stock_balances',
          op: 'UPDATE',
          errorCode: 'ER_DISK_FULL',
          once: true,
        });
      },
    },
    {
      name: 'Stage 03b: failure at STOCK MOVEMENT write (stock_movements INSERT)',
      setupFault: (cluster) => {
        cluster.addFault({
          id: 'inj_stock_mov',
          table: 'stock_movements',
          op: 'INSERT',
          errorCode: 'ER_DISK_FULL',
          once: true,
        });
      },
    },
    {
      name: 'Stage 04: failure at SALES INSERT with tampered costAtSale ignored (verifies strict INSERT fault boundary)',
      setupFault: (cluster) => {
        cluster.addFault({
          id: 'inj_sales_stage04',
          table: 'sales',
          op: 'INSERT',
          errorCode: 'ER_DISK_FULL',
          once: true,
        });
      },
    },
    {
      name: 'Stage 05a: failure at COGS JOURNAL HEADER write (journal_entries INSERT)',
      setupFault: (cluster) => {
        cluster.addFault({
          id: 'inj_je_hdr',
          table: 'journal_entries',
          op: 'INSERT',
          errorCode: 'ER_LOCK_WAIT_TIMEOUT',
          once: true,
        });
      },
    },
    {
      name: 'Stage 05b: failure at COGS JOURNAL LINE write (journal_lines INSERT on COGS/Inventory line #4)',
      setupFault: (cluster) => {
        cluster.addFault({
          id: 'inj_je_cogs_line',
          table: 'journal_lines',
          op: 'INSERT',
          afterCount: 4,
          errorCode: 'ER_LOCK_WAIT_TIMEOUT',
          once: true,
        });
      },
    },
    {
      name: 'Stage 06: failure at SALES RECORD write (sales INSERT)',
      setupFault: (cluster) => {
        cluster.addFault({
          id: 'inj_sales',
          table: 'sales',
          op: 'INSERT',
          errorCode: 'ER_DISK_FULL',
          once: true,
        });
      },
    },
    {
      name: 'Stage 07: failure at CUSTOMER CREDIT TRANSACTION write (customer_credit_txs INSERT)',
      setupFault: (cluster) => {
        cluster.addFault({
          id: 'inj_credit_tx',
          table: 'customer_credit_txs',
          op: 'INSERT',
          errorCode: 'ER_LOCK_WAIT_TIMEOUT',
          once: true,
        });
      },
    },
    {
      name: 'Stage 08: failure at CASH TRANSACTION write (cash_transactions INSERT)',
      setupFault: (cluster) => {
        cluster.addFault({
          id: 'inj_cash_tx',
          table: 'cash_transactions',
          op: 'INSERT',
          errorCode: 'ER_DISK_FULL',
          once: true,
        });
      },
    },
    {
      name: 'Stage 09: failure at AUDIT EVENT write (audit_events INSERT)',
      setupFault: (cluster) => {
        cluster.addFault({
          id: 'inj_audit',
          table: 'audit_events',
          op: 'INSERT',
          errorCode: 'ER_DISK_FULL',
          once: true,
        });
      },
    },
    {
      name: 'Stage 10: failure at IDEMPOTENCY RESULT PERSISTENCE (sync_idempotency_keys UPDATE)',
      setupFault: (cluster) => {
        cluster.addFault({
          id: 'inj_idem_update',
          table: 'sync_idempotency_keys',
          op: 'UPDATE',
          errorCode: 'ER_LOCK_WAIT_TIMEOUT',
          once: true,
        });
      },
    },
    {
      name: 'Stage 11: failure IMMEDIATELY BEFORE COMMIT (conn.commit throws prior to commit)',
      setupFault: (_cluster, hookState) => {
        hookState.failBeforeCommitOnce = true;
      },
    },
  ];

  for (const testCase of preCommitCases) {
    it(`${testCase.name} -> full atomic rollback (0 partial stock/GL/cash/AR/audit/idem) & clean retry`, async () => {
      const { cluster, salePayload } = seedFixtureCluster();
      const hookState: ConnectionHookState = {
        failBeforeTransactionOnce: false,
        failBeforeCommitOnce: false,
        failAfterCommitBeforeResponseOnce: false,
      };
      const harness = await createMatrixHarness(cluster, hookState);
      openClosers.push(harness.close);

      const login = await harness.postJson('/api/auth/login', {
        username: 'cashier1',
        password: 'cash_pass_123',
      });
      expect(login.status).toBe(200);
      const auth = { Authorization: `Bearer ${login.data.token}` };

      testCase.setupFault(cluster, hookState);

      const failed = await harness.postJson('/api/erp/sales/post', salePayload, auth);
      expect(failed.status).toBeGreaterThanOrEqual(400);
      expect(failed.data.success).toBe(false);

      // Zero partial effects across every single ERP subsystem & idempotency table
      assertCleanPreCommitBaseline(cluster);

      // Clean retry with same idempotencyKey MUST succeed cleanly once
      const recovered = await harness.postJson('/api/erp/sales/post', salePayload, auth);
      expect(recovered.status).toBe(200);
      expect(recovered.data.status).toBe('applied');
      assertCleanCommittedPostSaleState(cluster);
    });
  }

  it('Stage 12: failure AFTER COMMIT but BEFORE HTTP response -> transaction stays committed & retry returns exact stored authoritative result without duplicates', async () => {
    const { cluster, salePayload } = seedFixtureCluster();
    const hookState: ConnectionHookState = {
      failBeforeTransactionOnce: false,
      failBeforeCommitOnce: false,
      failAfterCommitBeforeResponseOnce: true,
    };
    const harness = await createMatrixHarness(cluster, hookState);
    openClosers.push(harness.close);

    const login = await harness.postJson('/api/auth/login', {
      username: 'cashier1',
      password: 'cash_pass_123',
    });
    expect(login.status).toBe(200);
    const auth = { Authorization: `Bearer ${login.data.token}` };

    // First attempt commits durably, then fails before HTTP response reaches client
    const dropped = await harness.postJson('/api/erp/sales/post', salePayload, auth);
    expect(dropped.status).toBeGreaterThanOrEqual(400);
    expect(dropped.data.success).toBe(false);

    // State MUST already be committed cleanly
    assertCleanCommittedPostSaleState(cluster);
    const committedSale = cluster.getRows('sales')[0];
    const committedJe = cluster.getRows('journal_entries')[0];

    // Client retries with the exact same idempotencyKey after timeout/lost response
    const retry1 = await harness.postJson('/api/erp/sales/post', salePayload, auth);
    expect(retry1.status).toBe(200);
    expect(retry1.data.status).toBe('duplicate_ignored');
    expect(retry1.data.resultDocId).toBe(committedSale.id);
    expect(retry1.data.journalEntryId).toBe(committedJe.id);
    expect(retry1.data.costOfGoodsSold).toBe(1000); // (2 * 1000) outgoing - (1 * 1000) server DB avgUnitCost return = 1000 (client costAtSale 1400 ignored)
    expect(retry1.data.sale?.id).toBe(committedSale.id);
    expect(retry1.data.delta?.newJournalEntries?.[0]?.id).toBe(committedJe.id);

    // Second duplicate retry also idempotent with zero side-effect multiplication
    const retry2 = await harness.postJson('/api/erp/sales/post', salePayload, auth);
    expect(retry2.status).toBe(200);
    expect(retry2.data.status).toBe('duplicate_ignored');
    expect(retry2.data.journalEntryId).toBe(committedJe.id);

    assertCleanCommittedPostSaleState(cluster);
  });
});
